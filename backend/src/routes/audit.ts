import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth } from '../middleware/auth';

export const auditRouter = Router({ mergeParams: true });
auditRouter.use(requireAuth);

// GET /projects/:projectId/audit-logs?action=&userId=&from=&to=&page=&pageSize=
auditRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const project = await prisma.project.findFirst({
      where: { id: req.params.projectId, orgId: req.user!.orgId },
    });
    if (!project) throw new HttpError(404, 'Project not found');

    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25)));

    const where: any = {
      OR: [{ projectId: project.id }, { orgId: project.orgId, projectId: null }],
    };
    if (req.query.action) where.action = { contains: req.query.action as string, mode: 'insensitive' };
    if (req.query.userId) where.userId = req.query.userId;
    if (req.query.search) {
      where.OR = undefined;
      where.AND = [
        { OR: [{ projectId: project.id }, { orgId: project.orgId, projectId: null }] },
        {
          OR: [
            { action: { contains: req.query.search as string, mode: 'insensitive' } },
            { user: { email: { contains: req.query.search as string, mode: 'insensitive' } } },
            { user: { name: { contains: req.query.search as string, mode: 'insensitive' } } },
          ],
        },
      ];
    }
    if (req.query.from || req.query.to) {
      where.createdAt = {
        ...(req.query.from ? { gte: new Date(req.query.from as string) } : {}),
        ...(req.query.to ? { lte: new Date(req.query.to as string) } : {}),
      };
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true } },
          flag: { select: { id: true, key: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.auditLog.count({ where }),
    ]);

    res.json({ logs, total, page, pageSize, pages: Math.ceil(total / pageSize) });
  }),
);
