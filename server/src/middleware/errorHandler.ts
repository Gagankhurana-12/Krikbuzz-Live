import type { NextFunction, Request, Response } from 'express';
import type { ApiResponse } from '../types/index.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

interface MongoDuplicateKeyError {
  code: number;
  keyPattern?: Record<string, unknown>;
}

function isMongoDuplicateKeyError(err: unknown): err is MongoDuplicateKeyError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

function isSyntaxJsonError(err: unknown): err is SyntaxError & { status?: number; body?: unknown } {
  return err instanceof SyntaxError && 'body' in err;
}

function isPayloadTooLargeError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: unknown }).type === 'entity.too.large'
  );
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Internal server error';
  let details: unknown;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (isMongoDuplicateKeyError(err)) {
    statusCode = 409;
    code = 'CONFLICT';
    message = 'A resource with this unique value already exists';
  } else if (isPayloadTooLargeError(err)) {
    statusCode = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request payload exceeds the maximum allowed size';
  } else if (isSyntaxJsonError(err)) {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Invalid JSON request body';
  }

  logger.error('Request error', {
    method: req.method,
    path: req.originalUrl,
    statusCode,
    code,
    error: err instanceof Error ? err.message : String(err),
    ...(env.NODE_ENV === 'development' && err instanceof Error ? { stack: err.stack } : {}),
  });

  const payload: ApiResponse = {
    success: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };

  res.status(statusCode).json(payload);
}
