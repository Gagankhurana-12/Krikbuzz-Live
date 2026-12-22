import type { Server as HttpServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { logger } from '../utils/logger.js';

let wss: WebSocketServer | null = null;

/**
 * Initializes the native `ws` WebSocket server shell.
 * Real-time match, prediction, and chat handlers will be registered in later phases.
 */
export function initializeWebSocketServer(httpServer: HttpServer): WebSocketServer {
  wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', () => {
    logger.info('WebSocket client connected');
  });

  wss.on('error', (error: unknown) => {
    logger.error('WebSocket server error', {
      error: error instanceof Error ? error.message : String(error),
    });
  });

  logger.info('WebSocket server initialized', { path: '/ws' });
  return wss;
}

export async function closeWebSocketServer(): Promise<void> {
  if (!wss) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    wss?.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      logger.info('WebSocket server closed');
      wss = null;
      resolve();
    });
  });
}
