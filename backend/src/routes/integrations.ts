import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import type { Prisma } from '@prisma/client';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { encryptSecret, decryptSecret } from '../lib/crypto';

export const integrationsRouter = Router();
integrationsRouter.use(requireAuth);

const TYPES = ['slack', 'webhook', 'github', 'jenkins', 'prometheus'] as const;

// Secret fields per type that must be encrypted and never returned.
const SECRET_FIELDS: Record<string, string[]> = {
  slack: ['webhookUrl', 'botToken'],
  webhook: ['secret'],
  github: ['webhookSecret', 'token'],
  jenkins: ['token', 'username'],
  prometheus: [],
};

function sanitize(config: any, type: string) {
  const clone = { ...(config ?? {}) };
  for (const f of SECRET_FIELDS[type] ?? []) {
    if (clone[f] !== undefined) clone[f] = clone[f] ? '••••••••' : undefined;
  }
  return clone;
}

integrationsRouter.get(
  '/',
  requirePerm('integrations:read'),
  asyncRoute(async (req, res) => {
    const projectId = req.query.projectId as string | undefined;
    const rows = await prisma.integrationConfig.findMany({
      where: {
        OR: [{ orgId: req.user!.orgId }, { project: { orgId: req.user!.orgId } }],
        ...(projectId ? { projectId } : {}),
      },
      include: { },
    });
    res.json(rows.map((r) => ({ ...r, config: sanitize(r.config, r.type), secretEnc: undefined })));
  }),
);

integrationsRouter.post(
  '/',
  requirePerm('integrations:manage'),
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        type: z.enum(TYPES),
        name: z.string().min(1).max(100),
        projectId: z.string().uuid().optional(),
        config: z.record(z.unknown()).default({}),
        secret: z.string().max(2000).optional(), // raw secret JSON to encrypt
      })
      .parse(req.body);

    if (body.projectId) {
      const p = await prisma.project.findFirst({ where: { id: body.projectId, orgId: req.user!.orgId } });
      if (!p) throw new HttpError(404, 'Project not found');
    }

    // Merge declared secret fields into encrypted blob; keep non-secret config plaintext.
    const secretPayload: Record<string, unknown> = {};
    const cleanConfig = { ...(body.config as Record<string, unknown>) };
    for (const f of SECRET_FIELDS[body.type] ?? []) {
      if (cleanConfig[f] !== undefined) {
        secretPayload[f] = cleanConfig[f];
        delete cleanConfig[f];
      }
    }
    if (body.secret) {
      try {
        Object.assign(secretPayload, JSON.parse(body.secret));
      } catch {
        secretPayload.token = body.secret;
      }
    }

    const row = await prisma.integrationConfig.create({
      data: {
        orgId: req.user!.orgId,
        projectId: body.projectId ?? null,
        type: body.type,
        name: body.name,
        config: cleanConfig as Prisma.InputJsonValue,
        secretEnc: Object.keys(secretPayload).length ? encryptSecret(JSON.stringify(secretPayload)) : null,
      },
    });
    await audit(req, 'INTEGRATION_CREATED', { projectId: body.projectId, metadata: { type: body.type, name: body.name } });
    res.status(201).json({ ...row, config: sanitize(row.config, row.type), secretEnc: undefined });
  }),
);

integrationsRouter.patch(
  '/:id',
  requirePerm('integrations:manage'),
  asyncRoute(async (req, res) => {
    const row = await prisma.integrationConfig.findFirst({
      where: { id: req.params.id, OR: [{ orgId: req.user!.orgId }, { project: { orgId: req.user!.orgId } }] },
    });
    if (!row) throw new HttpError(404, 'Integration not found');
    const body = z
      .object({ name: z.string().min(1).max(100).optional(), enabled: z.boolean().optional(), config: z.record(z.unknown()).optional(), secret: z.string().optional() })
      .parse(req.body);

    const data: any = {};
    if (body.name) data.name = body.name;
    if (body.enabled !== undefined) data.enabled = body.enabled;
    if (body.config) {
      const merged = { ...(row.config as object), ...body.config };
      const secretPayload: Record<string, unknown> = {};
      const clean = { ...merged };
      for (const f of SECRET_FIELDS[row.type] ?? []) {
        if (clean[f] !== undefined && clean[f] !== '••••••••') {
          secretPayload[f] = clean[f];
          delete clean[f];
        } else if (clean[f] === '••••••••') {
          delete clean[f]; // masked value means "keep existing"
        }
      }
      data.config = clean;
      if (Object.keys(secretPayload).length) {
        data.secretEnc = encryptSecret(JSON.stringify({ ...(row.secretEnc ? safeParse(row.secretEnc) : {}), ...secretPayload }));
      }
    }
    if (body.secret) {
      let parsed: any = {};
      try { parsed = JSON.parse(body.secret); } catch { parsed = { token: body.secret }; }
      data.secretEnc = encryptSecret(JSON.stringify({ ...(row.secretEnc ? safeParse(row.secretEnc) : {}), ...parsed }));
    }

    const updated = await prisma.integrationConfig.update({ where: { id: row.id }, data });
    await audit(req, 'INTEGRATION_UPDATED', { projectId: row.projectId, metadata: { id: row.id } });
    res.json({ ...updated, config: sanitize(updated.config, updated.type), secretEnc: undefined });
  }),
);

integrationsRouter.delete(
  '/:id',
  requirePerm('integrations:manage'),
  asyncRoute(async (req, res) => {
    const row = await prisma.integrationConfig.findFirst({
      where: { id: req.params.id, OR: [{ orgId: req.user!.orgId }, { project: { orgId: req.user!.orgId } }] },
    });
    if (!row) throw new HttpError(404, 'Integration not found');
    await prisma.integrationConfig.delete({ where: { id: row.id } });
    await audit(req, 'INTEGRATION_DELETED', { projectId: row.projectId, metadata: { type: row.type, name: row.name } });
    res.status(204).end();
  }),
);

// Test a webhook/slack integration — POSTs a test payload.
integrationsRouter.post(
  '/:id/test',
  requirePerm('integrations:manage'),
  asyncRoute(async (req, res) => {
    const row = await prisma.integrationConfig.findFirst({
      where: { id: req.params.id, OR: [{ orgId: req.user!.orgId }, { project: { orgId: req.user!.orgId } }] },
    });
    if (!row) throw new HttpError(404, 'Integration not found');
    const cfg = row.config as any;
    const url = cfg?.url ?? cfg?.webhookUrl;
    if (!url) throw new HttpError(400, 'Integration has no URL configured');
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ test: true, integration: row.name, type: row.type, at: new Date().toISOString() }),
        signal: AbortSignal.timeout(8000),
      });
      res.json({ ok: r.ok, status: r.status });
    } catch (err: any) {
      throw new HttpError(502, `Webhook test failed: ${err.message}`);
    }
  }),
);

function safeParse(enc: string): Record<string, unknown> {
  try {
    return JSON.parse(decryptSecret(enc));
  } catch {
    return {};
  }
}
