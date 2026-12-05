import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { computeRisk, type RiskFactor } from '../services/risk';
import type { Prisma } from '@prisma/client';
import { notify } from '../services/notify';

export const aiRouter = Router({ mergeParams: true });
aiRouter.use(requireAuth);

async function getDeployment(projectId: string, deploymentId: string) {
  const d = await prisma.deployment.findFirst({
    where: { id: deploymentId, flag: { projectId } },
  });
  if (!d) throw new HttpError(404, 'Deployment not found');
  return d;
}

// POST /projects/:projectId/ai/deployment-risk/:deploymentId  — compute & persist report
aiRouter.post(
  '/deployment-risk/:deploymentId',
  requirePerm('ai:run'),
  asyncRoute(async (req, res) => {
    const d = await getDeployment(req.params.projectId, req.params.deploymentId);
    const result = await computeRisk(d);
    const report = await prisma.riskReport.upsert({
      where: { deploymentId: d.id },
      create: {
        deploymentId: d.id,
        score: result.score,
        level: result.level,
        factors: result.factors as unknown as Prisma.InputJsonValue,
        recommendation: result.recommendation as unknown as Prisma.InputJsonValue,
        explanation: result.explanation,
        provider: result.provider,
      },
      update: {
        score: result.score,
        level: result.level,
        factors: result.factors as unknown as Prisma.InputJsonValue,
        recommendation: result.recommendation as unknown as Prisma.InputJsonValue,
        explanation: result.explanation,
        provider: result.provider,
      },
    });
    await audit(req, 'RISK_ANALYSIS_RUN', {
      projectId: req.params.projectId,
      flagId: d.flagId,
      deploymentId: d.id,
      metadata: { score: result.score, level: result.level },
    });
    if (result.level === 'HIGH' || result.level === 'CRITICAL') {
      await notify(await orgIdFor(d.flagId), 'HIGH_RISK_DETECTED', {
        title: `High deployment risk: ${result.level}`,
        body: `Deployment ${d.id.slice(0, 8)} scored ${result.score}/100`,
      });
    }
    res.json(report);
  }),
);

// GET /projects/:projectId/ai/deployment-risk/:deploymentId — latest report
aiRouter.get(
  '/deployment-risk/:deploymentId',
  requirePerm('ai:read'),
  asyncRoute(async (req, res) => {
    const d = await getDeployment(req.params.projectId, req.params.deploymentId);
    const report = await prisma.riskReport.findUnique({ where: { deploymentId: d.id } });
    if (!report) throw new HttpError(404, 'No risk report — run POST first');
    res.json(report);
  }),
);

// GET /projects/:projectId/ai/risk-summary — risk across recent deployments
aiRouter.get(
  '/risk-summary',
  requirePerm('ai:read'),
  asyncRoute(async (req, res) => {
    const deployments = await prisma.deployment.findMany({
      where: { flag: { projectId: req.params.projectId }, status: 'IN_PROGRESS' },
      include: { riskReport: true, flag: { select: { key: true } } },
    });
    const scored = deployments.map((d) => ({
      deploymentId: d.id,
      flagKey: d.flag.key,
      environment: d.environment,
      stagePercentage: d.stagePercentage,
      score: d.riskReport?.score ?? null,
      level: d.riskReport?.level ?? 'UNKNOWN',
    }));
    res.json({ deployments: scored });
  }),
);

// POST /projects/:projectId/ai/incident-analysis/:incidentId — RCA assistance
aiRouter.post(
  '/incident-analysis/:incidentId',
  requirePerm('ai:run'),
  asyncRoute(async (req, res) => {
    const incident = await prisma.incident.findFirst({
      where: { id: req.params.incidentId, OR: [{ projectId: req.params.projectId }, { project: { id: req.params.projectId } }] },
      include: { deployment: { include: { flag: { select: { key: true } } } } },
    });
    if (!incident) throw new HttpError(404, 'Incident not found');

    const metrics = incident.deploymentId
      ? await prisma.deploymentMetric.findMany({
          where: { deploymentId: incident.deploymentId },
          orderBy: { recordedAt: 'desc' },
          take: 10,
        })
      : [];

    const analysis = {
      incidentId: incident.id,
      summary: incident.summary ?? incident.title,
      probableCauses: deriveProbableCauses(incident, metrics),
      relatedDeployment: incident.deployment
        ? { id: incident.deployment.id, flag: incident.deployment.flag.key, stage: incident.deployment.stagePercentage, status: incident.deployment.status }
        : null,
      suggestedActions: [
        'Review deployment metrics around the incident window',
        'Check downstream service health and recent commits',
        incident.deployment ? 'Verify rollback state and flag configuration' : 'Correlate with pipeline runs',
      ],
      note: 'Heuristic analysis from recorded metrics — not an ML prediction.',
    };

    await prisma.incident.update({
      where: { id: incident.id },
      data: { rootCause: analysis.probableCauses.join('; ') || incident.rootCause },
    });
    await audit(req, 'INCIDENT_ANALYZED', { projectId: req.params.projectId, metadata: { incidentId: incident.id } });
    res.json(analysis);
  }),
);

// POST /projects/:projectId/ai/deployment-recommendation — next-step advice for a deployment
aiRouter.post(
  '/deployment-recommendation/:deploymentId',
  requirePerm('ai:run'),
  asyncRoute(async (req, res) => {
    const d = await getDeployment(req.params.projectId, req.params.deploymentId);
    const report = await prisma.riskReport.findUnique({ where: { deploymentId: d.id } });
    const stages = await prisma.deploymentStage.findMany({
      where: { deploymentId: d.id },
      orderBy: { stagePercentage: 'asc' },
    });
    const recommendation = {
      currentStage: d.stagePercentage,
      status: d.status,
      riskLevel: report?.level ?? 'UNKNOWN',
      riskScore: report?.score ?? null,
      nextSuggestedStage: report?.recommendation
        ? (report.recommendation as any).suggestedStagePercentage
        : null,
      observationMinutes: report?.recommendation ? (report.recommendation as any).observationMinutes : d.observationMinutes,
      stages: stages.map((s) => ({ pct: s.stagePercentage, status: s.status })),
      guidance:
        d.status === 'IN_PROGRESS'
          ? report && (report.level === 'HIGH' || report.level === 'CRITICAL')
            ? 'Risk is elevated — hold at current stage, gather metrics, and require approval before advancing.'
            : 'Metrics look acceptable — advance to the next stage after the observation window.'
          : `Deployment is ${d.status.toLowerCase()}.`,
    };
    res.json(recommendation);
  }),
);

async function orgIdFor(flagId: string) {
  const flag = await prisma.featureFlag.findUnique({ where: { id: flagId }, select: { project: { select: { orgId: true } } } });
  return flag?.project.orgId ?? null;
}

function deriveProbableCauses(
  incident: { title: string; severity: string; deployment?: { healthStatus: string; stagePercentage: number; environment: string } | null },
  metrics: { errorRate: number | null; latencyMs: number | null; recordedAt: Date }[],
): string[] {
  const causes: string[] = [];
  const errs = metrics.map((m) => m.errorRate).filter((v): v is number => v !== null);
  const lats = metrics.map((m) => m.latencyMs).filter((v): v is number => v !== null);
  if (errs.length && Math.max(...errs) > 5) causes.push('Elevated error rate detected in deployment metrics');
  if (lats.length && Math.max(...lats) > 800) causes.push('Latency spike above 800ms p95');
  if (incident.deployment?.healthStatus === 'CRITICAL') causes.push('Deployment health reported CRITICAL');
  if (incident.deployment?.environment === 'PRODUCTION' && incident.deployment.stagePercentage >= 50) {
    causes.push('High production exposure increased blast radius');
  }
  if (!causes.length) causes.push('Insufficient metric data — manual investigation required');
  return causes;
}
