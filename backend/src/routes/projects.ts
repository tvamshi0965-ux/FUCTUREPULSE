import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth } from '../middleware/auth';
import { audit } from '../services/audit';

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

const createSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
});

function assertOrg(req: { user?: { orgId: string } }, orgId: string) {
  if (req.user!.orgId !== orgId) throw new HttpError(403, 'Cross-org access denied');
}

projectsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const projects = await prisma.project.findMany({
      where: { orgId: req.user!.orgId },
      include: { _count: { select: { flags: true, apiKeys: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json(projects);
  }),
);

projectsRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    if (req.user!.role === 'VIEWER') throw new HttpError(403, 'Viewers cannot create projects');
    const body = createSchema.parse(req.body);
    const project = await prisma.project.create({
      data: { orgId: req.user!.orgId, name: body.name, description: body.description },
    });
    await audit(req, 'PROJECT_CREATED', { projectId: project.id, metadata: { name: project.name } });
    res.status(201).json(project);
  }),
);

projectsRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, orgId: req.user!.orgId },
      include: { flags: { include: { environments: true } } },
    });
    if (!project) throw new HttpError(404, 'Project not found');
    res.json(project);
  }),
);

projectsRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    if (req.user!.role === 'VIEWER') throw new HttpError(403, 'Insufficient permissions');
    const body = createSchema.partial().parse(req.body);
    const project = await prisma.project.findFirst({ where: { id: req.params.id, orgId: req.user!.orgId } });
    if (!project) throw new HttpError(404, 'Project not found');
    const updated = await prisma.project.update({ where: { id: project.id }, data: body });
    await audit(req, 'PROJECT_UPDATED', { projectId: project.id, metadata: body });
    res.json(updated);
  }),
);

projectsRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    if (req.user!.role !== 'ADMIN') throw new HttpError(403, 'Only admins can delete projects');
    const project = await prisma.project.findFirst({ where: { id: req.params.id, orgId: req.user!.orgId } });
    if (!project) throw new HttpError(404, 'Project not found');
    await prisma.project.delete({ where: { id: project.id } });
    await audit(req, 'PROJECT_DELETED', { metadata: { name: project.name } });
    res.status(204).end();
  }),
);

export { assertOrg };
