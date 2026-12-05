import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { asyncRoute, requireAuth } from '../middleware/auth';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

// Org-level overview KPIs for the main dashboard.
dashboardRouter.get(
  '/overview',
  asyncRoute(async (req, res) => {
    const orgId = req.user!.orgId;
    const since30 = new Date(Date.now() - 30 * 86400_000);
    const since24 = new Date(Date.now() - 86400_000);

    const [
      projects, projectsActive,
      flags, flagsEnabled,
      deployments, deploymentsByStatus,
      exposures24h, exposures30d,
      experiments, experimentsRunning,
      incidentsOpen,
      clusters,
      pipelineRuns,
      riskReports,
      recentUsers,
    ] = await Promise.all([
      prisma.project.count({ where: { orgId } }),
      prisma.project.count({ where: { orgId, status: 'ACTIVE' } }),
      prisma.featureFlag.count({ where: { project: { orgId }, archivedAt: null } }),
      prisma.featureFlag.count({ where: { project: { orgId }, archivedAt: null, environments: { some: { enabled: true } } } }),
      prisma.deployment.count({ where: { flag: { project: { orgId } } } }),
      prisma.deployment.groupBy({ by: ['status'], where: { flag: { project: { orgId } } }, _count: true }),
      prisma.flagExposure.count({ where: { createdAt: { gte: since24 }, flag: { project: { orgId } } } }),
      prisma.flagExposure.count({ where: { createdAt: { gte: since30 }, flag: { project: { orgId } } } }),
      prisma.experiment.count({ where: { project: { orgId } } }),
      prisma.experiment.count({ where: { project: { orgId }, status: 'RUNNING' } }),
      prisma.incident.count({ where: { orgId, status: { in: ['OPEN', 'INVESTIGATING'] } } }),
      prisma.kubernetesCluster.count({ where: { orgId, status: 'HEALTHY' } }),
      prisma.pipelineRun.groupBy({ by: ['status'], where: { project: { orgId } }, _count: true }),
      prisma.riskReport.count({ where: { deployment: { flag: { project: { orgId } } } } }),
      prisma.user.findMany({ where: { orgId }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, name: true, email: true, role: true, createdAt: true } }),
    ]);

    const depMap = Object.fromEntries(deploymentsByStatus.map((d) => [d.status, d._count]));
    const pipeMap = Object.fromEntries(pipelineRuns.map((p) => [p.status, p._count]));

    // 30-day timeseries: evaluations + deployments + signups
    const [evals, deps, signups] = await Promise.all([
      prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(date_trunc('day', fe."createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS count
        FROM "FlagExposure" fe JOIN "FeatureFlag" f ON f.id = fe."flagId"
        JOIN "Project" p ON p.id = f."projectId"
        WHERE p."orgId" = ${orgId} AND fe."createdAt" > ${since30}
        GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(date_trunc('day', d."createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS count
        FROM "Deployment" d JOIN "FeatureFlag" f ON f.id = d."flagId"
        JOIN "Project" p ON p.id = f."projectId"
        WHERE p."orgId" = ${orgId} AND d."createdAt" > ${since30}
        GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<{ day: string; count: bigint }[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS count
        FROM "User" WHERE "orgId" = ${orgId} AND "createdAt" > ${since30}
        GROUP BY 1 ORDER BY 1`,
    ]);
    const toMap = (rows: { day: string; count: bigint }[]) => new Map(rows.map((r) => [r.day, Number(r.count)]));
    const eMap = toMap(evals); const dMap = toMap(deps); const uMap = toMap(signups);
    const series = Array.from({ length: 30 }, (_, i) => {
      const day = new Date(Date.now() - (29 - i) * 86400_000).toISOString().slice(0, 10);
      return { day, evaluations: eMap.get(day) ?? 0, deployments: dMap.get(day) ?? 0, users: uMap.get(day) ?? 0 };
    });

    res.json({
      projects: { total: projects, active: projectsActive },
      flags: { total: flags, enabled: flagsEnabled },
      deployments: {
        total: deployments,
        inProgress: depMap.IN_PROGRESS ?? 0,
        paused: depMap.PAUSED ?? 0,
        pendingApproval: depMap.PENDING_APPROVAL ?? 0,
        completed: depMap.COMPLETED ?? 0,
        failed: (depMap.FAILED ?? 0) + (depMap.ROLLED_BACK ?? 0),
        rolledBack: depMap.ROLLED_BACK ?? 0,
        successRate: deployments ? ((depMap.COMPLETED ?? 0) / deployments) * 100 : 0,
      },
      evaluations: { last24h: exposures24h, last30d: exposures30d },
      experiments: { total: experiments, running: experimentsRunning },
      incidents: { open: incidentsOpen },
      infrastructure: { healthyClusters: clusters, riskReports, pipelines: pipeMap },
      series,
      recentUsers,
    });
  }),
);

// Org-wide deployments list (all projects) — powers the user Deployments/Rollback pages.
dashboardRouter.get(
  '/deployments',
  asyncRoute(async (req, res) => {
    const orgId = req.user!.orgId;
    const status = req.query.status as string | undefined;
    const environment = req.query.environment as string | undefined;
    const q = String(req.query.q ?? '').trim();
    const deployments = await prisma.deployment.findMany({
      where: {
        flag: { project: { orgId } },
        ...(status ? { status } : {}),
        ...(environment ? { environment: environment as any } : {}),
        ...(q ? { flag: { key: { contains: q, mode: 'insensitive' } } } : {}),
      },
      include: {
        flag: { select: { id: true, key: true, name: true, projectId: true, project: { select: { id: true, name: true } } } },
        startedBy: { select: { email: true, name: true } },
        riskReport: { select: { score: true, level: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(deployments);
  }),
);

// Org-wide activity feed: recent audit events + notifications.
dashboardRouter.get(
  '/activity',
  asyncRoute(async (req, res) => {
    const orgId = req.user!.orgId;
    const limit = Math.min(100, Number(req.query.limit ?? 30));
    const [logs, notifs] = await Promise.all([
      prisma.auditLog.findMany({
        where: { orgId },
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: { user: { select: { email: true, name: true } } },
      }),
      prisma.notification.findMany({
        where: { orgId },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
    ]);
    const feed = [
      ...logs.map((l) => ({ type: 'audit', at: l.createdAt, action: l.action, actor: l.user?.email ?? 'system', detail: l.metadata })),
      ...notifs.map((n) => ({ type: 'notification', at: n.createdAt, action: n.type, actor: 'system', detail: { title: n.title, severity: n.severity } })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
    res.json(feed);
  }),
);
