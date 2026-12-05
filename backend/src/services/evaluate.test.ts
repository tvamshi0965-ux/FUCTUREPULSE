import { evaluateFlag, bucketFor, type FlagSnapshot } from './evaluate';
import type { FlagEnvironmentConfig, TargetingRule } from '@prisma/client';

function envCfg(overrides: Partial<FlagEnvironmentConfig> = {}): FlagEnvironmentConfig {
  return {
    id: 'e1',
    flagId: 'f1',
    environment: 'PRODUCTION',
    enabled: true,
    rolloutPercentage: 100,
    killSwitch: false,
    scheduledAt: null,
    updatedAt: new Date(),
    ...overrides,
  } as FlagEnvironmentConfig;
}

function rule(overrides: Partial<TargetingRule> = {}): TargetingRule {
  return {
    id: 'r1',
    flagId: 'f1',
    environment: 'PRODUCTION',
    priority: 0,
    attribute: 'country',
    operator: 'eq',
    value: 'US',
    enabled: true,
    createdAt: new Date(),
    ...overrides,
  } as TargetingRule;
}

const base: FlagSnapshot = {
  key: 'new-ui',
  name: 'New UI',
  description: null,
  type: 'BOOLEAN',
  defaultValue: null,
  expiryDate: null,
  environments: [envCfg()],
  targetingRules: [],
  variants: [],
};

describe('bucketFor', () => {
  it('is deterministic', () => {
    expect(bucketFor('f', 'PRODUCTION', 'u1')).toBe(bucketFor('f', 'PRODUCTION', 'u1'));
  });
  it('stays within 0-99', () => {
    for (let i = 0; i < 50; i++) {
      const b = bucketFor('f', 'PRODUCTION', `user-${i}`);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(100);
    }
  });
  it('differs across users', () => {
    const buckets = new Set(Array.from({ length: 100 }, (_, i) => bucketFor('f', 'PRODUCTION', `u${i}`)));
    expect(buckets.size).toBeGreaterThan(50); // well distributed
  });
});

describe('evaluateFlag', () => {
  it('returns OFF when no env config exists', () => {
    const snap = { ...base, environments: [] };
    expect(evaluateFlag(snap, 'STAGING', { userId: 'u' }).enabled).toBe(false);
  });

  it('kill switch forces OFF even at 100%', () => {
    const snap = { ...base, environments: [envCfg({ killSwitch: true })] };
    const r = evaluateFlag(snap, 'PRODUCTION', { userId: 'u' });
    expect(r.enabled).toBe(false);
    expect(r.reason).toBe('KILL_SWITCH');
  });

  it('disabled flag returns OFF', () => {
    const snap = { ...base, environments: [envCfg({ enabled: false })] };
    expect(evaluateFlag(snap, 'PRODUCTION', { userId: 'u' }).enabled).toBe(false);
  });

  it('targeting rule match forces ON regardless of rollout', () => {
    const snap = { ...base, environments: [envCfg({ rolloutPercentage: 0 })], targetingRules: [rule()] };
    const r = evaluateFlag(snap, 'PRODUCTION', { userId: 'u', attributes: { country: 'US' } });
    expect(r.enabled).toBe(true);
    expect(r.reason).toBe('TARGETED');
  });

  it('non-matching rule falls through to rollout', () => {
    const snap = { ...base, environments: [envCfg({ rolloutPercentage: 100 })], targetingRules: [rule()] };
    const r = evaluateFlag(snap, 'PRODUCTION', { userId: 'u', attributes: { country: 'DE' } });
    expect(r.enabled).toBe(true);
    expect(r.reason).toBe('ROLLOUT');
  });

  it('100% rollout serves everyone', () => {
    const snap = { ...base, environments: [envCfg({ rolloutPercentage: 100 })] };
    for (let i = 0; i < 20; i++) {
      expect(evaluateFlag(snap, 'PRODUCTION', { userId: `u${i}` }).enabled).toBe(true);
    }
  });

  it('0% rollout serves nobody (without rules)', () => {
    const snap = { ...base, environments: [envCfg({ rolloutPercentage: 0 })] };
    expect(evaluateFlag(snap, 'PRODUCTION', { userId: 'u' }).enabled).toBe(false);
  });

  it('partial rollout is sticky and roughly proportional', () => {
    const snap = { ...base, environments: [envCfg({ rolloutPercentage: 30 })] };
    let on = 0;
    const N = 1000;
    for (let i = 0; i < N; i++) {
      if (evaluateFlag(snap, 'PRODUCTION', { userId: `user-${i}` }).enabled) on++;
      // same user always same result
      expect(evaluateFlag(snap, 'PRODUCTION', { userId: `user-${i}` }).enabled)
        .toBe(evaluateFlag(snap, 'PRODUCTION', { userId: `user-${i}` }).enabled);
    }
    expect(on / N).toBeGreaterThan(0.2);
    expect(on / N).toBeLessThan(0.4);
  });

  it('operator "in" matches array values', () => {
    const snap = {
      ...base,
      environments: [envCfg({ rolloutPercentage: 0 })],
      targetingRules: [rule({ attribute: 'country', operator: 'in', value: ['US', 'CA'] })],
    };
    expect(evaluateFlag(snap, 'PRODUCTION', { userId: 'u', attributes: { country: 'CA' } }).enabled).toBe(true);
    expect(evaluateFlag(snap, 'PRODUCTION', { userId: 'u', attributes: { country: 'FR' } }).enabled).toBe(false);
  });

  it('custom attributes work via custom: prefix', () => {
    const snap = {
      ...base,
      environments: [envCfg({ rolloutPercentage: 0 })],
      targetingRules: [rule({ attribute: 'custom:betaTester', operator: 'eq', value: 'true' })],
    };
    expect(evaluateFlag(snap, 'PRODUCTION', { userId: 'u', attributes: { betaTester: 'true' } }).enabled).toBe(true);
  });

  it('disabled rules are ignored', () => {
    const snap = {
      ...base,
      environments: [envCfg({ rolloutPercentage: 0 })],
      targetingRules: [rule({ enabled: false })],
    };
    expect(evaluateFlag(snap, 'PRODUCTION', { userId: 'u', attributes: { country: 'US' } }).enabled).toBe(false);
  });

  it('rules for other environments are ignored', () => {
    const snap = {
      ...base,
      environments: [envCfg({ environment: 'STAGING' as any, rolloutPercentage: 0 })],
      targetingRules: [rule({ environment: 'PRODUCTION' })],
    };
    expect(evaluateFlag(snap, 'STAGING', { userId: 'u', attributes: { country: 'US' } }).enabled).toBe(false);
  });
});
