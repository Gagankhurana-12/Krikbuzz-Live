import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { BallModel } from '../models/ball.model.js';
import { MatchModel } from '../models/match.model.js';
import type { WsErrorEvent } from '../types/realtime.js';
import { logger } from '../utils/logger.js';
import { matchIdParamSchema } from '../validators/match.validators.js';
import { ballBroadcaster, type SubscribedClient } from './ballBroadcaster.js';
import { formatBallEvent } from './ballEvent.js';

export interface WebSocketServerOptions {
  heartbeatIntervalMs?: number;
  maxBufferedAmountBytes?: number;
}

const DEFAULT_HEARTBEAT_INTERVAL_MS = 30000;

let wss: WebSocketServer | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;

function sendErrorAndClose(
  socket: WebSocket,
  code: string,
  message: string,
  closeCode = 1008,
): void {
  if (socket.readyState === WebSocket.OPEN) {
    const payload: WsErrorEvent = { type: 'error', code, message };
    try {
      socket.send(JSON.stringify(payload));
    } catch {
      // Ignore send errors on rejected sockets.
    }
    socket.close(closeCode, message.slice(0, 120));
  }
}

function parseConnectionParams(req: IncomingMessage):
  | { ok: true; matchId: string; since: number }
  | { ok: false; code: string; message: string } {
  let url: URL;
  try {
    url = new URL(req.url ?? '/ws', 'http://localhost');
  } catch {
    return { ok: false, code: 'INVALID_URL', message: 'Invalid WebSocket URL' };
  }

  const rawMatchId = url.searchParams.get('matchId') ?? '';
  const matchCheck = matchIdParamSchema.safeParse({ id: rawMatchId });
  if (!matchCheck.success) {
    return { ok: false, code: 'INVALID_MATCH_ID', message: 'Valid matchId query parameter is required' };
  }

  const rawSince = url.searchParams.get('since');
  let since = 0;

  if (rawSince !== null && rawSince.trim() !== '') {
    if (!/^\d+$/.test(rawSince.trim())) {
      return { ok: false, code: 'INVALID_SINCE', message: 'since must be a non-negative integer' };
    }
    since = Number(rawSince.trim());
    if (!Number.isSafeInteger(since) || since < 0) {
      return { ok: false, code: 'INVALID_SINCE', message: 'since must be a safe non-negative integer' };
    }
  }

  return { ok: true, matchId: matchCheck.data.id, since };
}

async function handleConnection(socket: WebSocket, req: IncomingMessage): Promise<void> {
  const params = parseConnectionParams(req);
  if (!params.ok) {
    sendErrorAndClose(socket, params.code, params.message, 1008);
    return;
  }

  const { matchId, since } = params;

  try {
    const matchExists = await MatchModel.exists({ matchId });
    if (!matchExists) {
      sendErrorAndClose(socket, 'MATCH_NOT_FOUND', `Match not found: ${matchId}`, 1008);
      return;
    }
  } catch (error) {
    logger.error('Failed to validate match for WebSocket connection', {
      matchId,
      error: error instanceof Error ? error.message : String(error),
    });
    sendErrorAndClose(socket, 'INTERNAL_ERROR', 'Unable to validate match', 1011);
    return;
  }

  if (socket.readyState !== WebSocket.OPEN) {
    return;
  }

  // Register client in replaying mode BEFORE querying MongoDB so live broadcasts
  // emitted while replay is in flight are buffered and never dropped.
  const client: SubscribedClient = {
    socket,
    matchId,
    isAlive: true,
    state: 'replaying',
    initialSince: since,
    lastSentSeq: since,
    sentSeqs: new Set<number>(),
    replayBuffer: [],
  };

  ballBroadcaster.registerClient(client);

  socket.on('pong', () => {
    client.isAlive = true;
  });

  socket.on('close', () => {
    ballBroadcaster.unregisterClient(client);
    logger.info('WebSocket client disconnected', {
      matchId,
      subscribers: ballBroadcaster.getSubscriberCount(matchId),
    });
  });

  socket.on('error', (error: unknown) => {
    ballBroadcaster.unregisterClient(client);
    logger.warn('WebSocket client error', {
      matchId,
      error: error instanceof Error ? error.message : String(error),
    });
  });

  logger.info('WebSocket client connected', {
    matchId,
    since,
    subscribers: ballBroadcaster.getSubscriberCount(matchId),
  });

  try {
    // Query only persisted Ball records with seq > since in ascending order.
    // Gaps caused by uncommitted reservations are never fabricated.
    const historicalBalls = await BallModel.find({
      matchId,
      seq: { $gt: since },
    })
      .sort({ seq: 1 })
      .lean();

    for (const ball of historicalBalls) {
      if (socket.readyState !== WebSocket.OPEN) {
        return;
      }
      ballBroadcaster.deliverBallToClient(client, formatBallEvent(ball));
    }

    // Drain any buffered live events and transition cleanly into live streaming.
    if (socket.readyState === WebSocket.OPEN) {
      ballBroadcaster.finishReplayAndGoLive(client);
    }
  } catch (error) {
    logger.error('Failed to replay balls for WebSocket client', {
      matchId,
      since,
      error: error instanceof Error ? error.message : String(error),
    });
    ballBroadcaster.unregisterClient(client);
    sendErrorAndClose(socket, 'REPLAY_ERROR', 'Failed to replay match deliveries', 1011);
  }
}

export function initializeWebSocketServer(
  httpServer: HttpServer,
  options: WebSocketServerOptions = {},
): WebSocketServer {
  if (options.maxBufferedAmountBytes !== undefined) {
    ballBroadcaster.configure({ maxBufferedAmountBytes: options.maxBufferedAmountBytes });
  }

  wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (socket, req) => {
    void handleConnection(socket, req);
  });

  wss.on('error', (error: unknown) => {
    logger.error('WebSocket server error', {
      error: error instanceof Error ? error.message : String(error),
    });
  });

  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
  heartbeatTimer = setInterval(() => {
    for (const client of ballBroadcaster.getAllClients()) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        ballBroadcaster.unregisterClient(client);
        continue;
      }

      if (!client.isAlive) {
        logger.info('Terminating dead WebSocket client after missed heartbeat', {
          matchId: client.matchId,
        });
        ballBroadcaster.unregisterClient(client);
        client.socket.terminate();
        continue;
      }

      client.isAlive = false;
      try {
        client.socket.ping();
      } catch {
        ballBroadcaster.unregisterClient(client);
        client.socket.terminate();
      }
    }
  }, heartbeatIntervalMs);
  heartbeatTimer.unref();

  logger.info('WebSocket server initialized', { path: '/ws', heartbeatIntervalMs });
  return wss;
}

export async function closeWebSocketServer(): Promise<void> {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  for (const client of ballBroadcaster.getAllClients()) {
    try {
      client.socket.close(1001, 'Server shutting down');
    } catch {
      client.socket.terminate();
    }
  }
  ballBroadcaster.reset();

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

export { ballBroadcaster } from './ballBroadcaster.js';
