import { Types } from 'mongoose';
import { BallModel } from '../models/ball.model.js';
import { MatchModel } from '../models/match.model.js';
import { PredictionModel, toPredictionView } from '../models/prediction.model.js';
import type {
  LeaderboardEntry,
  OverPredictionBucket,
  OverPredictionView,
  PredictionOverSummary,
} from '../types/prediction.js';
import { AppError } from '../utils/AppError.js';
import {
  EXACT_BUCKET_POINTS,
  PREDICTION_BUCKETS,
  getDeliveryOverNumber,
  scorePredictionBucket,
} from './predictionScoring.js';

async function getBallsForInningsOver(
  matchId: string,
  matchCycle: number,
  innings: 1 | 2,
  over: number,
) {
  const inningsBalls = await BallModel.find({
    matchId,
    matchCycle,
    innings,
  })
    .sort({ seq: 1 })
    .lean();

  return inningsBalls.filter((ball) => getDeliveryOverNumber(ball) === over);
}

/**
 * Locks all pending predictions for an exact (matchId, matchCycle, innings, over).
 * Safe to invoke on every delivery — only transitions documents currently in `pending`.
 */
export async function lockPredictionsForOver(
  matchId: string,
  matchCycle: number,
  innings: 1 | 2,
  over: number,
): Promise<number> {
  const result = await PredictionModel.updateMany(
    {
      matchId,
      matchCycle,
      innings,
      over,
      status: 'pending',
    },
    {
      $set: {
        status: 'locked',
        lockedAt: new Date(),
      },
    },
  );
  return result.modifiedCount;
}

/**
 * Idempotently scores all pending or locked predictions for a completed (or partial-ended) over
 * strictly from persisted MongoDB Ball records.
 * Re-running on an already-scored over awards no additional points.
 */
export async function scorePredictionsForOver(
  matchId: string,
  matchCycle: number,
  innings: 1 | 2,
  over: number,
): Promise<{ actualRuns: number; scoredCount: number }> {
  const overBalls = await getBallsForInningsOver(matchId, matchCycle, innings, over);
  if (overBalls.length === 0) {
    return { actualRuns: 0, scoredCount: 0 };
  }

  const actualRuns = overBalls.reduce((sum, ball) => sum + ball.runs, 0);
  const scoredAt = new Date();
  let scoredCount = 0;

  for (const bucket of PREDICTION_BUCKETS) {
    const pointsAwarded = scorePredictionBucket(bucket, actualRuns);
    const result = await PredictionModel.updateMany(
      {
        matchId,
        matchCycle,
        innings,
        over,
        bucket,
        status: { $in: ['pending', 'locked'] },
      },
      {
        $set: {
          status: 'scored',
          actualRuns,
          pointsAwarded,
          scoredAt,
        },
      },
    );
    scoredCount += result.modifiedCount;
  }

  return { actualRuns, scoredCount };
}

/**
 * Early innings termination policy:
 * 1) Any started/partial over with persisted deliveries is scored using its actual runs.
 * 2) Any unstarted future over (0 deliveries bowled) is resolved cleanly as `scored`
 *    with `actualRuns: null` and `pointsAwarded: 0` so predictions never remain pending forever.
 */
export async function handleInningsCompletionPredictions(
  matchId: string,
  matchCycle: number,
  innings: 1 | 2,
): Promise<void> {
  const inningsBalls = await BallModel.find({
    matchId,
    matchCycle,
    innings,
  }).lean();

  const startedOvers = new Set<number>();
  for (const ball of inningsBalls) {
    startedOvers.add(getDeliveryOverNumber(ball));
  }

  for (const over of startedOvers) {
    await scorePredictionsForOver(matchId, matchCycle, innings, over);
  }

  // Resolve any unstarted pending predictions for this ended innings.
  await PredictionModel.updateMany(
    {
      matchId,
      matchCycle,
      innings,
      status: { $in: ['pending', 'locked'] },
    },
    {
      $set: {
        status: 'scored',
        actualRuns: null,
        pointsAwarded: 0,
        scoredAt: new Date(),
      },
    },
  );
}

/**
 * Crash/restart recovery helper: ensures any started over has its predictions locked,
 * and any completed over (6 legal balls or ended innings) has its predictions scored.
 */
export async function reconcilePendingPredictionsForMatch(matchId: string): Promise<void> {
  const match = await MatchModel.findOne({ matchId }).lean();
  if (!match) return;

  const openPredictions = await PredictionModel.find({
    matchId,
    status: { $in: ['pending', 'locked'] },
  })
    .select({ matchCycle: 1, innings: 1, over: 1 })
    .lean();

  if (openPredictions.length === 0) return;

  const scopes = new Map<string, { matchCycle: number; innings: 1 | 2; over: number }>();
  for (const pred of openPredictions) {
    const key = `${pred.matchCycle}:${pred.innings}:${pred.over}`;
    scopes.set(key, {
      matchCycle: pred.matchCycle,
      innings: pred.innings,
      over: pred.over,
    });
  }

  for (const scope of scopes.values()) {
    const overBalls = await getBallsForInningsOver(
      matchId,
      scope.matchCycle,
      scope.innings,
      scope.over,
    );

    const inningsEnded =
      scope.matchCycle < match.matchCycle ||
      (scope.matchCycle === match.matchCycle &&
        (scope.innings < match.innings ||
          (match.status === 'completed' && scope.innings <= match.innings)));

    const legalBallsInOver = overBalls.filter((b) => b.isLegalDelivery).length;

    if (inningsEnded) {
      if (overBalls.length > 0) {
        await scorePredictionsForOver(matchId, scope.matchCycle, scope.innings, scope.over);
      } else {
        await PredictionModel.updateMany(
          {
            matchId,
            matchCycle: scope.matchCycle,
            innings: scope.innings,
            over: scope.over,
            status: { $in: ['pending', 'locked'] },
          },
          {
            $set: {
              status: 'scored',
              actualRuns: null,
              pointsAwarded: 0,
              scoredAt: new Date(),
            },
          },
        );
      }
      continue;
    }

    if (legalBallsInOver >= 6) {
      await scorePredictionsForOver(matchId, scope.matchCycle, scope.innings, scope.over);
    } else if (overBalls.length > 0) {
      await lockPredictionsForOver(matchId, scope.matchCycle, scope.innings, scope.over);
    }
  }
}

export async function submitPrediction(params: {
  userId: string;
  matchId: string;
  innings: 1 | 2;
  over: number;
  bucket: OverPredictionBucket;
}): Promise<OverPredictionView> {
  const { userId, matchId, innings, over, bucket } = params;

  const match = await MatchModel.findOne({ matchId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  if (match.status === 'completed') {
    throw new AppError('Match is already completed', 409, 'MATCH_COMPLETED');
  }

  if (innings !== match.innings) {
    throw new AppError(
      `Predictions are currently only accepted for innings ${match.innings}`,
      409,
      'INVALID_INNINGS',
    );
  }

  if (over < 1 || over > match.maxOversPerInnings) {
    throw new AppError(
      `Over must be between 1 and ${match.maxOversPerInnings}`,
      400,
      'INVALID_OVER',
    );
  }

  const currentActiveOver = Math.floor(match.legalBalls / 6) + 1;
  if (over < currentActiveOver) {
    throw new AppError(`Over ${over} is already completed`, 409, 'OVER_COMPLETED');
  }

  // Authoritative race-safe check directly against persisted Ball records.
  // Even if the first ball of the over was committed microseconds before Match snapshot update,
  // this blocks submission and ensures lingering pending predictions are locked.
  const overBalls = await getBallsForInningsOver(matchId, match.matchCycle, innings, over);
  if (overBalls.length > 0) {
    await lockPredictionsForOver(matchId, match.matchCycle, innings, over);
    throw new AppError(
      `Predictions for over ${over} are locked because the over has already started`,
      409,
      'OVER_LOCKED',
    );
  }

  try {
    const created = await PredictionModel.create({
      userId: new Types.ObjectId(userId),
      matchId,
      matchCycle: match.matchCycle,
      innings,
      over,
      bucket,
      status: 'pending',
      actualRuns: null,
      pointsAwarded: null,
      lockedAt: null,
      scoredAt: null,
    });

    // Double-check after insert in case the first delivery committed concurrently during create().
    const concurrentBalls = await getBallsForInningsOver(matchId, match.matchCycle, innings, over);
    if (concurrentBalls.length > 0) {
      await PredictionModel.deleteOne({ _id: created._id, status: 'pending' });
      await lockPredictionsForOver(matchId, match.matchCycle, innings, over);
      throw new AppError(
        `Predictions for over ${over} are locked because the over has already started`,
        409,
        'OVER_LOCKED',
      );
    }

    return toPredictionView(created);
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
    ) {
      throw new AppError(
        'You have already submitted a prediction for this over',
        409,
        'DUPLICATE_PREDICTION',
      );
    }
    throw error;
  }
}

export async function getUserPredictionsForMatch(
  userId: string,
  matchId: string,
): Promise<OverPredictionView[]> {
  const exists = await MatchModel.exists({ matchId });
  if (!exists) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const predictions = await PredictionModel.find({
    userId: new Types.ObjectId(userId),
    matchId,
  })
    .sort({ matchCycle: -1, innings: -1, over: -1 })
    .lean();

  return predictions.map((pred) => toPredictionView(pred));
}

export async function getPredictionSummaryForMatch(
  matchId: string,
): Promise<PredictionOverSummary[]> {
  const exists = await MatchModel.exists({ matchId });
  if (!exists) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const rows = await PredictionModel.aggregate<{
    _id: { matchCycle: number; innings: 1 | 2; over: number };
    totalPredictions: number;
    bucket0to5: number;
    bucket6to10: number;
    bucket11plus: number;
    actualRuns: number | null;
    statuses: string[];
  }>([
    { $match: { matchId } },
    {
      $group: {
        _id: { matchCycle: '$matchCycle', innings: '$innings', over: '$over' },
        totalPredictions: { $sum: 1 },
        bucket0to5: { $sum: { $cond: [{ $eq: ['$bucket', '0-5'] }, 1, 0] } },
        bucket6to10: { $sum: { $cond: [{ $eq: ['$bucket', '6-10'] }, 1, 0] } },
        bucket11plus: { $sum: { $cond: [{ $eq: ['$bucket', '11+'] }, 1, 0] } },
        actualRuns: { $max: '$actualRuns' },
        statuses: { $addToSet: '$status' },
      },
    },
    { $sort: { '_id.matchCycle': -1, '_id.innings': -1, '_id.over': -1 } },
  ]);

  return rows.map((row) => ({
    matchCycle: row._id.matchCycle,
    innings: row._id.innings,
    over: row._id.over,
    totalPredictions: row.totalPredictions,
    buckets: {
      '0-5': row.bucket0to5,
      '6-10': row.bucket6to10,
      '11+': row.bucket11plus,
    },
    actualRuns: row.actualRuns ?? null,
    status:
      row.statuses.length === 1
        ? (row.statuses[0] as 'pending' | 'locked' | 'scored')
        : 'mixed',
  }));
}

/**
 * Aggregates scored predictions per user for the selected match.
 * Tie-breaking order (deterministic & stable):
 * 1. totalPoints DESC
 * 2. correctPredictions (exact 10pt hits) DESC
 * 3. totalScoredPredictions DESC
 * 4. display name ASC
 * 5. userId ASC
 */
export async function getMatchLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const exists = await MatchModel.exists({ matchId });
  if (!exists) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const rows = await PredictionModel.aggregate<{
    _id: Types.ObjectId;
    name: string;
    totalPoints: number;
    correctPredictions: number;
    totalScoredPredictions: number;
  }>([
    { $match: { matchId, status: 'scored' } },
    {
      $group: {
        _id: '$userId',
        totalPoints: { $sum: { $ifNull: ['$pointsAwarded', 0] } },
        correctPredictions: {
          $sum: {
            $cond: [{ $eq: ['$pointsAwarded', EXACT_BUCKET_POINTS] }, 1, 0],
          },
        },
        totalScoredPredictions: { $sum: 1 },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: '$user' },
    {
      $project: {
        _id: 1,
        name: '$user.name',
        totalPoints: 1,
        correctPredictions: 1,
        totalScoredPredictions: 1,
      },
    },
    {
      $sort: {
        totalPoints: -1,
        correctPredictions: -1,
        totalScoredPredictions: -1,
        name: 1,
        _id: 1,
      },
    },
  ]);

  return rows.map((row, index) => ({
    rank: index + 1,
    name: row.name,
    totalPoints: row.totalPoints,
    correctPredictions: row.correctPredictions,
    totalScoredPredictions: row.totalScoredPredictions,
  }));
}
