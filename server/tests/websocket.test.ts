import { createServer, type Server as HttpServer } from 'node:http';
import mongoose from 'mongoose';
import request from 'supertest';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-super-secret-jwt-key-minimum-32-chars';
process.env.JWT_EXPIRES_IN = '1h';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_live_ws_test';

import { createApp } from '../src/app.js';
import { BallModel } from '../src/models/ball.model.js';
import { MatchModel } from '../src/models/match.model.js';
import {
  commitDelivery,
  ensureDemoMatch,
} from '../src/services/matchPersistence.service.js';
import {
  ballBroadcaster,
  closeWebSocketServer,
  initializeWebSocketServer,
} from '../src/sockets/index.js';
import type { WsBallEvent } from '../src/types/realtime.js';

function waitForEvent(ws: WebSocket, timeoutMs = 4000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);

    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function collectEvents(ws: WebSocket, count: number, timeoutMs = 5000): Promise<WsBallEvent[]> {
  return new Promise((resolve, reject) => {
    const events: WsBallEvent[] = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${count} events (got ${events.length})`));
    }, timeoutMs);

    const onMessage = (data: WebSocket.RawData) => {
      const parsed = JSON.parse(data.toString()) as WsBallEvent;
      events.push(parsed);
      if (events.length === count) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        resolve(events);
      }
    };

    ws.on('message', onMessage);
    ws.once('error', (err) => {
      clearTimeout(timer);
      ws.off('message', onMessage);
      reject(err);
    });
  });
}

function openSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function waitForClose(ws: WebSocket, timeoutMs = 4000): Promise<{ code: number; reason: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for close')), timeoutMs);
    ws.once('close', (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason.toString() });
    });
  });
}

describe('Phase 3 — Real-Time WebSocket Feed & Reliable Ball Replay', () => {
  const app = createApp();
  let httpServer: HttpServer;
  let port: number;
  let wsBaseUrl: string;

  async function restartServer(options?: { heartbeatIntervalMs?: number; maxBufferedAmountBytes?: number }) {
    await closeWebSocketServer();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    httpServer = createServer(app);
    initializeWebSocketServer(httpServer, options);
    await new Promise<void>((resolve) => httpServer.listen(0, () => resolve()));
    const address = httpServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to obtain server port');
    }
    port = address.port;
    wsBaseUrl = `ws://127.0.0.1:${port}/ws`;
  }

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([MatchModel.syncIndexes(), BallModel.syncIndexes()]);

    httpServer = createServer(app);
    initializeWebSocketServer(httpServer, { heartbeatIntervalMs: 30000 });
    await new Promise<void>((resolve) => httpServer.listen(0, () => resolve()));
    const address = httpServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to obtain server port');
    }
    port = address.port;
    wsBaseUrl = `ws://127.0.0.1:${port}/ws`;
  });

  beforeEach(async () => {
    ballBroadcaster.reset();
    await Promise.all([MatchModel.deleteMany({}), BallModel.deleteMany({})]);
  });

  afterAll(async () => {
    await closeWebSocketServer();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('WebSocket connections & ball event contract', () => {
    it('rejects unknown match ID and invalid since sequence', async () => {
      const unknownWs = new WebSocket(`${wsBaseUrl}?matchId=nonexistent&since=0`);
      const errEvent = await waitForEvent(unknownWs);
      expect(errEvent.type).toBe('error');
      expect(errEvent.code).toBe('MATCH_NOT_FOUND');
      const closeInfo = await waitForClose(unknownWs);
      expect(closeInfo.code).toBe(1008);

      await ensureDemoMatch('demo', 2);
      const badSinceWs = new WebSocket(`${wsBaseUrl}?matchId=demo&since=-5`);
      const badEvent = await waitForEvent(badSinceWs);
      expect(badEvent.type).toBe('error');
      expect(badEvent.code).toBe('INVALID_SINCE');
      await waitForClose(badSinceWs);
    });

    it('supports multiple simultaneous clients and broadcasts exact ball contract', async () => {
      await ensureDemoMatch('demo', 2);
      const c1 = await openSocket(`${wsBaseUrl}?matchId=demo&since=0`);
      const c2 = await openSocket(`${wsBaseUrl}?matchId=demo&since=0`);

      await new Promise((r) => setTimeout(r, 80));

      const p1 = waitForEvent(c1);
      const p2 = waitForEvent(c2);

      await commitDelivery('demo', { extrasType: 'none', batRuns: 4 });

      const [e1, e2] = await Promise.all([p1, p2]);
      expect(e1).toEqual(e2);
      expect(e1.type).toBe('ball');
      expect(e1.seq).toBe(1);
      expect(e1.matchId).toBe('demo');
      expect(e1.ball).toMatchObject({
        matchCycle: 1,
        innings: 1,
        over: 0,
        ball: 1,
        runs: 4,
        batRuns: 4,
        extraRuns: 0,
        extrasType: null,
        isLegalDelivery: true,
        wicket: false,
        wicketType: null,
      });

      c1.close();
      c2.close();
      await Promise.all([waitForClose(c1), waitForClose(c2)]);
    });

    it('isolates broadcasts so only clients subscribed to the target match receive events', async () => {
      await ensureDemoMatch('demo', 2);
      await ensureDemoMatch('match-b', 2);

      const demoClient = await openSocket(`${wsBaseUrl}?matchId=demo&since=0`);
      const otherClient = await openSocket(`${wsBaseUrl}?matchId=match-b&since=0`);
      await new Promise((r) => setTimeout(r, 80));

      const receivedByOther: unknown[] = [];
      otherClient.on('message', (data) => receivedByOther.push(JSON.parse(data.toString())));

      const demoPromise = waitForEvent(demoClient);
      await commitDelivery('demo', { extrasType: 'none', batRuns: 6 });

      const demoEvent = await demoPromise;
      expect(demoEvent.matchId).toBe('demo');

      await new Promise((r) => setTimeout(r, 100));
      expect(receivedByOther).toHaveLength(0);

      demoClient.close();
      otherClient.close();
      await Promise.all([waitForClose(demoClient), waitForClose(otherClient)]);
    });

    it('does NOT broadcast a delivery if persistence fails', async () => {
      await ensureDemoMatch('demo', 2);
      const client = await openSocket(`${wsBaseUrl}?matchId=demo&since=0`);
      await new Promise((r) => setTimeout(r, 80));

      const received: unknown[] = [];
      client.on('message', (data) => received.push(JSON.parse(data.toString())));

      const createSpy = vi.spyOn(BallModel, 'create').mockRejectedValueOnce(new Error('DB write failed'));
      await expect(commitDelivery('demo', { extrasType: 'none', batRuns: 2 })).rejects.toThrow(
        'DB write failed',
      );
      createSpy.mockRestore();

      await new Promise((r) => setTimeout(r, 100));
      expect(received).toHaveLength(0);

      client.close();
      await waitForClose(client);
    });
  });

  describe('Replay, reconnect, handoff & sequence gaps', () => {
    it('replays persisted balls after since in ascending order and transitions to live with zero duplicates', async () => {
      await ensureDemoMatch('demo', 5);
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 }); // seq 1
      await commitDelivery('demo', { extrasType: 'none', batRuns: 2 }); // seq 2
      await commitDelivery('demo', { extrasType: 'none', batRuns: 4 }); // seq 3

      const ws = new WebSocket(`${wsBaseUrl}?matchId=demo&since=1`);
      const eventsPromise = collectEvents(ws, 3); // expects seq 2, 3 (replay) + 4 (live)

      await new Promise((r) => setTimeout(r, 120));
      await commitDelivery('demo', { extrasType: 'none', batRuns: 6 }); // seq 4

      const events = await eventsPromise;
      expect(events.map((e) => e.seq)).toEqual([2, 3, 4]);

      ws.close();
      await waitForClose(ws);
    });

    it('handles sequence gaps without fabricating missing deliveries', async () => {
      await ensureDemoMatch('demo', 5);
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 }); // seq 1

      // Simulate a reserved-but-uncommitted seq=2 gap.
      await MatchModel.updateOne({ matchId: 'demo' }, { $inc: { lastSeq: 1 } });
      await commitDelivery('demo', { extrasType: 'none', batRuns: 4 }); // seq 3

      const ws = new WebSocket(`${wsBaseUrl}?matchId=demo&since=0`);
      const events = await collectEvents(ws, 2);
      expect(events.map((e) => e.seq)).toEqual([1, 3]);

      ws.close();
      await waitForClose(ws);
    });

    it('race-safe buffer drains deliveries committed during replay without loss or duplicates', async () => {
      await ensureDemoMatch('demo', 5);
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 }); // seq 1
      const ball2 = await commitDelivery('demo', { extrasType: 'none', batRuns: 2 }); // seq 2
      const ball3 = await commitDelivery('demo', { extrasType: 'none', batRuns: 4 }); // seq 3

      // Manually test broadcaster buffer semantics directly to simulate exact mid-replay interleaving.
      const fakeSent: number[] = [];
      const mockSocket = {
        readyState: WebSocket.OPEN,
        bufferedAmount: 0,
        send: (raw: string) => {
          const parsed = JSON.parse(raw) as WsBallEvent;
          fakeSent.push(parsed.seq);
        },
        close: () => undefined,
        terminate: () => undefined,
      } as unknown as WebSocket;

      const client = {
        socket: mockSocket,
        matchId: 'demo',
        isAlive: true,
        state: 'replaying' as const,
        initialSince: 0,
        lastSentSeq: 0,
        sentSeqs: new Set<number>(),
        replayBuffer: [],
      };

      ballBroadcaster.reset();
      ballBroadcaster.registerClient(client);

      // Delivery 2 & 3 arrive live while replay is still sending seq 1 & 2.
      ballBroadcaster.broadcastCommittedBall(ball2.ball);
      ballBroadcaster.broadcastCommittedBall(ball3.ball);

      // Replay sends seq 1 and seq 2.
      ballBroadcaster.deliverBallToClient(client, {
        type: 'ball',
        seq: 1,
        matchId: 'demo',
        ball: { ...ball2.ball, extrasType: null, timestamp: ball2.ball.timestamp.toISOString() },
      });
      ballBroadcaster.deliverBallToClient(client, {
        type: 'ball',
        seq: 2,
        matchId: 'demo',
        ball: { ...ball2.ball, extrasType: null, timestamp: ball2.ball.timestamp.toISOString() },
      });

      // Finish replay -> drains buffer; seq 2 MUST be deduplicated, seq 3 MUST be delivered.
      ballBroadcaster.finishReplayAndGoLive(client);

      expect(fakeSent).toEqual([1, 2, 3]);
      expect(client.state).toBe('live');
      ballBroadcaster.unregisterClient(client);
    });
  });

  describe('Connection reliability & lifecycle', () => {
    it('removes closed sockets from subscriptions and survives socket errors', async () => {
      await ensureDemoMatch('demo', 2);
      const ws = await openSocket(`${wsBaseUrl}?matchId=demo&since=0`);
      await new Promise((r) => setTimeout(r, 80));
      expect(ballBroadcaster.getSubscriberCount('demo')).toBe(1);

      ws.close();
      await waitForClose(ws);
      await new Promise((r) => setTimeout(r, 80));
      expect(ballBroadcaster.getSubscriberCount('demo')).toBe(0);
    });

    it('heartbeat terminates dead client that does not reply with pong', async () => {
      await restartServer({ heartbeatIntervalMs: 80 });
      await ensureDemoMatch('demo', 2);

      const client = {
        socket: {
          readyState: WebSocket.OPEN,
          bufferedAmount: 0,
          ping: () => undefined,
          terminate: vi.fn(),
          close: () => undefined,
          send: () => undefined,
        } as unknown as WebSocket,
        matchId: 'demo',
        isAlive: false, // Simulate missed previous pong.
        state: 'live' as const,
        initialSince: 0,
        lastSentSeq: 0,
        sentSeqs: new Set<number>(),
        replayBuffer: [],
      };

      ballBroadcaster.registerClient(client);
      await new Promise((r) => setTimeout(r, 150));

      expect(client.socket.terminate).toHaveBeenCalledTimes(1);
      expect(ballBroadcaster.getSubscriberCount('demo')).toBe(0);

      await restartServer({ heartbeatIntervalMs: 30000 });
    });

    it('disconnects slow client when bufferedAmount exceeds configured limit', async () => {
      await ensureDemoMatch('demo', 2);
      ballBroadcaster.configure({ maxBufferedAmountBytes: 10 });

      const closeSpy = vi.fn();
      const slowClient = {
        socket: {
          readyState: WebSocket.OPEN,
          bufferedAmount: 1024,
          send: vi.fn(),
          close: closeSpy,
          terminate: vi.fn(),
        } as unknown as WebSocket,
        matchId: 'demo',
        isAlive: true,
        state: 'live' as const,
        initialSince: 0,
        lastSentSeq: 0,
        sentSeqs: new Set<number>(),
        replayBuffer: [],
      };

      ballBroadcaster.registerClient(slowClient);
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 });

      expect(closeSpy).toHaveBeenCalledWith(1008, 'Slow consumer buffer limit exceeded');
      expect(ballBroadcaster.getSubscriberCount('demo')).toBe(0);
    });
  });

  describe('API fallback endpoint GET /api/matches/:id/balls', () => {
    it('returns persisted balls with seq > since in ascending order and validates params', async () => {
      await ensureDemoMatch('demo', 5);
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 }); // seq 1
      await commitDelivery('demo', { extrasType: 'none', batRuns: 2 }); // seq 2
      await commitDelivery('demo', { extrasType: 'none', batRuns: 4 }); // seq 3

      const res = await request(app).get('/api/matches/demo/balls?since=1');
      expect(res.status).toBe(200);
      expect(res.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3]);

      const badQuery = await request(app).get('/api/matches/demo/balls?since=abc');
      expect(badQuery.status).toBe(400);

      const missingMatch = await request(app).get('/api/matches/missing/balls?since=0');
      expect(missingMatch.status).toBe(404);
    });
  });
});
