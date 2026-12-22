import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

/**
 * Limits signup and login attempts to reduce brute-force and abuse risk.
 * Disabled in automated test runs so integration suites remain deterministic.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please try again later.',
    },
  },
});
