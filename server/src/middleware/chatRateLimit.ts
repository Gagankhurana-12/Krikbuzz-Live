import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/AppError.js';

export const CHAT_RATE_LIMIT_MAX_MESSAGES = 5;
export const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

/**
 * Abstract store interface so a Redis-backed distributed limiter can be dropped in
 * without modifying route handlers or controllers.
 */
export interface ChatRateLimitStore {
  consume(key: string, maxRequests: number, windowMs: number): Promise<RateLimitDecision>;
  reset(): void;
}

/**
 * Single-instance in-memory sliding-window store.
 * Note: for multi-instance deployments, replace with a Redis-backed store.
 */
class InMemorySlidingWindowStore implements ChatRateLimitStore {
  private readonly timestampsByKey = new Map<string, number[]>();

  async consume(key: string, maxRequests: number, windowMs: number): Promise<RateLimitDecision> {
    const now = Date.now();
    const cutoff = now - windowMs;

    const existing = this.timestampsByKey.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= maxRequests) {
      const oldest = active[0];
      const retryAfterMs = Math.max(1000, oldest + windowMs - now);
      this.timestampsByKey.set(key, active);
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        remaining: 0,
      };
    }

    active.push(now);
    this.timestampsByKey.set(key, active);

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, maxRequests - active.length),
    };
  }

  reset(): void {
    this.timestampsByKey.clear();
  }
}

export const chatRateLimitStore: ChatRateLimitStore = new InMemorySlidingWindowStore();

/**
 * Enforces max 5 chat messages per 10 seconds per authenticated userId.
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
    const decision = await chatRateLimitStore.consume(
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
