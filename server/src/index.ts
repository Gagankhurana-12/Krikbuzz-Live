import { createServer } from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { registerJobs, stopJobs } from './jobs/index.js';
import { durableCommentaryWorker } from './services/durableCommentaryQueue.service.js';
import {
  ballBroadcaster,
  closeWebSocketServer,
  initializeWebSocketServer,
} from './sockets/index.js';
import { subscribeRedisEvents } from './sockets/redisPubSub.js';
import { logger } from './utils/logger.js';

let isShuttingDown = false;

async function bootstrap(): Promise<void> {
  const dbConnected = await connectDatabase();
  const redisConnected = await connectRedis();

  const app = createApp();
  const server = createServer(app);

  initializeWebSocketServer(server);

  if (redisConnected) {
    await subscribeRedisEvents({
      onBall: (ball) => ballBroadcaster.broadcastCommittedBall(ball, 'remote'),
      onChat: (message) => ballBroadcaster.broadcastChatMessage(message, 'remote'),
      onCommentary: (commentary) => ballBroadcaster.broadcastCommentary(commentary, 'remote'),
    });
    durableCommentaryWorker.start();
  }

  if (dbConnected) {
    await registerJobs();
  }

  server.listen(env.PORT, () => {
    logger.info('Krikbuzz Live server started', {
      port: env.PORT,
      environment: env.NODE_ENV,
      clientUrl: env.CLIENT_URL,
      redisConnected,
    });
  });

  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    logger.info('Graceful shutdown initiated', { signal });

    const forceExitTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    try {
      durableCommentaryWorker.stop();
      await stopJobs();
      await closeWebSocketServer();
      await disconnectRedis();

      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          logger.info('HTTP server closed');
          resolve();
        });
      });

      await disconnectDatabase();
      process.exit(0);
    } catch (error) {
      logger.error('Error during graceful shutdown', {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error: unknown) => {
  logger.error('Fatal startup error', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
