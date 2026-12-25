import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

export type RedisConnectionStatus = 'disabled' | 'connecting' | 'ready' | 'degraded';

let commandClient: Redis | null = null;
let subscriberClient: Redis | null = null;
let status: RedisConnectionStatus = 'disabled';

function createClient(role: 'command' | 'subscriber', url: string): Redis {
  const client = new Redis(url, {
    connectTimeout: 5000,
    maxRetriesPerRequest: 1,
    lazyConnect: true,
    enableReadyCheck: true,
    retryStrategy(times: number) {
      if (times > 10) {
        return 5000;
      }
      return Math.min(200 * Math.pow(2, times), 5000);
    },
  });

  client.on('connect', () => {
    logger.info(`Redis ${role} connecting`);
  });

  client.on('ready', () => {
    if (role === 'command') {
      status = 'ready';
    }
    logger.info(`Redis ${role} ready`);
  });

  client.on('error', (error: unknown) => {
    if (role === 'command') {
      status = 'degraded';
    }
    logger.error(`Redis ${role} error`, {
      error: error instanceof Error ? error.message : String(error),
    });
  });

  client.on('close', () => {
    if (role === 'command' && env.REDIS_URL) {
      status = 'degraded';
    }
    logger.warn(`Redis ${role} connection closed`);
  });

  return client;
}

export function isRedisConfigured(): boolean {
  return Boolean(env.REDIS_URL && env.REDIS_URL.trim().length > 0);
}

export function getRedisStatus(): RedisConnectionStatus {
  if (!isRedisConfigured()) {
    return 'disabled';
  }
  return status;
}

export function getRedisCommandClient(): Redis | null {
  return commandClient;
}

export function getRedisSubscriberClient(): Redis | null {
  return subscriberClient;
}

export async function connectRedis(): Promise<boolean> {
  if (!isRedisConfigured()) {
    status = 'disabled';
    logger.info('Redis not configured; running in single-instance mode');
    return false;
  }

  const url = env.REDIS_URL!.trim();
  status = 'connecting';

  commandClient = createClient('command', url);
  subscriberClient = createClient('subscriber', url);

  try {
    await Promise.all([commandClient.connect(), subscriberClient.connect()]);
    status = 'ready';
    return true;
  } catch (error) {
    status = 'degraded';
    logger.warn('Unable to connect to Redis at startup; continuing in degraded mode', {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export async function disconnectRedis(): Promise<void> {
  const clients = [commandClient, subscriberClient].filter(
    (client): client is Redis => client !== null,
  );

  commandClient = null;
  subscriberClient = null;
  status = isRedisConfigured() ? 'degraded' : 'disabled';

  await Promise.all(
    clients.map(async (client) => {
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    }),
  );

  if (clients.length > 0) {
    logger.info('Redis connections closed');
  }
}
