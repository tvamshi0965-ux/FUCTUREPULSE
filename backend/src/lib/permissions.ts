import type { Role } from '@prisma/client';

// Capability-based RBAC. Roles map to sets of permissions; routes check
// requirePerm('deployments:approve') etc. SUPER_ADMIN bypasses everything.
export type Permission =
  | 'flags:read' | 'flags:write' | 'flags:delete'
  | 'targeting:write'
  | 'deployments:read' | 'deployments:write' | 'deployments:approve' | 'deployments:rollback'
  | 'experiments:read' | 'experiments:write'
  | 'ai:read' | 'ai:run'
  | 'k8s:read' | 'k8s:manage'
  | 'cicd:read' | 'cicd:manage'
  | 'monitoring:read' | 'monitoring:manage'
  | 'incidents:read' | 'incidents:write'
  | 'notifications:read'
  | 'integrations:read' | 'integrations:manage'
  | 'apikeys:manage'
  | 'team:read' | 'team:manage'
  | 'projects:write' | 'projects:delete'
  | 'audit:read';

const ALL_READ: Permission[] = [
  'flags:read', 'deployments:read', 'experiments:read', 'ai:read',
  'k8s:read', 'cicd:read', 'monitoring:read', 'incidents:read',
  'notifications:read', 'integrations:read', 'team:read', 'audit:read',
];

const ROLE_PERMISSIONS: Record<Role, Set<Permission>> = {
  SUPER_ADMIN: new Set([
    'flags:read', 'flags:write', 'flags:delete', 'targeting:write',
    'deployments:read', 'deployments:write', 'deployments:approve', 'deployments:rollback',
    'experiments:read', 'experiments:write', 'ai:read', 'ai:run',
    'k8s:read', 'k8s:manage', 'cicd:read', 'cicd:manage',
    'monitoring:read', 'monitoring:manage', 'incidents:read', 'incidents:write',
    'notifications:read', 'integrations:read', 'integrations:manage',
    'apikeys:manage', 'team:read', 'team:manage',
    'projects:write', 'projects:delete', 'audit:read',
  ]),
  ADMIN: new Set([
    ...ALL_READ,
    'flags:read', 'flags:write', 'flags:delete', 'targeting:write',
    'deployments:read', 'deployments:write', 'deployments:approve', 'deployments:rollback',
    'experiments:read', 'experiments:write', 'ai:read', 'ai:run',
    'k8s:read', 'k8s:manage', 'cicd:read', 'cicd:manage',
    'monitoring:read', 'monitoring:manage', 'incidents:read', 'incidents:write',
    'integrations:read', 'integrations:manage',
    'apikeys:manage', 'team:read', 'team:manage',
    'projects:write', 'projects:delete',
  ]),
  DEVOPS_ENGINEER: new Set([
    ...ALL_READ,
    'flags:read', 'flags:write', 'targeting:write',
    'deployments:read', 'deployments:write', 'deployments:rollback',
    'experiments:read',
    'k8s:read', 'k8s:manage', 'cicd:read', 'cicd:manage',
    'monitoring:read', 'monitoring:manage', 'incidents:read', 'incidents:write',
    'integrations:read', 'integrations:manage',
    'apikeys:manage', 'projects:write',
  ]),
  DEVELOPER: new Set([
    ...ALL_READ,
    'flags:read', 'flags:write', 'targeting:write',
    'deployments:read', 'deployments:write',
    'experiments:read', 'experiments:write', 'ai:read', 'ai:run',
    'incidents:read',
    'projects:write',
  ]),
  RELEASE_MANAGER: new Set([
    ...ALL_READ,
    'deployments:read', 'deployments:approve', 'deployments:rollback',
    'ai:read', 'ai:run',
    'monitoring:read', 'incidents:read', 'incidents:write',
    'cicd:read', 'k8s:read',
    'experiments:read', 'flags:read',
  ]),
  VIEWER: new Set(ALL_READ),
};

export function hasPermission(role: Role, perm: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(perm) ?? false;
}

export function roleLabel(role: Role): string {
  return {
    SUPER_ADMIN: 'Super Admin',
    ADMIN: 'Org Admin',
    DEVOPS_ENGINEER: 'DevOps Engineer',
    DEVELOPER: 'Developer',
    RELEASE_MANAGER: 'Release Manager',
    VIEWER: 'Viewer',
  }[role];
}
