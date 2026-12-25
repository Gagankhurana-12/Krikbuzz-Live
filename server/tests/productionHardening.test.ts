import { spawnSync } from 'node:child_process';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-super-secret-jwt-key-minimum-32-chars';
process.env.JWT_EXPIRES_IN = '1h';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_live_p8_test';

import { createApp } from '../src/app.js';
import { CommentaryOutboxModel } from '../src/models/commentaryOutbox.model.js';
import { recordCommentaryOutbox } from '../src/services/durableCommentaryQueue.service.js';
import { ballBroadcaster } from '../src/sockets/ballBroadcaster.js';
import { getInstanceId, parseAndDispatchEnvelope } from '../src/sockets/redisPubSub.js';
import { logger } from '../src/utils/logger.js';

describe('Phase 8 — Production Hardening & Horizontal Scaling', () => {
  const app = createApp();

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await CommentaryOutboxModel.syncIndexes();
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Redis Pub/Sub envelope validation & loop prevention', () => {
    it('ignores malformed JSON, invalid envelopes, and self-origin echo messages', () => {
      const handlers = {
        onBall: vi.fn(),
        onChat: vi.fn(),
        onCommentary: vi.fn(),
      };

      expect(parseAndDispatchEnvelope('{bad json', handlers)).toBe(false);
      expect(parseAndDispatchEnvelope(JSON.stringify({ instanceId: 'x', event: { kind: 'unknown' } }), handlers)).toBe(false);

      const selfEcho = JSON.stringify({
        instanceId: getInstanceId(),
        event: {
          kind: 'chat',
          message: {
            id: 'm1',
            matchId: 'demo',
            userId: 'u1',
            displayName: 'Fan',
            text: 'Echo test',
            createdAt: '2026-12-23T12:00:00.000Z',
          },
        },
      });
      expect(parseAndDispatchEnvelope(selfEcho, handlers)).toBe(false);
      expect(handlers.onChat).not.toHaveBeenCalled();
    });

    it('dispatches valid remote ball, chat, and commentary envelopes', () => {
      const handlers = {
        onBall: vi.fn(),
        onChat: vi.fn(),
        onCommentary: vi.fn(),
      };

      const chatMsg = JSON.stringify({
        instanceId: 'other-instance-123',
        event: {
          kind: 'chat',
          message: {
            id: 'm1',
            matchId: 'demo',
            userId: 'u1',
            displayName: 'Fan',
            text: 'Cross-instance chat',
            createdAt: '2026-12-23T12:00:00.000Z',
          },
        },
      });

      const commentaryMsg = JSON.stringify({
        instanceId: 'other-instance-123',
        event: {
          kind: 'commentary',
          commentary: {
            id: 'c1',
            matchId: 'demo',
            matchCycle: 1,
            innings: 1,
            seq: 2,
            over: 0,
            ball: 2,
            text: 'Four through covers.',
            provider: 'groq',
            model: 'llama-3.1-8b-instant',
            createdAt: '2026-12-23T12:00:00.000Z',
          },
        },
      });

      expect(parseAndDispatchEnvelope(chatMsg, handlers)).toBe(true);
      expect(parseAndDispatchEnvelope(commentaryMsg, handlers)).toBe(true);
      expect(handlers.onChat).toHaveBeenCalledTimes(1);
      expect(handlers.onCommentary).toHaveBeenCalledTimes(1);
    });

    it('prevents duplicate commentary broadcast across local and remote origin', () => {
      ballBroadcaster.reset();
      const commentary = {
        id: 'c1',
        matchId: 'demo',
        matchCycle: 1,
        innings: 1 as const,
        seq: 42,
        over: 7,
        ball: 0,
        text: 'Clean hit.',
        provider: 'groq',
        model: 'llama-3.1-8b-instant',
        createdAt: '2026-12-23T12:00:00.000Z',
      };

      expect(ballBroadcaster.broadcastCommentary(commentary, 'local')).toBe(true);
      expect(ballBroadcaster.broadcastCommentary(commentary, 'remote')).toBe(false);
    });
  });

  describe('Health & readiness probes', () => {
    it('returns exact liveness contract on /api/health and /api/health/live', async () => {
      const h = await request(app).get('/api/health').expect(200);
      expect(h.body).toEqual({ status: 'ok' });

      const live = await request(app).get('/api/health/live').expect(200);
      expect(live.body.status).toBe('ok');
      expect(typeof live.body.uptimeSeconds).toBe('number');
    });

    it('returns dependency status without secrets on /api/health/ready', async () => {
      const ready = await request(app).get('/api/health/ready').expect(200);
      expect(ready.body.status).toBe('ready');
      expect(ready.body.dependencies.mongodb).toBe('connected');
      expect(ready.body.dependencies.redis).toBe('disabled');
      expect(JSON.stringify(ready.body)).not.toContain('mongodb://');
      expect(JSON.stringify(ready.body)).not.toContain('JWT_SECRET');
    });
  });

  describe('Security & observability', () => {
    it('propagates x-request-id header on responses', async () => {
      const res = await request(app)
        .get('/api/health')
        .set('x-request-id', 'req-test-123')
        .expect(200);
      expect(res.headers['x-request-id']).toBe('req-test-123');
    });

    it('redacts sensitive keys from structured logs', () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      logger.info('Auth event', {
        password: 'supersecretpassword',
        token: 'jwt-token',
        authorization: 'Bearer secret',
        apiKey: 'groq-secret',
        safeField: 'visible',
      });

      const logged = JSON.parse(String(logSpy.mock.calls[0][0])) as {
        meta: Record<string, string>;
      };
      expect(logged.meta.password).toBe('[REDACTED]');
      expect(logged.meta.token).toBe('[REDACTED]');
      expect(logged.meta.authorization).toBe('[REDACTED]');
      expect(logged.meta.apiKey).toBe('[REDACTED]');
      expect(logged.meta.safeField).toBe('visible');
      logSpy.mockRestore();
    });

    it('rejects oversized JSON request payloads (>100kb)', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'a@example.com', password: 'x'.repeat(120 * 1024) });
      expect(res.status).toBe(413);
    });

    it('refuses to start in production when JWT_SECRET is missing or placeholder', () => {
      const child = spawnSync(
        process.execPath,
        ['dist/config/env.js'],
        {
          cwd: process.cwd(),
          env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: 'replace_with_short' },
          encoding: 'utf8',
        },
      );
      expect(child.status).toBe(1);
      expect(child.stderr).toContain('JWT_SECRET');
    });

    it('records durable commentary outbox entries idempotently without duplicates', async () => {
      await CommentaryOutboxModel.deleteMany({});
      await Promise.all([
        recordCommentaryOutbox({ matchId: 'demo', matchCycle: 1, innings: 1, seq: 101 }),
        recordCommentaryOutbox({ matchId: 'demo', matchCycle: 1, innings: 1, seq: 101 }),
      ]);

      const entries = await CommentaryOutboxModel.find({ matchId: 'demo', seq: 101 }).lean();
      expect(entries).toHaveLength(1);
      expect(entries[0].status).toBe('pending');
      expect(entries[0].attempts).toBe(0);
    });
  });
});
