import { Router } from 'express';
import { z } from 'zod';
import https from 'https';
import http from 'http';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { encryptSecret, decryptSecret } from '../lib/crypto';
import { notify } from '../services/notify';

export const k8sRouter = Router({ mergeParams: true });
k8sRouter.use(requireAuth);

const clusterSchema = z.object({
  name: z.string().min(1).max(100),
  server: z.string().url(),
  namespace: z.string().min(1).default('default'),
  caCert: z.string().optional(), // PEM
  token: z.string().optional(),  // service-account bearer token — encrypted at rest
  skipTlsVerify: z.boolean().default(false),
});

function k8sRequest(cluster: { server: string; tokenEncrypted: string | null; caCert: string | null; skipTlsVerify: boolean }, path: string): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(cluster.server.replace(/\/$/, '') + path);
    const isHttps = url.protocol === 'https:';
    const lib = isHttps ? https : http;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (cluster.tokenEncrypted) {
      try {
        headers.Authorization = `Bearer ${decryptSecret(cluster.tokenEncrypted)}`;
      } catch {
        return reject(new Error('Failed to decrypt cluster token'));
      }
    }
    const req = lib.request(
      {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname + url.search,
        method: 'GET',
        headers,
        rejectUnauthorized: !cluster.skipTlsVerify,
        ca: cluster.caCert ?? undefined,
        timeout: 8000,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) }); }
          catch { resolve({ status: res.statusCode ?? 0, body: data }); }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Kubernetes API timeout')));
    req.on('error', reject);
    req.end();
  });
}

async function checkClusterHealth(clusterId: string) {
  const cluster = await prisma.kubernetesCluster.findUnique({ where: { id: clusterId } });
  if (!cluster) return;
  try {
    const res = await k8sRequest(cluster, '/version');
    if (res.status === 200 || res.status === 401 || res.status === 403) {
      // 401/403 means reachable but auth issue — still "reachable"
      const reachable = res.status === 200;
      await prisma.kubernetesCluster.update({
        where: { id: cluster.id },
        data: {
          status: reachable ? 'HEALTHY' : 'UNKNOWN',
          lastSeenAt: new Date(),
          lastError: reachable ? null : `HTTP ${res.status} (auth/connectivity issue)`,
        },
      });
    } else {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (err: any) {
    await prisma.kubernetesCluster.update({
      where: { id: cluster.id },
      data: { status: 'UNREACHABLE', lastError: err.message?.slice(0, 300) },
    });
    await notify(cluster.orgId, 'K8S_HEALTH_FAILURE', {
      title: `Kubernetes cluster unreachable: ${cluster.name}`,
      body: err.message?.slice(0, 200),
    });
  }
}

k8sRouter.get(
  '/',
  requirePerm('k8s:read'),
  asyncRoute(async (req, res) => {
    const clusters = await prisma.kubernetesCluster.findMany({
      where: { orgId: req.user!.orgId },
      select: {
        id: true, name: true, server: true, namespace: true, status: true,
        lastSeenAt: true, lastError: true, createdAt: true,
        // never return token material
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(clusters);
  }),
);

k8sRouter.post(
  '/',
  requirePerm('k8s:manage'),
  asyncRoute(async (req, res) => {
    const body = clusterSchema.parse(req.body);
    const cluster = await prisma.kubernetesCluster.create({
      data: {
        orgId: req.user!.orgId,
        name: body.name,
        server: body.server,
        namespace: body.namespace,
        caCert: body.caCert ?? null,
        tokenEncrypted: body.token ? encryptSecret(body.token) : null,
        skipTlsVerify: body.skipTlsVerify,
      },
    });
    await checkClusterHealth(cluster.id);
    await audit(req, 'K8S_CLUSTER_ADDED', { metadata: { name: body.name, server: body.server } });
    const fresh = await prisma.kubernetesCluster.findUnique({ where: { id: cluster.id } });
    const { tokenEncrypted: _omit, ...safe } = fresh!;
    res.status(201).json(safe);
  }),
);

k8sRouter.get(
  '/:clusterId/health',
  requirePerm('k8s:read'),
  asyncRoute(async (req, res) => {
    const cluster = await prisma.kubernetesCluster.findFirst({ where: { id: req.params.clusterId, orgId: req.user!.orgId } });
    if (!cluster) throw new HttpError(404, 'Cluster not found');
    await checkClusterHealth(cluster.id);
    const fresh = await prisma.kubernetesCluster.findUnique({ where: { id: cluster.id } });
    res.json({ status: fresh?.status, lastSeenAt: fresh?.lastSeenAt, lastError: fresh?.lastError });
  }),
);

// GET /:clusterId/deployments — workloads in namespace
k8sRouter.get(
  '/:clusterId/deployments',
  requirePerm('k8s:read'),
  asyncRoute(async (req, res) => {
    const cluster = await prisma.kubernetesCluster.findFirst({ where: { id: req.params.clusterId, orgId: req.user!.orgId } });
    if (!cluster) throw new HttpError(404, 'Cluster not found');
    try {
      const kr = await k8sRequest(cluster, `/apis/apps/v1/namespaces/${cluster.namespace}/deployments`);
      if (kr.status !== 200) throw new Error(`K8s API HTTP ${kr.status}`);
      const items = (kr.body.items ?? []).map((d: any) => ({
        name: d.metadata?.name,
        namespace: d.metadata?.namespace,
        replicas: d.status?.replicas ?? 0,
        readyReplicas: d.status?.readyReplicas ?? 0,
        availableReplicas: d.status?.availableReplicas ?? 0,
        updatedReplicas: d.status?.updatedReplicas ?? 0,
        generation: d.metadata?.generation,
        observedGeneration: d.status?.observedGeneration,
      }));
      res.json({ deployments: items });
    } catch (err: any) {
      throw new HttpError(502, `Cluster query failed: ${err.message}`);
    }
  }),
);

// GET /:clusterId/pods?deployment=<name>
k8sRouter.get(
  '/:clusterId/pods',
  requirePerm('k8s:read'),
  asyncRoute(async (req, res) => {
    const cluster = await prisma.kubernetesCluster.findFirst({ where: { id: req.params.clusterId, orgId: req.user!.orgId } });
    if (!cluster) throw new HttpError(404, 'Cluster not found');
    const label = req.query.deployment ? `labelSelector=app%3D${encodeURIComponent(String(req.query.deployment))}` : '';
    try {
      const r = await k8sRequest(cluster, `/api/v1/namespaces/${cluster.namespace}/pods?${label}`);
      if (r.status !== 200) throw new Error(`K8s API HTTP ${r.status}`);
      const pods = (r.body.items ?? []).map((p: any) => ({
        name: p.metadata?.name,
        phase: p.status?.phase,
        node: p.spec?.nodeName,
        restarts: (p.status?.containerStatuses ?? []).reduce((s: number, c: any) => s + (c.restartCount ?? 0), 0),
        ready: (p.status?.containerStatuses ?? []).every((c: any) => c.ready),
        startedAt: p.status?.startTime,
      }));
      res.json({ pods });
    } catch (err: any) {
      throw new HttpError(502, `Cluster query failed: ${err.message}`);
    }
  }),
);

// GET /:clusterId/events
k8sRouter.get(
  '/:clusterId/events',
  requirePerm('k8s:read'),
  asyncRoute(async (req, res) => {
    const cluster = await prisma.kubernetesCluster.findFirst({ where: { id: req.params.clusterId, orgId: req.user!.orgId } });
    if (!cluster) throw new HttpError(404, 'Cluster not found');
    try {
      const r = await k8sRequest(cluster, `/api/v1/namespaces/${cluster.namespace}/events`);
      if (r.status !== 200) throw new Error(`K8s API HTTP ${r.status}`);
      const events = (r.body.items ?? []).slice(-50).reverse().map((e: any) => ({
        type: e.type,
        reason: e.reason,
        message: e.message,
        object: e.involvedObject?.name,
        count: e.count,
        lastTimestamp: e.lastTimestamp ?? e.eventTime,
      }));
      res.json({ events });
    } catch (err: any) {
      throw new HttpError(502, `Cluster query failed: ${err.message}`);
    }
  }),
);

k8sRouter.delete(
  '/:clusterId',
  requirePerm('k8s:manage'),
  asyncRoute(async (req, res) => {
    const cluster = await prisma.kubernetesCluster.findFirst({ where: { id: req.params.clusterId, orgId: req.user!.orgId } });
    if (!cluster) throw new HttpError(404, 'Cluster not found');
    await prisma.kubernetesCluster.delete({ where: { id: cluster.id } });
    await audit(req, 'K8S_CLUSTER_REMOVED', { metadata: { name: cluster.name } });
    res.status(204).end();
  }),
);
