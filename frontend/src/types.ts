export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'DEVOPS_ENGINEER' | 'DEVELOPER' | 'RELEASE_MANAGER' | 'VIEWER';
export type Environment = 'DEVELOPMENT' | 'TESTING' | 'STAGING' | 'PRODUCTION';
export type FlagType = 'BOOLEAN' | 'STRING' | 'NUMBER' | 'JSON';

export interface EnvConfig {
  id: string;
  environment: Environment;
  enabled: boolean;
  rolloutPercentage: number;
  killSwitch: boolean;
  scheduledAt: string | null;
}

export interface TargetingRule {
  id: string;
  environment: Environment;
  priority: number;
  attribute: string;
  operator: 'eq' | 'neq' | 'in' | 'contains' | 'exists';
  value: unknown;
  enabled: boolean;
}

export interface FlagVariant {
  id?: string;
  key: string;
  name: string;
  weight: number;
  payload?: unknown;
}

export interface FeatureFlag {
  id: string;
  projectId: string;
  key: string;
  name: string;
  description: string | null;
  type: FlagType;
  defaultValue: unknown;
  expiryDate: string | null;
  createdAt: string;
  environments: EnvConfig[];
  targetingRules: TargetingRule[];
  variants: FlagVariant[];
  deployments?: Deployment[];
  _count?: { deployments: number; exposures: number };
}

export interface DeploymentStage {
  id: string;
  stagePercentage: number;
  observationMinutes: number;
  status: 'PENDING' | 'IN_PROGRESS' | 'PASSED' | 'FAILED' | 'SKIPPED';
}

export interface RiskReport {
  id: string;
  score: number;
  level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  factors: { factor: string; weight: number; detail: string }[];
  recommendation: { suggestedStagePercentage: number; observationMinutes: number; mitigations: string[] };
  explanation: string | null;
  provider: string;
}

export interface Deployment {
  id: string;
  flagId?: string;
  environment: Environment;
  stagePercentage: number;
  status: 'IN_PROGRESS' | 'PAUSED' | 'PENDING_APPROVAL' | 'SCHEDULED' | 'COMPLETED' | 'FAILED' | 'ROLLED_BACK' | 'CANCELLED';
  healthStatus: 'HEALTHY' | 'DEGRADED' | 'CRITICAL' | 'UNKNOWN';
  requiresApproval: boolean;
  approvedAt: string | null;
  autoRollback: boolean;
  rollbackReason: string | null;
  rolledBackAt: string | null;
  pausedAt: string | null;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  startedBy?: { id: string; name: string; email: string } | null;
  flag?: { key: string } | null;
  stages?: DeploymentStage[];
  riskReport?: RiskReport | null;
}

export interface Experiment {
  id: string;
  name: string;
  description: string | null;
  hypothesis: string | null;
  status: 'DRAFT' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
  goalMetric: string;
  createdAt: string;
  variants: { id: string; key: string; name: string; weight: number }[];
  _count?: { exposures: number };
}

export interface Incident {
  id: string;
  title: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'CLOSED';
  summary: string | null;
  rootCause: string | null;
  project?: { id: string; name: string } | null;
  deployment?: { id: string; stagePercentage: number; environment: Environment } | null;
  createdAt: string;
}

export interface K8sCluster {
  id: string;
  name: string;
  server: string;
  namespace: string;
  status: 'HEALTHY' | 'UNREACHABLE' | 'UNKNOWN';
  lastSeenAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface PipelineRun {
  id: string;
  provider: string;
  externalId: string | null;
  commitSha: string | null;
  branch: string | null;
  status: 'QUEUED' | 'RUNNING' | 'SUCCESS' | 'FAILURE' | 'CANCELLED';
  stage: string | null;
  url: string | null;
  actor: string | null;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  type: string;
  severity: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  _count?: { flags: number; apiKeys: number };
}

export interface AuditLog {
  id: string;
  action: string;
  createdAt: string;
  user?: { id: string; name: string; email: string } | null;
  flag?: { id: string; key: string } | null;
  metadata: Record<string, unknown> | null;
}
