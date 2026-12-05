import Redis from 'ioredis';
import { env } from '../config/env';

// Redis is used for flag-state caching + pub/sub invalidation.
// If Redis is unavailable we degrade gracefully to DB reads.
export const redis = new Redis(env.REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: 2,
  retryStrategy: (times) => Math.min(times * 200, 2000),
});

redis.on('error', (err) => {
  console.warn('[redis] connection error:', err.message);
});

// True only while Redis is usable — callers skip cache ops when false so
// requests don't stall on reconnect backoff.
export function redisReady() {
  return redis.status === 'ready';
}

export const FLAG_CACHE_PREFIX = 'fp:flag:';
export const INVALIDATE_CHANNEL = 'fp:invalidate';

export function cacheKey(projectKey: string, flagKey: string, environment: string) {
  return `${FLAG_CACHE_PREFIX}${projectKey}:${flagKey}:${environment}`;
}
