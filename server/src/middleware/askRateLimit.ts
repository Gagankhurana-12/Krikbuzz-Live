import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/AppError.js';

export const ASK_RATE_LIMIT_MAX_REQUESTS = 5;
export const ASK_RATE_LIMIT_WINDOW_MS = 60_000;

const askTimestampsByUser = new Map<string, number[]>();

export function resetAskRateLimitStore(): void {
  askTimestampsByUser.clear();
}

/**
 * Per-user sliding window limiter for Ask the Match (max 5 questions / 60s).
 * Single-instance in-memory store; swap to Redis for multi-instance scaling.
 */
export function askRateLimiter(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    return;
  }

  const now = Date.now();
  const cutoff = now - ASK_RATE_LIMIT_WINDOW_MS;
  const key = `ask:${req.user.id}`;
  const active = (askTimestampsByUser.get(key) ?? []).filter((ts) => ts > cutoff);

  if (active.length >= ASK_RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSeconds = Math.ceil(
      Math.max(1000, active[0] + ASK_RATE_LIMIT_WINDOW_MS - now) / 1000,
    );
    res.setHeader('Retry-After', String(retryAfterSeconds));
    next(
      new AppError(
        `Rate limit exceeded. Maximum ${ASK_RATE_LIMIT_MAX_REQUESTS} questions per ${ASK_RATE_LIMIT_WINDOW_MS / 1000} seconds.`,
        429,
        'ASK_RATE_LIMITED',
        { retryAfterSeconds },
      ),
    );
    return;
  }

  active.push(now);
  askTimestampsByUser.set(key, active);
  next();
}
