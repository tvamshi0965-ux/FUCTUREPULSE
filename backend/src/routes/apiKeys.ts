import { Router } from 'express';
import { randomBytes, createHash } from 'crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requireRole } from '../middleware/auth';
import { audit } from '../services/audit';

export const apiKeysRouter = Router({ mergeParams: true });
apiKeysRouter.use(requireAuth);

function generateKey() {
  const raw = `fp_${randomBytes(24).toString('hex')}`;
  return { raw, hash: createHash('sha256').update(raw).digest('hex'), prefix: raw.slice(0, 11) };
}

apiKeysRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const keys = await prisma.apiKey.findMany({
      where: { projectId: req.params.projectId },
      select: {
        id: true, name: true, prefix: true, scopes: true,
        lastUsedAt: true, revokedAt: true, createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(keys);
  }),
);

apiKeysRouter.post(
  '/',
  requireRole('ADMIN', 'DEVELOPER'),
  asyncRoute(async (req, res) => {
    const project = await prisma.project.findFirst({
      where: { id: req.params.projectId, orgId: req.user!.orgId },
    });
    if (!project) throw new HttpError(404, 'Project not found');

    const { name, scopes } = z
      .object({
        name: z.string().min(1).max(100),
        scopes: z.array(z.enum(['eval:read'])).default(['eval:read']),
      })
      .parse(req.body);

    const { raw, hash, prefix } = generateKey();
    const key = await prisma.apiKey.create({
      data: { projectId: project.id, name, prefix, keyHash: hash, scopes },
      select: { id: true, name: true, prefix: true, scopes: true, createdAt: true },
    });
    await audit(req, 'API_KEY_CREATED', { projectId: project.id, metadata: { name, prefix } });
    // Full key is returned exactly once.
    res.status(201).json({ ...key, key: raw });
  }),
);

apiKeysRouter.delete(
  '/:keyId',
  requireRole('ADMIN', 'DEVELOPER'),
  asyncRoute(async (req, res) => {
    const project = await prisma.project.findFirst({
      where: { id: req.params.projectId, orgId: req.user!.orgId },
    });
    if (!project) throw new HttpError(404, 'Project not found');
    const key = await prisma.apiKey.findFirst({
      where: { id: req.params.keyId, projectId: project.id },
    });
    if (!key) throw new HttpError(404, 'API key not found');
    await prisma.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
    await audit(req, 'API_KEY_REVOKED', { projectId: project.id, metadata: { prefix: key.prefix } });
    res.status(204).end();
  }),
);
