import type { Request } from 'express';
import { prisma } from '../lib/prisma';
import type { Prisma } from '@prisma/client';

export async function audit(
  req: Request,
  action: string,
  opts: {
    orgId?: string | null;
    projectId?: string | null;
    flagId?: string | null;
    deploymentId?: string | null;
    metadata?: Prisma.InputJsonValue;
  } = {},
) {
  await prisma.auditLog.create({
    data: {
      action,
      orgId: opts.orgId ?? req.user?.orgId ?? null,
      projectId: opts.projectId ?? null,
      flagId: opts.flagId ?? null,
      deploymentId: opts.deploymentId ?? null,
      userId: req.user?.sub ?? null,
      metadata: opts.metadata,
    },
  });
}
