import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { getRedisStatus, isRedisConfigured } from '../config/redis.js';
import { demoSimulator } from '../services/demoSimulator.service.js';
import { getHealthStatus } from '../services/health.service.js';
import { ballBroadcaster } from '../sockets/ballBroadcaster.js';
import { getInstanceId } from '../sockets/redisPubSub.js';

/**
 * Preserves exact Phase 0 health contract: { "status": "ok" }
 */
export function healthController(_req: Request, res: Response): void {
  res.status(200).json(getHealthStatus());
}

/**
 * Liveness probe: confirms the Node.js process is alive and responsive.
 */
export function livenessController(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
  });
}

/**
 * Readiness probe: verifies dependencies (MongoDB, and Redis if configured)
 * without exposing connection URIs, credentials, or stack traces.
 */
export function readinessController(_req: Request, res: Response): void {
  const mongoConnected = mongoose.connection.readyState === 1;
  const redisStatus = getRedisStatus();
  const redisReady = !isRedisConfigured() || redisStatus === 'ready';
  const ready = mongoConnected && redisReady;

  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'degraded',
    instanceId: getInstanceId(),
    uptimeSeconds: Math.round(process.uptime()),
    dependencies: {
      mongodb: mongoConnected ? 'connected' : 'disconnected',
      redis: redisStatus,
    },
    metrics: {
      wsSubscribers: ballBroadcaster.getSubscriberCount(),
      simulatorActive: demoSimulator.isActive(),
    },
  });
}
