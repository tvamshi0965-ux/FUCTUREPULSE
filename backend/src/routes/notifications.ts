import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncRoute, requireAuth } from '../middleware/auth';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

// GET /api/notifications — current user's notifications
notificationsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(50, Number(req.query.pageSize ?? 20));
    const unreadOnly = req.query.unread === 'true';
    const [rows, total, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { orgId: req.user!.orgId, ...(unreadOnly ? { readAt: null } : {}) },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.notification.count({ where: { orgId: req.user!.orgId, ...(unreadOnly ? { readAt: null } : {}) } }),
      prisma.notification.count({ where: { orgId: req.user!.orgId, readAt: null } }),
    ]);
    res.json({ notifications: rows, total, unread, page, pages: Math.ceil(total / pageSize) });
  }),
);

notificationsRouter.post(
  '/:id/read',
  asyncRoute(async (req, res) => {
    await prisma.notification.updateMany({
      where: { id: req.params.id, orgId: req.user!.orgId, readAt: null },
      data: { readAt: new Date() },
    });
    res.status(204).end();
  }),
);

notificationsRouter.post(
  '/read-all',
  asyncRoute(async (req, res) => {
    await prisma.notification.updateMany({
      where: { orgId: req.user!.orgId, readAt: null },
      data: { readAt: new Date() },
    });
    res.status(204).end();
  }),
);
