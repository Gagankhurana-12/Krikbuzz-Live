import { createServer, type Server as HttpServer } from 'node:http';
import mongoose from 'mongoose';
import request from 'supertest';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-super-secret-jwt-key-minimum-32-chars';
process.env.JWT_EXPIRES_IN = '1h';
process.env.MODERATION_TIMEOUT_MS = '500';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_live_chat_test';

import { createApp } from '../src/app.js';
import { chatRateLimitStore } from '../src/middleware/chatRateLimit.js';
import { ChatMessageModel } from '../src/models/chatMessage.model.js';
import { MatchModel } from '../src/models/match.model.js';
import { UserModel } from '../src/models/user.model.js';
import { commitDelivery, ensureDemoMatch } from '../src/services/matchPersistence.service.js';
import {
  setModerationProviderOverride,
  type ModerationProvider,
} from '../src/services/moderation.service.js';
import {
  ballBroadcaster,
  closeWebSocketServer,
  initializeWebSocketServer,
} from '../src/sockets/index.js';
import { signAccessToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';

function makeProvider(
  impl: (text: string, signal: AbortSignal) => Promise<unknown>,
): ModerationProvider {
  return { name: 'test-llm', model: 'test-model', moderate: impl };
}

async function createFan(name: string, email: string) {
  const passwordHash = await hashPassword('SecurePassword123');
  const user = await UserModel.create({ name, email, passwordHash, role: 'fan' });
  const token = signAccessToken({ sub: user._id.toString(), role: 'fan' });
  return { user, token };
}

function openSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function waitForClose(ws: WebSocket): Promise<void> {
  return new Promise((resolve) => ws.once('close', () => resolve()));
}

function waitForMessage(ws: WebSocket, timeoutMs = 4000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WS event')), timeoutMs);
    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
  });
}

describe('Phase 6 — Real-Time Fan Chat & AI Moderation', () => {
  const app = createApp();
  let httpServer: HttpServer;
  let wsBaseUrl: string;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      UserModel.syncIndexes(),
      MatchModel.syncIndexes(),
      ChatMessageModel.syncIndexes(),
    ]);

    httpServer = createServer(app);
    initializeWebSocketServer(httpServer, { heartbeatIntervalMs: 30000 });
    await new Promise<void>((resolve) => httpServer.listen(0, () => resolve()));
    const address = httpServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to get server port');
    }
    wsBaseUrl = `ws://127.0.0.1:${address.port}/ws`;
  });

  beforeEach(async () => {
    chatRateLimitStore.reset();
    ballBroadcaster.reset();
    setModerationProviderOverride(null);
    await Promise.all([
      UserModel.deleteMany({}),
      MatchModel.deleteMany({}),
      ChatMessageModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    setModerationProviderOverride(null);
    await closeWebSocketServer();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('AI Moderation fail-closed behaviour', () => {
    it('fails closed with HTTP 503 when no provider is configured', async () => {
      await ensureDemoMatch('demo', 2);
      const { token } = await createFan('Gagan', 'gagan@example.com');

      const res = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Great shot!' });

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('MODERATION_UNAVAILABLE');
      expect(await ChatMessageModel.countDocuments({})).toBe(0);
    });

    it('fails closed with HTTP 503 on malformed LLM output', async () => {
      await ensureDemoMatch('demo', 2);
      const { token } = await createFan('Gagan', 'gagan@example.com');
      setModerationProviderOverride(makeProvider(async () => ({ wrong: 'shape' })));

      const res = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Hello everyone' });

      expect(res.status).toBe(503);
      expect(await ChatMessageModel.countDocuments({})).toBe(0);
    });

    it('fails closed with HTTP 503 when moderation provider times out', async () => {
      await ensureDemoMatch('demo', 2);
      const { token } = await createFan('Gagan', 'gagan@example.com');
      setModerationProviderOverride(
        makeProvider(
          async (_text, signal) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                const err = new Error('Aborted');
                err.name = 'AbortError';
                reject(err);
              });
            }),
        ),
      );

      const res = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Will time out' });

      expect(res.status).toBe(503);
      expect(await ChatMessageModel.countDocuments({})).toBe(0);
    });

    it('fails closed with HTTP 503 when provider throws an error', async () => {
      await ensureDemoMatch('demo', 2);
      const { token } = await createFan('Gagan', 'gagan@example.com');
      setModerationProviderOverride(
        makeProvider(async () => {
          throw new Error('Upstream 500');
        }),
      );

      const res = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Hello!' });

      expect(res.status).toBe(503);
      expect(await ChatMessageModel.countDocuments({})).toBe(0);
    });
  });

  describe('Chat API validation, rate limiting & pagination', () => {
    it('requires authentication and rejects empty or oversized messages', async () => {
      await ensureDemoMatch('demo', 2);
      const { token } = await createFan('Gagan', 'gagan@example.com');

      await request(app).post('/api/matches/demo/chat').send({ text: 'Hi' }).expect(401);

      await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: '   ' })
        .expect(400);

      await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'a'.repeat(501) })
        .expect(400);
    });

    it('ignores client-supplied userId/displayName and enforces authenticated identity', async () => {
      await ensureDemoMatch('demo', 2);
      const { user, token } = await createFan('Real Fan', 'real@example.com');
      setModerationProviderOverride(
        makeProvider(async () => ({ allowed: true, reason: 'Safe cricket chat', category: 'safe' })),
      );

      const res = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({
          text: 'Awesome six!',
          userId: '507f1f77bcf86cd799439011',
          displayName: 'Spoofed Name',
        })
        .expect(201);

      expect(res.body.message.userId).toBe(user._id.toString());
      expect(res.body.message.displayName).toBe('Real Fan');
      expect(JSON.stringify(res.body)).not.toContain('real@example.com');
    });

    it('rejects hate speech with HTTP 422, does not persist, and counts toward rate limit', async () => {
      await ensureDemoMatch('demo', 2);
      const { token } = await createFan('Gagan', 'gagan@example.com');
      setModerationProviderOverride(
        makeProvider(async () => ({
          allowed: false,
          reason: 'Targeted harassment is not allowed.',
          category: 'hate_speech',
        })),
      );

      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${token}`)
          .send({ text: 'hateful content' });
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('MESSAGE_REJECTED');
        expect(res.body.error.details.category).toBe('hate_speech');
      }

      // 6th attempt within 10s must hit HTTP 429 even though prior ones were rejected.
      const limited = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'one more' });
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('CHAT_RATE_LIMITED');
      expect(await ChatMessageModel.countDocuments({})).toBe(0);
    });

    it('paginates approved chat history newest-first with compound cursor and hides rejected messages', async () => {
      await ensureDemoMatch('demo', 2);
      const { user, token } = await createFan('Gagan', 'gagan@example.com');
      setModerationProviderOverride(
        makeProvider(async () => ({ allowed: true, reason: 'Safe', category: 'safe' })),
      );

      // Seed 3 approved messages + 1 rejected doc directly to verify query filter.
      const t1 = new Date('2026-12-23T10:00:00.000Z');
      const t2 = new Date('2026-12-23T10:01:00.000Z');
      const t3 = new Date('2026-12-23T10:02:00.000Z');
      await ChatMessageModel.create([
        { matchId: 'demo', userId: user._id, displayName: 'Gagan', text: 'First', moderationStatus: 'approved', createdAt: t1 },
        { matchId: 'demo', userId: user._id, displayName: 'Gagan', text: 'Second', moderationStatus: 'approved', createdAt: t2 },
        { matchId: 'demo', userId: user._id, displayName: 'Gagan', text: 'Third', moderationStatus: 'approved', createdAt: t3 },
        { matchId: 'demo', userId: user._id, displayName: 'Gagan', text: 'Hidden', moderationStatus: 'rejected', createdAt: t3 },
      ]);

      const page1 = await request(app).get('/api/matches/demo/chat?limit=2').expect(200);
      expect(page1.body.messages.map((m: { text: string }) => m.text)).toEqual(['Third', 'Second']);
      expect(page1.body.hasMore).toBe(true);
      expect(typeof page1.body.nextCursor).toBe('string');

      const page2 = await request(app)
        .get(`/api/matches/demo/chat?cursor=${encodeURIComponent(page1.body.nextCursor)}&limit=2`)
        .expect(200);
      expect(page2.body.messages.map((m: { text: string }) => m.text)).toEqual(['First']);
      expect(page2.body.hasMore).toBe(false);
      expect(page2.body.nextCursor).toBeNull();

      // Invalid cursor query fails validation.
      await request(app).get('/api/matches/demo/chat?cursor=not-a-valid-cursor').expect(400);
      expect(token).toBeTruthy();
    });

    it('never skips or duplicates messages sharing the exact same createdAt timestamp across pages', async () => {
      await ensureDemoMatch('demo', 2);
      const { user } = await createFan('Gagan', 'gagan@example.com');

      const identicalTimestamp = new Date('2026-12-23T11:00:00.000Z');
      const seeded = [];
      for (let i = 1; i <= 5; i++) {
        seeded.push(
          await ChatMessageModel.create({
            matchId: 'demo',
            userId: user._id,
            displayName: 'Gagan',
            text: `SameTs-${i}`,
            moderationStatus: 'approved',
            createdAt: identicalTimestamp,
          }),
        );
      }

      const expectedIdsDesc = seeded
        .map((doc) => doc._id.toString())
        .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));

      const collectedIds: string[] = [];
      let cursor: string | null = null;
      let pages = 0;

      do {
        const query = cursor
          ? `/api/matches/demo/chat?cursor=${encodeURIComponent(cursor)}&limit=2`
          : '/api/matches/demo/chat?limit=2';
        const res = await request(app).get(query).expect(200);
        collectedIds.push(...res.body.messages.map((m: { id: string }) => m.id));
        cursor = res.body.nextCursor;
        pages += 1;
      } while (cursor !== null);

      expect(pages).toBe(3); // 2 + 2 + 1
      expect(collectedIds).toEqual(expectedIdsDesc);
      expect(new Set(collectedIds).size).toBe(5);
    });
  });

  describe('WebSocket chat broadcasting & isolation', () => {
    it('broadcasts approved persisted chat only to match subscribers, never rejected or failed writes, and preserves ball events', async () => {
      await ensureDemoMatch('demo', 2);
      await ensureDemoMatch('other', 2);
      const { token } = await createFan('Gagan', 'gagan@example.com');

      const demoWs = await openSocket(`${wsBaseUrl}?matchId=demo&since=0`);
      const otherWs = await openSocket(`${wsBaseUrl}?matchId=other&since=0`);
      await new Promise((r) => setTimeout(r, 80));

      const otherReceived: unknown[] = [];
      otherWs.on('message', (d) => otherReceived.push(JSON.parse(d.toString())));

      // Approved chat message -> broadcast to demoWs only.
      setModerationProviderOverride(
        makeProvider(async () => ({ allowed: true, reason: 'Safe', category: 'safe' })),
      );
      const chatPromise = waitForMessage(demoWs);
      await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'What a cover drive!' })
        .expect(201);

      const chatEvent = await chatPromise;
      expect(chatEvent.type).toBe('chat');
      expect((chatEvent.message as { text: string }).text).toBe('What a cover drive!');

      // Rejected message -> NO broadcast.
      setModerationProviderOverride(
        makeProvider(async () => ({ allowed: false, reason: 'Spam', category: 'spam' })),
      );
      const demoReceivedExtra: unknown[] = [];
      const extraListener = (d: WebSocket.RawData) => demoReceivedExtra.push(JSON.parse(d.toString()));
      demoWs.on('message', extraListener);
      await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'buy crypto now' })
        .expect(422);

      // Failed persistence -> NO broadcast.
      setModerationProviderOverride(
        makeProvider(async () => ({ allowed: true, reason: 'Safe', category: 'safe' })),
      );
      const createSpy = vi.spyOn(ChatMessageModel, 'create').mockRejectedValueOnce(new Error('DB down'));
      await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Should not broadcast' })
        .expect(500);
      createSpy.mockRestore();

      await new Promise((r) => setTimeout(r, 80));
      expect(demoReceivedExtra).toHaveLength(0);
      expect(otherReceived).toHaveLength(0);
      demoWs.off('message', extraListener);

      // Existing ball event still works unchanged on the same socket.
      const ballPromise = waitForMessage(demoWs);
      await commitDelivery('demo', { extrasType: 'none', batRuns: 4 });
      const ballEvent = await ballPromise;
      expect(ballEvent.type).toBe('ball');
      expect(ballEvent.seq).toBe(1);

      demoWs.close();
      otherWs.close();
      await Promise.all([waitForClose(demoWs), waitForClose(otherWs)]);
    });
  });
});
