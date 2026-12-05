import { Router } from 'express';
import { z } from 'zod';
import { Environment } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { invalidateFlag } from '../services/flagCache';

export const targetingRouter = Router({ mergeParams: true });
targetingRouter.use(requireAuth);

const ruleSchema = z.object({
  environment: z.nativeEnum(Environment),
  priority: z.number().int().min(0).max(1000).default(0),
  attribute: z.string().min(1).max(100),
  operator: z.enum(['eq', 'neq', 'in', 'contains', 'exists']),
  value: z.any().optional(),
  enabled: z.boolean().default(true),
});

async function getFlag(projectId: string, flagId: string) {
  const flag = await prisma.featureFlag.findFirst({ where: { id: flagId, projectId } });
  if (!flag) throw new HttpError(404, 'Flag not found');
  return flag;
}

targetingRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    await getFlag(req.params.projectId, req.params.flagId);
    const rules = await prisma.targetingRule.findMany({
      where: { flagId: req.params.flagId },
      orderBy: [{ environment: 'asc' }, { priority: 'asc' }],
    });
    res.json(rules);
  }),
);

targetingRouter.post(
  '/',
  requirePerm('targeting:write'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const body = ruleSchema.parse(req.body);
    const rule = await prisma.targetingRule.create({
      data: { ...body, flagId: flag.id },
    });
    await audit(req, 'TARGETING_RULE_CREATED', {
      projectId: flag.projectId,
      flagId: flag.id,
      metadata: { attribute: body.attribute, operator: body.operator, environment: body.environment },
    });
    await invalidateFlag(req.params.projectId, flag.key, body.environment);
    res.status(201).json(rule);
  }),
);

targetingRouter.patch(
  '/:ruleId',
  requirePerm('targeting:write'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const existing = await prisma.targetingRule.findFirst({
      where: { id: req.params.ruleId, flagId: flag.id },
    });
    if (!existing) throw new HttpError(404, 'Rule not found');
    const body = ruleSchema.partial().parse(req.body);
    const rule = await prisma.targetingRule.update({ where: { id: existing.id }, data: body });
    await audit(req, 'TARGETING_RULE_UPDATED', {
      projectId: flag.projectId,
      flagId: flag.id,
      metadata: { ruleId: rule.id, changes: body },
    });
    await invalidateFlag(req.params.projectId, flag.key, rule.environment);
    res.json(rule);
  }),
);

targetingRouter.delete(
  '/:ruleId',
  requirePerm('targeting:write'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const existing = await prisma.targetingRule.findFirst({
      where: { id: req.params.ruleId, flagId: flag.id },
    });
    if (!existing) throw new HttpError(404, 'Rule not found');
    await prisma.targetingRule.delete({ where: { id: existing.id } });
    await audit(req, 'TARGETING_RULE_DELETED', {
      projectId: flag.projectId,
      flagId: flag.id,
      metadata: { ruleId: existing.id },
    });
    await invalidateFlag(req.params.projectId, flag.key, existing.environment);
    res.status(204).end();
  }),
);
