import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/AppError.js';
import {
  consumeSharedRateLimit,
  resetInMemoryRateLimits,
} from './sharedRateLimit.js';

export const ASK_RATE_LIMIT_MAX_REQUESTS = 5;
export const ASK_RATE_LIMIT_WINDOW_MS = 60_000;

export function resetAskRateLimitStore(): void {
  resetInMemoryRateLimits();
}

/**
 * Per-user rate limiter for Ask the Match (max 5 questions / 60s).
 * Uses Redis-backed atomic counters when REDIS_URL is configured (shared across instances).
 */
export async function askRateLimiter(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!req.user) {
    next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    return;
  }

  try {
    const decision = await consumeSharedRateLimit(
      `ask:${req.user.id}`,
      ASK_RATE_LIMIT_MAX_REQUESTS,
      ASK_RATE_LIMIT_WINDOW_MS,
    );

    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      next(
        new AppError(
          `Rate limit exceeded. Maximum ${ASK_RATE_LIMIT_MAX_REQUESTS} questions per ${ASK_RATE_LIMIT_WINDOW_MS / 1000} seconds.`,
          429,
          'ASK_RATE_LIMITED',
          { retryAfterSeconds: decision.retryAfterSeconds },
        ),
      );
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
}
