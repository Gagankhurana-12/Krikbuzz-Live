import { getRedisCommandClient, getRedisStatus, isRedisConfigured } from '../config/redis.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

export interface SharedRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

const ATOMIC_INCR_WITH_TTL_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
return { current, ttl }
`;

const inMemoryWindows = new Map<string, number[]>();

export function resetInMemoryRateLimits(): void {
  inMemoryWindows.clear();
}

function consumeInMemory(key: string, maxRequests: number, windowMs: number): SharedRateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;
  const active = (inMemoryWindows.get(key) ?? []).filter((ts) => ts > cutoff);

  if (active.length >= maxRequests) {
    const retryAfterMs = Math.max(1000, active[0] + windowMs - now);
    inMemoryWindows.set(key, active);
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      remaining: 0,
    };
  }

  active.push(now);
  inMemoryWindows.set(key, active);
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, maxRequests - active.length),
  };
}

/**
 * Shared atomic rate limiter.
 * - Uses atomic Redis Lua INCR+PEXPIRE across all backend instances when REDIS_URL is configured.
 * - Fails CLOSED with HTTP 503 if REDIS_URL is configured but Redis is temporarily unavailable
 *   (never silently drops to unlimited requests).
 * - Uses single-instance in-memory sliding window when REDIS_URL is not configured.
 */
export async function consumeSharedRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
): Promise<SharedRateLimitResult> {
  if (!isRedisConfigured()) {
    return consumeInMemory(key, maxRequests, windowMs);
  }

  const client = getRedisCommandClient();
  if (!client || getRedisStatus() !== 'ready') {
    logger.warn('Rate limiter failing closed because Redis is unavailable', { key });
    throw new AppError(
      'Service temporarily unavailable. Please try again shortly.',
      503,
      'RATE_LIMIT_UNAVAILABLE',
    );
  }

  try {
    const raw = (await client.eval(
      ATOMIC_INCR_WITH_TTL_LUA,
      1,
      `krikbuzz:rl:${key}`,
      String(windowMs),
    )) as [number, number];

    const current = Number(raw[0]);
    const ttlMs = Number(raw[1]);

    if (current > maxRequests) {
      const retryAfterSeconds = Math.ceil(Math.max(1000, ttlMs > 0 ? ttlMs : windowMs) / 1000);
      return {
        allowed: false,
        retryAfterSeconds,
        remaining: 0,
      };
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, maxRequests - current),
    };
  } catch (error) {
    logger.error('Redis rate limiter eval failed (failing closed)', {
      key,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new AppError(
      'Service temporarily unavailable. Please try again shortly.',
      503,
      'RATE_LIMIT_UNAVAILABLE',
    );
  }
}
