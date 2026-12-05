import type { NextFunction, Request, Response } from 'express';
import { verifyToken, type JwtPayload } from '../lib/jwt';
import { prisma } from '../lib/prisma';
import { createHash } from 'crypto';
import { hasPermission, type Permission } from '../lib/permissions';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: JwtPayload;
      apiKeyProjectId?: string;
    }
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  // body-parser JSON syntax errors
  if (typeof err === 'object' && err !== null && (err as any).type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body' });
  }
  if (err instanceof Error && err.name === 'ZodError') {
    return res.status(400).json({ error: 'Validation failed', details: (err as any).issues });
  }
  console.error('[error]', err);
  return res.status(500).json({ error: 'Internal server error' });
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(new HttpError(401, 'Missing bearer token'));
  }
  try {
    req.user = verifyToken(header.slice(7));
    next();
  } catch {
    next(new HttpError(401, 'Invalid or expired token'));
  }
}

const ROLE_RANK: Record<string, number> = {
  VIEWER: 0,
  DEVELOPER: 1,
  RELEASE_MANAGER: 2,
  DEVOPS_ENGINEER: 2,
  ADMIN: 3,
  SUPER_ADMIN: 4,
};

export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Not authenticated'));
    const rank = Math.max(...roles.map((r) => ROLE_RANK[r] ?? -1));
    if ((ROLE_RANK[req.user.role] ?? -1) < rank) {
      return next(new HttpError(403, 'Insufficient permissions'));
    }
    next();
  };
}

// Capability check — preferred over role rank for new routes.
export function requirePerm(perm: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Not authenticated'));
    if (!hasPermission(req.user.role, perm)) {
      return next(new HttpError(403, `Missing permission: ${perm}`));
    }
    next();
  };
}

// API-key auth for the public evaluation endpoint (/api/v1/eval/*)
export async function requireApiKey(req: Request, _res: Response, next: NextFunction) {
  const key = req.headers['x-api-key'] as string | undefined;
  if (!key) return next(new HttpError(401, 'Missing X-API-Key header'));
  const hash = createHash('sha256').update(key).digest('hex');
  const apiKey = await prisma.apiKey.findFirst({
    where: { keyHash: hash, revokedAt: null },
    include: { project: true },
  });
  if (!apiKey) return next(new HttpError(401, 'Invalid API key'));
  if (!apiKey.scopes.includes('eval:read')) {
    return next(new HttpError(403, 'API key lacks eval:read scope'));
  }
  prisma.apiKey.update({ where: { id: apiKey.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  req.apiKeyProjectId = apiKey.projectId;
  next();
}

export function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}
