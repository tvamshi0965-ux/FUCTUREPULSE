import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './auth';
import { hasAdminPermission, isPlatformAdmin, type AdminPermission } from '../lib/adminPermissions';

/**
 * Platform-admin guard. Requires JWT auth (req.user populated) AND either
 * role=SUPER_ADMIN or an adminRole granting the requested permission.
 * Normal tenant users can never pass — enforced server-side only.
 */
export function requireAdmin(perm?: AdminPermission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Not authenticated'));
    const user = { role: req.user.role as any, adminRole: (req.user as any).adminRole ?? null };
    // req.user comes from JWT — adminRole must be re-fetched for freshness on
    // sensitive routes; callers that need it should use requireAdminFresh.
    if (!isPlatformAdmin(user)) {
      return next(new HttpError(403, 'Platform admin access required'));
    }
    if (perm && !hasAdminPermission(user, perm)) {
      return next(new HttpError(403, `Missing admin permission: ${perm}`));
    }
    next();
  };
}

/** Like requireAdmin but loads adminRole fresh from DB (for role changes). */
export function requireAdminFresh(perm?: AdminPermission) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) return next(new HttpError(401, 'Not authenticated'));
      const { prisma } = await import('../lib/prisma');
      const dbUser = await prisma.user.findUnique({
        where: { id: req.user.sub },
        select: { role: true, adminRole: true, status: true },
      });
      if (!dbUser || dbUser.status !== 'ACTIVE') {
        return next(new HttpError(403, 'Account suspended or not found'));
      }
      const user = { role: dbUser.role, adminRole: dbUser.adminRole };
      if (!isPlatformAdmin(user)) return next(new HttpError(403, 'Platform admin access required'));
      if (perm && !hasAdminPermission(user, perm)) {
        return next(new HttpError(403, `Missing admin permission: ${perm}`));
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
