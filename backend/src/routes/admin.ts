import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth } from '../middleware/auth';
import { requireAdmin, requireAdminFresh } from '../middleware/admin';
import { audit } from '../services/audit';
import { apiMetrics } from '../lib/apiMetrics';
import { redis, redisReady } from '../lib/redis';
import { notify } from '../services/notify';
import { Environment, AdminRole } from '@prisma/client';

export const adminRouter = Router();
adminRouter.use(requireAuth);
// Every admin route requires platform-admin status; per-route permission via requireAdminFresh.

const ADMIN_ROLES = ['PLATFORM_ADMIN', 'SECURITY_ADMIN', 'DEVOPS_ADMIN', 'SUPPORT_ADMIN', 'READONLY_ADMIN'] as const;

function adminAudit(req: any, action: string, metadata?: any) {
  return prisma.auditLog.create({
    data: { action, userId: req.user?.sub ?? null, orgId: null, metadata: (metadata ?? Prisma.JsonNull) as Prisma.InputJsonValue },
  });
}

function securityEvent(type: string, severity: string, req: any, opts: { actorEmail?: string; targetType?: string; targetId?: string; detail?: any; ip?: string } = {}) {
  return prisma.securityEvent.create({
    data: {
      type, severity,
      actorId: req.user?.sub ?? null,
      actorEmail: opts.actorEmail ?? req.user?.email ?? null,
      targetType: opts.targetType, targetId: opts.targetId,
      detail: (opts.detail ?? Prisma.JsonNull) as Prisma.InputJsonValue, ip: opts.ip ?? req.ip ?? null,
    },
  });
}

// ===================== Overview & Health =====================

adminRouter.get(
  '/dashboard',
  requireAdmin('admin:overview'),
  asyncRoute(async (_req, res) => {
    const since30 = new Date(Date.now() - 30 * 86400_000);
    const since24 = new Date(Date.now() - 86400_000);
    const [
      totalUsers, activeUsers, suspendedUsers,
      totalOrgs, activeOrgs,
      totalProjects, activeProjects,
      totalFlags, activeFlags,
      deployments, deploymentsByStatus,
      clusters, recentLogins, openIncidents, riskReports,
      pipelineStats, recentUsers,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { lastLoginAt: { gte: since30 } } }),
      prisma.user.count({ where: { status: 'SUSPENDED' } }),
      prisma.organization.count(),
      prisma.organization.count({ where: { status: 'ACTIVE' } }),
      prisma.project.count(),
      prisma.project.count({ where: { status: 'ACTIVE' } }),
      prisma.featureFlag.count({ where: { archivedAt: null } }),
      prisma.featureFlag.count({ where: { archivedAt: null, environments: { some: { enabled: true } } } }),
      prisma.deployment.count(),
      prisma.deployment.groupBy({ by: ['status'], _count: true }),
      prisma.kubernetesCluster.count({ where: { status: 'HEALTHY' } }),
      prisma.user.count({ where: { lastLoginAt: { gte: since24 } } }),
      prisma.incident.count({ where: { status: { in: ['OPEN', 'INVESTIGATING'] } } }),
      prisma.riskReport.count(),
      prisma.pipelineRun.groupBy({ by: ['status'], _count: true }),
      prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, name: true, email: true, role: true, createdAt: true } }),
    ]);

    const depMap = Object.fromEntries(deploymentsByStatus.map((d) => [d.status, d._count]));
    const pipeMap = Object.fromEntries(pipelineStats.map((p) => [p.status, p._count]));
    const successful = (depMap.COMPLETED ?? 0);
    const failed = (depMap.FAILED ?? 0) + (depMap.ROLLED_BACK ?? 0);

    // User growth: last 30 days bucketed by day
    const userGrowth = await prisma.$queryRaw<{ day: string; count: bigint }[]>`
      SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS count
      FROM "User" WHERE "createdAt" > ${since30}
      GROUP BY 1 ORDER BY 1`;
    const growthMap = new Map(userGrowth.map((u) => [u.day, Number(u.count)]));
    const growth = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(Date.now() - (29 - i) * 86400_000).toISOString().slice(0, 10);
      return { day: d, users: growthMap.get(d) ?? 0 };
    });

    res.json({
      users: { total: totalUsers, active30d: activeUsers, suspended: suspendedUsers, logins24h: recentLogins },
      orgs: { total: totalOrgs, active: activeOrgs },
      projects: { total: totalProjects, active: activeProjects },
      flags: { total: totalFlags, active: activeFlags },
      deployments: {
        total: deployments,
        inProgress: depMap.IN_PROGRESS ?? 0,
        paused: depMap.PAUSED ?? 0,
        pendingApproval: depMap.PENDING_APPROVAL ?? 0,
        completed: successful,
        failed,
        rolledBack: depMap.ROLLED_BACK ?? 0,
        successRate: deployments ? (successful / deployments) * 100 : 0,
      },
      infrastructure: { healthyClusters: clusters, openIncidents, riskReports },
      pipelines: { total: pipelineStats.reduce((s, p) => s + p._count, 0), ...pipeMap },
      userGrowth: growth,
      recentUsers,
      api: apiMetrics(),
    });
  }),
);

adminRouter.get(
  '/platform-health',
  requireAdmin('admin:overview'),
  asyncRoute(async (_req, res) => {
    // PostgreSQL
    let db: { ok: boolean; latencyMs: number; error?: string };
    const t0 = performance.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
      db = { ok: true, latencyMs: Math.round(performance.now() - t0) };
    } catch (err: any) {
      db = { ok: false, latencyMs: Math.round(performance.now() - t0), error: err.message };
    }
    // Redis (optional — degraded mode is supported)
    let redisHealth: { ok: boolean; status: string };
    if (!redisReady()) {
      redisHealth = { ok: false, status: 'unavailable (degraded mode)' };
    } else {
      try {
        const pong = await Promise.race([
          redis.ping(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000)),
        ]);
        redisHealth = { ok: pong === 'PONG', status: String(pong) };
      } catch {
        redisHealth = { ok: false, status: 'unavailable (degraded mode)' };
      }
    }
    // AI provider config (never expose the key)
    const { env } = await import('../config/env');
    res.json({
      api: apiMetrics(),
      database: db,
      redis: redisHealth,
      ai: { provider: env.AI_PROVIDER, model: env.AI_MODEL, configured: env.AI_PROVIDER !== 'heuristic' && !!env.AI_API_KEY },
      timestamp: new Date().toISOString(),
    });
  }),
);

adminRouter.get(
  '/activity',
  requireAdmin('admin:overview'),
  asyncRoute(async (req, res) => {
    const limit = Math.min(100, Number(req.query.limit ?? 30));
    const [logs, logins] = await Promise.all([
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' }, take: limit,
        include: { user: { select: { email: true, name: true } } },
      }),
      prisma.loginEvent.findMany({ orderBy: { createdAt: 'desc' }, take: limit, include: { user: { select: { email: true } } } }),
    ]);
    const feed = [
      ...logs.map((l) => ({ type: 'audit', at: l.createdAt, action: l.action, actor: l.user?.email ?? 'system', detail: l.metadata })),
      ...logins.map((l) => ({ type: 'login', at: l.createdAt, action: l.success ? 'LOGIN' : 'LOGIN_FAILED', actor: l.email, detail: { ip: l.ip, reason: l.reason } })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
    res.json(feed);
  }),
);

// ===================== Users =====================

adminRouter.get(
  '/users',
  requireAdmin('admin:users:read'),
  asyncRoute(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const role = req.query.role as string | undefined;
    const status = req.query.status as string | undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Number(req.query.pageSize ?? 25));
    const where: Prisma.UserWhereInput = {
      ...(q ? { OR: [{ email: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {}),
      ...(role ? { role: role as any } : {}),
      ...(status ? { status } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true, email: true, name: true, role: true, adminRole: true, status: true,
          lastLoginAt: true, createdAt: true,
          org: { select: { id: true, name: true } },
          _count: { select: { flags: true, deployments: true, loginEvents: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.user.count({ where }),
    ]);
    res.json({ users: rows, total, page, pages: Math.ceil(total / pageSize) });
  }),
);

adminRouter.get(
  '/users/:id',
  requireAdmin('admin:users:read'),
  asyncRoute(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true, email: true, name: true, role: true, adminRole: true, status: true,
        lastLoginAt: true, createdAt: true, emailVerifiedAt: true,
        org: { select: { id: true, name: true, status: true } },
        _count: { select: { flags: true, deployments: true, refreshTokens: true } },
      },
    });
    if (!user) throw new HttpError(404, 'User not found');
    const [loginHistory, flags, deployments, apiUsage] = await Promise.all([
      prisma.loginEvent.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 20 }),
      prisma.featureFlag.findMany({ where: { ownerId: user.id }, select: { id: true, key: true, projectId: true }, take: 20 }),
      prisma.deployment.findMany({ where: { startedById: user.id }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, status: true, environment: true, stagePercentage: true, createdAt: true } }),
      prisma.flagExposure.count({ where: { createdAt: { gte: new Date(Date.now() - 86400_000) }, flag: { ownerId: user.id } } }),
    ]);
    res.json({ ...user, loginHistory, ownedFlags: flags, deployments, evals24h: apiUsage });
  }),
);

const patchUserSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  email: z.string().email().optional(),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'DEVOPS_ENGINEER', 'DEVELOPER', 'RELEASE_MANAGER', 'VIEWER']).optional(),
  adminRole: z.enum(ADMIN_ROLES).nullable().optional(),
});

adminRouter.patch(
  '/users/:id',
  requireAdminFresh('admin:users:write'),
  asyncRoute(async (req, res) => {
    const body = patchUserSchema.parse(req.body);
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) throw new HttpError(404, 'User not found');
    // Guard: can't modify own admin role / can't grant SUPER_ADMIN via role field here
    if (body.role === 'SUPER_ADMIN' && req.user!.role !== 'SUPER_ADMIN') {
      throw new HttpError(403, 'Only SUPER_ADMIN can grant SUPER_ADMIN');
    }
    if (req.params.id === req.user!.sub && (body.role || body.adminRole !== undefined)) {
      throw new HttpError(400, 'Cannot change your own role');
    }
    const updated = await prisma.user.update({
      where: { id: target.id },
      data: {
        ...(body.name ? { name: body.name } : {}),
        ...(body.email ? { email: body.email } : {}),
        ...(body.role ? { role: body.role as any } : {}),
        ...(body.adminRole !== undefined ? { adminRole: body.adminRole as any } : {}),
      },
      select: { id: true, email: true, name: true, role: true, adminRole: true, status: true },
    });
    if (body.role || body.adminRole !== undefined) {
      await prisma.refreshToken.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await adminAudit(req, 'ADMIN_USER_UPDATED', { targetType: 'user', targetId: target.id, detail: body });
    await securityEvent('ROLE_ESCALATION', 'INFO', req, { targetType: 'user', targetId: target.id, detail: body });
    res.json(updated);
  }),
);

async function setUserStatus(req: any, res: any, status: 'ACTIVE' | 'SUSPENDED') {
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) throw new HttpError(404, 'User not found');
  if (req.params.id === req.user!.sub) throw new HttpError(400, 'Cannot suspend yourself');
  const updated = await prisma.user.update({
    where: { id: target.id },
    data: { status, suspendedAt: status === 'SUSPENDED' ? new Date() : null },
    select: { id: true, email: true, name: true, status: true },
  });
  if (status === 'SUSPENDED') {
    await prisma.refreshToken.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  await adminAudit(req, status === 'SUSPENDED' ? 'ADMIN_USER_SUSPENDED' : 'ADMIN_USER_ACTIVATED', { targetType: 'user', targetId: target.id });
  await securityEvent(status === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_ACTIVATED', status === 'SUSPENDED' ? 'WARNING' : 'INFO', req, { targetType: 'user', targetId: target.id });
  res.json(updated);
}

adminRouter.post('/users/:id/suspend', requireAdminFresh('admin:users:write'), asyncRoute(async (req, res) => setUserStatus(req, res, 'SUSPENDED')));
adminRouter.post('/users/:id/activate', requireAdminFresh('admin:users:write'), asyncRoute(async (req, res) => setUserStatus(req, res, 'ACTIVE')));

adminRouter.post(
  '/users/:id/revoke-sessions',
  requireAdminFresh('admin:sessions:manage'),
  asyncRoute(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) throw new HttpError(404, 'User not found');
    const result = await prisma.refreshToken.updateMany({
      where: { userId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await adminAudit(req, 'ADMIN_SESSIONS_REVOKED', { targetType: 'user', targetId: target.id, detail: { count: result.count } });
    res.json({ revoked: result.count });
  }),
);

adminRouter.delete(
  '/users/:id',
  requireAdminFresh('admin:users:delete'),
  asyncRoute(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) throw new HttpError(404, 'User not found');
    if (req.params.id === req.user!.sub) throw new HttpError(400, 'Cannot delete yourself');
    await prisma.user.delete({ where: { id: target.id } });
    await adminAudit(req, 'ADMIN_USER_DELETED', { targetType: 'user', targetId: target.id, detail: { email: target.email } });
    res.status(204).end();
  }),
);

// ===================== Organizations =====================

adminRouter.get(
  '/organizations',
  requireAdmin('admin:orgs:read'),
  asyncRoute(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const status = req.query.status as string | undefined;
    const orgs = await prisma.organization.findMany({
      where: {
        ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        _count: { select: { users: true, projects: true } },
        users: { take: 1, orderBy: { createdAt: 'asc' }, select: { email: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const withCounts = await Promise.all(
      orgs.map(async (o) => ({
        ...o,
        users: undefined,
        owner: o.users[0] ?? null,
        projectCount: o._count.projects,
        memberCount: o._count.users,
        deploymentCount: await prisma.deployment.count({ where: { flag: { project: { orgId: o.id } } } }),
        flagCount: await prisma.featureFlag.count({ where: { project: { orgId: o.id }, archivedAt: null } }),
      })),
    );
    res.json(withCounts.map(({ users, ...rest }) => ({ ...rest, owner: (rest as any).owner })));
  }),
);

adminRouter.post(
  '/organizations',
  requireAdminFresh('admin:orgs:write'),
  asyncRoute(async (req, res) => {
    const body = z.object({ name: z.string().min(1).max(200) }).parse(req.body);
    const org = await prisma.organization.create({ data: { name: body.name } });
    await adminAudit(req, 'ADMIN_ORG_CREATED', { targetType: 'org', targetId: org.id, detail: { name: body.name } });
    res.status(201).json(org);
  }),
);

adminRouter.patch(
  '/organizations/:id',
  requireAdminFresh('admin:orgs:write'),
  asyncRoute(async (req, res) => {
    const body = z.object({ name: z.string().min(1).max(200).optional() }).parse(req.body);
    const org = await prisma.organization.update({ where: { id: req.params.id }, data: body });
    await adminAudit(req, 'ADMIN_ORG_UPDATED', { targetType: 'org', targetId: org.id, detail: body });
    res.json(org);
  }),
);

async function setOrgStatus(req: any, res: any, status: 'ACTIVE' | 'SUSPENDED') {
  const org = await prisma.organization.update({
    where: { id: req.params.id },
    data: { status, suspendedAt: status === 'SUSPENDED' ? new Date() : null },
  });
  if (status === 'SUSPENDED') {
    // Suspend all org users' sessions
    await prisma.refreshToken.updateMany({
      where: { user: { orgId: org.id }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await adminAudit(req, status === 'SUSPENDED' ? 'ADMIN_ORG_SUSPENDED' : 'ADMIN_ORG_ACTIVATED', { targetType: 'org', targetId: org.id });
  res.json(org);
}
adminRouter.post('/organizations/:id/suspend', requireAdminFresh('admin:orgs:write'), asyncRoute(async (req, res) => setOrgStatus(req, res, 'SUSPENDED')));
adminRouter.post('/organizations/:id/activate', requireAdminFresh('admin:orgs:write'), asyncRoute(async (req, res) => setOrgStatus(req, res, 'ACTIVE')));

adminRouter.get(
  '/organizations/:id',
  requireAdmin('admin:orgs:read'),
  asyncRoute(async (req, res) => {
    const org = await prisma.organization.findUnique({
      where: { id: req.params.id },
      include: {
        users: { select: { id: true, email: true, name: true, role: true, status: true, lastLoginAt: true }, orderBy: { createdAt: 'asc' } },
        projects: { select: { id: true, name: true, status: true, createdAt: true } },
      },
    });
    if (!org) throw new HttpError(404, 'Organization not found');
    const projectIds = org.projects.map((p) => p.id);
    const [flags, deployments, apiUsage] = await Promise.all([
      prisma.featureFlag.count({ where: { projectId: { in: projectIds }, archivedAt: null } }),
      prisma.deployment.count({ where: { flag: { projectId: { in: projectIds } } } }),
      prisma.flagExposure.count({ where: { createdAt: { gte: new Date(Date.now() - 86400_000) }, flag: { projectId: { in: projectIds } } } }),
    ]);
    res.json({ ...org, stats: { flags, deployments, evals24h: apiUsage } });
  }),
);

// ===================== Projects =====================

adminRouter.get(
  '/projects',
  requireAdmin('admin:projects:read'),
  asyncRoute(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const projects = await prisma.project.findMany({
      where: q ? { name: { contains: q, mode: 'insensitive' } } : {},
      include: {
        org: { select: { id: true, name: true } },
        _count: { select: { flags: true, pipelineRuns: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const withStats = await Promise.all(
      projects.map(async (p) => ({
        ...p,
        deploymentCount: await prisma.deployment.count({ where: { flag: { projectId: p.id } } }),
        activeDeployments: await prisma.deployment.count({ where: { flag: { projectId: p.id }, status: { in: ['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL'] } } }),
      })),
    );
    res.json(withStats);
  }),
);

adminRouter.get(
  '/projects/:id',
  requireAdmin('admin:projects:read'),
  asyncRoute(async (req, res) => {
    const p = await prisma.project.findUnique({
      where: { id: req.params.id },
      include: { org: true, _count: { select: { flags: true } } },
    });
    if (!p) throw new HttpError(404, 'Project not found');
    const [deployments, flags, apiKeys] = await Promise.all([
      prisma.deployment.findMany({ where: { flag: { projectId: p.id } }, orderBy: { createdAt: 'desc' }, take: 20, include: { flag: { select: { key: true } } } }),
      prisma.featureFlag.findMany({ where: { projectId: p.id, archivedAt: null }, select: { id: true, key: true, name: true, type: true } }),
      prisma.apiKey.findMany({ where: { projectId: p.id }, select: { id: true, name: true, prefix: true, lastUsedAt: true, revokedAt: true, createdAt: true } }),
    ]);
    res.json({ ...p, deployments, flags, apiKeys });
  }),
);

adminRouter.patch(
  '/projects/:id',
  requireAdminFresh('admin:projects:write'),
  asyncRoute(async (req, res) => {
    const body = z.object({
      name: z.string().min(1).max(200).optional(),
      description: z.string().max(1000).nullable().optional(),
      status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
    }).parse(req.body);
    const p = await prisma.project.update({ where: { id: req.params.id }, data: body });
    await adminAudit(req, 'ADMIN_PROJECT_UPDATED', { targetType: 'project', targetId: p.id, detail: body });
    res.json(p);
  }),
);

// ===================== Global Feature Flags =====================

adminRouter.get(
  '/flags',
  requireAdmin('admin:flags:read'),
  asyncRoute(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const flags = await prisma.featureFlag.findMany({
      where: {
        archivedAt: null,
        ...(q ? { OR: [{ key: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {}),
      },
      include: {
        project: { select: { id: true, name: true, orgId: true } },
        environments: true,
        owner: { select: { email: true, name: true } },
        _count: { select: { exposures: true, deployments: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(flags);
  }),
);

adminRouter.patch(
  '/flags/:id',
  requireAdminFresh('admin:flags:write'),
  asyncRoute(async (req, res) => {
    const body = z.object({
      name: z.string().min(1).max(200).optional(),
      description: z.string().max(1000).nullable().optional(),
      expiryDate: z.string().datetime().nullable().optional(),
    }).parse(req.body);
    const flag = await prisma.featureFlag.update({
      where: { id: req.params.id },
      data: {
        ...body,
        expiryDate: body.expiryDate !== undefined ? (body.expiryDate ? new Date(body.expiryDate) : null) : undefined,
      },
      include: { environments: true },
    });
    await adminAudit(req, 'ADMIN_FLAG_UPDATED', { targetType: 'flag', targetId: flag.id, detail: body });
    res.json(flag);
  }),
);

// Disable a flag across ALL environments (emergency off)
adminRouter.post(
  '/flags/:id/disable',
  requireAdminFresh('admin:flags:killswitch'),
  asyncRoute(async (req, res) => {
    const flag = await prisma.featureFlag.findUnique({ where: { id: req.params.id }, include: { environments: true } });
    if (!flag) throw new HttpError(404, 'Flag not found');
    await prisma.flagEnvironmentConfig.updateMany({
      where: { flagId: flag.id },
      data: { enabled: false, rolloutPercentage: 0 },
    });
    await adminAudit(req, 'ADMIN_FLAG_DISABLED', { targetType: 'flag', targetId: flag.id });
    await securityEvent('ADMIN_ACTION', 'WARNING', req, { targetType: 'flag', targetId: flag.id, detail: { action: 'global disable' } });
    res.json({ ok: true });
  }),
);

// Kill switches at multiple scopes
adminRouter.post(
  '/kill-switch',
  requireAdminFresh('admin:flags:killswitch'),
  asyncRoute(async (req, res) => {
    const body = z.object({
      scope: z.enum(['flag', 'project', 'environment', 'organization']),
      id: z.string(),           // flagId | projectId | environment | orgId
      environment: z.nativeEnum(Environment).optional(),
      action: z.enum(['engage', 'release']).default('engage'),
      reason: z.string().max(500).optional(),
    }).parse(req.body);

    const engage = body.action === 'engage';
    let affected = 0;

    if (body.scope === 'flag') {
      const r = await prisma.flagEnvironmentConfig.updateMany({
        where: { flagId: body.id, ...(body.environment ? { environment: body.environment } : {}) },
        data: engage ? { killSwitch: true, enabled: false, rolloutPercentage: 0 } : { killSwitch: false },
      });
      affected = r.count;
    } else if (body.scope === 'project') {
      const flags = await prisma.featureFlag.findMany({ where: { projectId: body.id, archivedAt: null }, select: { id: true } });
      const r = await prisma.flagEnvironmentConfig.updateMany({
        where: { flagId: { in: flags.map((f) => f.id) }, ...(body.environment ? { environment: body.environment } : {}) },
        data: engage ? { killSwitch: true, enabled: false, rolloutPercentage: 0 } : { killSwitch: false },
      });
      affected = r.count;
    } else if (body.scope === 'organization') {
      const projects = await prisma.project.findMany({ where: { orgId: body.id }, select: { id: true } });
      const flags = await prisma.featureFlag.findMany({ where: { projectId: { in: projects.map((p) => p.id) }, archivedAt: null }, select: { id: true } });
      const r = await prisma.flagEnvironmentConfig.updateMany({
        where: { flagId: { in: flags.map((f) => f.id) }, ...(body.environment ? { environment: body.environment } : {}) },
        data: engage ? { killSwitch: true, enabled: false, rolloutPercentage: 0 } : { killSwitch: false },
      });
      affected = r.count;
    } else if (body.scope === 'environment') {
      // environment scope = all flags in that environment across all projects (use projectId as carrier is N/A; treat id as ignored)
      const r = await prisma.flagEnvironmentConfig.updateMany({
        where: { environment: body.id as Environment },
        data: engage ? { killSwitch: true, enabled: false, rolloutPercentage: 0 } : { killSwitch: false },
      });
      affected = r.count;
    }

    await adminAudit(req, engage ? 'ADMIN_KILL_SWITCH_ENGAGED' : 'ADMIN_KILL_SWITCH_RELEASED', {
      detail: { scope: body.scope, id: body.id, environment: body.environment, reason: body.reason, affected },
    });
    await securityEvent(engage ? 'KILL_SWITCH_ENGAGED' : 'KILL_SWITCH_RELEASED', engage ? 'CRITICAL' : 'INFO', req, {
      targetType: body.scope, targetId: body.id, detail: { environment: body.environment, reason: body.reason, affected },
    });
    await notify(null, 'FLAG_CHANGED', { title: `Kill switch ${engage ? 'engaged' : 'released'}`, body: `${body.scope}:${body.id} — ${affected} configs` });
    res.json({ ok: true, affected });
  }),
);

// Unused flags: enabled nowhere & no exposures in 30d
adminRouter.get(
  '/flags/unused',
  requireAdmin('admin:flags:read'),
  asyncRoute(async (_req, res) => {
    const since = new Date(Date.now() - 30 * 86400_000);
    const flags = await prisma.featureFlag.findMany({
      where: { archivedAt: null },
      include: { environments: true, project: { select: { name: true } }, _count: { select: { exposures: true } } },
    });
    const unused = flags.filter((f) =>
      !f.environments.some((e) => e.enabled) &&
      f._count.exposures === 0,
    );
    res.json(unused.map((f) => ({ id: f.id, key: f.key, name: f.name, project: f.project.name, createdAt: f.createdAt })));
  }),
);

// ===================== Deployments =====================

adminRouter.get(
  '/deployments',
  requireAdmin('admin:deployments:read'),
  asyncRoute(async (req, res) => {
    const status = req.query.status as string | undefined;
    const environment = req.query.environment as string | undefined;
    const q = String(req.query.q ?? '').trim();
    const deployments = await prisma.deployment.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(environment ? { environment: environment as Environment } : {}),
        ...(q ? { flag: { key: { contains: q, mode: 'insensitive' } } } : {}),
      },
      include: {
        flag: { select: { key: true, name: true, project: { select: { id: true, name: true, orgId: true } } } },
        startedBy: { select: { email: true, name: true } },
        riskReport: { select: { score: true, level: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(deployments);
  }),
);

// Rollback history — must be registered before /deployments/:id
adminRouter.get(
  '/deployments/rollback-history',
  requireAdmin('admin:deployments:read'),
  asyncRoute(async (req, res) => {
    const deployments = await prisma.deployment.findMany({
      where: { status: 'ROLLED_BACK' },
      include: {
        flag: { select: { key: true, name: true, project: { select: { id: true, name: true, org: { select: { name: true } } } } } },
        startedBy: { select: { email: true, name: true } },
        riskReport: { select: { score: true, level: true } },
      },
      orderBy: { rolledBackAt: 'desc' },
      take: 100,
    });
    res.json(deployments);
  }),
);

adminRouter.get(
  '/deployments/:id',
  requireAdmin('admin:deployments:read'),
  asyncRoute(async (req, res) => {
    const d = await prisma.deployment.findUnique({
      where: { id: req.params.id },
      include: {
        flag: { select: { key: true, name: true, project: { select: { id: true, name: true, org: { select: { name: true } } } } } },
        startedBy: { select: { email: true, name: true } },
        stages: { orderBy: { stagePercentage: 'asc' } },
        metrics: { orderBy: { recordedAt: 'desc' }, take: 100 },
        approvals: { orderBy: { createdAt: 'desc' } },
        riskReport: true,
      },
    });
    if (!d) throw new HttpError(404, 'Deployment not found');
    res.json(d);
  }),
);

async function adminDeploymentAction(req: any, res: any, action: 'pause' | 'resume' | 'cancel' | 'rollback') {
  const d = await prisma.deployment.findUnique({ where: { id: req.params.id }, include: { flag: { select: { id: true, key: true, projectId: true } } } });
  if (!d) throw new HttpError(404, 'Deployment not found');
  const now = new Date();
  let data: any = {};
  if (action === 'pause') {
    if (d.status !== 'IN_PROGRESS') throw new HttpError(409, `Cannot pause ${d.status}`);
    data = { status: 'PAUSED', pausedAt: now };
  } else if (action === 'resume') {
    if (d.status !== 'PAUSED') throw new HttpError(409, `Cannot resume ${d.status}`);
    data = { status: 'IN_PROGRESS', pausedAt: null };
  } else if (action === 'cancel') {
    if (!['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL', 'SCHEDULED'].includes(d.status)) throw new HttpError(409, `Cannot cancel ${d.status}`);
    data = { status: 'CANCELLED', completedAt: now };
  } else {
    if (['ROLLED_BACK', 'CANCELLED'].includes(d.status)) throw new HttpError(409, `Cannot roll back ${d.status}`);
    data = { status: 'ROLLED_BACK', rolledBackAt: now, rollbackReason: `admin: ${req.body?.reason ?? 'platform rollback'}` };
    await prisma.flagEnvironmentConfig.upsert({
      where: { flagId_environment: { flagId: d.flagId, environment: d.environment } },
      create: { flagId: d.flagId, environment: d.environment, enabled: false, rolloutPercentage: 0, killSwitch: true },
      update: { enabled: false, rolloutPercentage: 0, killSwitch: true },
    });
  }
  const updated = await prisma.deployment.update({ where: { id: d.id }, data });
  await adminAudit(req, `ADMIN_DEPLOYMENT_${action.toUpperCase()}`, {
    targetType: 'deployment', targetId: d.id,
    detail: { flag: d.flag.key, environment: d.environment, from: d.status, reason: req.body?.reason },
  });
  await securityEvent('ADMIN_ACTION', action === 'rollback' ? 'WARNING' : 'INFO', req, { targetType: 'deployment', targetId: d.id, detail: { action } });
  res.json(updated);
}

adminRouter.post('/deployments/:id/pause', requireAdminFresh('admin:deployments:control'), asyncRoute(async (req, res) => adminDeploymentAction(req, res, 'pause')));
adminRouter.post('/deployments/:id/resume', requireAdminFresh('admin:deployments:control'), asyncRoute(async (req, res) => adminDeploymentAction(req, res, 'resume')));
adminRouter.post('/deployments/:id/cancel', requireAdminFresh('admin:deployments:control'), asyncRoute(async (req, res) => adminDeploymentAction(req, res, 'cancel')));
adminRouter.post('/deployments/:id/rollback', requireAdminFresh('admin:deployments:control'), asyncRoute(async (req, res) => adminDeploymentAction(req, res, 'rollback')));

// ===================== AI Intelligence =====================

adminRouter.get(
  '/ai/stats',
  requireAdmin('admin:ai:read'),
  asyncRoute(async (_req, res) => {
    const [total, byLevel, recent] = await Promise.all([
      prisma.riskReport.count(),
      prisma.riskReport.groupBy({ by: ['level'], _count: true }),
      prisma.riskReport.findMany({ orderBy: { createdAt: 'desc' }, take: 20, include: { deployment: { select: { id: true, environment: true, stagePercentage: true, status: true, flag: { select: { key: true } } } } } }),
    ]);
    const { env } = await import('../config/env');
    res.json({
      totalReports: total,
      byLevel: Object.fromEntries(byLevel.map((l) => [l.level, l._count])),
      provider: env.AI_PROVIDER,
      model: env.AI_MODEL,
      configured: env.AI_PROVIDER !== 'heuristic' && !!env.AI_API_KEY,
      recent,
    });
  }),
);

// AI provider config stored in PlatformSetting (never returns the key)
adminRouter.get(
  '/ai/config',
  requireAdmin('admin:ai:read'),
  asyncRoute(async (_req, res) => {
    const settings = await prisma.platformSetting.findMany({ where: { category: 'ai' } });
    const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
    res.json({
      provider: map.provider ?? 'heuristic',
      model: map.model ?? 'gpt-4o-mini',
      maxRequestsPerMin: map.maxRequestsPerMin ?? 60,
      hasApiKey: !!map.apiKeyConfigured,
      note: 'API keys are write-only — set via PATCH /admin/settings and never returned.',
    });
  }),
);

// ===================== Security Center =====================

adminRouter.get(
  '/security/events',
  requireAdmin('admin:security:read'),
  asyncRoute(async (req, res) => {
    const severity = req.query.severity as string | undefined;
    const type = req.query.type as string | undefined;
    const events = await prisma.securityEvent.findMany({
      where: { ...(severity ? { severity } : {}), ...(type ? { type } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(events);
  }),
);

adminRouter.post(
  '/security/events/:id/resolve',
  requireAdminFresh('admin:security:manage'),
  asyncRoute(async (req, res) => {
    const e = await prisma.securityEvent.update({ where: { id: req.params.id }, data: { resolvedAt: new Date() } });
    await adminAudit(req, 'ADMIN_SECURITY_EVENT_RESOLVED', { targetType: 'security_event', targetId: e.id });
    res.json(e);
  }),
);

// Active sessions = non-revoked refresh tokens
adminRouter.get(
  '/sessions',
  requireAdmin('admin:sessions:manage'),
  asyncRoute(async (req, res) => {
    const sessions = await prisma.refreshToken.findMany({
      where: { revokedAt: null, expiresAt: { gt: new Date() } },
      include: { user: { select: { id: true, email: true, name: true, role: true, org: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(sessions.map((s) => ({
      id: s.id, userId: s.userId, email: s.user.email, name: s.user.name, role: s.user.role,
      org: s.user.org.name, createdAt: s.createdAt, expiresAt: s.expiresAt,
    })));
  }),
);

adminRouter.post(
  '/sessions/:id/revoke',
  requireAdminFresh('admin:sessions:manage'),
  asyncRoute(async (req, res) => {
    await prisma.refreshToken.update({ where: { id: req.params.id }, data: { revokedAt: new Date() } });
    await adminAudit(req, 'ADMIN_SESSION_REVOKED', { targetType: 'session', targetId: req.params.id });
    res.status(204).end();
  }),
);

adminRouter.get(
  '/login-history',
  requireAdmin('admin:security:read'),
  asyncRoute(async (req, res) => {
    const events = await prisma.loginEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { user: { select: { id: true, role: true } } },
    });
    res.json(events);
  }),
);

// ===================== Audit Logs (platform-wide) =====================

adminRouter.get(
  '/audit-logs',
  requireAdmin('admin:audit:read'),
  asyncRoute(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const action = req.query.action as string | undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Number(req.query.pageSize ?? 25));
    const where: Prisma.AuditLogWhereInput = {
      ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
      ...(q ? { OR: [{ action: { contains: q, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: { user: { select: { email: true, name: true, role: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.auditLog.count({ where }),
    ]);
    res.json({ logs: rows, total, page, pages: Math.ceil(total / pageSize) });
  }),
);

// ===================== API Keys (platform view) =====================

adminRouter.get(
  '/api-keys',
  requireAdmin('admin:security:read'),
  asyncRoute(async (_req, res) => {
    const keys = await prisma.apiKey.findMany({
      select: { id: true, name: true, prefix: true, scopes: true, lastUsedAt: true, revokedAt: true, createdAt: true, project: { select: { id: true, name: true, org: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(keys);
  }),
);

adminRouter.post(
  '/api-keys/:id/revoke',
  requireAdminFresh('admin:security:manage'),
  asyncRoute(async (req, res) => {
    const key = await prisma.apiKey.update({ where: { id: req.params.id }, data: { revokedAt: new Date() } });
    await adminAudit(req, 'ADMIN_API_KEY_REVOKED', { targetType: 'apikey', targetId: key.id });
    await securityEvent('API_KEY_MISUSE', 'WARNING', req, { targetType: 'apikey', targetId: key.id, detail: { action: 'revoked by admin' } });
    res.json(key);
  }),
);

// ===================== Platform Settings =====================

const DEFAULT_SETTINGS: Record<string, { category: string; value: any; description: string }> = {
  'general.platformName': { category: 'general', value: 'FeaturePulse', description: 'Platform display name' },
  'general.maintenanceMode': { category: 'general', value: false, description: 'Enable maintenance mode' },
  'general.allowRegistration': { category: 'general', value: true, description: 'Allow new signups' },
  'security.passwordMinLength': { category: 'security', value: 8, description: 'Minimum password length' },
  'security.requireEmailVerification': { category: 'security', value: false, description: 'Require email verification' },
  'security.sessionTtlHours': { category: 'security', value: 12, description: 'Access token TTL hours' },
  'security.loginRateLimitPerMin': { category: 'security', value: 10, description: 'Login attempts per minute per IP' },
  'flags.defaultEnvironments': { category: 'flags', value: ['DEVELOPMENT', 'TESTING', 'STAGING', 'PRODUCTION'], description: 'Default environments for new flags' },
  'flags.maxRolloutStep': { category: 'flags', value: 100, description: 'Max rollout percentage' },
  'deployments.canaryDefaultObservationMin': { category: 'deployments', value: 15, description: 'Default observation window' },
  'deployments.autoRollbackEnabled': { category: 'deployments', value: true, description: 'Enable auto-rollback worker' },
  'deployments.errorRateThreshold': { category: 'deployments', value: 5, description: 'Default error-rate % threshold' },
  'ai.provider': { category: 'ai', value: 'heuristic', description: 'AI provider: heuristic|openai|anthropic|custom' },
  'ai.model': { category: 'ai', value: 'gpt-4o-mini', description: 'Model name' },
  'ai.maxRequestsPerMin': { category: 'ai', value: 60, description: 'AI request rate limit' },
  'notifications.slackWebhook': { category: 'notifications', value: '', description: 'Slack incoming webhook URL' },
  'notifications.alertEmail': { category: 'notifications', value: '', description: 'Alert email address' },
};

adminRouter.get(
  '/settings',
  requireAdmin('admin:settings:read'),
  asyncRoute(async (_req, res) => {
    const stored = await prisma.platformSetting.findMany();
    const map = new Map(stored.map((s) => [s.key, s]));
    const settings = Object.entries(DEFAULT_SETTINGS).map(([key, def]) => ({
      key,
      category: def.category,
      description: def.description,
      value: map.get(key)?.value ?? def.value,
      updatedAt: map.get(key)?.updatedAt ?? null,
      isDefault: !map.has(key),
    }));
    res.json(settings);
  }),
);

adminRouter.patch(
  '/settings',
  requireAdminFresh('admin:settings:write'),
  asyncRoute(async (req, res) => {
    const body = z.object({
      key: z.string().min(1),
      value: z.any(),
      category: z.string().optional(),
    }).parse(req.body);
    const def = DEFAULT_SETTINGS[body.key];
    if (!def && !body.category) throw new HttpError(400, 'Unknown setting key — provide category for custom keys');
    const setting = await prisma.platformSetting.upsert({
      where: { key: body.key },
      create: { key: body.key, category: body.category ?? def?.category ?? 'general', value: body.value as Prisma.InputJsonValue, updatedById: req.user!.sub },
      update: { value: body.value as Prisma.InputJsonValue, updatedById: req.user!.sub },
    });
    await adminAudit(req, 'ADMIN_SETTING_CHANGED', { detail: { key: body.key } });
    await securityEvent('ADMIN_ACTION', 'INFO', req, { targetType: 'setting', targetId: body.key, detail: { action: 'updated' } });
    res.json(setting);
  }),
);

// ===================== Platform-wide K8s / CI-CD / Monitoring =====================

adminRouter.get(
  '/kubernetes',
  requireAdmin('admin:k8s:read'),
  asyncRoute(async (_req, res) => {
    const clusters = await prisma.kubernetesCluster.findMany({
      select: {
        id: true, name: true, server: true, namespace: true, status: true,
        lastSeenAt: true, lastError: true, createdAt: true,
        org: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(clusters);
  }),
);

adminRouter.get(
  '/pipeline-runs',
  requireAdmin('admin:cicd:read'),
  asyncRoute(async (req, res) => {
    const status = req.query.status as string | undefined;
    const runs = await prisma.pipelineRun.findMany({
      where: status ? { status: status as any } : {},
      include: { project: { select: { id: true, name: true, org: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(runs);
  }),
);

adminRouter.get(
  '/integrations',
  requireAdmin('admin:cicd:read'),
  asyncRoute(async (_req, res) => {
    const rows = await prisma.integrationConfig.findMany({
      select: { id: true, type: true, name: true, enabled: true, createdAt: true, org: { select: { name: true } }, project: { select: { name: true } } },
    });
    res.json(rows);
  }),
);

adminRouter.post(
  '/integrations/:id/disable',
  requireAdminFresh('admin:cicd:manage'),
  asyncRoute(async (req, res) => {
    const row = await prisma.integrationConfig.update({ where: { id: req.params.id }, data: { enabled: false } });
    await adminAudit(req, 'ADMIN_INTEGRATION_DISABLED', { targetType: 'integration', targetId: row.id });
    res.json(row);
  }),
);

// ===================== Analytics / Experiments / Roles / Notifications =====================

adminRouter.get(
  '/analytics',
  requireAdmin('admin:monitoring:read'),
  asyncRoute(async (req, res) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days ?? 30)));
    const since = new Date(Date.now() - days * 86400_000);
    const [exposures, deployments, users, auditEvents] = await Promise.all([
      prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS count
        FROM "FlagExposure" WHERE "createdAt" > ${since} GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS count
        FROM "Deployment" WHERE "createdAt" > ${since} GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS count
        FROM "User" WHERE "createdAt" > ${since} GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS count
        FROM "AuditLog" WHERE "createdAt" > ${since} GROUP BY 1 ORDER BY 1`,
    ]);
    const toMap = (rows: { day: string; count: bigint }[]) => new Map(rows.map((r) => [r.day, Number(r.count)]));
    const eMap = toMap(exposures); const dMap = toMap(deployments); const uMap = toMap(users); const aMap = toMap(auditEvents);
    const series = Array.from({ length: days }, (_, i) => {
      const d = new Date(Date.now() - (days - 1 - i) * 86400_000).toISOString().slice(0, 10);
      return { day: d, evaluations: eMap.get(d) ?? 0, deployments: dMap.get(d) ?? 0, users: uMap.get(d) ?? 0, auditEvents: aMap.get(d) ?? 0 };
    });
    // Deployment outcome distribution
    const outcome = await prisma.deployment.groupBy({ by: ['status'], _count: true });
    const flagDist = await prisma.featureFlag.groupBy({ by: ['type'], _count: true });
    const riskDist = await prisma.riskReport.groupBy({ by: ['level'], _count: true });
    res.json({
      days,
      series,
      deploymentOutcomes: Object.fromEntries(outcome.map((o) => [o.status, o._count])),
      flagTypes: Object.fromEntries(flagDist.map((f) => [f.type, f._count])),
      riskLevels: Object.fromEntries(riskDist.map((r) => [r.level, r._count])),
    });
  }),
);

adminRouter.get(
  '/experiments',
  requireAdmin('admin:overview'),
  asyncRoute(async (_req, res) => {
    const experiments = await prisma.experiment.findMany({
      include: {
        project: { select: { id: true, name: true, org: { select: { name: true } } } },
        variants: true,
        exposures: { select: { variantKey: true, converted: true } },
        createdBy: { select: { email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(experiments.map((e) => ({
      ...e,
      stats: e.variants.map((v) => {
        const exps = e.exposures.filter((x) => x.variantKey === v.key);
        return { variant: v.key, exposures: exps.length, conversions: exps.filter((x) => x.converted).length };
      }),
    })));
  }),
);

adminRouter.get(
  '/roles',
  requireAdmin('admin:users:read'),
  asyncRoute(async (_req, res) => {
    const { adminRolePermissions, ADMIN_PERMISSION_CATALOG } = await import('../lib/adminPermissions');
    const roles = (['PLATFORM_ADMIN', 'SECURITY_ADMIN', 'DEVOPS_ADMIN', 'SUPPORT_ADMIN', 'READONLY_ADMIN'] as const).map((r) => ({
      role: r,
      permissions: adminRolePermissions(r),
    }));
    res.json({ roles, permissionCatalog: ADMIN_PERMISSION_CATALOG });
  }),
);

adminRouter.get(
  '/notifications',
  requireAdmin('admin:notifications:read'),
  asyncRoute(async (req, res) => {
    const unread = req.query.unread === 'true';
    const notifications = await prisma.notification.findMany({
      where: {
        OR: [{ userId: req.user!.sub }, { orgId: null, userId: null }],
        ...(unread ? { readAt: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const unreadCount = await prisma.notification.count({ where: { userId: req.user!.sub, readAt: null } });
    res.json({ notifications, unreadCount });
  }),
);

adminRouter.post(
  '/notifications/:id/read',
  requireAdmin('admin:notifications:read'),
  asyncRoute(async (req, res) => {
    await prisma.notification.updateMany({ where: { id: req.params.id, userId: req.user!.sub }, data: { readAt: new Date() } });
    res.status(204).end();
  }),
);

adminRouter.post(
  '/notifications/read-all',
  requireAdmin('admin:notifications:read'),
  asyncRoute(async (req, res) => {
    const r = await prisma.notification.updateMany({ where: { userId: req.user!.sub, readAt: null }, data: { readAt: new Date() } });
    res.json({ updated: r.count });
  }),
);

// ===================== Admin self-service =====================
adminRouter.get(
  '/admins',
  requireAdmin('admin:users:read'),
  asyncRoute(async (_req, res) => {
    const admins = await prisma.user.findMany({
      where: { OR: [{ role: 'SUPER_ADMIN' }, { adminRole: { not: null } }] },
      select: { id: true, email: true, name: true, role: true, adminRole: true, status: true, lastLoginAt: true },
    });
    res.json(admins);
  }),
);
