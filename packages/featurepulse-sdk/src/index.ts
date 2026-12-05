/**
 * FeaturePulse SDK — zero-dependency client for flag evaluation.
 *
 * Features:
 *  - Single-flag and batch evaluation
 *  - In-memory cache with TTL + stale-on-error fallback
 *  - Deterministic user bucketing happens server-side
 *  - Safe defaults when the API is unreachable
 */

export interface FeaturePulseConfig {
  apiKey: string;
  baseUrl?: string;          // default https://app.featurepulse.dev or http://localhost:4000
  environment?: string;      // DEVELOPMENT | TESTING | STAGING | PRODUCTION
  cacheTtlMs?: number;       // default 30_000
  timeoutMs?: number;        // default 3_000
  fallback?: Record<string, unknown>; // per-flag fallback values
}

export interface EvalUser {
  userId?: string;
  attributes?: Record<string, unknown>;
}

export interface FlagResult {
  key: string;
  enabled: boolean;
  reason: string;
  value: unknown;
  variant: string | null;
  rolloutPercentage: number;
}

interface CacheEntry {
  result: FlagResult;
  expiresAt: number;
}

export class FeaturePulseClient {
  private config: Required<Omit<FeaturePulseConfig, 'fallback'>> & { fallback: Record<string, unknown> };
  private cache = new Map<string, CacheEntry>();
  private allFlagsCache: { data: Record<string, FlagResult>; expiresAt: number } | null = null;

  constructor(config: FeaturePulseConfig) {
    if (!config.apiKey) throw new Error('FeaturePulseClient requires apiKey');
    this.config = {
      apiKey: config.apiKey,
      baseUrl: (config.baseUrl ?? 'http://localhost:4000').replace(/\/$/, ''),
      environment: (config.environment ?? 'PRODUCTION').toUpperCase(),
      cacheTtlMs: config.cacheTtlMs ?? 30_000,
      timeoutMs: config.timeoutMs ?? 3_000,
      fallback: config.fallback ?? {},
    };
  }

  private async request(path: string, init?: RequestInit): Promise<any> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const res = await fetch(`${this.config.baseUrl}/api/v1/eval${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'X-API-Key': this.config.apiKey,
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
      });
      if (!res.ok) throw new Error(`FeaturePulse API ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /** Evaluate a single flag. Returns cached value when fresh; stale cache on network failure; fallback last. */
  async evaluate(key: string, user: EvalUser = {}, opts: { fresh?: boolean } = {}): Promise<FlagResult> {
    const cacheKey = `${this.config.environment}:${key}:${user.userId ?? ''}:${JSON.stringify(user.attributes ?? {})}`;
    const cached = this.cache.get(cacheKey);
    if (!opts.fresh && cached && cached.expiresAt > Date.now()) return cached.result;

    try {
      const qs = new URLSearchParams({ environment: this.config.environment });
      if (user.userId) qs.set('userId', user.userId);
      if (user.attributes) qs.set('attributes', JSON.stringify(user.attributes));
      const data = await this.request(`/flags/${encodeURIComponent(key)}?${qs}`);
      const result: FlagResult = {
        key: data.key,
        enabled: !!data.enabled,
        reason: data.reason,
        value: data.value,
        variant: data.variant ?? null,
        rolloutPercentage: data.rolloutPercentage ?? 0,
      };
      this.cache.set(cacheKey, { result, expiresAt: Date.now() + this.config.cacheTtlMs });
      return result;
    } catch {
      if (cached) return cached.result; // stale-while-error
      if (key in this.config.fallback) {
        return { key, enabled: !!this.config.fallback[key], reason: 'FALLBACK', value: this.config.fallback[key], variant: null, rolloutPercentage: 0 };
      }
      // Safe default: OFF for unknown flags during outages
      return { key, enabled: false, reason: 'UNAVAILABLE', value: false, variant: null, rolloutPercentage: 0 };
    }
  }

  /** Boolean convenience helper. */
  async isEnabled(key: string, user: EvalUser = {}, fallback = false): Promise<boolean> {
    const r = await this.evaluate(key, user);
    if (r.reason === 'UNAVAILABLE' || r.reason === 'FALLBACK') return fallback;
    return r.enabled;
  }

  /** Typed value helper — returns `value` when enabled, else fallback. */
  async getValue<T = unknown>(key: string, user: EvalUser = {}, fallback?: T): Promise<T | unknown> {
    const r = await this.evaluate(key, user);
    if (!r.enabled) return fallback !== undefined ? fallback : r.value;
    return r.value;
  }

  /** Bootstrap all flags for a user in one call (used at app start). */
  async bootstrap(user: EvalUser = {}): Promise<Record<string, FlagResult>> {
    if (this.allFlagsCache && this.allFlagsCache.expiresAt > Date.now()) {
      return this.allFlagsCache.data;
    }
    try {
      const data = await this.request('/batch', {
        method: 'POST',
        body: JSON.stringify({
          environment: this.config.environment,
          userId: user.userId,
          attributes: user.attributes,
        }),
      });
      this.allFlagsCache = { data: data.flags, expiresAt: Date.now() + this.config.cacheTtlMs };
      return data.flags;
    } catch {
      return this.allFlagsCache?.data ?? {};
    }
  }

  /** Expose all cached entries (diagnostics). */
  getCacheSize(): number {
    return this.cache.size;
  }

  /** Drop all cached state (e.g. after detecting a change event). */
  invalidate(): void {
    this.cache.clear();
    this.allFlagsCache = null;
  }
}

export default FeaturePulseClient;
