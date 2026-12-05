import { Router } from 'express';
import { Environment } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth } from '../middleware/auth';

export const analyticsRouter = Router({ mergeParams: true });
analyticsRouter.use(requireAuth);

async function getProject(projectId: string, orgId: string) {
  const project = await prisma.project.findFirst({ where: { id: projectId, orgId } });
  if (!project) throw new HttpError(404, 'Project not found');
  return project;
}

// GET /projects/:projectId/analytics/overview
analyticsRouter.get(
  '/overview',
  asyncRoute(async (req, res) => {
    await getProject(req.params.projectId, req.user!.orgId);
    const projectId = req.params.projectId;

    const [totalFlags, enabledFlags, totalExposures, servedExposures, deployments, deploymentsByStatus] =
      await Promise.all([
        prisma.featureFlag.count({ where: { projectId } }),
        prisma.flagEnvironmentConfig.count({ where: { flag: { projectId }, enabled: true } }),
        prisma.flagExposure.count({ where: { flag: { projectId } } }),
        prisma.flagExposure.count({ where: { flag: { projectId }, served: true } }),
        prisma.deployment.count({ where: { flag: { projectId } } }),
        prisma.deployment.groupBy({ by: ['status'], where: { flag: { projectId } }, _count: true }),
      ]);

    // Rollout distribution across env configs
    const envConfigs = await prisma.flagEnvironmentConfig.findMany({
      where: { flag: { projectId } },
      select: { rolloutPercentage: true, enabled: true, killSwitch: true },
    });
    const avgRollout = envConfigs.length
      ? envConfigs.reduce((s, c) => s + c.rolloutPercentage, 0) / envConfigs.length
      : 0;

    res.json({
      totalFlags,
      enabledEnvConfigs: enabledFlags,
      totalExposures,
      servedExposures,
      serveRate: totalExposures ? (servedExposures / totalExposures) * 100 : 0,
      totalDeployments: deployments,
      deploymentsByStatus: Object.fromEntries(deploymentsByStatus.map((d) => [d.status, d._count])),
      avgRolloutPercentage: Math.round(avgRollout * 10) / 10,
    });
  }),
);

// GET /projects/:projectId/analytics/exposures?days=14&environment=
// Time series of flag evaluations (served vs not) for charts.
analyticsRouter.get(
  '/exposures',
  asyncRoute(async (req, res) => {
    await getProject(req.params.projectId, req.user!.orgId);
    const days = Math.min(Number(req.query.days ?? 14), 90);
    const environment = req.query.environment as Environment | undefined;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const exposures = await prisma.flagExposure.findMany({
      where: {
        flag: { projectId: req.params.projectId },
        createdAt: { gte: since },
        ...(environment ? { environment } : {}),
      },
      select: { createdAt: true, served: true },
      orderBy: { createdAt: 'asc' },
    });

    // Bucket by day
    const buckets = new Map<string, { date: string; served: number; total: number }>();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      buckets.set(d.toISOString().slice(0, 10), { date: d.toISOString().slice(0, 10), served: 0, total: 0 });
    }
    for (const e of exposures) {
      const day = e.createdAt.toISOString().slice(0, 10);
      const b = buckets.get(day);
      if (b) {
        b.total++;
        if (e.served) b.served++;
      }
    }
    res.json([...buckets.values()].map((b) => ({ ...b, serveRate: b.total ? (b.served / b.total) * 100 : 0 })));
  }),
);

// GET /projects/:projectId/analytics/flags — per-flag exposure stats
analyticsRouter.get(
  '/flags',
  asyncRoute(async (req, res) => {
    await getProject(req.params.projectId, req.user!.orgId);
    const days = Math.min(Number(req.query.days ?? 14), 90);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const flags = await prisma.featureFlag.findMany({
      where: { projectId: req.params.projectId },
      include: {
        environments: true,
        _count: { select: { exposures: { where: { createdAt: { gte: since } } } } },
      },
    });

    const stats = await Promise.all(
      flags.map(async (f) => {
        const [total, served] = await Promise.all([
          prisma.flagExposure.count({ where: { flagId: f.id, createdAt: { gte: since } } }),
          prisma.flagExposure.count({ where: { flagId: f.id, served: true, createdAt: { gte: since } } }),
        ]);
        return {
          id: f.id,
          key: f.key,
          name: f.name,
          environments: f.environments,
          exposures: total,
          served,
          serveRate: total ? (served / total) * 100 : 0,
        };
      }),
    );
    res.json(stats);
  }),
);

// GET /projects/:projectId/analytics/deployments — deployment outcomes over time
analyticsRouter.get(
  '/deployments',
  asyncRoute(async (req, res) => {
    await getProject(req.params.projectId, req.user!.orgId);
    const deployments = await prisma.deployment.findMany({
      where: { flag: { projectId: req.params.projectId } },
      select: {
        id: true,
        environment: true,
        stagePercentage: true,
        status: true,
        healthStatus: true,
        createdAt: true,
        rolledBackAt: true,
        flag: { select: { key: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(deployments);
  }),
);
