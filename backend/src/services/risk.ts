import { prisma } from '../lib/prisma';
import { env } from '../config/env';

export interface RiskFactor {
  factor: string;
  weight: number; // contribution to score 0-100
  detail: string;
}

export interface RiskResult {
  score: number; // 0-100
  level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  factors: RiskFactor[];
  recommendation: {
    suggestedStagePercentage: number;
    observationMinutes: number;
    mitigations: string[];
  };
  explanation: string;
  provider: string;
}

interface DeploymentForRisk {
  id: string;
  flagId: string;
  environment: string;
  stagePercentage: number;
  status: string;
  healthStatus: string;
  errorRateThreshold: number | null;
  latencyThresholdMs: number | null;
  observationMinutes: number;
  createdAt: Date;
}

/**
 * Deterministic, transparent risk scoring. Every point is traceable to a
 * factor — no fabricated ML. LLM is only used (optionally) to phrase the
 * explanation, never to compute the score.
 */
export async function computeRisk(deployment: DeploymentForRisk): Promise<RiskResult> {
  const factors: RiskFactor[] = [];
  const isProd = deployment.environment === 'PRODUCTION';

  // 1. Historical rollback rate for this flag (max 25 pts)
  const flagDeployments = await prisma.deployment.findMany({
    where: { flagId: deployment.flagId, id: { not: deployment.id } },
    select: { status: true },
  });
  const rollbackRate = flagDeployments.length
    ? flagDeployments.filter((d) => d.status === 'ROLLED_BACK').length / flagDeployments.length
    : 0;
  factors.push({
    factor: 'historical_rollback_rate',
    weight: Math.round(rollbackRate * 25),
    detail: `${flagDeployments.filter((d) => d.status === 'ROLLED_BACK').length}/${flagDeployments.length} prior deployments rolled back`,
  });

  // 2. Recent incidents in the org/project (max 15 pts)
  const recentIncidents = await prisma.incident.count({
    where: {
      status: { in: ['OPEN', 'INVESTIGATING'] },
      createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
  });
  factors.push({
    factor: 'open_incidents',
    weight: Math.min(15, recentIncidents * 5),
    detail: `${recentIncidents} open incident(s) in the last 7 days`,
  });

  // 3. Health status reported on this deployment (max 20 pts)
  const healthPts = deployment.healthStatus === 'CRITICAL' ? 20 : deployment.healthStatus === 'DEGRADED' ? 10 : 0;
  factors.push({
    factor: 'health_status',
    weight: healthPts,
    detail: `reported health: ${deployment.healthStatus}`,
  });

  // 4. Observed error rate vs threshold (max 20 pts)
  const metrics = await prisma.deploymentMetric.findMany({
    where: { deploymentId: deployment.id, errorRate: { not: null } },
    orderBy: { recordedAt: 'desc' },
    take: 20,
  });
  const avgError = metrics.length ? metrics.reduce((s, m) => s + (m.errorRate ?? 0), 0) / metrics.length : null;
  const errThreshold = deployment.errorRateThreshold ?? 5;
  const errPts = avgError === null ? 0 : avgError > errThreshold ? 20 : avgError > errThreshold * 0.6 ? 10 : 0;
  factors.push({
    factor: 'error_rate',
    weight: errPts,
    detail: avgError === null ? 'no error-rate metrics reported yet' : `avg error rate ${avgError.toFixed(2)}% vs threshold ${errThreshold}%`,
  });

  // 5. Latency vs threshold (max 10 pts)
  const latMetrics = await prisma.deploymentMetric.findMany({
    where: { deploymentId: deployment.id, latencyMs: { not: null } },
    orderBy: { recordedAt: 'desc' },
    take: 20,
  });
  const avgLat = latMetrics.length ? latMetrics.reduce((s, m) => s + (m.latencyMs ?? 0), 0) / latMetrics.length : null;
  const latThreshold = deployment.latencyThresholdMs ?? 800;
  const latPts = avgLat === null ? 0 : avgLat > latThreshold ? 10 : avgLat > latThreshold * 0.75 ? 5 : 0;
  factors.push({
    factor: 'latency',
    weight: latPts,
    detail: avgLat === null ? 'no latency metrics reported yet' : `avg p95 latency ${avgLat.toFixed(0)}ms vs threshold ${latThreshold}ms`,
  });

  // 6. Exposure size on production (max 10 pts)
  const exposurePts = isProd ? Math.min(10, Math.floor(deployment.stagePercentage / 10)) : Math.min(5, Math.floor(deployment.stagePercentage / 20));
  factors.push({
    factor: 'exposure_size',
    weight: exposurePts,
    detail: `${deployment.stagePercentage}% of ${deployment.environment} traffic`,
  });

  const score = Math.min(100, factors.reduce((s, f) => s + f.weight, 0));
  const level: RiskResult['level'] = score >= 75 ? 'CRITICAL' : score >= 55 ? 'HIGH' : score >= 30 ? 'MEDIUM' : 'LOW';

  // Recommendation derived from score — conservative by default.
  const nextStage = deployment.stagePercentage >= 100 ? 100
    : level === 'CRITICAL' ? Math.max(5, Math.floor(deployment.stagePercentage / 2))
    : level === 'HIGH' ? deployment.stagePercentage
    : [5, 10, 25, 50, 75, 100].find((s) => s > deployment.stagePercentage) ?? 100;
  const mitigations: string[] = [];
  if (level === 'CRITICAL' || level === 'HIGH') mitigations.push('Consider pausing the rollout and reviewing recent errors before proceeding.');
  if (errPts > 0) mitigations.push('Error rate is elevated — verify downstream dependencies and recent commits.');
  if (latPts > 0) mitigations.push('Latency is above threshold — check resource saturation and DB query performance.');
  if (rollbackRate > 0.3) mitigations.push('This flag has a history of rollbacks — require explicit approval for the next stage.');
  if (isProd && deployment.stagePercentage >= 50) mitigations.push('Production exposure is high — keep observation windows strict.');
  if (!mitigations.length) mitigations.push('No specific risks detected — standard observation period applies.');

  const template =
    `Risk score ${score}/100 (${level}). ` +
    factors.filter((f) => f.weight > 0).map((f) => `${f.factor}: ${f.detail}`).join('; ') +
    `. Recommendation: ${nextStage}% exposure with ${deployment.observationMinutes}min observation. ` +
    mitigations.join(' ');

  const explanation = await llmExplain({ score, level, factors, recommendation: { nextStage }, template });

  return {
    score,
    level,
    factors,
    recommendation: {
      suggestedStagePercentage: nextStage,
      observationMinutes: level === 'CRITICAL' ? Math.max(30, deployment.observationMinutes) : deployment.observationMinutes,
      mitigations,
    },
    explanation,
    provider: env.AI_PROVIDER === 'heuristic' ? 'heuristic' : env.AI_PROVIDER,
  };
}

async function llmExplain(input: {
  score: number; level: string;
  factors: RiskFactor[];
  recommendation: { nextStage: number };
  template: string;
}): Promise<string> {
  if (env.AI_PROVIDER === 'heuristic' || !env.AI_API_KEY) return input.template;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const base = env.AI_BASE_URL || (env.AI_PROVIDER === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1');
    const isAnthropic = env.AI_PROVIDER === 'anthropic';
    const res = await fetch(`${base}${isAnthropic ? '/v1/messages' : '/chat/completions'}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(isAnthropic
          ? { 'x-api-key': env.AI_API_KEY, 'anthropic-version': '2023-06-01' }
          : { Authorization: `Bearer ${env.AI_API_KEY}` }),
      },
      body: JSON.stringify(
        isAnthropic
          ? {
              model: env.AI_MODEL,
              max_tokens: 400,
              messages: [{ role: 'user', content: `Explain this deployment risk assessment in 3-4 sentences for an SRE. Be honest that it is heuristic-based.\n\n${input.template}` }],
            }
          : {
              model: env.AI_MODEL,
              messages: [{ role: 'user', content: `Explain this deployment risk assessment in 3-4 sentences for an SRE. Be honest that it is heuristic-based.\n\n${input.template}` }],
              temperature: 0.3,
            },
      ),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return input.template;
    const data: any = await res.json();
    const text = isAnthropic
      ? data?.content?.[0]?.text
      : data?.choices?.[0]?.message?.content;
    return typeof text === 'string' && text.trim() ? text.trim() : input.template;
  } catch {
    return input.template; // LLM failure must never break risk reporting
  }
}
