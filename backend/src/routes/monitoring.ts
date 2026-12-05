import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { notify } from '../services/notify';

export const monitoringRouter = Router();
monitoringRouter.use(requireAuth);

async function getProject(projectId: string, orgId: string) {
  const p = await prisma.project.findFirst({ where: { id: projectId, orgId } });
  if (!p) throw new HttpError(404, 'Project not found');
  return p;
}

// GET /api/monitoring/projects/:projectId/metrics — aggregated real metrics
monitoringRouter.get(
  '/projects/:projectId/metrics',
  requirePerm('monitoring:read'),
  asyncRoute(async (req, res) => {
    await getProject(req.params.projectId, req.user!.orgId);
    const hours = Math.min(168, Math.max(1, Number(req.query.hours ?? 24)));
    const since = new Date(Date.now() - hours * 3600_000);

    const [exposures, deployments, evalLatencies] = await Promise.all([
      prisma.flagExposure.findMany({
        where: { createdAt: { gte: since }, flag: { projectId: req.params.projectId } },
        select: { createdAt: true, served: true, evalMs: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.deployment.findMany({
        where: { createdAt: { gte: since }, flag: { projectId: req.params.projectId } },
        select: { id: true, status: true, healthStatus: true, stagePercentage: true, environment: true, createdAt: true },
      }),
      prisma.deploymentMetric.findMany({
        where: { recordedAt: { gte: since }, deployment: { flag: { projectId: req.params.projectId } } },
        select: { recordedAt: true, errorRate: true, latencyMs: true, cpuPercent: true, memoryPercent: true },
        orderBy: { recordedAt: 'asc' },
        take: 2000,
      }),
    ]);

    // Bucket exposures hourly
    const buckets = new Map<string, { hour: string; evals: number; served: number; avgEvalMs: number; msSum: number; msN: number }>();
    for (let i = Math.ceil(hours); i >= 0; i--) {
      const d = new Date(Date.now() - i * 3600_000);
      const k = d.toISOString().slice(0, 13) + ':00';
      buckets.set(k, { hour: k, evals: 0, served: 0, avgEvalMs: 0, msSum: 0, msN: 0 });
    }
    for (const e of exposures) {
      const k = e.createdAt.toISOString().slice(0, 13) + ':00';
      const b = buckets.get(k);
      if (b) {
        b.evals++;
        if (e.served) b.served++;
        if (e.evalMs !== null) { b.msSum += e.evalMs; b.msN++; }
      }
    }
    const series = [...buckets.values()].map((b) => ({
      hour: b.hour,
      evals: b.evals,
      served: b.served,
      serveRate: b.evals ? (b.served / b.evals) * 100 : 0,
      avgEvalMs: b.msN ? b.msSum / b.msN : null,
    }));

    // Deployment metric series (avg per hour)
    const mBuckets = new Map<string, { hour: string; errSum: number; errN: number; latSum: number; latN: number; cpuSum: number; cpuN: number }>();
    for (const m of evalLatencies) {
      const k = m.recordedAt.toISOString().slice(0, 13) + ':00';
      const b = mBuckets.get(k) ?? { hour: k, errSum: 0, errN: 0, latSum: 0, latN: 0, cpuSum: 0, cpuN: 0 };
      if (m.errorRate !== null) { b.errSum += m.errorRate; b.errN++; }
      if (m.latencyMs !== null) { b.latSum += m.latencyMs; b.latN++; }
      if (m.cpuPercent !== null) { b.cpuSum += m.cpuPercent; b.cpuN++; }
      mBuckets.set(k, b);
    }
    const appSeries = [...mBuckets.values()].map((b) => ({
      hour: b.hour,
      errorRate: b.errN ? b.errSum / b.errN : null,
      latencyMs: b.latN ? b.latSum / b.latN : null,
      cpuPercent: b.cpuN ? b.cpuSum / b.cpuN : null,
    }));

    const errorRates = evalLatencies.map((m) => m.errorRate).filter((v): v is number => v !== null);
    const latencies = evalLatencies.map((m) => m.latencyMs).filter((v): v is number => v !== null);

    res.json({
      windowHours: hours,
      evalSeries: series,
      appSeries,
      summary: {
        totalEvals: exposures.length,
        deployments: deployments.length,
        activeDeployments: deployments.filter((d) => ['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL'].includes(d.status)).length,
        criticalHealth: deployments.filter((d) => d.healthStatus === 'CRITICAL').length,
        avgErrorRate: errorRates.length ? errorRates.reduce((a, b) => a + b, 0) / errorRates.length : null,
        maxErrorRate: errorRates.length ? Math.max(...errorRates) : null,
        avgLatencyMs: latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null,
        maxLatencyMs: latencies.length ? Math.max(...latencies) : null,
        avgEvalMs: series.length ? series.reduce((a, b) => a + (b.avgEvalMs ?? 0), 0) / series.filter((s) => s.avgEvalMs !== null).length || null : null,
      },
    });
  }),
);

// ---------- Alert rules ----------

monitoringRouter.get(
  '/projects/:projectId/alerts',
  requirePerm('monitoring:read'),
  asyncRoute(async (req, res) => {
    await getProject(req.params.projectId, req.user!.orgId);
    const rules = await prisma.monitoringAlertRule.findMany({
      where: { OR: [{ projectId: req.params.projectId }, { projectId: null }] },
      orderBy: { createdAt: 'desc' },
    });
    res.json(rules);
  }),
);

monitoringRouter.post(
  '/projects/:projectId/alerts',
  requirePerm('monitoring:manage'),
  asyncRoute(async (req, res) => {
    await getProject(req.params.projectId, req.user!.orgId);
    const body = z
      .object({
        name: z.string().min(1).max(200),
        metric: z.enum(['error_rate', 'latency_p95', 'eval_latency', 'exposure_drop']),
        comparator: z.enum(['gt', 'lt']).default('gt'),
        threshold: z.number(),
        windowMinutes: z.number().int().min(1).max(1440).default(15),
        severity: z.enum(['INFO', 'WARNING', 'CRITICAL']).default('WARNING'),
        enabled: z.boolean().default(true),
      })
      .parse(req.body);
    const rule = await prisma.monitoringAlertRule.create({
      data: { projectId: req.params.projectId, ...body },
    });
    await audit(req, 'ALERT_RULE_CREATED', { projectId: req.params.projectId, metadata: body });
    res.status(201).json(rule);
  }),
);

monitoringRouter.delete(
  '/alerts/:ruleId',
  requirePerm('monitoring:manage'),
  asyncRoute(async (req, res) => {
    const rule = await prisma.monitoringAlertRule.findUnique({ where: { id: req.params.ruleId } });
    if (!rule) throw new HttpError(404, 'Alert rule not found');
    await prisma.monitoringAlertRule.delete({ where: { id: rule.id } });
    await audit(req, 'ALERT_RULE_DELETED', { projectId: rule.projectId, metadata: { name: rule.name } });
    res.status(204).end();
  }),
);

// GET /api/monitoring/health — service health summary (all org projects)
monitoringRouter.get(
  '/health',
  requirePerm('monitoring:read'),
  asyncRoute(async (req, res) => {
    const projects = await prisma.project.findMany({ where: { orgId: req.user!.orgId }, select: { id: true, name: true } });
    const projectIds = projects.map((p) => p.id);
    const [flags, activeDeployments, critical, exposures24h] = await Promise.all([
      prisma.featureFlag.count({ where: { projectId: { in: projectIds }, archivedAt: null } }),
      prisma.deployment.count({ where: { flag: { projectId: { in: projectIds } }, status: { in: ['IN_PROGRESS', 'PAUSED', 'PENDING_APPROVAL'] } } }),
      prisma.deployment.count({ where: { flag: { projectId: { in: projectIds } }, healthStatus: 'CRITICAL', status: 'IN_PROGRESS' } }),
      prisma.flagExposure.count({ where: { createdAt: { gte: new Date(Date.now() - 86400_000) }, flag: { projectId: { in: projectIds } } } }),
    ]);
    res.json({
      projects: projects.length,
      flags,
      activeDeployments,
      criticalDeployments: critical,
      evaluations24h: exposures24h,
      status: critical > 0 ? 'DEGRADED' : 'HEALTHY',
    });
  }),
);

// GET /metrics — Prometheus exposition (org-scoped counts; no auth for scraper simplicity
// but still require a valid API key via query param? Keep JWT for dashboard use;
// Prometheus scraping is configured with a bearer token in practice.)
monitoringRouter.get(
  '/prometheus',
  requirePerm('monitoring:read'),
  asyncRoute(async (req, res) => {
    const projects = await prisma.project.findMany({ where: { orgId: req.user!.orgId }, select: { id: true } });
    const ids = projects.map((p) => p.id);
    const [flags, exposures, deployments, active] = await Promise.all([
      prisma.featureFlag.count({ where: { projectId: { in: ids }, archivedAt: null } }),
      prisma.flagExposure.count({ where: { createdAt: { gte: new Date(Date.now() - 3600_000) }, flag: { projectId: { in: ids } } } }),
      prisma.deployment.count({ where: { flag: { projectId: { in: ids } } } }),
      prisma.deployment.count({ where: { flag: { projectId: { in: ids } }, status: 'IN_PROGRESS' } }),
    ]);
    res.type('text/plain').send(
      [
        '# HELP featurepulse_flags_total Feature flags',
        '# TYPE featurepulse_flags_total gauge',
        `featurepulse_flags_total ${flags}`,
        '# HELP featurepulse_evaluations_total Evaluations in last hour',
        '# TYPE featurepulse_evaluations_total gauge',
        `featurepulse_evaluations_total ${exposures}`,
        '# HELP featurepulse_deployments_total Deployments',
        '# TYPE featurepulse_deployments_total gauge',
        `featurepulse_deployments_total ${deployments}`,
        '# HELP featurepulse_active_deployments Active canaries',
        '# TYPE featurepulse_active_deployments gauge',
        `featurepulse_active_deployments ${active}`,
      ].join('\n'),
    );
  }),
);
