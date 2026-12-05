import type { Request } from 'express';
import { prisma } from '../lib/prisma';
import type { Notification } from '@prisma/client';

export type NotifyEvent =
  | 'DEPLOYMENT_STARTED' | 'DEPLOYMENT_COMPLETED' | 'DEPLOYMENT_FAILED'
  | 'CANARY_PAUSED' | 'CANARY_RESUMED' | 'ROLLBACK_TRIGGERED'
  | 'HIGH_RISK_DETECTED' | 'FLAG_CHANGED' | 'PRODUCTION_APPROVAL_REQUIRED'
  | 'K8S_HEALTH_FAILURE' | 'PIPELINE_FAILED' | 'INCIDENT_OPENED';

const SEVERITY: Partial<Record<NotifyEvent, 'INFO' | 'WARNING' | 'CRITICAL'>> = {
  ROLLBACK_TRIGGERED: 'CRITICAL',
  DEPLOYMENT_FAILED: 'CRITICAL',
  HIGH_RISK_DETECTED: 'WARNING',
  PRODUCTION_APPROVAL_REQUIRED: 'WARNING',
  K8S_HEALTH_FAILURE: 'WARNING',
  PIPELINE_FAILED: 'WARNING',
  INCIDENT_OPENED: 'CRITICAL',
};

/**
 * Creates in-app notifications for org members (filtered by preferences)
 * and fans out to configured webhook channels.
 */
export async function notify(
  orgId: string | null | undefined,
  event: NotifyEvent,
  opts: { title: string; body?: string; link?: string; projectId?: string; userId?: string } = { title: '' },
) {
  try {
    // In-app notifications for all org users who haven't disabled this event.
    // Platform-level events (orgId null) go to platform administrators.
    const users = orgId
      ? await prisma.user.findMany({ where: { orgId, status: 'ACTIVE' }, select: { id: true } })
      : await prisma.user.findMany({
          where: { status: 'ACTIVE', OR: [{ role: 'SUPER_ADMIN' }, { adminRole: { not: null } }] },
          select: { id: true },
        });
    const disabled = await prisma.notificationPreference.findMany({
      where: { event, enabled: false, channel: 'in_app' },
      select: { userId: true },
    });
    const disabledSet = new Set(disabled.map((d) => d.userId));

    const rows = users
      .filter((u) => !disabledSet.has(u.id))
      .map((u) => ({
        orgId: orgId ?? null,
        userId: u.id,
        type: event,
        severity: SEVERITY[event] ?? 'INFO',
        title: opts.title,
        body: opts.body ?? null,
        link: opts.link ?? null,
      }));
    if (rows.length) await prisma.notification.createMany({ data: rows });

    // Webhook fan-out (fire-and-forget)
    const hooks = await prisma.integrationConfig.findMany({
      where: { type: 'webhook', enabled: true, ...(orgId ? {} : {}) },
    });
    for (const hook of hooks) {
      const url = (hook.config as any)?.url;
      if (!url) continue;
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, ...opts, orgId, at: new Date().toISOString() }),
      }).catch(() => {});
    }
  } catch (err) {
    console.warn('[notify] failed:', err);
  }
}

export function auditReqUserId(req: Request): string | null {
  return req.user?.sub ?? null;
}
