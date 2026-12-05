import type { AdminRole, Role } from '@prisma/client';

export type AdminPermission =
  | 'admin:overview'
  | 'admin:users:read' | 'admin:users:write' | 'admin:users:delete'
  | 'admin:orgs:read' | 'admin:orgs:write'
  | 'admin:projects:read' | 'admin:projects:write'
  | 'admin:flags:read' | 'admin:flags:write' | 'admin:flags:killswitch'
  | 'admin:deployments:read' | 'admin:deployments:control'
  | 'admin:ai:read' | 'admin:ai:manage'
  | 'admin:k8s:read' | 'admin:k8s:manage'
  | 'admin:cicd:read' | 'admin:cicd:manage'
  | 'admin:monitoring:read'
  | 'admin:security:read' | 'admin:security:manage'
  | 'admin:audit:read'
  | 'admin:settings:read' | 'admin:settings:write'
  | 'admin:sessions:manage'
  | 'admin:notifications:read';

const ALL: AdminPermission[] = [
  'admin:overview',
  'admin:users:read', 'admin:users:write', 'admin:users:delete',
  'admin:orgs:read', 'admin:orgs:write',
  'admin:projects:read', 'admin:projects:write',
  'admin:flags:read', 'admin:flags:write', 'admin:flags:killswitch',
  'admin:deployments:read', 'admin:deployments:control',
  'admin:ai:read', 'admin:ai:manage',
  'admin:k8s:read', 'admin:k8s:manage',
  'admin:cicd:read', 'admin:cicd:manage',
  'admin:monitoring:read',
  'admin:security:read', 'admin:security:manage',
  'admin:audit:read',
  'admin:settings:read', 'admin:settings:write',
  'admin:sessions:manage',
  'admin:notifications:read',
];

const READ_ONLY: AdminPermission[] = ALL.filter((p) => p.endsWith(':read') || p === 'admin:overview' || p === 'admin:notifications:read');

const ROLE_PERMS: Record<AdminRole, Set<AdminPermission>> = {
  PLATFORM_ADMIN: new Set(ALL),
  SECURITY_ADMIN: new Set([
    'admin:overview', 'admin:users:read', 'admin:users:write', 'admin:security:read',
    'admin:security:manage', 'admin:audit:read', 'admin:sessions:manage',
    'admin:orgs:read', 'admin:projects:read', 'admin:flags:read',
    'admin:deployments:read', 'admin:monitoring:read', 'admin:notifications:read',
    'admin:settings:read', 'admin:cicd:read', 'admin:k8s:read', 'admin:ai:read',
  ]),
  DEVOPS_ADMIN: new Set([
    'admin:overview', 'admin:deployments:read', 'admin:deployments:control',
    'admin:flags:read', 'admin:flags:write', 'admin:flags:killswitch',
    'admin:k8s:read', 'admin:k8s:manage', 'admin:cicd:read', 'admin:cicd:manage',
    'admin:monitoring:read', 'admin:projects:read', 'admin:ai:read',
    'admin:notifications:read', 'admin:settings:read',
  ]),
  SUPPORT_ADMIN: new Set([
    'admin:overview', 'admin:users:read', 'admin:users:write',
    'admin:orgs:read', 'admin:projects:read', 'admin:flags:read',
    'admin:deployments:read', 'admin:monitoring:read', 'admin:security:read',
    'admin:audit:read', 'admin:notifications:read', 'admin:settings:read',
    'admin:ai:read', 'admin:k8s:read', 'admin:cicd:read',
  ]),
  READONLY_ADMIN: new Set(READ_ONLY),
};

export function isPlatformAdmin(user: { role: Role; adminRole: AdminRole | null } | null | undefined): boolean {
  if (!user) return false;
  return user.role === 'SUPER_ADMIN' || user.adminRole !== null;
}

export function hasAdminPermission(user: { role: Role; adminRole: AdminRole | null }, perm: AdminPermission): boolean {
  if (user.role === 'SUPER_ADMIN') return true;
  if (!user.adminRole) return false;
  return ROLE_PERMS[user.adminRole]?.has(perm) ?? false;
}

export function adminRolePermissions(role: AdminRole): AdminPermission[] {
  return [...(ROLE_PERMS[role] ?? [])];
}

export const ADMIN_PERMISSION_CATALOG: AdminPermission[] = ALL;
