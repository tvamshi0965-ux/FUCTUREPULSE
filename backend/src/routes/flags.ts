import { Router } from 'express';
import { z } from 'zod';
import { Environment, FlagType, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { invalidateFlag } from '../services/flagCache';

export const flagsRouter = Router({ mergeParams: true });
flagsRouter.use(requireAuth);

const ENVIRONMENTS = Object.values(Environment);

const envConfigSchema = z.object({
  enabled: z.boolean(),
  rolloutPercentage: z.number().int().min(0).max(100),
  killSwitch: z.boolean().optional(),
  scheduledAt: z.string().datetime().nullable().optional(),
});

const variantSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,49}$/i),
  name: z.string().min(1).max(100),
  weight: z.number().int().min(0).max(100).default(50),
  payload: z.any().optional(),
});

const createFlagSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$/i, 'key must be alphanumeric with . _ -'),
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  type: z.nativeEnum(FlagType).default('BOOLEAN'),
  defaultValue: z.any().optional(),
  expiryDate: z.string().datetime().nullable().optional(),
  variants: z.array(variantSchema).max(10).optional(),
  environments: z
    .array(envConfigSchema.extend({ environment: z.nativeEnum(Environment) }))
    .optional(),
});

const updateFlagSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).nullable().optional(),
  defaultValue: z.any().optional(),
  expiryDate: z.string().datetime().nullable().optional(),
  variants: z.array(variantSchema).max(10).optional(),
});

async function getProjectOr404(projectId: string, orgId: string) {
  const project = await prisma.project.findFirst({ where: { id: projectId, orgId } });
  if (!project) throw new HttpError(404, 'Project not found');
  return project;
}

const flagInclude = {
  environments: true,
  targetingRules: { orderBy: { priority: 'asc' as const } },
  variants: true,
  _count: { select: { deployments: true, exposures: true } },
};

// GET /projects/:projectId/flags
flagsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    await getProjectOr404(req.params.projectId, req.user!.orgId);
    const flags = await prisma.featureFlag.findMany({
      where: { projectId: req.params.projectId, archivedAt: null },
      include: flagInclude,
      orderBy: { createdAt: 'desc' },
    });
    res.json(flags);
  }),
);

// POST /projects/:projectId/flags
flagsRouter.post(
  '/',
  requirePerm('flags:write'),
  asyncRoute(async (req, res) => {
    await getProjectOr404(req.params.projectId, req.user!.orgId);
    const body = createFlagSchema.parse(req.body);
    const flag = await prisma.featureFlag.create({
      data: {
        projectId: req.params.projectId,
        key: body.key,
        name: body.name,
        description: body.description,
        type: body.type,
        defaultValue: body.defaultValue === undefined ? Prisma.JsonNull : (body.defaultValue as Prisma.InputJsonValue),
        expiryDate: body.expiryDate ? new Date(body.expiryDate) : null,
        ownerId: req.user!.sub,
        variants: body.variants?.length
          ? { create: body.variants.map((v) => ({ key: v.key, name: v.name, weight: v.weight, payload: v.payload })) }
          : undefined,
        environments: {
          create: (body.environments ?? []).map((e) => ({
            environment: e.environment,
            enabled: e.enabled,
            rolloutPercentage: e.rolloutPercentage,
            killSwitch: e.killSwitch ?? false,
            scheduledAt: e.scheduledAt ? new Date(e.scheduledAt) : null,
          })),
        },
      },
      include: flagInclude,
    });
    await audit(req, 'FLAG_CREATED', { projectId: flag.projectId, flagId: flag.id, metadata: { key: flag.key } });
    res.status(201).json(flag);
  }),
);

// GET /projects/:projectId/flags/:flagId
flagsRouter.get(
  '/:flagId',
  asyncRoute(async (req, res) => {
    const flag = await prisma.featureFlag.findFirst({
      where: { id: req.params.flagId, projectId: req.params.projectId, archivedAt: null },
      include: { ...flagInclude, deployments: { orderBy: { createdAt: 'desc' }, take: 10 } },
    });
    if (!flag) throw new HttpError(404, 'Flag not found');
    res.json(flag);
  }),
);

// PATCH /projects/:projectId/flags/:flagId  (name/description only)
flagsRouter.patch(
  '/:flagId',
  requirePerm('flags:write'),
  asyncRoute(async (req, res) => {
    const flag = await prisma.featureFlag.findFirst({
      where: { id: req.params.flagId, projectId: req.params.projectId, archivedAt: null },
    });
    if (!flag) throw new HttpError(404, 'Flag not found');
    const body = updateFlagSchema.parse(req.body);

    const data: Prisma.FeatureFlagUpdateInput = {
      name: body.name,
      description: body.description === undefined ? undefined : body.description,
    };
    if (body.defaultValue !== undefined) data.defaultValue = body.defaultValue === null ? Prisma.JsonNull : (body.defaultValue as Prisma.InputJsonValue);
    if (body.expiryDate !== undefined) data.expiryDate = body.expiryDate ? new Date(body.expiryDate) : null;
    if (body.variants !== undefined) {
      await prisma.flagVariant.deleteMany({ where: { flagId: flag.id } });
      if (body.variants.length) {
        await prisma.flagVariant.createMany({
          data: body.variants.map((v) => ({ flagId: flag.id, key: v.key, name: v.name, weight: v.weight, payload: v.payload })),
        });
      }
    }

    const updated = await prisma.featureFlag.update({ where: { id: flag.id }, data, include: flagInclude });
    await audit(req, 'FLAG_UPDATED', { projectId: flag.projectId, flagId: flag.id, metadata: body });
    res.json(updated);
  }),
);

// DELETE = soft archive (flag history + exposures preserved)
flagsRouter.delete(
  '/:flagId',
  requirePerm('flags:delete'),
  asyncRoute(async (req, res) => {
    const flag = await prisma.featureFlag.findFirst({
      where: { id: req.params.flagId, projectId: req.params.projectId, archivedAt: null },
      include: { environments: true },
    });
    if (!flag) throw new HttpError(404, 'Flag not found');
    await prisma.featureFlag.update({ where: { id: flag.id }, data: { archivedAt: new Date() } });
    for (const e of flag.environments) await invalidateFlag(req.params.projectId, flag.key, e.environment);
    await audit(req, 'FLAG_ARCHIVED', { projectId: flag.projectId, flagId: flag.id, metadata: { key: flag.key } });
    res.status(204).end();
  }),
);

// PUT /projects/:projectId/flags/:flagId/environments/:env
// Set enabled / rolloutPercentage / killSwitch / scheduledAt for one environment.
flagsRouter.put(
  '/:flagId/environments/:env',
  requirePerm('flags:write'),
  asyncRoute(async (req, res) => {
    const envName = z.nativeEnum(Environment).parse(req.params.env);
    const body = envConfigSchema.parse(req.body);
    const flag = await prisma.featureFlag.findFirst({
      where: { id: req.params.flagId, projectId: req.params.projectId },
    });
    if (!flag) throw new HttpError(404, 'Flag not found');

    const prev = await prisma.flagEnvironmentConfig.findUnique({
      where: { flagId_environment: { flagId: flag.id, environment: envName } },
    });

    const config = await prisma.flagEnvironmentConfig.upsert({
      where: { flagId_environment: { flagId: flag.id, environment: envName } },
      create: {
        flagId: flag.id,
        environment: envName,
        enabled: body.enabled,
        rolloutPercentage: body.rolloutPercentage,
        killSwitch: body.killSwitch ?? false,
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
      },
      update: {
        enabled: body.enabled,
        rolloutPercentage: body.rolloutPercentage,
        ...(body.killSwitch !== undefined ? { killSwitch: body.killSwitch } : {}),
        scheduledAt: body.scheduledAt !== undefined ? (body.scheduledAt ? new Date(body.scheduledAt) : null) : undefined,
      },
    });

    const changes: Record<string, unknown> = {};
    if (prev?.enabled !== config.enabled) changes.enabled = { from: prev?.enabled, to: config.enabled };
    if (prev?.rolloutPercentage !== config.rolloutPercentage)
      changes.rolloutPercentage = { from: prev?.rolloutPercentage, to: config.rolloutPercentage };
    if (prev?.killSwitch !== config.killSwitch) changes.killSwitch = { from: prev?.killSwitch, to: config.killSwitch };

    await audit(req, 'FLAG_ENV_UPDATED', {
      projectId: flag.projectId,
      flagId: flag.id,
      metadata: { environment: envName, changes: changes as Prisma.InputJsonObject },
    });
    await invalidateFlag(req.params.projectId, flag.key, envName);
    res.json(config);
  }),
);

// POST /projects/:projectId/flags/:flagId/kill-switch  { environment, active }
flagsRouter.post(
  '/:flagId/kill-switch',
  requirePerm('flags:write'),
  asyncRoute(async (req, res) => {
    const envName = z.nativeEnum(Environment).parse(req.body.environment);
    const active = z.boolean().parse(req.body.active);
    const flag = await prisma.featureFlag.findFirst({
      where: { id: req.params.flagId, projectId: req.params.projectId },
    });
    if (!flag) throw new HttpError(404, 'Flag not found');

    const config = await prisma.flagEnvironmentConfig.upsert({
      where: { flagId_environment: { flagId: flag.id, environment: envName } },
      create: { flagId: flag.id, environment: envName, killSwitch: active },
      update: { killSwitch: active },
    });
    await audit(req, active ? 'KILL_SWITCH_ON' : 'KILL_SWITCH_OFF', {
      projectId: flag.projectId,
      flagId: flag.id,
      metadata: { environment: envName },
    });
    await invalidateFlag(req.params.projectId, flag.key, envName);
    res.json(config);
  }),
);
