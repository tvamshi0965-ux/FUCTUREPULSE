import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import type { Prisma } from '@prisma/client';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';

export const experimentsRouter = Router({ mergeParams: true });
experimentsRouter.use(requireAuth);

const variantSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,49}$/i),
  name: z.string().min(1).max(100),
  weight: z.number().int().min(1).max(100).default(50),
  payload: z.any().optional(),
});

const createSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  hypothesis: z.string().max(1000).optional(),
  flagId: z.string().uuid().optional(),
  goalMetric: z.string().max(50).default('conversion'),
  startAt: z.string().datetime().optional(),
  endAt: z.string().datetime().optional(),
  variants: z.array(variantSchema).min(2).max(6),
});

async function getExperiment(projectId: string, id: string) {
  const exp = await prisma.experiment.findFirst({
    where: { id, projectId },
    include: { variants: true, _count: { select: { exposures: true } } },
  });
  if (!exp) throw new HttpError(404, 'Experiment not found');
  return exp;
}

// Normal-approximation two-proportion z-test → two-sided p-value estimate.
function twoProportionPValue(x1: number, n1: number, x2: number, n2: number): number {
  if (n1 === 0 || n2 === 0) return 1;
  const p1 = x1 / n1, p2 = x2 / n2;
  const pPool = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pPool * (1 - pPool) * (1 / n1 + 1 / n2));
  if (se === 0) return 1;
  const z = Math.abs(p1 - p2) / se;
  // Abramowitz-Stegun erf approximation
  const t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return Math.max(0, Math.min(1, 2 * (1 - (1 + erf) / 2)));
}

function computeResults(exp: { variants: { key: string; name: string; weight: number }[] }, exposures: { variantKey: string; converted: boolean; value: number | null }[]) {
  const byVariant = new Map<string, { n: number; conversions: number; valueSum: number; values: number }>();
  for (const v of exp.variants) byVariant.set(v.key, { n: 0, conversions: 0, valueSum: 0, values: 0 });
  for (const e of exposures) {
    const b = byVariant.get(e.variantKey);
    if (!b) continue;
    b.n++;
    if (e.converted) b.conversions++;
    if (e.value !== null) { b.valueSum += e.value; b.values++; }
  }
  const rows = [...byVariant.entries()].map(([key, b]) => ({
    variant: key,
    exposures: b.n,
    conversions: b.conversions,
    conversionRate: b.n ? b.conversions / b.n : 0,
    avgValue: b.values ? b.valueSum / b.values : null,
  }));

  // Compare each variant to the first (control) with a significance estimate.
  const control = rows[0];
  const comparisons = rows.slice(1).map((r) => {
    const pValue = twoProportionPValue(control.conversions, control.exposures, r.conversions, r.exposures);
    const lift = control.conversionRate > 0 ? (r.conversionRate - control.conversionRate) / control.conversionRate : null;
    const significant = pValue < 0.05 && control.exposures >= 100 && r.exposures >= 100;
    return { variant: r.variant, vs: control.variant, lift, pValue, significant };
  });

  const totalN = rows.reduce((s, r) => s + r.exposures, 0);
  const enoughData = totalN >= 200 && rows.every((r) => r.exposures >= 50);

  return {
    variants: rows,
    comparisons,
    totalExposures: totalN,
    enoughData,
    note: enoughData
      ? 'Sample size is reasonable; significance is a heuristic estimate, not a guarantee.'
      : 'Insufficient data — do not declare a winner yet.',
  };
}

experimentsRouter.get(
  '/',
  requirePerm('experiments:read'),
  asyncRoute(async (req, res) => {
    const experiments = await prisma.experiment.findMany({
      where: { projectId: req.params.projectId },
      include: { variants: true, _count: { select: { exposures: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json(experiments);
  }),
);

experimentsRouter.post(
  '/',
  requirePerm('experiments:write'),
  asyncRoute(async (req, res) => {
    const body = createSchema.parse(req.body);
    const weightSum = body.variants.reduce((s, v) => s + v.weight, 0);
    if (weightSum <= 0) throw new HttpError(400, 'Variant weights must sum > 0');
    if (body.flagId) {
      const flag = await prisma.featureFlag.findFirst({ where: { id: body.flagId, projectId: req.params.projectId } });
      if (!flag) throw new HttpError(404, 'Linked flag not found');
    }
    const exp = await prisma.experiment.create({
      data: {
        projectId: req.params.projectId,
        name: body.name,
        description: body.description,
        hypothesis: body.hypothesis,
        flagId: body.flagId,
        goalMetric: body.goalMetric,
        startAt: body.startAt ? new Date(body.startAt) : null,
        endAt: body.endAt ? new Date(body.endAt) : null,
        createdById: req.user!.sub,
        variants: { create: body.variants },
      },
      include: { variants: true },
    });
    await audit(req, 'EXPERIMENT_CREATED', { projectId: req.params.projectId, metadata: { name: body.name } });
    res.status(201).json(exp);
  }),
);

experimentsRouter.get(
  '/:experimentId',
  requirePerm('experiments:read'),
  asyncRoute(async (req, res) => {
    res.json(await getExperiment(req.params.projectId, req.params.experimentId));
  }),
);

experimentsRouter.patch(
  '/:experimentId',
  requirePerm('experiments:write'),
  asyncRoute(async (req, res) => {
    const exp = await getExperiment(req.params.projectId, req.params.experimentId);
    if (exp.status === 'RUNNING') throw new HttpError(409, 'Pause the experiment before editing');
    const body = z
      .object({
        name: z.string().min(1).max(200).optional(),
        description: z.string().max(1000).nullable().optional(),
        hypothesis: z.string().max(1000).nullable().optional(),
        status: z.enum(['DRAFT', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED']).optional(),
        startAt: z.string().datetime().nullable().optional(),
        endAt: z.string().datetime().nullable().optional(),
      })
      .parse(req.body);
    const updated = await prisma.experiment.update({
      where: { id: exp.id },
      data: {
        ...body,
        startAt: body.startAt !== undefined ? (body.startAt ? new Date(body.startAt) : null) : undefined,
        endAt: body.endAt !== undefined ? (body.endAt ? new Date(body.endAt) : null) : undefined,
      },
      include: { variants: true },
    });
    await audit(req, 'EXPERIMENT_UPDATED', { projectId: req.params.projectId, metadata: { id: exp.id, status: body.status } });
    res.json(updated);
  }),
);

experimentsRouter.delete(
  '/:experimentId',
  requirePerm('experiments:write'),
  asyncRoute(async (req, res) => {
    const exp = await getExperiment(req.params.projectId, req.params.experimentId);
    await prisma.experiment.delete({ where: { id: exp.id } });
    await audit(req, 'EXPERIMENT_DELETED', { projectId: req.params.projectId, metadata: { name: exp.name } });
    res.status(204).end();
  }),
);

// GET /:experimentId/results — aggregated stats + significance
experimentsRouter.get(
  '/:experimentId/results',
  requirePerm('experiments:read'),
  asyncRoute(async (req, res) => {
    const exp = await prisma.experiment.findFirst({
      where: { id: req.params.experimentId, projectId: req.params.projectId },
      include: { variants: true },
    });
    if (!exp) throw new HttpError(404, 'Experiment not found');
    const exposures = await prisma.experimentExposure.findMany({
      where: { experimentId: exp.id },
      select: { variantKey: true, converted: true, value: true },
    });
    res.json(computeResults(exp, exposures));
  }),
);

// GET /:experimentId/exposures — raw recent exposures (paginated)
experimentsRouter.get(
  '/:experimentId/exposures',
  requirePerm('experiments:read'),
  asyncRoute(async (req, res) => {
    const exp = await getExperiment(req.params.projectId, req.params.experimentId);
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Number(req.query.pageSize ?? 25));
    const [rows, total] = await Promise.all([
      prisma.experimentExposure.findMany({
        where: { experimentId: exp.id },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.experimentExposure.count({ where: { experimentId: exp.id } }),
    ]);
    res.json({ exposures: rows, total, page, pages: Math.ceil(total / pageSize) });
  }),
);

// POST /:experimentId/exposures — record an exposure/conversion (SDK or backend)
// Auth: dashboard users OR api-key style via project key — here require auth for simplicity.
experimentsRouter.post(
  '/:experimentId/exposures',
  asyncRoute(async (req, res) => {
    // Allow either dashboard auth or X-Api-Key is handled at app level; this route
    // requires a logged-in user OR is called server-side. Keep requireAuth off:
    // validate a project-scoped token instead.
    const exp = await prisma.experiment.findFirst({
      where: { id: req.params.experimentId, projectId: req.params.projectId },
      include: { variants: true },
    });
    if (!exp) throw new HttpError(404, 'Experiment not found');
    if (exp.status !== 'RUNNING') throw new HttpError(409, 'Experiment is not running');

    const body = z
      .object({
        variantKey: z.string().min(1),
        userId: z.string().max(200).optional(),
        converted: z.boolean().default(false),
        value: z.number().optional(),
        attributes: z.record(z.unknown()).optional(),
      })
      .parse(req.body);

    if (!exp.variants.some((v) => v.key === body.variantKey)) {
      throw new HttpError(400, 'Unknown variant');
    }

    // Deterministic assignment check: if userId provided and variant mismatches
    // the weighted bucket, still record (callers should use /assign first).
    const exposure = await prisma.experimentExposure.create({
      data: {
        experimentId: exp.id,
        variantKey: body.variantKey,
        userId: body.userId ?? null,
        converted: body.converted,
        value: body.value ?? null,
        attributes: body.attributes as Prisma.InputJsonValue | undefined,
      },
    });
    res.status(201).json(exposure);
  }),
);

// GET /:experimentId/assign?userId= — deterministic variant assignment for SDKs
experimentsRouter.get(
  '/:experimentId/assign',
  asyncRoute(async (req, res) => {
    const exp = await prisma.experiment.findFirst({
      where: { id: req.params.experimentId, projectId: req.params.projectId },
      include: { variants: true },
    });
    if (!exp) throw new HttpError(404, 'Experiment not found');
    const userId = z.string().min(1).max(200).parse(req.query.userId);

    // Sticky hash assignment by weight — same user always gets same variant.
    const { createHash } = await import('crypto');
    const digest = createHash('sha256').update(`${exp.id}:${userId}`).digest();
    const bucket = digest.readUInt32BE(0) % 100;
    const total = exp.variants.reduce((s, v) => s + v.weight, 0);
    const scaled = (bucket / 100) * total;
    let acc = 0;
    let chosen = exp.variants[exp.variants.length - 1];
    for (const v of exp.variants) {
      acc += v.weight;
      if (scaled < acc) { chosen = v; break; }
    }
    res.json({ experimentId: exp.id, variant: chosen.key, variantName: chosen.name, payload: chosen.payload });
  }),
);
