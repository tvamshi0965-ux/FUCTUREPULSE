import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { signToken } from '../lib/jwt';
import { asyncRoute, HttpError, requireAuth } from '../middleware/auth';
import { audit } from '../services/audit';
import { hashToken, randomToken } from '../lib/crypto';
import { env } from '../config/env';
import type { Role, User } from '@prisma/client';

export const authRouter = Router();

const ALL_ROLES = ['SUPER_ADMIN', 'ADMIN', 'DEVOPS_ENGINEER', 'DEVELOPER', 'RELEASE_MANAGER', 'VIEWER'] as const;

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
  orgName: z.string().min(1).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function publicUser(u: Pick<User, 'id' | 'email' | 'name' | 'role' | 'adminRole' | 'status' | 'orgId' | 'emailVerifiedAt'>) {
  return {
    id: u.id, email: u.email, name: u.name, role: u.role, adminRole: u.adminRole,
    status: u.status, orgId: u.orgId, emailVerified: !!u.emailVerifiedAt,
  };
}

async function issueTokens(user: User) {
  const accessToken = signToken({ sub: user.id, email: user.email, role: user.role, adminRole: user.adminRole, orgId: user.orgId });
  const refreshRaw = randomToken(48);
  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshRaw),
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return { accessToken, refreshToken: refreshRaw };
}

function authResponse(user: User, tokens: { accessToken: string; refreshToken: string }) {
  return { token: tokens.accessToken, refreshToken: tokens.refreshToken, user: publicUser(user) };
}

// First user becomes SUPER_ADMIN of a new org; later self-signups join as VIEWER.
authRouter.post(
  '/register',
  asyncRoute(async (req, res) => {
    const body = registerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) throw new HttpError(409, 'Email already registered');

    const userCount = await prisma.user.count();
    const org = await prisma.organization.create({
      data: { name: body.orgName ?? `${body.name}'s Organization` },
    });
    const user = await prisma.user.create({
      data: {
        email: body.email,
        name: body.name,
        passwordHash: await bcrypt.hash(body.password, 10),
        role: userCount === 0 ? 'SUPER_ADMIN' : 'VIEWER',
        orgId: org.id,
      },
    });
    const tokens = await issueTokens(user);
    res.status(201).json(authResponse(user, tokens));
  }),
);

async function recordLogin(
  req: import('express').Request,
  email: string,
  userId: string | null,
  success: boolean,
  reason: string | null,
) {
  const ip = req.ip ?? req.socket.remoteAddress ?? null;
  const ua = req.headers['user-agent']?.slice(0, 300) ?? null;
  await prisma.loginEvent.create({ data: { userId, email, ip, userAgent: ua, success, reason } });
  return { ip, ua };
}

async function flagSuspiciousLogin(userId: string, email: string, ip: string | null, ua: string | null) {
  // New IP for this user → security event (warning, not block)
  if (!ip) return;
  const prior = await prisma.loginEvent.findFirst({
    where: { userId, success: true, ip: { not: ip } },
    orderBy: { createdAt: 'desc' },
  });
  if (prior) {
    await prisma.securityEvent.create({
      data: {
        type: 'SUSPICIOUS_LOGIN',
        severity: 'WARNING',
        actorId: userId,
        actorEmail: email,
        targetType: 'user',
        targetId: userId,
        detail: { newIp: ip, previousIp: prior.ip, userAgent: ua },
        ip,
      },
    });
  }
}

authRouter.post(
  '/login',
  asyncRoute(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
      await recordLogin(req, body.email, user?.id ?? null, false, 'INVALID_CREDENTIALS');
      throw new HttpError(401, 'Invalid credentials');
    }
    if (user.status !== 'ACTIVE') {
      await recordLogin(req, body.email, user.id, false, 'ACCOUNT_SUSPENDED');
      throw new HttpError(403, 'Account suspended');
    }
    const { ip, ua } = await recordLogin(req, body.email, user.id, true, null);
    await flagSuspiciousLogin(user.id, user.email, ip, ua);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const tokens = await issueTokens(user);
    res.json(authResponse(user, tokens));
  }),
);

// Refresh token rotation: old token is revoked and replaced atomically.
authRouter.post(
  '/refresh',
  asyncRoute(async (req, res) => {
    const { refreshToken } = z.object({ refreshToken: z.string().min(1) }).parse(req.body);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { user: true },
    });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      throw new HttpError(401, 'Invalid or expired refresh token');
    }
    // Rotate
    const newRaw = randomToken(48);
    const [updated] = await prisma.$transaction([
      prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date(), replacedById: undefined },
      }),
      prisma.refreshToken.create({
        data: {
          userId: stored.userId,
          tokenHash: hashToken(newRaw),
          expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
        },
      }),
    ]);
    const accessToken = signToken({ sub: stored.user.id, email: stored.user.email, role: stored.user.role, adminRole: stored.user.adminRole, orgId: stored.user.orgId });
    res.json({ token: accessToken, refreshToken: newRaw, user: publicUser(stored.user) });
    void updated;
  }),
);

authRouter.post(
  '/logout',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { refreshToken } = z.object({ refreshToken: z.string().optional() }).parse(req.body ?? {});
    if (refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(refreshToken), userId: req.user!.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } else {
      await prisma.refreshToken.updateMany({
        where: { userId: req.user!.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    res.status(204).end();
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user) throw new HttpError(404, 'User not found');
    res.json(publicUser(user));
  }),
);

// Authenticated password change — revokes all sessions.
authRouter.post(
  '/password/change',
  requireAuth,
  asyncRoute(async (req, res) => {
    const body = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(200),
    }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user || !(await bcrypt.compare(body.currentPassword, user.passwordHash))) {
      throw new HttpError(400, 'Current password is incorrect');
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(body.newPassword, 10) },
    });
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.json({ ok: true });
  }),
);

// ---------- Password reset ----------

authRouter.post(
  '/password/forgot',
  asyncRoute(async (req, res) => {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    // Always return ok to avoid user enumeration.
    if (user) {
      const raw = randomToken(32);
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(raw),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1h
        },
      });
      const link = `${env.PUBLIC_URL}/reset-password?token=${raw}`;
      // No SMTP configured in dev — log the link. Wire an email provider in prod.
      console.log(`[email:dev] Password reset for ${email}: ${link}`);
      if (env.NODE_ENV === 'production') {
        // TODO: send via configured mailer; never log tokens in prod
      }
    }
    res.json({ ok: true, message: 'If the account exists, a reset link was sent.' });
  }),
);

authRouter.post(
  '/password/reset',
  asyncRoute(async (req, res) => {
    const body = z.object({ token: z.string().min(1), password: z.string().min(8) }).parse(req.body);
    const stored = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(body.token) } });
    if (!stored || stored.usedAt || stored.expiresAt < new Date()) {
      throw new HttpError(400, 'Invalid or expired reset token');
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: stored.userId }, data: { passwordHash: await bcrypt.hash(body.password, 10) } }),
      prisma.passwordResetToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } }),
      prisma.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    res.json({ ok: true });
  }),
);

// ---------- Email verification ----------

authRouter.post(
  '/verify-email/request',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!user) throw new HttpError(404, 'User not found');
    if (user.emailVerifiedAt) return res.json({ ok: true, alreadyVerified: true });
    const raw = randomToken(32);
    await prisma.emailVerificationToken.create({
      data: { userId: user.id, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    console.log(`[email:dev] Verify email for ${user.email}: ${env.PUBLIC_URL}/verify-email?token=${raw}`);
    res.json({ ok: true });
  }),
);

authRouter.post(
  '/verify-email/confirm',
  asyncRoute(async (req, res) => {
    const { token } = z.object({ token: z.string().min(1) }).parse(req.body);
    const stored = await prisma.emailVerificationToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!stored || stored.usedAt || stored.expiresAt < new Date()) {
      throw new HttpError(400, 'Invalid or expired verification token');
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: stored.userId }, data: { emailVerifiedAt: new Date() } }),
      prisma.emailVerificationToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } }),
    ]);
    res.json({ ok: true });
  }),
);

// ---------- Team management ----------

const inviteSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  password: z.string().min(8),
  role: z.enum(ALL_ROLES),
});

authRouter.get(
  '/users',
  requireAuth,
  asyncRoute(async (req, res) => {
    const users = await prisma.user.findMany({
      where: { orgId: req.user!.orgId },
      select: { id: true, email: true, name: true, role: true, emailVerifiedAt: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    res.json(users);
  }),
);

authRouter.post(
  '/users',
  requireAuth,
  asyncRoute(async (req, res) => {
    if (!['SUPER_ADMIN', 'ADMIN'].includes(req.user!.role)) {
      throw new HttpError(403, 'Only admins can invite users');
    }
    const body = inviteSchema.parse(req.body);
    // Only SUPER_ADMIN can grant SUPER_ADMIN/ADMIN
    if (['SUPER_ADMIN', 'ADMIN'].includes(body.role) && req.user!.role !== 'SUPER_ADMIN') {
      throw new HttpError(403, 'Cannot grant admin roles');
    }
    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) throw new HttpError(409, 'Email already registered');
    const user = await prisma.user.create({
      data: {
        email: body.email,
        name: body.name,
        passwordHash: await bcrypt.hash(body.password, 10),
        role: body.role as Role,
        orgId: req.user!.orgId,
      },
      select: { id: true, email: true, name: true, role: true },
    });
    await audit(req, 'USER_INVITED', { metadata: { invitedEmail: body.email, role: body.role } });
    res.status(201).json(user);
  }),
);

authRouter.patch(
  '/users/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    if (!['SUPER_ADMIN', 'ADMIN'].includes(req.user!.role)) {
      throw new HttpError(403, 'Only admins can update roles');
    }
    const role = z.enum(ALL_ROLES).parse(req.body.role);
    if (['SUPER_ADMIN', 'ADMIN'].includes(role) && req.user!.role !== 'SUPER_ADMIN') {
      throw new HttpError(403, 'Cannot grant admin roles');
    }
    if (req.params.id === req.user!.sub && role !== 'SUPER_ADMIN') {
      throw new HttpError(400, 'Cannot demote yourself');
    }
    const user = await prisma.user.update({
      where: { id: req.params.id, orgId: req.user!.orgId },
      data: { role: role as Role },
      select: { id: true, email: true, name: true, role: true },
    });
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await audit(req, 'USER_ROLE_CHANGED', { metadata: { targetUserId: user.id, role } });
    res.json(user);
  }),
);

// ---------- Notification preferences ----------

authRouter.get(
  '/notification-prefs',
  requireAuth,
  asyncRoute(async (req, res) => {
    const prefs = await prisma.notificationPreference.findMany({ where: { userId: req.user!.sub } });
    res.json(prefs);
  }),
);

authRouter.put(
  '/notification-prefs',
  requireAuth,
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        event: z.string().min(1),
        channel: z.enum(['in_app', 'webhook', 'email']).default('in_app'),
        webhookUrl: z.string().url().optional(),
        enabled: z.boolean(),
      })
      .parse(req.body);
    const pref = await prisma.notificationPreference.upsert({
      where: {
        userId_event_channel: { userId: req.user!.sub, event: body.event, channel: body.channel },
      },
      create: { userId: req.user!.sub, ...body },
      update: { enabled: body.enabled, webhookUrl: body.webhookUrl },
    });
    res.json(pref);
  }),
);
