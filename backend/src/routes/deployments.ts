import { Router } from 'express';
import { z } from 'zod';
import { Environment } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { hasPermission } from '../lib/permissions';
import { audit } from '../services/audit';
import { invalidateFlag } from '../services/flagCache';
import { notify } from '../services/notify';
import { emitDeploymentChanged, emitFlagChanged } from '../socket';

export const deploymentsRouter = Router({ mergeParams: true });
deploymentsRouter.use(requireAuth);

export const CANARY_STAGES = [5, 10, 25, 50, 75, 100];
const ACTIVE_STATUSES = ['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL', 'SCHEDULED'];

async function getFlag(projectId: string, flagId: string) {
  const flag = await prisma.featureFlag.findFirst({ where: { id: flagId, projectId, archivedAt: null } });
  if (!flag) throw new HttpError(404, 'Flag not found');
  return flag;
}

async function getDeployment(flagId: string, deploymentId: string) {
  const d = await prisma.deployment.findFirst({
    where: { id: deploymentId, flagId },
    include: { flag: { select: { key: true, projectId: true } } },
  });
  if (!d) throw new HttpError(404, 'Deployment not found');
  return d;
}

async function applyRollout(flagId: string, environment: Environment, pct: number, enabled = true) {
  await prisma.flagEnvironmentConfig.upsert({
    where: { flagId_environment: { flagId, environment } },
    create: { flagId, environment, enabled, rolloutPercentage: pct },
    update: { enabled, rolloutPercentage: pct },
  });
}

// GET /projects/:projectId/flags/:flagId/deployments
deploymentsRouter.get(
  '/',
  requirePerm('deployments:read'),
  asyncRoute(async (req, res) => {
    await getFlag(req.params.projectId, req.params.flagId);
    const deployments = await prisma.deployment.findMany({
      where: { flagId: req.params.flagId },
      include: {
        startedBy: { select: { id: true, name: true, email: true } },
        flag: { select: { key: true } },
        stages: { orderBy: { stagePercentage: 'asc' } },
        riskReport: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(deployments);
  }),
);

// POST /projects/:projectId/flags/:flagId/deployments
// Body: { environment, stagePercentage?, requiresApproval?, observationMinutes?,
//         errorRateThreshold?, latencyThresholdMs?, autoRollback?, scheduledAt? }
deploymentsRouter.post(
  '/',
  requirePerm('deployments:write'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const body = z
      .object({
        environment: z.nativeEnum(Environment),
        stagePercentage: z.number().int().refine((n) => n > 0 && n <= 100).default(5),
        requiresApproval: z.boolean().optional(),
        observationMinutes: z.number().int().min(1).max(1440).default(15),
        errorRateThreshold: z.number().min(0).max(100).optional(),
        latencyThresholdMs: z.number().int().min(1).optional(),
        autoRollback: z.boolean().default(true),
        scheduledAt: z.string().datetime().optional(),
      })
      .parse(req.body);

    // Production deployments default to requiring approval
    const requiresApproval = body.requiresApproval ?? body.environment === 'PRODUCTION';
    const initialStatus = body.scheduledAt
      ? 'SCHEDULED'
      : requiresApproval
        ? 'PENDING_APPROVAL'
        : 'IN_PROGRESS';

    await prisma.deployment.updateMany({
      where: { flagId: flag.id, environment: body.environment, status: { in: ACTIVE_STATUSES } },
      data: { status: 'CANCELLED', completedAt: new Date() },
    });

    const stages = CANARY_STAGES.filter((s) => s >= body.stagePercentage && s < 100)
      .concat([100]);

    const deployment = await prisma.deployment.create({
      data: {
        flagId: flag.id,
        environment: body.environment,
        stagePercentage: body.stagePercentage,
        status: initialStatus,
        requiresApproval,
        observationMinutes: body.observationMinutes,
        errorRateThreshold: body.errorRateThreshold ?? null,
        latencyThresholdMs: body.latencyThresholdMs ?? null,
        autoRollback: body.autoRollback,
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
        startedById: req.user!.sub,
        stages: {
          create: stages.map((pct, i) => ({
            stagePercentage: pct,
            observationMinutes: body.observationMinutes,
            errorRateThreshold: body.errorRateThreshold ?? null,
            latencyThresholdMs: body.latencyThresholdMs ?? null,
            status: i === 0 && initialStatus === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'PENDING',
            startedAt: i === 0 && initialStatus === 'IN_PROGRESS' ? new Date() : null,
          })),
        },
      },
      include: { startedBy: { select: { id: true, name: true, email: true } }, stages: true },
    });

    // Only apply rollout immediately if no approval needed
    if (initialStatus === 'IN_PROGRESS') {
      await applyRollout(flag.id, body.environment, body.stagePercentage);
      await invalidateFlag(req.params.projectId, flag.key, body.environment);
      emitFlagChanged(req.params.projectId, flag.key, body.environment);
    }

    await audit(req, 'CANARY_CREATED', {
      projectId: flag.projectId,
      flagId: flag.id,
      deploymentId: deployment.id,
      metadata: { environment: body.environment, stagePercentage: body.stagePercentage, status: initialStatus, requiresApproval },
    });
    if (requiresApproval) {
      await notify(req.user!.orgId, 'PRODUCTION_APPROVAL_REQUIRED', {
        title: 'Production deployment awaiting approval',
        body: `${flag.key} → ${body.environment} at ${body.stagePercentage}%`,
        link: `/projects/${req.params.projectId}/flags/${flag.id}`,
      });
    } else {
      await notify(req.user!.orgId, 'DEPLOYMENT_STARTED', {
        title: 'Canary deployment started',
        body: `${flag.key} → ${body.environment} at ${body.stagePercentage}%`,
      });
    }
    emitDeploymentChanged(req.params.projectId, flag.id, deployment.id);
    res.status(201).json(deployment);
  }),
);

// POST /:deploymentId/pause
// POST /:deploymentId/resume
// POST /:deploymentId/cancel
// POST /:deploymentId/approve  { note? }  — RELEASE_MANAGER/ADMIN/DEVOPS
// POST /:deploymentId/reject   { note? }
deploymentsRouter.post(
  '/:deploymentId/:action',
  asyncRoute(async (req, res) => {
    const action = req.params.action;
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const d = await getDeployment(flag.id, req.params.deploymentId);

    if (action === 'pause') {
      if (!hasPermission(req.user!.role, 'deployments:write')) throw new HttpError(403, 'Missing permission: deployments:write');
      if (d.status !== 'IN_PROGRESS') throw new HttpError(409, `Cannot pause a ${d.status} deployment`);
      const updated = await prisma.deployment.update({
        where: { id: d.id },
        data: { status: 'PAUSED', pausedAt: new Date() },
      });
      await audit(req, 'CANARY_PAUSED', { projectId: flag.projectId, flagId: flag.id, deploymentId: d.id, metadata: { stage: d.stagePercentage } });
      await notify(req.user!.orgId, 'CANARY_PAUSED', { title: 'Canary paused', body: `${flag.key} held at ${d.stagePercentage}%` });
      emitDeploymentChanged(req.params.projectId, flag.id, d.id);
      return res.json(updated);
    }

    if (action === 'resume') {
      if (!hasPermission(req.user!.role, 'deployments:write')) throw new HttpError(403, 'Missing permission: deployments:write');
      if (d.status !== 'PAUSED') throw new HttpError(409, `Cannot resume a ${d.status} deployment`);
      const updated = await prisma.deployment.update({
        where: { id: d.id },
        data: { status: 'IN_PROGRESS', pausedAt: null },
      });
      await applyRollout(flag.id, d.environment, d.stagePercentage);
      await invalidateFlag(req.params.projectId, flag.key, d.environment);
      emitFlagChanged(req.params.projectId, flag.key, d.environment);
      await audit(req, 'CANARY_RESUMED', { projectId: flag.projectId, flagId: flag.id, deploymentId: d.id });
      await notify(req.user!.orgId, 'CANARY_RESUMED', { title: 'Canary resumed', body: `${flag.key} at ${d.stagePercentage}%` });
      emitDeploymentChanged(req.params.projectId, flag.id, d.id);
      return res.json(updated);
    }

    if (action === 'cancel') {
      if (!hasPermission(req.user!.role, 'deployments:write')) throw new HttpError(403, 'Missing permission: deployments:write');
      if (!ACTIVE_STATUSES.includes(d.status) && d.status !== 'PENDING_APPROVAL') {
        throw new HttpError(409, `Cannot cancel a ${d.status} deployment`);
      }
      const updated = await prisma.deployment.update({
        where: { id: d.id },
        data: { status: 'CANCELLED', completedAt: new Date() },
      });
      // Restore flag to disabled in that env if it was only enabled by this canary
      await prisma.flagEnvironmentConfig.updateMany({
        where: { flagId: flag.id, environment: d.environment },
        data: { enabled: false, rolloutPercentage: 0 },
      });
      await invalidateFlag(req.params.projectId, flag.key, d.environment);
      emitFlagChanged(req.params.projectId, flag.key, d.environment);
      await audit(req, 'CANARY_CANCELLED', { projectId: flag.projectId, flagId: flag.id, deploymentId: d.id });
      emitDeploymentChanged(req.params.projectId, flag.id, d.id);
      return res.json(updated);
    }

    if (action === 'approve' || action === 'reject') {
      if (!['SUPER_ADMIN', 'ADMIN', 'RELEASE_MANAGER', 'DEVOPS_ENGINEER'].includes(req.user!.role)) {
        throw new HttpError(403, 'Only release managers / admins / devops can decide approvals');
      }
      if (d.status !== 'PENDING_APPROVAL') throw new HttpError(409, 'Deployment is not pending approval');
      const { note } = z.object({ note: z.string().max(500).optional() }).parse(req.body ?? {});
      const approved = action === 'approve';

      await prisma.deploymentApproval.create({
        data: {
          deploymentId: d.id,
          stagePercentage: d.stagePercentage,
          requestedById: d.startedById,
          approvedById: req.user!.sub,
          status: approved ? 'APPROVED' : 'REJECTED',
          note,
          decidedAt: new Date(),
        },
      });

      if (!approved) {
        const updated = await prisma.deployment.update({
          where: { id: d.id },
          data: { status: 'CANCELLED', completedAt: new Date() },
        });
        await audit(req, 'DEPLOYMENT_REJECTED', { projectId: flag.projectId, flagId: flag.id, deploymentId: d.id, metadata: { note } });
        emitDeploymentChanged(req.params.projectId, flag.id, d.id);
        return res.json(updated);
      }

      const updated = await prisma.deployment.update({
        where: { id: d.id },
        data: { status: 'IN_PROGRESS', approvedById: req.user!.sub, approvedAt: new Date() },
      });
      await applyRollout(flag.id, d.environment, d.stagePercentage);
      await invalidateFlag(req.params.projectId, flag.key, d.environment);
      emitFlagChanged(req.params.projectId, flag.key, d.environment);
      await audit(req, 'DEPLOYMENT_APPROVED', { projectId: flag.projectId, flagId: flag.id, deploymentId: d.id, metadata: { note } });
      await notify(req.user!.orgId, 'DEPLOYMENT_STARTED', { title: 'Deployment approved & started', body: `${flag.key} → ${d.environment} at ${d.stagePercentage}%` });
      emitDeploymentChanged(req.params.projectId, flag.id, d.id);
      return res.json(updated);
    }

    throw new HttpError(404, `Unknown action: ${action}`);
  }),
);

// GET /:deploymentId/approvals — approval history
deploymentsRouter.get(
  '/:deploymentId/approvals',
  requirePerm('deployments:read'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const d = await getDeployment(flag.id, req.params.deploymentId);
    const approvals = await prisma.deploymentApproval.findMany({
      where: { deploymentId: d.id },
      orderBy: { createdAt: 'desc' },
    });
    res.json(approvals);
  }),
);

// POST /:deploymentId/advance { stagePercentage } — respects approval for prod jumps
deploymentsRouter.post(
  '/:deploymentId/advance',
  requirePerm('deployments:write'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const d = await getDeployment(flag.id, req.params.deploymentId);
    if (!['IN_PROGRESS', 'PAUSED'].includes(d.status)) throw new HttpError(409, `Cannot advance a ${d.status} deployment`);

    const { stagePercentage } = z.object({ stagePercentage: z.number().int().min(1).max(100) }).parse(req.body);
    const isProd = d.environment === 'PRODUCTION';
    const bigJump = stagePercentage - d.stagePercentage > 25;

    // Production jumps >25% or first prod stage require approval
    if (isProd && (bigJump || d.requiresApproval) && d.approvedAt === null && stagePercentage > d.stagePercentage) {
      const approval = await prisma.deploymentApproval.create({
        data: { deploymentId: d.id, stagePercentage, requestedById: req.user!.sub },
      });
      await notify(req.user!.orgId, 'PRODUCTION_APPROVAL_REQUIRED', {
        title: 'Stage advance requires approval',
        body: `${flag.key}: ${d.stagePercentage}% → ${stagePercentage}% on ${d.environment}`,
      });
      await audit(req, 'APPROVAL_REQUESTED', { projectId: flag.projectId, flagId: flag.id, deploymentId: d.id, metadata: { from: d.stagePercentage, to: stagePercentage } });
      return res.status(202).json({ pendingApproval: true, approval });
    }

    const updated = await prisma.deployment.update({
      where: { id: d.id },
      data: {
        stagePercentage,
        ...(stagePercentage === 100 ? { status: 'COMPLETED', completedAt: new Date() } : {}),
      },
    });
    await prisma.deploymentStage.updateMany({
      where: { deploymentId: d.id, stagePercentage },
      data: { status: 'IN_PROGRESS', startedAt: new Date() },
    });
    await applyRollout(flag.id, d.environment, stagePercentage);
    await invalidateFlag(req.params.projectId, flag.key, d.environment);
    emitFlagChanged(req.params.projectId, flag.key, d.environment);
    await audit(req, 'ROLLOUT_CHANGED', {
      projectId: flag.projectId, flagId: flag.id, deploymentId: d.id,
      metadata: { environment: d.environment, from: d.stagePercentage, to: stagePercentage },
    });
    if (stagePercentage === 100) {
      await notify(req.user!.orgId, 'DEPLOYMENT_COMPLETED', { title: 'Deployment completed', body: `${flag.key} fully rolled out on ${d.environment}` });
    }
    emitDeploymentChanged(req.params.projectId, flag.id, d.id);
    res.json(updated);
  }),
);

// POST /:deploymentId/rollback { reason? }
deploymentsRouter.post(
  '/:deploymentId/rollback',
  requirePerm('deployments:rollback'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const d = await getDeployment(flag.id, req.params.deploymentId);
    if (['ROLLED_BACK', 'CANCELLED', 'COMPLETED'].includes(d.status) && d.status !== 'COMPLETED') {
      throw new HttpError(409, `Cannot roll back a ${d.status} deployment`);
    }
    const reason = z.string().max(500).optional().parse(req.body?.reason);

    const updated = await prisma.deployment.update({
      where: { id: d.id },
      data: { status: 'ROLLED_BACK', rollbackReason: reason ?? 'manual rollback', rolledBackAt: new Date() },
    });
    await prisma.flagEnvironmentConfig.upsert({
      where: { flagId_environment: { flagId: flag.id, environment: d.environment } },
      create: { flagId: flag.id, environment: d.environment, enabled: false, rolloutPercentage: 0, killSwitch: true },
      update: { enabled: false, rolloutPercentage: 0, killSwitch: true },
    });
    await prisma.incident.create({
      data: {
        projectId: flag.projectId,
        deploymentId: d.id,
        title: `Rollback: ${flag.key} on ${d.environment}`,
        severity: 'HIGH',
        summary: reason ?? 'Manual rollback executed',
        timeline: [{ at: new Date().toISOString(), event: 'ROLLBACK', detail: reason ?? 'manual' }],
      },
    });
    await audit(req, 'DEPLOYMENT_ROLLED_BACK', {
      projectId: flag.projectId, flagId: flag.id, deploymentId: d.id,
      metadata: { environment: d.environment, reason },
    });
    await notify(req.user!.orgId, 'ROLLBACK_TRIGGERED', {
      title: 'Deployment rolled back',
      body: `${flag.key} on ${d.environment}: ${reason ?? 'manual rollback'}`,
    });
    await invalidateFlag(req.params.projectId, flag.key, d.environment);
    emitFlagChanged(req.params.projectId, flag.key, d.environment);
    emitDeploymentChanged(req.params.projectId, flag.id, d.id);
    res.json(updated);
  }),
);

// POST /:deploymentId/health { status, errorRate?, latencyMs?, cpuPercent?, memoryPercent?, requestVolume? }
deploymentsRouter.post(
  '/:deploymentId/health',
  requirePerm('deployments:write'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const d = await getDeployment(flag.id, req.params.deploymentId);
    const body = z
      .object({
        status: z.enum(['HEALTHY', 'DEGRADED', 'CRITICAL']),
        errorRate: z.number().min(0).max(100).optional(),
        latencyMs: z.number().min(0).optional(),
        cpuPercent: z.number().min(0).max(100).optional(),
        memoryPercent: z.number().min(0).max(100).optional(),
        requestVolume: z.number().int().min(0).optional(),
      })
      .parse(req.body);

    const updated = await prisma.deployment.update({
      where: { id: d.id },
      data: { healthStatus: body.status },
    });

    // Record metric point
    await prisma.deploymentMetric.create({
      data: {
        deploymentId: d.id,
        errorRate: body.errorRate ?? null,
        latencyMs: body.latencyMs ?? null,
        cpuPercent: body.cpuPercent ?? null,
        memoryPercent: body.memoryPercent ?? null,
        requestVolume: body.requestVolume ?? null,
        source: 'manual',
      },
    });

    // Auto-pause on CRITICAL (never auto-rollback here — worker handles policy)
    if (body.status === 'CRITICAL' && d.status === 'IN_PROGRESS' && d.autoRollback) {
      await prisma.deployment.update({ where: { id: d.id }, data: { status: 'PAUSED', pausedAt: new Date() } });
      await notify(req.user!.orgId, 'CANARY_PAUSED', { title: 'Auto-paused: health CRITICAL', body: `${flag.key} paused pending review` });
    }

    await audit(req, 'DEPLOYMENT_HEALTH_REPORTED', {
      projectId: flag.projectId, flagId: flag.id, deploymentId: d.id,
      metadata: { healthStatus: body.status, errorRate: body.errorRate, latencyMs: body.latencyMs },
    });
    emitDeploymentChanged(req.params.projectId, flag.id, d.id);
    res.json(updated);
  }),
);

// POST /:deploymentId/metrics — bulk metric ingest (agents/prometheus remote-write style)
deploymentsRouter.post(
  '/:deploymentId/metrics',
  requirePerm('deployments:write'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const d = await getDeployment(flag.id, req.params.deploymentId);
    const body = z
      .object({
        metrics: z.array(z.object({
          recordedAt: z.string().datetime().optional(),
          errorRate: z.number().optional(),
          latencyMs: z.number().optional(),
          cpuPercent: z.number().optional(),
          memoryPercent: z.number().optional(),
          requestVolume: z.number().int().optional(),
        })).min(1).max(500),
        source: z.string().max(50).default('agent'),
      })
      .parse(req.body);
    const result = await prisma.deploymentMetric.createMany({
      data: body.metrics.map((m) => ({
        deploymentId: d.id,
        recordedAt: m.recordedAt ? new Date(m.recordedAt) : new Date(),
        errorRate: m.errorRate ?? null,
        latencyMs: m.latencyMs ?? null,
        cpuPercent: m.cpuPercent ?? null,
        memoryPercent: m.memoryPercent ?? null,
        requestVolume: m.requestVolume ?? null,
        source: body.source,
      })),
    });
    res.status(201).json({ inserted: result.count });
  }),
);

// GET /:deploymentId/metrics?limit=200
deploymentsRouter.get(
  '/:deploymentId/metrics',
  requirePerm('deployments:read'),
  asyncRoute(async (req, res) => {
    const flag = await getFlag(req.params.projectId, req.params.flagId);
    const d = await getDeployment(flag.id, req.params.deploymentId);
    const limit = Math.min(1000, Number(req.query.limit ?? 200));
    const metrics = await prisma.deploymentMetric.findMany({
      where: { deploymentId: d.id },
      orderBy: { recordedAt: 'desc' },
      take: limit,
    });
    res.json(metrics.reverse());
  }),
);

// GET /:deploymentId/compare?with=<deploymentId>
deploymentsRouter.get(
  '/:deploymentId/compare',
  requirePerm('deployments:read'),
  asyncRoute(async (req, res) => {
    await getFlag(req.params.projectId, req.params.flagId);
    const a = await prisma.deployment.findFirst({ where: { id: req.params.deploymentId, flagId: req.params.flagId } });
    const b = await prisma.deployment.findFirst({ where: { id: req.query.with as string, flagId: req.params.flagId } });
    if (!a || !b) throw new HttpError(404, 'Deployment not found');

    const exposuresFor = async (d: typeof a) => {
      const since = d.createdAt;
      const [total, served] = await Promise.all([
        prisma.flagExposure.count({ where: { flagId: a.flagId, environment: d.environment, createdAt: { gte: since } } }),
        prisma.flagExposure.count({ where: { flagId: a.flagId, environment: d.environment, served: true, createdAt: { gte: since } } }),
      ]);
      return { total, served, serveRate: total ? (served / total) * 100 : 0 };
    };

    res.json({ a: { ...a, exposures: await exposuresFor(a) }, b: { ...b, exposures: await exposuresFor(b) } });
  }),
);
