import { Router } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { notify } from '../services/notify';
import { env } from '../config/env';
import { decryptSecret } from '../lib/crypto';

// Two routers: authenticated management routes + unauthenticated webhook receiver.
export const cicdRouter = Router();          // /api/cicd  (auth required inside)
export const cicdWebhookRouter = Router();   // /api/webhooks/cicd/:projectId

cicdRouter.use(requireAuth);

// ---------- Pipeline runs ----------

cicdRouter.get(
  '/projects/:projectId/pipeline-runs',
  requirePerm('cicd:read'),
  asyncRoute(async (req, res) => {
    const runs = await prisma.pipelineRun.findMany({
      where: { projectId: req.params.projectId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(runs);
  }),
);

cicdRouter.post(
  '/projects/:projectId/pipeline-runs',
  requirePerm('cicd:manage'),
  asyncRoute(async (req, res) => {
    const project = await prisma.project.findFirst({ where: { id: req.params.projectId, orgId: req.user!.orgId } });
    if (!project) throw new HttpError(404, 'Project not found');
    const body = z
      .object({
        provider: z.enum(['github', 'jenkins', 'gitlab', 'generic']).default('generic'),
        externalId: z.string().max(100).optional(),
        commitSha: z.string().max(64).optional(),
        branch: z.string().max(200).optional(),
        status: z.enum(['QUEUED', 'RUNNING', 'SUCCESS', 'FAILURE', 'CANCELLED']).default('QUEUED'),
        stage: z.string().max(50).optional(),
        url: z.string().url().optional(),
        actor: z.string().max(200).optional(),
      })
      .parse(req.body);
    const run = await prisma.pipelineRun.create({
      data: {
        projectId: project.id,
        ...body,
        startedAt: body.status === 'RUNNING' ? new Date() : null,
        finishedAt: ['SUCCESS', 'FAILURE', 'CANCELLED'].includes(body.status) ? new Date() : null,
      },
    });
    await audit(req, 'PIPELINE_RUN_RECORDED', { projectId: project.id, metadata: { provider: body.provider, status: body.status } });
    if (body.status === 'FAILURE') {
      await notify(project.orgId, 'PIPELINE_FAILED', {
        title: `Pipeline failed: ${project.name}`,
        body: `${body.provider} run ${body.externalId ?? ''} on ${body.branch ?? 'unknown branch'}`,
        link: body.url,
      });
    }
    res.status(201).json(run);
  }),
);

cicdRouter.patch(
  '/pipeline-runs/:runId',
  requirePerm('cicd:manage'),
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        status: z.enum(['QUEUED', 'RUNNING', 'SUCCESS', 'FAILURE', 'CANCELLED']).optional(),
        stage: z.string().max(50).optional(),
        url: z.string().url().optional(),
      })
      .parse(req.body);
    const run = await prisma.pipelineRun.findUnique({ where: { id: req.params.runId } });
    if (!run) throw new HttpError(404, 'Pipeline run not found');
    // org check
    const project = await prisma.project.findFirst({ where: { id: run.projectId, orgId: req.user!.orgId } });
    if (!project) throw new HttpError(404, 'Pipeline run not found');
    const updated = await prisma.pipelineRun.update({
      where: { id: run.id },
      data: {
        ...body,
        startedAt: body.status === 'RUNNING' && !run.startedAt ? new Date() : undefined,
        finishedAt: body.status && ['SUCCESS', 'FAILURE', 'CANCELLED'].includes(body.status) ? new Date() : undefined,
      },
    });
    if (body.status === 'FAILURE') {
      await notify(project.orgId, 'PIPELINE_FAILED', { title: `Pipeline failed: ${project.name}`, body: `Run ${run.externalId ?? run.id.slice(0, 8)}` });
    }
    res.json(updated);
  }),
);

// ---------- GitHub webhook (unauthenticated, HMAC-verified) ----------

function verifyGithubSignature(rawBody: string, signature: string | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
  try {
    return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
  } catch {
    return false;
  }
}

// Mount with express.raw for signature verification — see app.ts.
cicdWebhookRouter.post(
  '/:projectId',
  asyncRoute(async (req, res) => {
    const project = await prisma.project.findUnique({ where: { id: req.params.projectId }, include: { org: true } });
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const integration = await prisma.integrationConfig.findFirst({
      where: { projectId: project.id, type: 'github', enabled: true },
    });
    const secret = (integration?.secretEnc ? safeDecrypt(integration.secretEnc) : null) ?? env.GITHUB_WEBHOOK_SECRET;

    const raw = (req as any).rawBody as string | undefined;
    const sig = req.headers['x-hub-signature-256'] as string | undefined;
    if (!verifyGithubSignature(raw ?? JSON.stringify(req.body), sig, secret)) {
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const event = req.headers['x-github-event'] as string;
    const payload = req.body;

    if (event === 'workflow_run' || event === 'check_run') {
      const statusMap: Record<string, string> = {
        queued: 'QUEUED', in_progress: 'RUNNING', completed: 'SUCCESS',
      };
      const conclusion = payload?.workflow_run?.conclusion ?? payload?.check_run?.conclusion;
      const finalStatus = conclusion === 'success' ? 'SUCCESS' : conclusion ? 'FAILURE' : statusMap[payload?.workflow_run?.status ?? ''] ?? 'QUEUED';

      const runId = payload?.workflow_run?.id ? `gh-${payload.workflow_run.id}` : null;
      const runData = {
        projectId: project.id,
        provider: 'github',
        externalId: String(payload?.workflow_run?.id ?? payload?.check_run?.id ?? ''),
        commitSha: payload?.workflow_run?.head_sha ?? payload?.check_run?.head_sha ?? null,
        branch: payload?.workflow_run?.head_branch ?? null,
        status: finalStatus as any,
        stage: 'ci',
        url: payload?.workflow_run?.html_url ?? payload?.check_run?.details_url ?? null,
        actor: payload?.workflow_run?.actor?.login ?? payload?.sender?.login ?? null,
        startedAt: payload?.workflow_run?.run_started_at ? new Date(payload.workflow_run.run_started_at) : null,
        finishedAt: finalStatus !== 'RUNNING' && finalStatus !== 'QUEUED' ? new Date() : null,
      };
      const run = runId
        ? await prisma.pipelineRun.upsert({
            where: { id: runId },
            create: { id: runId, ...runData },
            update: {
              status: finalStatus as any,
              finishedAt: finalStatus !== 'RUNNING' && finalStatus !== 'QUEUED' ? new Date() : undefined,
            },
          })
        : await prisma.pipelineRun.create({ data: runData });
      if (finalStatus === 'FAILURE') {
        await notify(project.orgId, 'PIPELINE_FAILED', {
          title: `GitHub pipeline failed: ${project.name}`,
          body: payload?.workflow_run?.name ?? payload?.check_run?.name ?? 'workflow',
          link: payload?.workflow_run?.html_url,
        });
      }
      return res.json({ ok: true, runId: run.id, status: finalStatus });
    }

    if (event === 'push') {
      // Record push as a lightweight pipeline event
      await prisma.pipelineRun.create({
        data: {
          projectId: project.id,
          provider: 'github',
          externalId: `push-${payload?.after ?? Date.now()}`,
          commitSha: payload?.after,
          branch: payload?.ref?.replace('refs/heads/', ''),
          status: 'SUCCESS',
          stage: 'push',
          actor: payload?.pusher?.name ?? payload?.sender?.login,
          finishedAt: new Date(),
        },
      });
      return res.json({ ok: true });
    }

    res.json({ ok: true, ignored: event });
  }),
);

function safeDecrypt(enc: string): string | null {
  try {
    return decryptSecret(enc);
  } catch {
    return null;
  }
}
