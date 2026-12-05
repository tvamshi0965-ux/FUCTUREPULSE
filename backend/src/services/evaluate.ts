import { createHash } from 'crypto';
import type { FlagEnvironmentConfig, TargetingRule, FlagType } from '@prisma/client';

export interface EvalContext {
  userId?: string;
  attributes?: Record<string, unknown>; // country, role, plan, deviceType, accountAgeDays, custom...*
}

export interface FlagVariantSnapshot {
  key: string;
  name: string;
  weight: number;
  payload: unknown;
}

export interface FlagSnapshot {
  key: string;
  name: string;
  description: string | null;
  type: FlagType;
  defaultValue: unknown;
  expiryDate: Date | null;
  environments: FlagEnvironmentConfig[];
  targetingRules: TargetingRule[];
  variants: FlagVariantSnapshot[];
}

// Deterministic sticky bucket: same user always lands in same % bucket per flag+env
export function bucketFor(flagKey: string, environment: string, userId: string): number {
  const digest = createHash('sha256').update(`${flagKey}:${environment}:${userId}`).digest();
  return digest.readUInt32BE(0) % 100;
}

// Pick a variant deterministically by weight.
export function pickVariant(variants: FlagVariantSnapshot[], flagKey: string, environment: string, userId: string) {
  if (!variants.length) return null;
  const total = variants.reduce((s, v) => s + v.weight, 0);
  if (total <= 0) return variants[0];
  const bucket = bucketFor(`${flagKey}:variant`, environment, userId) % total;
  let acc = 0;
  for (const v of variants) {
    acc += v.weight;
    if (bucket < acc) return v;
  }
  return variants[variants.length - 1];
}

type Operator = 'eq' | 'neq' | 'in' | 'contains' | 'exists' | 'gt' | 'lt';

function ruleMatches(rule: TargetingRule, ctx: EvalContext): boolean {
  const attrValue =
    rule.attribute === 'userId'
      ? ctx.userId
      : rule.attribute.startsWith('custom:')
        ? ctx.attributes?.[rule.attribute.slice(7)]
        : ctx.attributes?.[rule.attribute];

  const expected = rule.value as unknown;
  const num = (v: unknown) => (typeof v === 'number' ? v : Number(v));
  switch (rule.operator as Operator) {
    case 'exists':
      return attrValue !== undefined && attrValue !== null;
    case 'eq':
      return String(attrValue) === String(expected);
    case 'neq':
      return String(attrValue) !== String(expected);
    case 'in':
      return Array.isArray(expected) && expected.some((v) => String(v) === String(attrValue));
    case 'contains':
      return typeof attrValue === 'string' && typeof expected === 'string' && attrValue.includes(expected);
    case 'gt':
      return num(attrValue) > num(expected);
    case 'lt':
      return num(attrValue) < num(expected);
    default:
      return false;
  }
}

export interface EvalResult {
  enabled: boolean;
  reason:
    | 'KILL_SWITCH' | 'DISABLED' | 'EXPIRED' | 'TARGETED'
    | 'ROLLOUT' | 'NOT_IN_ROLLOUT' | 'NO_USER';
  rolloutPercentage: number;
  bucket?: number;
  variantKey?: string;
  value: unknown; // resolved payload: boolean for BOOLEAN flags, defaultValue/variant payload otherwise
}

function offValue(snapshot: FlagSnapshot): unknown {
  return snapshot.type === 'BOOLEAN' ? false : null;
}

function onValue(snapshot: FlagSnapshot, variant: FlagVariantSnapshot | null): unknown {
  if (variant?.payload !== undefined && variant?.payload !== null) return variant.payload;
  if (snapshot.defaultValue !== undefined && snapshot.defaultValue !== null) return snapshot.defaultValue;
  return snapshot.type === 'BOOLEAN' ? true : null;
}

/**
 * Evaluation order:
 *  1. kill switch / disabled / expired -> OFF
 *  2. enabled targeting rules (priority order) -> ON
 *  3. rollout % -> sticky bucket decides ON/OFF
 *  4. variants (if configured) pick deterministically among ON users
 */
export function evaluateFlag(
  snapshot: FlagSnapshot,
  environment: string,
  ctx: EvalContext = {},
): EvalResult {
  const base = { rolloutPercentage: 0, value: offValue(snapshot) };
  const config = snapshot.environments.find((e) => e.environment === environment);
  if (!config) return { ...base, enabled: false, reason: 'DISABLED' };
  if (config.killSwitch) return { ...base, enabled: false, reason: 'KILL_SWITCH', rolloutPercentage: config.rolloutPercentage };
  if (!config.enabled) return { ...base, enabled: false, reason: 'DISABLED', rolloutPercentage: config.rolloutPercentage };
  if (snapshot.expiryDate && snapshot.expiryDate < new Date()) {
    return { ...base, enabled: false, reason: 'EXPIRED', rolloutPercentage: config.rolloutPercentage };
  }

  const env = environment as TargetingRule['environment'];
  const rules = snapshot.targetingRules
    .filter((r) => r.environment === env && r.enabled)
    .sort((a, b) => a.priority - b.priority);

  const serve = (reason: EvalResult['reason'], bucket?: number): EvalResult => {
    const variant = ctx.userId ? pickVariant(snapshot.variants, snapshot.key, environment, ctx.userId) : null;
    return {
      enabled: true,
      reason,
      rolloutPercentage: config.rolloutPercentage,
      bucket,
      variantKey: variant?.key,
      value: onValue(snapshot, variant),
    };
  };

  for (const rule of rules) {
    if (ruleMatches(rule, ctx)) return serve('TARGETED');
  }

  if (!ctx.userId) {
    return serve(config.rolloutPercentage > 0 ? 'ROLLOUT' : 'ROLLOUT');
  }

  const bucket = bucketFor(snapshot.key, environment, ctx.userId);
  if (config.rolloutPercentage >= 100 || bucket < config.rolloutPercentage) {
    return serve('ROLLOUT', bucket);
  }
  return { ...base, enabled: false, reason: 'NOT_IN_ROLLOUT', rolloutPercentage: config.rolloutPercentage, bucket };
}
