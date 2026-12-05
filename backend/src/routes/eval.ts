import { Router } from 'express';
import { z } from 'zod';
import { Environment, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { requireApiKey, asyncRoute, HttpError } from '../middleware/auth';
import { evaluateFlag, type EvalContext, type FlagSnapshot } from '../services/evaluate';
import { getFlagSnapshot } from '../services/flagCache';

export const evalRouter = Router();
evalRouter.use(requireApiKey);

const evalQuerySchema = z.object({
  environment: z.nativeEnum(Environment).default('PRODUCTION'),
  userId: z.string().max(200).optional(),
  attributes: z.string().max(8000).optional(), // JSON-encoded attribute map
});

function buildContext(query: z.infer<typeof evalQuerySchema>, body: any): EvalContext {
  let attrs: Record<string, unknown> = {};
  if (query.attributes) {
    try {
      attrs = JSON.parse(query.attributes);
    } catch {
      attrs = {};
    }
  }
  return {
    userId: query.userId ?? body?.userId,
    attributes: { ...attrs, ...(body?.attributes ?? {}) },
  };
}

function snapshotFromFlag(f: {
  key: string; name: string; description: string | null;
  type: any; defaultValue: any; expiryDate: Date | null;
  environments: any[]; targetingRules: any[]; variants: any[];
}): FlagSnapshot {
  return {
    key: f.key,
    name: f.name,
    description: f.description,
    type: f.type,
    defaultValue: f.defaultValue,
    expiryDate: f.expiryDate,
    environments: f.environments,
    targetingRules: f.targetingRules,
    variants: f.variants.map((v: any) => ({ key: v.key, name: v.name, weight: v.weight, payload: v.payload })),
  };
}

const flagSelect = {
  id: true, key: true, name: true, description: true, type: true, defaultValue: true, expiryDate: true,
  environments: true, targetingRules: true, variants: true,
} as const;

function recordExposure(flagId: string, environment: Environment, ctx: EvalContext, result: { enabled: boolean; variantKey?: string }, evalMs: number) {
  prisma.flagExposure
    .create({
      data: {
        flagId,
        environment,
        userId: ctx.userId ?? null,
        variantKey: result.variantKey ?? null,
        served: result.enabled,
        evalMs,
      },
    })
    .catch(() => {});
}

// GET /api/v1/eval/flags/:key?environment=&userId=&attributes=<json>
evalRouter.get(
  '/flags/:key',
  asyncRoute(async (req, res) => {
    const projectId = req.apiKeyProjectId!;
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new HttpError(404, 'Project not found');

    const query = evalQuerySchema.parse(req.query);
    const started = performance.now();
    const snapshot = await getFlagSnapshot(project.id, req.params.key, query.environment);
    const evalMs = Math.round(performance.now() - started);
    if (!snapshot) throw new HttpError(404, 'Flag not found');

    const ctx = buildContext(query, req.body ?? {});
    const result = evaluateFlag(snapshot, query.environment, ctx);

    const flagRow = await prisma.featureFlag.findUnique({
      where: { projectId_key: { projectId: project.id, key: req.params.key } },
      select: { id: true },
    });
    if (flagRow) recordExposure(flagRow.id, query.environment, ctx, result, evalMs);

    res.json({
      key: snapshot.key,
      environment: query.environment,
      enabled: result.enabled,
      reason: result.reason,
      rolloutPercentage: result.rolloutPercentage,
      variant: result.variantKey ?? null,
      value: result.value,
      evalMs,
    });
  }),
);

// POST /api/v1/eval/batch  { environment, userId?, attributes?, flags?: string[] }
evalRouter.post(
  '/batch',
  asyncRoute(async (req, res) => {
    const projectId = req.apiKeyProjectId!;
    const body = z
      .object({
        environment: z.nativeEnum(Environment).default('PRODUCTION'),
        userId: z.string().max(200).optional(),
        attributes: z.record(z.unknown()).optional(),
        flags: z.array(z.string()).optional(),
      })
      .parse(req.body ?? {});

    const started = performance.now();
    const flags = await prisma.featureFlag.findMany({
      where: { projectId, archivedAt: null, ...(body.flags?.length ? { key: { in: body.flags } } : {}) },
      select: flagSelect,
    });

    const ctx: EvalContext = { userId: body.userId, attributes: body.attributes ?? {} };
    const results: Record<string, { enabled: boolean; reason: string; value: unknown; variant: string | null; rolloutPercentage: number }> = {};
    const exposureRows: Prisma.FlagExposureCreateManyInput[] = [];
    const evalMs = Math.round(performance.now() - started);

    for (const flag of flags) {
      const r = evaluateFlag(snapshotFromFlag(flag), body.environment, ctx);
      results[flag.key] = {
        enabled: r.enabled,
        reason: r.reason,
        value: r.value,
        variant: r.variantKey ?? null,
        rolloutPercentage: r.rolloutPercentage,
      };
      exposureRows.push({
        flagId: flag.id,
        environment: body.environment,
        userId: ctx.userId ?? null,
        variantKey: r.variantKey ?? null,
        served: r.enabled,
        evalMs,
      });
    }
    if (exposureRows.length) {
      prisma.flagExposure.createMany({ data: exposureRows }).catch(() => {});
    }

    res.json({ environment: body.environment, evalMs, flags: results });
  }),
);

// GET /api/v1/eval/all?environment= — full flag payload for server-side SDKs
evalRouter.get(
  '/all',
  asyncRoute(async (req, res) => {
    const projectId = req.apiKeyProjectId!;
    const { environment } = evalQuerySchema.parse(req.query);
    const flags = await prisma.featureFlag.findMany({
      where: { projectId, archivedAt: null },
      select: flagSelect,
    });
    res.json({
      environment,
      flags: flags.map((f) => ({
        key: f.key,
        name: f.name,
        description: f.description,
        type: f.type,
        defaultValue: f.defaultValue,
        environments: f.environments,
        targetingRules: f.targetingRules,
        variants: f.variants,
      })),
    });
  }),
);
