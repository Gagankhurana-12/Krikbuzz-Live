import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-super-secret-jwt-key-minimum-32-chars';
process.env.JWT_EXPIRES_IN = '1h';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_live_predictions_test';

import { createApp } from '../src/app.js';
import { BallModel } from '../src/models/ball.model.js';
import { MatchModel } from '../src/models/match.model.js';
import { PredictionModel } from '../src/models/prediction.model.js';
import { UserModel } from '../src/models/user.model.js';
import {
  commitDelivery,
  ensureDemoMatch,
  startNextMatchCycle,
} from '../src/services/matchPersistence.service.js';
import {
  reconcilePendingPredictionsForMatch,
  scorePredictionsForOver,
} from '../src/services/prediction.service.js';
import { getBucketForRuns, getDeliveryOverNumber, scorePredictionBucket } from '../src/services/predictionScoring.js';
import { signAccessToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';

async function createFan(name: string, email: string) {
  const passwordHash = await hashPassword('SecurePassword123');
  const user = await UserModel.create({ name, email, passwordHash, role: 'fan' });
  const token = signAccessToken({ sub: user._id.toString(), role: 'fan' });
  return { user, token };
}

describe('Phase 5 — Over Predictions, Scoring & Leaderboard', () => {
  const app = createApp();

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      UserModel.syncIndexes(),
      MatchModel.syncIndexes(),
      BallModel.syncIndexes(),
      PredictionModel.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      MatchModel.deleteMany({}),
      BallModel.deleteMany({}),
      PredictionModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Scoring math helpers', () => {
    it('maps runs to buckets and scores exact=10, adjacent=3, incorrect=0', () => {
      expect(getBucketForRuns(0)).toBe('0-5');
      expect(getBucketForRuns(5)).toBe('0-5');
      expect(getBucketForRuns(6)).toBe('6-10');
      expect(getBucketForRuns(10)).toBe('6-10');
      expect(getBucketForRuns(11)).toBe('11+');

      expect(scorePredictionBucket('0-5', 4)).toBe(10);
      expect(scorePredictionBucket('0-5', 8)).toBe(3);
      expect(scorePredictionBucket('0-5', 12)).toBe(0);
      expect(scorePredictionBucket('6-10', 2)).toBe(3);
      expect(scorePredictionBucket('6-10', 14)).toBe(3);
      expect(scorePredictionBucket('11+', 7)).toBe(3);
      expect(scorePredictionBucket('11+', 3)).toBe(0);
    });

    it('maps Ball over/ball snapshots to 1-indexed over numbers accurately', () => {
      expect(getDeliveryOverNumber({ over: 0, ball: 0, isLegalDelivery: false })).toBe(1);
      expect(getDeliveryOverNumber({ over: 0, ball: 1, isLegalDelivery: true })).toBe(1);
      expect(getDeliveryOverNumber({ over: 1, ball: 0, isLegalDelivery: true })).toBe(1); // 6th legal ball
      expect(getDeliveryOverNumber({ over: 1, ball: 0, isLegalDelivery: false })).toBe(2); // wide starting over 2
      expect(getDeliveryOverNumber({ over: 2, ball: 0, isLegalDelivery: true })).toBe(2); // 12th legal ball
    });
  });

  describe('Prediction submission & validation', () => {
    it('requires authentication and validates bucket, match, innings, and over', async () => {
      await ensureDemoMatch('demo', 5);
      const { token } = await createFan('Aarav', 'aarav@example.com');

      const unauth = await request(app)
        .post('/api/matches/demo/predictions')
        .send({ innings: 1, over: 1, bucket: '6-10' });
      expect(unauth.status).toBe(401);

      const badBucket = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '12-20' });
      expect(badBucket.status).toBe(400);

      const missingMatch = await request(app)
        .post('/api/matches/unknown/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });
      expect(missingMatch.status).toBe(404);

      const wrongInnings = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 2, over: 1, bucket: '6-10' });
      expect(wrongInnings.status).toBe(409);

      const outOfRangeOver = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 9, bucket: '6-10' });
      expect(outOfRangeOver.status).toBe(400);
    });

    it('accepts valid predictions and prevents duplicates (including concurrent requests)', async () => {
      await ensureDemoMatch('demo', 5);
      const { token } = await createFan('Gagan', 'gagan@example.com');

      const [r1, r2] = await Promise.all([
        request(app)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${token}`)
          .send({ innings: 1, over: 1, bucket: '6-10' }),
        request(app)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${token}`)
          .send({ innings: 1, over: 1, bucket: '11+' }),
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);

      const count = await PredictionModel.countDocuments({ matchId: 'demo' });
      expect(count).toBe(1);
    });
  });

  describe('Locking, scoring, extras, idempotency & lifecycle edge cases', () => {
    it('locks on first delivery (even a wide), does NOT lock next over, and rejects late submission', async () => {
      await ensureDemoMatch('demo', 5);
      const { token } = await createFan('Rohan', 'rohan@example.com');

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' })
        .expect(201);

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 2, bucket: '6-10' })
        .expect(201);

      // First delivery of over 1 is a WIDE (illegal delivery).
      await commitDelivery('demo', { extrasType: 'wide', extraRuns: 1 });

      const mine = await request(app)
        .get('/api/matches/demo/predictions/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const over1 = mine.body.predictions.find((p: { over: number }) => p.over === 1);
      const over2 = mine.body.predictions.find((p: { over: number }) => p.over === 2);
      expect(over1.status).toBe('locked');
      expect(over1.lockedAt).toBeTruthy();
      expect(over2.status).toBe('pending');

      // Another fan cannot submit for already-started over 1.
      const { token: token2 } = await createFan('Priya', 'priya@example.com');
      const lateRes = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token2}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });
      expect(lateRes.status).toBe(409);
      expect(lateRes.body.error.code).toBe('OVER_LOCKED');
    });

    it('scores overs including extras (>6 deliveries), is idempotent, and handles recovery', async () => {
      await ensureDemoMatch('demo', 3);
      const exactUser = await createFan('Exact', 'exact@example.com');
      const adjUser = await createFan('Adjacent', 'adj@example.com');
      const missUser = await createFan('Miss', 'miss@example.com');

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${exactUser.token}`)
        .send({ innings: 1, over: 1, bucket: '11+' })
        .expect(201);

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${adjUser.token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' })
        .expect(201);

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${missUser.token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' })
        .expect(201);

      // 8 deliveries in Over 1: wide (1) + no-ball+1 (2) + 6 legal balls (4,1,0,2,1,1 = 9) => total 12 runs (11+).
      await commitDelivery('demo', { extrasType: 'wide', extraRuns: 1 });
      await commitDelivery('demo', { extrasType: 'no_ball', extraRuns: 1, batRuns: 1 });
      await commitDelivery('demo', { extrasType: 'none', batRuns: 4 });
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 });
      await commitDelivery('demo', { extrasType: 'none', batRuns: 0 });
      await commitDelivery('demo', { extrasType: 'none', batRuns: 2 });
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 });
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 });

      // Re-run scoring explicitly to verify idempotency.
      const rerun = await scorePredictionsForOver('demo', 1, 1, 1);
      expect(rerun.scoredCount).toBe(0);
      expect(rerun.actualRuns).toBe(12);

      const exactPreds = await PredictionModel.find({ userId: exactUser.user._id }).lean();
      const adjPreds = await PredictionModel.find({ userId: adjUser.user._id }).lean();
      const missPreds = await PredictionModel.find({ userId: missUser.user._id }).lean();

      expect(exactPreds[0]).toMatchObject({ status: 'scored', actualRuns: 12, pointsAwarded: 10 });
      expect(adjPreds[0]).toMatchObject({ status: 'scored', actualRuns: 12, pointsAwarded: 3 });
      expect(missPreds[0]).toMatchObject({ status: 'scored', actualRuns: 12, pointsAwarded: 0 });

      // Check summary exposes aggregate distribution without private user fields.
      const summaryRes = await request(app)
        .get('/api/matches/demo/predictions/summary')
        .set('Authorization', `Bearer ${exactUser.token}`)
        .expect(200);

      expect(summaryRes.body.summary).toHaveLength(1);
      expect(summaryRes.body.summary[0]).toMatchObject({
        matchCycle: 1,
        innings: 1,
        over: 1,
        totalPredictions: 3,
        actualRuns: 12,
        buckets: { '0-5': 1, '6-10': 1, '11+': 1 },
      });
      expect(JSON.stringify(summaryRes.body)).not.toContain('exact@example.com');
    });

    it('resolves partial and unstarted over predictions when innings ends early (all-out)', async () => {
      await ensureDemoMatch('demo', 3);
      const { token } = await createFan('Vikram', 'vikram@example.com');

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' })
        .expect(201);

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 3, bucket: '6-10' })
        .expect(201);

      // 10 wickets in 10 balls (ends innings partway through Over 2).
      for (let i = 0; i < 10; i++) {
        await commitDelivery('demo', { extrasType: 'none', wicket: true, wicketType: 'bowled' });
      }

      const mine = await request(app)
        .get('/api/matches/demo/predictions/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const over1 = mine.body.predictions.find((p: { over: number }) => p.over === 1);
      const over3 = mine.body.predictions.find((p: { over: number }) => p.over === 3);

      expect(over1).toMatchObject({ status: 'scored', actualRuns: 0, pointsAwarded: 10 });
      expect(over3).toMatchObject({ status: 'scored', actualRuns: null, pointsAwarded: 0 });
    });

    it('recovers unscored locked predictions on server restart', async () => {
      await ensureDemoMatch('demo', 2);
      const { user, token } = await createFan('Karan', 'karan@example.com');

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' })
        .expect(201);

      for (let i = 0; i < 6; i++) {
        await commitDelivery('demo', { extrasType: 'none', batRuns: 0 });
      }

      // Simulate restart where prediction remained stuck in 'locked'.
      await PredictionModel.updateOne(
        { userId: user._id },
        { $set: { status: 'locked', actualRuns: null, pointsAwarded: null, scoredAt: null } },
      );

      await reconcilePendingPredictionsForMatch('demo');

      const recovered = await PredictionModel.findOne({ userId: user._id }).lean();
      expect(recovered).toMatchObject({ status: 'scored', actualRuns: 0, pointsAwarded: 10 });
    });

    it('isolates predictions across match cycles', async () => {
      await ensureDemoMatch('demo', 1);
      const { token } = await createFan('Dev', 'dev@example.com');

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' })
        .expect(201);

      // Finish innings 1 (6 balls) and innings 2 (6 balls), then start cycle 2.
      for (let i = 0; i < 6; i++) {
        await commitDelivery('demo', { extrasType: 'none', batRuns: 0 });
      }
      await commitDelivery('demo', { extrasType: 'none', batRuns: 1 });
      await startNextMatchCycle('demo');

      // Same user can predict innings 1, over 1 in cycle 2.
      const res = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' })
        .expect(201);

      expect(res.body.prediction.matchCycle).toBe(2);
    });
  });

  describe('Leaderboard aggregation & tie-breaking', () => {
    it('ranks users by totalPoints, correctPredictions, totalScored, name and hides private fields', async () => {
      await ensureDemoMatch('demo', 3);
      const alice = await createFan('Alice', 'alice@example.com');
      const bob = await createFan('Bob', 'bob@example.com');
      const charlie = await createFan('Charlie', 'charlie@example.com');
      const unscored = await createFan('Unscored', 'unscored@example.com');

      // Over 1: Alice exact (10), Bob adjacent (3), Charlie miss (0)
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' });
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${bob.token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${charlie.token}`)
        .send({ innings: 1, over: 1, bucket: '11+' });

      // Score Over 1 with 0 runs ('0-5')
      for (let i = 0; i < 6; i++) {
        await commitDelivery('demo', { extrasType: 'none', batRuns: 0 });
      }

      // Unscored user predicts Over 2 (pending) — must NOT appear on leaderboard.
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${unscored.token}`)
        .send({ innings: 1, over: 2, bucket: '0-5' })
        .expect(201);

      const res = await request(app).get('/api/matches/demo/leaderboard').expect(200);
      expect(res.body.leaderboard).toEqual([
        { rank: 1, name: 'Alice', totalPoints: 10, correctPredictions: 1, totalScoredPredictions: 1 },
        { rank: 2, name: 'Bob', totalPoints: 3, correctPredictions: 0, totalScoredPredictions: 1 },
        { rank: 3, name: 'Charlie', totalPoints: 0, correctPredictions: 0, totalScoredPredictions: 1 },
      ]);

      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('alice@example.com');
      expect(serialized).not.toContain('passwordHash');
    });
  });
});
