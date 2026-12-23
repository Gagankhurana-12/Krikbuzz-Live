import { createServer, type Server as HttpServer } from 'node:http';
import mongoose from 'mongoose';
import request from 'supertest';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-super-secret-jwt-key-minimum-32-chars';
process.env.JWT_EXPIRES_IN = '1h';
process.env.MODERATION_TIMEOUT_MS = '400';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_live_ai_test';

import { createApp } from '../src/app.js';
import { resetAskRateLimitStore } from '../src/middleware/askRateLimit.js';
import { BallModel } from '../src/models/ball.model.js';
import { CommentaryModel } from '../src/models/commentary.model.js';
import { MatchModel } from '../src/models/match.model.js';
import { UserModel } from '../src/models/user.model.js';
import {
  setAiProviderOverride,
  type LlmJsonProvider,
} from '../src/services/aiProvider.service.js';
import {
  commentaryQueue,
  generateAndPersistCommentary,
} from '../src/services/commentary.service.js';
import { commitDelivery, ensureDemoMatch } from '../src/services/matchPersistence.service.js';
import {
  ballBroadcaster,
  closeWebSocketServer,
  initializeWebSocketServer,
} from '../src/sockets/index.js';
import { signAccessToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';

function makeAiProvider(
  impl: (prompt: string, signal: AbortSignal) => Promise<unknown>,
): LlmJsonProvider {
  return {
    name: 'test-ai',
    model: 'test-model',
    generateJson: ({ userPrompt, signal }) => impl(userPrompt, signal),
  };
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

function waitForCommentary(ws: WebSocket, timeoutMs = 4000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for commentary')), timeoutMs);
    const onMsg = (data: WebSocket.RawData) => {
      const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
      if (parsed.type === 'commentary') {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed);
      }
    };
    ws.on('message', onMsg);
  });
}

describe('Phase 7 — AI Match Commentary & Ask the Match', () => {
  const app = createApp();
  let httpServer: HttpServer;
  let wsBaseUrl: string;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      UserModel.syncIndexes(),
      MatchModel.syncIndexes(),
      BallModel.syncIndexes(),
      CommentaryModel.syncIndexes(),
    ]);

    httpServer = createServer(app);
    initializeWebSocketServer(httpServer, { heartbeatIntervalMs: 30000 });
    await new Promise<void>((resolve) => httpServer.listen(0, () => resolve()));
    const address = httpServer.address();
    if (!address || typeof address === 'string') throw new Error('No port');
    wsBaseUrl = `ws://127.0.0.1:${address.port}/ws`;
  });

  beforeEach(async () => {
    setAiProviderOverride(null);
    commentaryQueue.reset();
    ballBroadcaster.reset();
    resetAskRateLimitStore();
    await Promise.all([
      UserModel.deleteMany({}),
      MatchModel.deleteMany({}),
      BallModel.deleteMany({}),
      CommentaryModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    setAiProviderOverride(null);
    await closeWebSocketServer();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('AI Ball Commentary', () => {
    it('generates, persists, prevents duplicates, and exposes commentary via GET API', async () => {
      const match = await ensureDemoMatch('demo', 5);
      const { ball } = await commitDelivery('demo', { extrasType: 'none', batRuns: 4 });

      setAiProviderOverride(
        makeAiProvider(async () => ({ text: 'Crisp four punched straight down the ground.' })),
      );

      const ctx = {
        battingTeam: match.battingTeam,
        bowlingTeam: match.bowlingTeam,
        totalRuns: 4,
        wickets: 0,
        legalBalls: 1,
        target: null,
      };

      const first = await generateAndPersistCommentary(ball, ctx);
      const duplicate = await generateAndPersistCommentary(ball, ctx);

      expect(first).not.toBeNull();
      expect(first?.seq).toBe(1);
      expect(first?.text).toBe('Crisp four punched straight down the ground.');
      expect(duplicate).toBeNull();
      expect(await CommentaryModel.countDocuments({ matchId: 'demo' })).toBe(1);

      const apiRes = await request(app).get('/api/matches/demo/commentary?since=0').expect(200);
      expect(apiRes.body.commentary).toHaveLength(1);
      expect(apiRes.body.commentary[0].seq).toBe(1);
    });

    it('retries transient provider failures with backoff and succeeds', async () => {
      const match = await ensureDemoMatch('demo', 5);
      const { ball } = await commitDelivery('demo', { extrasType: 'none', batRuns: 6 });

      let attempts = 0;
      setAiProviderOverride(
        makeAiProvider(async () => {
          attempts += 1;
          if (attempts < 3) throw new Error('Transient 429');
          return { text: 'Huge six launched over long-on!' };
        }),
      );

      const view = await generateAndPersistCommentary(
        ball,
        {
          battingTeam: match.battingTeam,
          bowlingTeam: match.bowlingTeam,
          totalRuns: 6,
          wickets: 0,
          legalBalls: 1,
          target: null,
        },
        { maxRetries: 2, retryBaseDelayMs: 10 },
      );

      expect(attempts).toBe(3);
      expect(view?.text).toBe('Huge six launched over long-on!');
    });

    it('broadcasts commentary ONLY after persistence succeeds and isolates by matchId', async () => {
      const match = await ensureDemoMatch('demo', 5);
      await ensureDemoMatch('other', 5);
      const { ball } = await commitDelivery('demo', { extrasType: 'none', batRuns: 1 });

      const demoWs = await openSocket(`${wsBaseUrl}?matchId=demo&since=0`);
      const otherWs = await openSocket(`${wsBaseUrl}?matchId=other&since=0`);
      await new Promise((r) => setTimeout(r, 80));

      const otherEvents: unknown[] = [];
      otherWs.on('message', (d) => otherEvents.push(JSON.parse(d.toString())));

      // Failed persistence must NOT broadcast.
      setAiProviderOverride(makeAiProvider(async () => ({ text: 'Should not broadcast' })));
      const createSpy = vi.spyOn(CommentaryModel, 'create').mockRejectedValueOnce(new Error('DB error'));
      await expect(
        generateAndPersistCommentary(
          ball,
          {
            battingTeam: match.battingTeam,
            bowlingTeam: match.bowlingTeam,
            totalRuns: 1,
            wickets: 0,
            legalBalls: 1,
            target: null,
          },
          { maxRetries: 0 },
        ),
      ).rejects.toThrow('DB error');
      createSpy.mockRestore();

      // Successful persistence broadcasts strictly to demoWs.
      setAiProviderOverride(makeAiProvider(async () => ({ text: 'Quick single taken.' })));
      const commentaryPromise = waitForCommentary(demoWs);
      await generateAndPersistCommentary(ball, {
        battingTeam: match.battingTeam,
        bowlingTeam: match.bowlingTeam,
        totalRuns: 1,
        wickets: 0,
        legalBalls: 1,
        target: null,
      });

      const event = await commentaryPromise;
      expect(event.type).toBe('commentary');
      expect((event.commentary as { text: string; seq: number }).text).toBe('Quick single taken.');
      expect((event.commentary as { text: string; seq: number }).seq).toBe(1);

      await new Promise((r) => setTimeout(r, 80));
      expect(otherEvents).toHaveLength(0);

      demoWs.close();
      otherWs.close();
      await Promise.all([waitForClose(demoWs), waitForClose(otherWs)]);
    });
  });

  describe('Ask the Match API', () => {
    it('requires authentication and validates question length', async () => {
      await ensureDemoMatch('demo', 5);
      const { token } = await createFan('Gagan', 'gagan@example.com');

      await request(app).post('/api/matches/demo/ask').send({ question: 'Score?' }).expect(401);
      await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'Hi' })
        .expect(400);
      await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'a'.repeat(401) })
        .expect(400);
    });

    it('builds grounded context, filters invalid citations, and handles insufficient evidence', async () => {
      await ensureDemoMatch('demo', 5);
      await commitDelivery('demo', { extrasType: 'none', batRuns: 4 });
      const { token } = await createFan('Gagan', 'gagan@example.com');

      let capturedPrompt = '';
      setAiProviderOverride(
        makeAiProvider(async (prompt) => {
          capturedPrompt = prompt;
          return {
            answer: 'Mumbai Mavericks scored 4 on delivery 1.',
            citedSeqs: [1, 999], // 999 does NOT exist in persisted context
            insufficientEvidence: false,
          };
        }),
      );

      const res = await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'What happened on the first ball?' })
        .expect(200);

      expect(capturedPrompt).toContain('"seq":1');
      expect(res.body.citedSeqs).toEqual([1]); // hallucinated 999 stripped!
      expect(res.body.insufficientEvidence).toBe(false);

      setAiProviderOverride(
        makeAiProvider(async () => ({
          answer: 'The available match data does not include weather details.',
          citedSeqs: [],
          insufficientEvidence: true,
        })),
      );

      const unknownRes = await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'What is the stadium humidity?' })
        .expect(200);
      expect(unknownRes.body.insufficientEvidence).toBe(true);
    });

    it('fails safely with HTTP 503 on missing provider, malformed output, or timeout and enforces rate limit', async () => {
      await ensureDemoMatch('demo', 5);
      const { token } = await createFan('Gagan', 'gagan@example.com');

      // Missing provider
      await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'What is the score?' })
        .expect(503);

      // Malformed output
      setAiProviderOverride(makeAiProvider(async () => ({ bad: true })));
      await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'What is the score?' })
        .expect(503);

      // Timeout
      setAiProviderOverride(
        makeAiProvider(
          async (_prompt, signal) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                const err = new Error('Aborted');
                err.name = 'AbortError';
                reject(err);
              });
            }),
        ),
      );
      await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'Will time out?' })
        .expect(503);

      // 2 more calls hit 5 total in 60s window; 6th returns HTTP 429.
      setAiProviderOverride(
        makeAiProvider(async () => ({ answer: '0/0', citedSeqs: [], insufficientEvidence: false })),
      );
      await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'Score check 4?' })
        .expect(200);
      await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'Score check 5?' })
        .expect(200);
      const limited = await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'Score check 6?' });
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('ASK_RATE_LIMITED');
    });
  });
});
