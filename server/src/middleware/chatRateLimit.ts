import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/AppError.js';
import {
  consumeSharedRateLimit,
  resetInMemoryRateLimits,
} from './sharedRateLimit.js';

export const CHAT_RATE_LIMIT_MAX_MESSAGES = 5;
export const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;

export const chatRateLimitStore = {
  reset: resetInMemoryRateLimits,
};

/**
 * Enforces max 5 chat messages per 10 seconds per authenticated userId.
 * Uses Redis-backed atomic counters when REDIS_URL is configured (shared across instances).
 * Runs BEFORE moderation so rejected moderation attempts cannot bypass rate limits.
 */
export async function chatRateLimiter(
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
      `chat:${req.user.id}`,
      CHAT_RATE_LIMIT_MAX_MESSAGES,
      CHAT_RATE_LIMIT_WINDOW_MS,
    );

    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      next(
        new AppError(
          `Rate limit exceeded. Maximum ${CHAT_RATE_LIMIT_MAX_MESSAGES} messages per ${CHAT_RATE_LIMIT_WINDOW_MS / 1000} seconds.`,
          429,
          'CHAT_RATE_LIMITED',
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
