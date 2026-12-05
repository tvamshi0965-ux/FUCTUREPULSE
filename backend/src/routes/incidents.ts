import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncRoute, HttpError, requireAuth, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { notify } from '../services/notify';

export const incidentsRouter = Router();
incidentsRouter.use(requireAuth);

incidentsRouter.get(
  '/',
  requirePerm('incidents:read'),
  asyncRoute(async (req, res) => {
    const status = req.query.status as string | undefined;
    const incidents = await prisma.incident.findMany({
      where: { orgId: req.user!.orgId, ...(status ? { status } : {}) },
      include: {
        project: { select: { id: true, name: true } },
        deployment: { select: { id: true, stagePercentage: true, environment: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(incidents);
  }),
);

incidentsRouter.post(
  '/',
  requirePerm('incidents:write'),
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        title: z.string().min(1).max(300),
        severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
        summary: z.string().max(2000).optional(),
        projectId: z.string().uuid().optional(),
        deploymentId: z.string().uuid().optional(),
      })
      .parse(req.body);
    if (body.projectId) {
      const p = await prisma.project.findFirst({ where: { id: body.projectId, orgId: req.user!.orgId } });
      if (!p) throw new HttpError(404, 'Project not found');
    }
    const incident = await prisma.incident.create({
      data: {
        orgId: req.user!.orgId,
        projectId: body.projectId ?? null,
        deploymentId: body.deploymentId ?? null,
        title: body.title,
        severity: body.severity,
        summary: body.summary ?? null,
        timeline: [{ at: new Date().toISOString(), event: 'CREATED', detail: body.summary ?? '' }],
      },
    });
    await audit(req, 'INCIDENT_CREATED', { projectId: body.projectId, metadata: { title: body.title, severity: body.severity } });
    await notify(req.user!.orgId, 'INCIDENT_OPENED', { title: `Incident: ${body.title}`, body: body.summary });
    res.status(201).json(incident);
  }),
);

incidentsRouter.patch(
  '/:id',
  requirePerm('incidents:write'),
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        status: z.enum(['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED']).optional(),
        severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
        summary: z.string().max(2000).optional(),
        rootCause: z.string().max(2000).optional(),
        note: z.string().max(500).optional(), // appended to timeline
      })
      .parse(req.body);
    const incident = await prisma.incident.findFirst({ where: { id: req.params.id, orgId: req.user!.orgId } });
    if (!incident) throw new HttpError(404, 'Incident not found');

    const timeline = [...((incident.timeline as any[]) ?? [])];
    if (body.note || body.status) {
      timeline.push({ at: new Date().toISOString(), event: body.status ? `STATUS_${body.status}` : 'NOTE', detail: body.note ?? '' });
    }
    const updated = await prisma.incident.update({
      where: { id: incident.id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.severity ? { severity: body.severity } : {}),
        ...(body.summary !== undefined ? { summary: body.summary } : {}),
        ...(body.rootCause !== undefined ? { rootCause: body.rootCause } : {}),
        ...(body.status === 'RESOLVED' || body.status === 'CLOSED' ? { resolvedAt: new Date() } : {}),
        timeline,
      },
    });
    await audit(req, 'INCIDENT_UPDATED', { projectId: incident.projectId, metadata: { id: incident.id, status: body.status } });
    res.json(updated);
  }),
);
