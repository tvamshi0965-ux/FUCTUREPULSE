import { redis, redisReady, cacheKey, INVALIDATE_CHANNEL, FLAG_CACHE_PREFIX } from '../lib/redis';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import type { FlagSnapshot } from './evaluate';
import type { Environment } from '@prisma/client';

let pub: ReturnType<typeof redis.duplicate> | null = null;

export function initFlagBus() {
  pub = redis.duplicate();
  pub.on('error', () => {});
}

// Publish invalidation so every backend instance drops its cached copy.
export async function invalidateFlag(projectKey: string, flagKey: string, environment?: Environment) {
  if (!redisReady()) return; // cache is best-effort; DB is source of truth
  try {
    if (environment) {
      await redis.del(cacheKey(projectKey, flagKey, environment));
    } else {
      // delete all env variants via scan
      const stream = redis.scanStream({ match: `${FLAG_CACHE_PREFIX}${projectKey}:${flagKey}:*`, count: 100 });
      for await (const keys of stream) {
        if (keys.length) await redis.del(...keys);
      }
    }
    await pub?.publish(INVALIDATE_CHANNEL, JSON.stringify({ projectKey, flagKey, environment }));
  } catch {
    // cache is best-effort; DB is source of truth
  }
}

// On boot / on invalidation message: drop local cache entries.
export function subscribeInvalidations() {
  if (!redisReady()) return;
  const sub = redis.duplicate();
  sub.on('error', () => {});
  sub.subscribe(INVALIDATE_CHANNEL, (err) => {
    if (err) console.warn('[redis] subscribe failed:', err.message);
  });
  sub.on('message', async (_ch, msg) => {
    try {
      const { projectKey, flagKey, environment } = JSON.parse(msg);
      if (environment) {
        await redis.del(cacheKey(projectKey, flagKey, environment));
      } else {
        const keys = await redis.keys(`${FLAG_CACHE_PREFIX}${projectKey}:${flagKey}:*`);
        if (keys.length) await redis.del(...keys);
      }
    } catch {}
  });
}

export async function getFlagSnapshot(projectKey: string, flagKey: string, environment: Environment): Promise<FlagSnapshot | null> {
  const key = cacheKey(projectKey, flagKey, environment);
  if (redisReady()) {
    try {
      const cached = await redis.get(key);
      if (cached) return JSON.parse(cached) as FlagSnapshot;
    } catch {}
  }

  const project = await prisma.project.findUnique({ where: { id: projectKey } });
  const flag = project
    ? await prisma.featureFlag.findUnique({
        where: { projectId_key: { projectId: project.id, key: flagKey } },
        include: { environments: true, targetingRules: true, variants: true },
      })
    : null;

  if (!flag) return null;

  const snapshot: FlagSnapshot = {
    key: flag.key,
    name: flag.name,
    description: flag.description,
    type: flag.type,
    defaultValue: flag.defaultValue,
    expiryDate: flag.expiryDate,
    environments: flag.environments,
    targetingRules: flag.targetingRules,
    variants: flag.variants.map((v) => ({ key: v.key, name: v.name, weight: v.weight, payload: v.payload })),
  };

  if (redisReady()) {
    try {
      await redis.set(key, JSON.stringify(snapshot), 'EX', env.FLAG_CACHE_TTL);
    } catch {}
  }
  return snapshot;
}
