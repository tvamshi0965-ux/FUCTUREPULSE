import { prisma } from './lib/prisma';
import { invalidateFlag, initFlagBus, subscribeInvalidations } from './services/flagCache';
import { emitFlagChanged, emitDeploymentChanged } from './socket';
import { notify } from './services/notify';
import { Environment } from '@prisma/client';

// Runs periodically: scheduled activations, scheduled deployments,
// metric-threshold auto-rollback.
export function startWorkers() {
  initFlagBus();
  subscribeInvalidations();

  const flagTimer = setInterval(runScheduledActivations, 15_000);
  const deployTimer = setInterval(runDeploymentChecks, 30_000);
  flagTimer.unref?.();
  deployTimer.unref?.();
  runScheduledActivations();
  runDeploymentChecks();
}

async function runScheduledActivations() {
  try {
    const due = await prisma.flagEnvironmentConfig.findMany({
      where: { scheduledAt: { lte: new Date() }, enabled: false },
      include: { flag: { select: { id: true, key: true, projectId: true } } },
    });
    for (const cfg of due) {
      await prisma.flagEnvironmentConfig.update({
        where: { id: cfg.id },
        data: { enabled: true, scheduledAt: null },
      });
      await prisma.auditLog.create({
        data: {
          action: 'SCHEDULED_ACTIVATION',
          projectId: cfg.flag.projectId,
          flagId: cfg.flag.id,
          metadata: { environment: cfg.environment },
        },
      });
      await invalidateFlag(cfg.flag.projectId, cfg.flag.key, cfg.environment);
      emitFlagChanged(cfg.flag.projectId, cfg.flag.key, cfg.environment);
    }
  } catch (err) {
    console.warn('[worker] scheduled activations failed:', err);
  }
}

async function runDeploymentChecks() {
  try {
    // 1. Activate SCHEDULED deployments whose time has come
    const scheduled = await prisma.deployment.findMany({
      where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
      include: { flag: { select: { id: true, key: true, projectId: true } } },
    });
    for (const d of scheduled) {
      const needsApproval = d.requiresApproval && !d.approvedAt;
      const newStatus = needsApproval ? 'PENDING_APPROVAL' : 'IN_PROGRESS';
      await prisma.deployment.update({ where: { id: d.id }, data: { status: newStatus, scheduledAt: null } });
      if (newStatus === 'IN_PROGRESS') {
        await prisma.flagEnvironmentConfig.upsert({
          where: { flagId_environment: { flagId: d.flagId, environment: d.environment } },
          create: { flagId: d.flagId, environment: d.environment, enabled: true, rolloutPercentage: d.stagePercentage },
          update: { enabled: true, rolloutPercentage: d.stagePercentage },
        });
        await invalidateFlag(d.flag.projectId, d.flag.key, d.environment);
        emitFlagChanged(d.flag.projectId, d.flag.key, d.environment);
      }
      await notify(d.flag.projectId ? await orgForProject(d.flag.projectId) : null, 'DEPLOYMENT_STARTED', {
        title: 'Scheduled deployment activated',
        body: `${d.flag.key} → ${d.environment} at ${d.stagePercentage}%`,
      });
      emitDeploymentChanged(d.flag.projectId, d.flagId, d.id);
    }

    // 2. Health + metric-threshold checks on active deployments
    const active = await prisma.deployment.findMany({
      where: { status: { in: ['IN_PROGRESS', 'PAUSED'] }, autoRollback: true },
      include: { flag: { select: { id: true, key: true, projectId: true } } },
    });
    for (const d of active) {
      const shouldRollback = await evaluateRollbackCondition(d);
      if (shouldRollback) {
        await autoRollback(d, shouldRollback.reason);
      }
    }
  } catch (err) {
    console.warn('[worker] deployment checks failed:', err);
  }
}

async function evaluateRollbackCondition(d: {
  id: string; healthStatus: string; errorRateThreshold: number | null;
  latencyThresholdMs: number | null; status: string; environment: Environment;
}): Promise<{ reason: string } | null> {
  if (d.healthStatus === 'CRITICAL') return { reason: 'health CRITICAL' };

  // Metric thresholds: average of last 10 metric points
  const metrics = await prisma.deploymentMetric.findMany({
    where: { deploymentId: d.id },
    orderBy: { recordedAt: 'desc' },
    take: 10,
  });
  if (!metrics.length) return null;

  const errVals = metrics.map((m) => m.errorRate).filter((v): v is number => v !== null);
  const latVals = metrics.map((m) => m.latencyMs).filter((v): v is number => v !== null);

  const errThreshold = d.errorRateThreshold ?? 5;
  const latThreshold = d.latencyThresholdMs ?? 800;

  if (errVals.length >= 3) {
    const avgErr = errVals.reduce((a, b) => a + b, 0) / errVals.length;
    if (avgErr > errThreshold) return { reason: `error rate ${avgErr.toFixed(1)}% > ${errThreshold}%` };
  }
  if (latVals.length >= 3) {
    const avgLat = latVals.reduce((a, b) => a + b, 0) / latVals.length;
    if (avgLat > latThreshold) return { reason: `latency ${avgLat.toFixed(0)}ms > ${latThreshold}ms` };
  }
  return null;
}

async function autoRollback(d: { id: string; flagId: string; environment: Environment; flag: { id: string; key: string; projectId: string } }, reason: string) {
  await prisma.deployment.update({
    where: { id: d.id },
    data: { status: 'ROLLED_BACK', rollbackReason: `auto: ${reason}`, rolledBackAt: new Date() },
  });
  await prisma.flagEnvironmentConfig.upsert({
    where: { flagId_environment: { flagId: d.flagId, environment: d.environment } },
    create: { flagId: d.flagId, environment: d.environment, enabled: false, rolloutPercentage: 0, killSwitch: true },
    update: { enabled: false, rolloutPercentage: 0, killSwitch: true },
  });
  await prisma.incident.create({
    data: {
      projectId: d.flag.projectId,
      deploymentId: d.id,
      title: `Auto-rollback: ${d.flag.key} on ${d.environment}`,
      severity: 'HIGH',
      summary: `Automatic rollback triggered: ${reason}`,
      timeline: [{ at: new Date().toISOString(), event: 'AUTO_ROLLBACK', detail: reason }],
    },
  });
  await prisma.auditLog.create({
    data: {
      action: 'AUTO_ROLLBACK',
      projectId: d.flag.projectId,
      flagId: d.flagId,
      deploymentId: d.id,
      metadata: { environment: d.environment, reason },
    },
  });
  await invalidateFlag(d.flag.projectId, d.flag.key, d.environment);
  emitDeploymentChanged(d.flag.projectId, d.flagId, d.id);
  emitFlagChanged(d.flag.projectId, d.flag.key, d.environment);
  await notify(await orgForProject(d.flag.projectId), 'ROLLBACK_TRIGGERED', {
    title: 'Automatic rollback triggered',
    body: `${d.flag.key} on ${d.environment}: ${reason}`,
  });
}

async function orgForProject(projectId: string) {
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { orgId: true } });
  return p?.orgId ?? null;
}
