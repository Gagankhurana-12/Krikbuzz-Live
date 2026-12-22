import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-super-secret-jwt-key-minimum-32-chars';
process.env.JWT_EXPIRES_IN = '1h';
process.env.DEMO_MAX_OVERS = '1';
process.env.DEMO_TICK_INTERVAL_MS = '500';
process.env.SIMULATOR_LEASE_MS = '5000';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_live_match_test';

import { createApp } from '../src/app.js';
import { DEMO_MATCH_ID } from '../src/config/demoSquads.js';
import { BallModel } from '../src/models/ball.model.js';
import { MatchModel } from '../src/models/match.model.js';
import { SimulatorLeaseModel } from '../src/models/simulatorLease.model.js';
import { UserModel } from '../src/models/user.model.js';
import { demoSimulator } from '../src/services/demoSimulator.service.js';
import {
  commitDelivery,
  ensureDemoMatch,
  reconstructAndSyncMatch,
  startNextMatchCycle,
} from '../src/services/matchPersistence.service.js';
import { acquireOrRenewLease, releaseLease } from '../src/services/simulatorLease.service.js';
import { signAccessToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';

describe('Phase 2 — Persistence, Concurrency, Simulator & Match APIs', () => {
  const app = createApp();

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      MatchModel.syncIndexes(),
      BallModel.syncIndexes(),
      SimulatorLeaseModel.syncIndexes(),
      UserModel.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await demoSimulator.stop();
    await Promise.all([
      MatchModel.deleteMany({}),
      BallModel.deleteMany({}),
      SimulatorLeaseModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await demoSimulator.stop();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Persistence & Concurrency', () => {
    it('19. increases sequence numbers monotonically across deliveries', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 2);
      const b1 = await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 1 });
      const b2 = await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 4 });
      const b3 = await commitDelivery(DEMO_MATCH_ID, { extrasType: 'wide', extraRuns: 1 });

      expect(b1.ball.seq).toBe(1);
      expect(b2.ball.seq).toBe(2);
      expect(b3.ball.seq).toBe(3);
    });

    it('20. prevents duplicate sequence numbers under concurrent writes', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 5);
      const writes = Array.from({ length: 10 }, () =>
        commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 1 }),
      );
      const results = await Promise.all(writes);
      const seqs = results.map((r) => r.ball.seq).sort((a, b) => a - b);

      expect(new Set(seqs).size).toBe(10);
      expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

      const persistedCount = await BallModel.countDocuments({ matchId: DEMO_MATCH_ID });
      expect(persistedCount).toBe(10);
    });

    it('21 & 22. reconstructs scoreboard accurately from persisted deliveries (survives restart)', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 2);
      await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 4 });
      await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 2 });
      await commitDelivery(DEMO_MATCH_ID, { extrasType: 'wide', extraRuns: 1 });

      // Simulate corrupted/stale snapshot on Match document after a crash.
      await MatchModel.updateOne(
        { matchId: DEMO_MATCH_ID },
        { $set: { totalRuns: 0, legalBalls: 0, lastCommittedSeq: 0 } },
      );

      const rebuilt = await reconstructAndSyncMatch(DEMO_MATCH_ID);
      expect(rebuilt.totalRuns).toBe(7);
      expect(rebuilt.legalBalls).toBe(2);
      expect(rebuilt.lastCommittedSeq).toBe(3);
    });

    it('23. simulator leadership lease prevents duplicate generators', async () => {
      const ownerA = 'sim-instance-A';
      const ownerB = 'sim-instance-B';

      const acquiredA = await acquireOrRenewLease(DEMO_MATCH_ID, ownerA, 5000);
      const acquiredB = await acquireOrRenewLease(DEMO_MATCH_ID, ownerB, 5000);

      expect(acquiredA).toBe(true);
      expect(acquiredB).toBe(false);

      await releaseLease(DEMO_MATCH_ID, ownerA);
      const acquiredBAfterRelease = await acquireOrRenewLease(DEMO_MATCH_ID, ownerB, 5000);
      expect(acquiredBAfterRelease).toBe(true);
    });
  });

  describe('Match APIs & Admin Simulation RBAC', () => {
    it('24. GET /api/matches returns available matches including demo', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 2);
      const res = await request(app).get('/api/matches');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.matches)).toBe(true);
      expect(res.body.matches.some((m: { matchId: string }) => m.matchId === 'demo')).toBe(true);
    });

    it('25. GET /api/matches/demo returns match state and scoreboard', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 2);
      await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 6 });

      const res = await request(app).get('/api/matches/demo');
      expect(res.status).toBe(200);
      expect(res.body.match.matchId).toBe('demo');
      expect(res.body.match.totalRuns).toBe(6);
      expect(res.body.match.overs).toBe('0.1');
    });

    it('26. GET /api/matches/demo/scorecard returns full batting, bowling, extras, FoW', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 2);
      await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 4 });
      await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', wicket: true, wicketType: 'bowled' });

      const res = await request(app).get('/api/matches/demo/scorecard');
      expect(res.status).toBe(200);
      const innings1 = res.body.scorecard.innings[0];
      expect(innings1.totalRuns).toBe(4);
      expect(innings1.wickets).toBe(1);
      expect(innings1.overs).toBe('0.2');
      expect(Array.isArray(innings1.batting)).toBe(true);
      expect(Array.isArray(innings1.bowling)).toBe(true);
      expect(innings1.fallOfWickets).toHaveLength(1);
    });

    it('27. rejects unauthorized POST /api/matches/demo/simulate with HTTP 401', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 2);
      const res = await request(app).post('/api/matches/demo/simulate');
      expect(res.status).toBe(401);
    });

    it('28. rejects fan POST /api/matches/demo/simulate with HTTP 403', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 2);
      const fanToken = signAccessToken({ sub: '507f1f77bcf86cd799439011', role: 'fan' });
      const res = await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${fanToken}`);
      expect(res.status).toBe(403);
    });

    it('29. allows admin POST /api/matches/demo/simulate and records delivery', async () => {
      await ensureDemoMatch(DEMO_MATCH_ID, 2);
      const passwordHash = await hashPassword('AdminPassword123');
      const admin = await UserModel.create({
        name: 'Admin',
        email: 'admin@example.com',
        passwordHash,
        role: 'admin',
      });
      const adminToken = signAccessToken({ sub: admin._id.toString(), role: 'admin' });

      const res = await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ extrasType: 'none', batRuns: 4 });

      expect(res.status).toBe(200);
      expect(res.body.ball.batRuns).toBe(4);
      expect(res.body.match.totalRuns).toBe(4);
      expect(res.body.ball.seq).toBe(1);
    });
  });

  describe('Simulator Lifecycle', () => {
    it('30, 31 & 32. starts automatically, generates deliveries, and persists them in MongoDB', async () => {
      await demoSimulator.start();
      expect(demoSimulator.isActive()).toBe(true);

      // Trigger one more deterministic tick and stop cleanly.
      await new Promise((resolve) => setTimeout(resolve, 650));
      await demoSimulator.stop();

      const count = await BallModel.countDocuments({ matchId: DEMO_MATCH_ID });
      expect(count).toBeGreaterThanOrEqual(1);
    });

    it('33 & 34. transitions innings and match cycles WITHOUT resetting sequence numbers', async () => {
      // Configure a 1-over-per-innings match for fast deterministic lifecycle verification.
      await ensureDemoMatch(DEMO_MATCH_ID, 1);

      let lastSeq = 0;
      let transitioned = false;
      for (let i = 0; i < 6; i++) {
        const res = await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 2 });
        lastSeq = res.ball.seq;
        if (res.inningsTransitioned) transitioned = true;
      }

      expect(transitioned).toBe(true);
      expect(lastSeq).toBe(6);

      const midMatch = await MatchModel.findOne({ matchId: DEMO_MATCH_ID }).lean();
      expect(midMatch?.innings).toBe(2);
      expect(midMatch?.target).toBe(13);

      // Finish innings 2 by chasing target with 3 fours + 1 single (or 2 sixes + 1 single).
      await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 6 });
      await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 6 });
      const winRes = await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 1 });

      expect(winRes.matchCompleted).toBe(true);
      expect(winRes.match.status).toBe('completed');
      expect(winRes.ball.seq).toBe(9);

      // Start next cycle and verify seq continues monotonically (next ball is seq 10, NOT 1).
      const cycle2 = await startNextMatchCycle(DEMO_MATCH_ID);
      expect(cycle2.matchCycle).toBe(2);
      expect(cycle2.status).toBe('live');
      expect(cycle2.innings).toBe(1);
      expect(cycle2.lastSeq).toBe(9);

      const firstBallCycle2 = await commitDelivery(DEMO_MATCH_ID, { extrasType: 'none', batRuns: 1 });
      expect(firstBallCycle2.ball.matchCycle).toBe(2);
      expect(firstBallCycle2.ball.seq).toBe(10);

      // Historical balls from cycle 1 are preserved.
      const totalBalls = await BallModel.countDocuments({ matchId: DEMO_MATCH_ID });
      expect(totalBalls).toBe(10);
    });
  });
});
