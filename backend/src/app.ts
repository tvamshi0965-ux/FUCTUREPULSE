import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { errorHandler } from './middleware/auth';
import { authRouter } from './routes/auth';
import { projectsRouter } from './routes/projects';
import { flagsRouter } from './routes/flags';
import { targetingRouter } from './routes/targeting';
import { deploymentsRouter } from './routes/deployments';
import { evalRouter } from './routes/eval';
import { analyticsRouter } from './routes/analytics';
import { auditRouter } from './routes/audit';
import { apiKeysRouter } from './routes/apiKeys';
import { aiRouter } from './routes/ai';
import { experimentsRouter } from './routes/experiments';
import { k8sRouter } from './routes/kubernetes';
import { cicdRouter, cicdWebhookRouter } from './routes/cicd';
import { monitoringRouter } from './routes/monitoring';
import { adminRouter } from './routes/admin';
import { dashboardRouter } from './routes/dashboard';
import { apiMetricsMiddleware } from './lib/apiMetrics';
import { notificationsRouter } from './routes/notifications';
import { incidentsRouter } from './routes/incidents';
import { integrationsRouter } from './routes/integrations';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(compression());
  // Keep raw body for webhook signature verification
  app.use(
    express.json({
      limit: '1mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    }),
  );
  if (env.NODE_ENV !== 'test') app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));

  app.use('/api/v1/eval', rateLimit({ windowMs: 60_000, max: 600, standardHeaders: true }));
  app.use('/api/webhooks', rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true }));
  app.use(apiMetricsMiddleware);
  app.use('/api', rateLimit({ windowMs: 60_000, max: 300, standardHeaders: true }));

  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'featurepulse-api', time: new Date().toISOString() }));
  // Prometheus-friendly liveness
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  // Prometheus scrape endpoint — aggregate platform metrics (no auth; counts only).
  app.get('/metrics', async (_req, res) => {
    try {
      const { prisma } = await import('./lib/prisma');
      const [flags, exposures, deployments, active] = await Promise.all([
        prisma.featureFlag.count({ where: { archivedAt: null } }),
        prisma.flagExposure.count({ where: { createdAt: { gte: new Date(Date.now() - 3600_000) } } }),
        prisma.deployment.count(),
        prisma.deployment.count({ where: { status: 'IN_PROGRESS' } }),
      ]);
      res.type('text/plain').send([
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
      ].join('\n'));
    } catch {
      res.status(503).type('text/plain').send('# featurepulse metrics unavailable\n');
    }
  });
  app.get('/readyz', async (_req, res) => {
    try {
      const { prisma } = await import('./lib/prisma');
      await prisma.$queryRaw`SELECT 1`;
      res.json({ ready: true });
    } catch {
      res.status(503).json({ ready: false });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/projects', projectsRouter);
  app.use('/api/projects/:projectId/flags', flagsRouter);
  app.use('/api/projects/:projectId/flags/:flagId/targeting-rules', targetingRouter);
  app.use('/api/projects/:projectId/flags/:flagId/deployments', deploymentsRouter);
  app.use('/api/projects/:projectId/ai', aiRouter);
  app.use('/api/projects/:projectId/experiments', experimentsRouter);
  app.use('/api/projects/:projectId/analytics', analyticsRouter);
  app.use('/api/projects/:projectId/audit-logs', auditRouter);
  app.use('/api/projects/:projectId/api-keys', apiKeysRouter);
  app.use('/api/cicd', cicdRouter);
  app.use('/api/monitoring', monitoringRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/incidents', incidentsRouter);
  app.use('/api/integrations', integrationsRouter);
  app.use('/api/v1/eval', evalRouter);
  app.use('/api/webhooks/cicd', cicdWebhookRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/kubernetes', k8sRouter);

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(errorHandler);

  return app;
}
