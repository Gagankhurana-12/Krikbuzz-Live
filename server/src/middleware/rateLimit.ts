import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { consumeSharedRateLimit } from './sharedRateLimit.js';

const AUTH_RATE_LIMIT_MAX = 20;
const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Limits signup and login attempts across all backend instances when Redis is configured.
 * Disabled in automated test runs so integration suites remain deterministic.
 */
export async function authRateLimiter(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (env.NODE_ENV === 'test') {
    next();
    return;
  }

  try {
    const clientIp = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const decision = await consumeSharedRateLimit(
      `auth:${clientIp}`,
      AUTH_RATE_LIMIT_MAX,
      AUTH_RATE_LIMIT_WINDOW_MS,
    );

    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      next(
        new AppError(
          'Too many authentication attempts. Please try again later.',
          429,
          'RATE_LIMITED',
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
