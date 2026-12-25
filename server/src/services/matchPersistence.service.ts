import { DEMO_AWAY_SQUAD, DEMO_HOME_SQUAD, DEMO_MATCH_ID } from '../config/demoSquads.js';
import { env } from '../config/env.js';
import { BallModel, type IBall } from '../models/ball.model.js';
import { MatchModel, type IMatch } from '../models/match.model.js';
import type { DeliveryInput, InningsState } from '../types/cricket.js';
import { AppError } from '../utils/AppError.js';
import { ballBroadcaster } from '../sockets/ballBroadcaster.js';
import {
  applyDelivery,
  createInitialInningsState,
  formatOvers,
  reconstructInningsFromBalls,
} from './cricketEngine.js';
import { isRedisConfigured } from '../config/redis.js';
import { enqueueCommentaryGeneration } from './commentary.service.js';
import { recordCommentaryOutbox } from './durableCommentaryQueue.service.js';
import { triggerInningsSummaryAsync } from './inningsSummary.service.js';
import {
  handleInningsCompletionPredictions,
  lockPredictionsForOver,
  reconcilePendingPredictionsForMatch,
  scorePredictionsForOver,
} from './prediction.service.js';
import { getDeliveryOverNumber } from './predictionScoring.js';

export interface MatchSummaryView {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  battingTeam: string;
  bowlingTeam: string;
  innings: 1 | 2;
  status: IMatch['status'];
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  currentOver: number;
  currentBall: number;
  overs: string;
  currentRunRate: number;
  target: number | null;
  winner: string | null;
  resultText: string | null;
  maxOversPerInnings: number;
  matchCycle: number;
  lastSeq: number;
  currentBatters: [string, string];
  currentBowler: string;
  updatedAt: string;
}

export function formatMatchSummary(match: IMatch): MatchSummaryView {
  return {
    matchId: match.matchId,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    innings: match.innings,
    status: match.status,
    totalRuns: match.totalRuns,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    currentOver: match.currentOver,
    currentBall: match.currentBall,
    overs: formatOvers(match.legalBalls),
    currentRunRate: match.currentRunRate,
    target: match.target,
    winner: match.winner,
    resultText: match.resultText,
    maxOversPerInnings: match.maxOversPerInnings,
    matchCycle: match.matchCycle,
    lastSeq: match.lastCommittedSeq,
    currentBatters: match.currentBatters,
    currentBowler: match.currentBowler,
    updatedAt: match.updatedAt instanceof Date ? match.updatedAt.toISOString() : String(match.updatedAt),
  };
}

function buildFreshCycleFields(
  homeTeam: string,
  awayTeam: string,
  matchCycle: number,
  maxOversPerInnings: number,
) {
  const firstInnings = createInitialInningsState({
    inningsNumber: 1,
    battingTeam: homeTeam,
    bowlingTeam: awayTeam,
  });

  return {
    homeTeam,
    awayTeam,
    battingTeam: homeTeam,
    bowlingTeam: awayTeam,
    innings: 1 as const,
    status: 'live' as const,
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    currentOver: 0,
    currentBall: 0,
    currentRunRate: 0,
    target: null,
    winner: null,
    resultText: null,
    maxOversPerInnings,
    matchCycle,
    currentBatters: [firstInnings.striker, firstInnings.nonStriker] as [string, string],
    currentBowler: firstInnings.currentBowler,
    inningsState: [firstInnings],
  };
}

/**
 * Ensures the `demo` match exists in MongoDB and reconciles snapshot if a prior
 * process crashed between inserting a Ball and updating the Match snapshot.
 */
export async function ensureDemoMatch(
  matchId = DEMO_MATCH_ID,
  maxOversPerInnings = env.DEMO_MAX_OVERS,
): Promise<IMatch> {
  const existing = await MatchModel.findOne({ matchId }).lean();
  if (existing) {
    const recovered =
      existing.lastSeq > existing.lastCommittedSeq
        ? await reconstructAndSyncMatch(matchId)
        : existing;
    // Ensure any locked/completed over predictions are reconciled after restart.
    await reconcilePendingPredictionsForMatch(matchId);
    return recovered;
  }

  const initialFields = buildFreshCycleFields(
    DEMO_HOME_SQUAD.name,
    DEMO_AWAY_SQUAD.name,
    1,
    maxOversPerInnings,
  );

  try {
    const created = await MatchModel.create({
      matchId,
      ...initialFields,
      lastSeq: 0,
      lastCommittedSeq: 0,
    });
    return created.toObject();
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
    ) {
      const refetched = await MatchModel.findOne({ matchId }).lean();
      if (refetched) return refetched;
    }
    throw error;
  }
}

/**
 * Starts a new match cycle for an already-completed match.
 * NEVER resets `lastSeq` / `lastCommittedSeq` and NEVER deletes historical balls.
 */
export async function startNextMatchCycle(matchId: string): Promise<IMatch> {
  const match = await MatchModel.findOne({ matchId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const nextCycle = match.matchCycle + 1;
  // Swap home/away order slightly across cycles for variety while keeping teams consistent.
  const battingFirst = nextCycle % 2 === 1 ? match.homeTeam : match.awayTeam;
  const bowlingFirst = nextCycle % 2 === 1 ? match.awayTeam : match.homeTeam;

  const freshInnings = createInitialInningsState({
    inningsNumber: 1,
    battingTeam: battingFirst,
    bowlingTeam: bowlingFirst,
  });

  const updated = await MatchModel.findOneAndUpdate(
    { matchId, matchCycle: match.matchCycle },
    {
      $set: {
        battingTeam: battingFirst,
        bowlingTeam: bowlingFirst,
        innings: 1,
        status: 'live',
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        currentOver: 0,
        currentBall: 0,
        currentRunRate: 0,
        target: null,
        winner: null,
        resultText: null,
        matchCycle: nextCycle,
        currentBatters: [freshInnings.striker, freshInnings.nonStriker],
        currentBowler: freshInnings.currentBowler,
        inningsState: [freshInnings],
      },
    },
    { new: true },
  ).lean();

  if (!updated) {
    const latest = await MatchModel.findOne({ matchId }).lean();
    if (!latest) throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
    return latest;
  }

  return updated;
}

/**
 * Atomically reserves a monotonic sequence number, persists the Ball document FIRST
 * (immutable source of truth), and then advances the Match snapshot safely.
 */
export async function commitDelivery(
  matchId: string,
  input: DeliveryInput,
): Promise<{ match: IMatch; ball: IBall; matchCompleted: boolean; inningsTransitioned: boolean }> {
  // Atomically reserve the next sequence number on the Match document.
  const reservedMatch = await MatchModel.findOneAndUpdate(
    { matchId },
    { $inc: { lastSeq: 1 } },
    { new: true },
  ).lean();

  if (!reservedMatch) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  if (reservedMatch.status === 'completed') {
    throw new AppError('Cannot record a delivery for a completed match', 409, 'MATCH_COMPLETED');
  }

  const seq = reservedMatch.lastSeq;
  const activeInningsIndex = reservedMatch.inningsState.findIndex(
    (inn) => inn.inningsNumber === reservedMatch.innings,
  );

  if (activeInningsIndex === -1) {
    throw new AppError('Active innings state is missing', 500, 'INVALID_MATCH_STATE');
  }

  const activeInnings = reservedMatch.inningsState[activeInningsIndex];

  const { nextState, ball, inningsCompleted, targetReached } = applyDelivery(activeInnings, input, {
    matchId,
    matchCycle: reservedMatch.matchCycle,
    seq,
    maxOversPerInnings: reservedMatch.maxOversPerInnings,
    target: reservedMatch.target,
  });

  // 1) Persist the immutable Ball document BEFORE committing the Match snapshot.
  // Unique index { matchId: 1, seq: 1 } guarantees zero duplicate sequence numbers.
  const createdBall = await BallModel.create(ball);
  const persistedBall = createdBall.toObject();

  // Lock predictions for this delivery's over immediately after the ball is persisted.
  const deliveryOver = getDeliveryOverNumber(persistedBall);
  await lockPredictionsForOver(
    matchId,
    reservedMatch.matchCycle,
    reservedMatch.innings,
    deliveryOver,
  );

  // Broadcast ONLY after MongoDB persistence succeeds.
  ballBroadcaster.broadcastCommittedBall(persistedBall);

  // 2) Prepare next Match snapshot including innings / match lifecycle transitions.
  const nextInningsStates: InningsState[] = reservedMatch.inningsState.map((inn, idx) =>
    idx === activeInningsIndex ? nextState : inn,
  );

  let nextStatus: IMatch['status'] = 'live';
  let nextInnings: 1 | 2 = reservedMatch.innings;
  let nextTarget: number | null = reservedMatch.target;
  let nextWinner: string | null = reservedMatch.winner;
  let nextResultText: string | null = reservedMatch.resultText;
  let displayInnings = nextState;
  let inningsTransitioned = false;
  let matchCompleted = false;

  if (inningsCompleted && reservedMatch.innings === 1) {
    // Transition from innings 1 -> innings 2, keeping seq strictly monotonic.
    nextTarget = nextState.totalRuns + 1;
    nextInnings = 2;
    const secondInnings = createInitialInningsState({
      inningsNumber: 2,
      battingTeam: nextState.bowlingTeam,
      bowlingTeam: nextState.battingTeam,
    });
    nextInningsStates.push(secondInnings);
    displayInnings = secondInnings;
    inningsTransitioned = true;
  } else if (inningsCompleted && reservedMatch.innings === 2) {
    // Complete the match and determine winner or tie.
    nextStatus = 'completed';
    matchCompleted = true;
    const targetScore = nextTarget ?? 0;

    if (targetReached || nextState.totalRuns >= targetScore) {
      nextWinner = nextState.battingTeam;
      const wicketsRemaining = 10 - nextState.wickets;
      nextResultText = `${nextState.battingTeam} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
    } else if (nextState.totalRuns === targetScore - 1) {
      nextWinner = null;
      nextResultText = 'Match tied';
    } else {
      nextWinner = nextState.bowlingTeam;
      const runsMargin = targetScore - 1 - nextState.totalRuns;
      nextResultText = `${nextState.bowlingTeam} won by ${runsMargin} run${runsMargin === 1 ? '' : 's'}`;
    }
  }

  // Only advance the snapshot if no newer seq has already been committed.
  const updatedMatch = await MatchModel.findOneAndUpdate(
    { matchId, lastCommittedSeq: { $lt: seq } },
    {
      $set: {
        battingTeam: displayInnings.battingTeam,
        bowlingTeam: displayInnings.bowlingTeam,
        innings: nextInnings,
        status: nextStatus,
        totalRuns: displayInnings.totalRuns,
        wickets: displayInnings.wickets,
        legalBalls: displayInnings.legalBalls,
        currentOver: displayInnings.currentOver,
        currentBall: displayInnings.currentBall,
        currentRunRate: displayInnings.currentRunRate,
        target: nextTarget,
        winner: nextWinner,
        resultText: nextResultText,
        currentBatters: [displayInnings.striker, displayInnings.nonStriker],
        currentBowler: displayInnings.currentBowler,
        inningsState: nextInningsStates,
        lastCommittedSeq: seq,
      },
    },
    { new: true },
  ).lean();

  const deliveredCompletedOver = persistedBall.isLegalDelivery && persistedBall.ball === 0;
  if (inningsCompleted) {
    await handleInningsCompletionPredictions(
      matchId,
      reservedMatch.matchCycle,
      reservedMatch.innings,
    );
    // Non-blocking AI innings summary with 3 highlights (G2).
    triggerInningsSummaryAsync({
      matchId,
      matchCycle: reservedMatch.matchCycle,
      innings: nextState,
      target: nextTarget,
    });
  } else if (deliveredCompletedOver) {
    await scorePredictionsForOver(
      matchId,
      reservedMatch.matchCycle,
      reservedMatch.innings,
      deliveryOver,
    );
  }

  if (!updatedMatch) {
    const latest = await MatchModel.findOne({ matchId }).lean();
    if (!latest) throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
    enqueueCommentaryGeneration(persistedBall, latest);
    return {
      match: latest,
      ball: persistedBall,
      matchCompleted,
      inningsTransitioned,
    };
  }

  // Non-blocking durable commentary outbox + queue AFTER persistence and ball broadcast.
  if (isRedisConfigured()) {
    void recordCommentaryOutbox({
      matchId: persistedBall.matchId,
      matchCycle: persistedBall.matchCycle,
      innings: persistedBall.innings,
      seq: persistedBall.seq,
    });
  } else {
    enqueueCommentaryGeneration(persistedBall, updatedMatch);
  }

  return {
    match: updatedMatch,
    ball: persistedBall,
    matchCompleted,
    inningsTransitioned,
  };
}

/**
 * Reconstructs the current match cycle's scorecard strictly from persisted Ball records
 * and updates the Match snapshot in MongoDB.
 */
export async function reconstructAndSyncMatch(matchId: string): Promise<IMatch> {
  const match = await MatchModel.findOne({ matchId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const balls = await BallModel.find({ matchId, matchCycle: match.matchCycle })
    .sort({ seq: 1 })
    .lean();

  const maxBallInDb = await BallModel.findOne({ matchId }).sort({ seq: -1 }).lean();
  const highestSeq = Math.max(match.lastSeq, maxBallInDb?.seq ?? 0);

  if (balls.length === 0) {
    return match;
  }

  const firstInningsBalls = balls.filter((b) => b.innings === 1);
  const secondInningsBalls = balls.filter((b) => b.innings === 2);

  const battingFirst =
    firstInningsBalls[0]?.batsman && match.matchCycle % 2 === 0 ? match.awayTeam : match.homeTeam;
  const bowlingFirst = battingFirst === match.homeTeam ? match.awayTeam : match.homeTeam;

  const reconstructedFirst = reconstructInningsFromBalls({
    inningsNumber: 1,
    battingTeam: battingFirst,
    bowlingTeam: bowlingFirst,
    balls: firstInningsBalls,
    maxOversPerInnings: match.maxOversPerInnings,
  });

  const inningsStates: InningsState[] = [reconstructedFirst];
  let displayInnings = reconstructedFirst;
  let currentInnings: 1 | 2 = 1;
  let target: number | null = null;
  let status: IMatch['status'] = 'live';
  let winner: string | null = null;
  let resultText: string | null = null;

  if (reconstructedFirst.isCompleted || secondInningsBalls.length > 0) {
    target = reconstructedFirst.totalRuns + 1;
    currentInnings = 2;
    const reconstructedSecond = reconstructInningsFromBalls({
      inningsNumber: 2,
      battingTeam: bowlingFirst,
      bowlingTeam: battingFirst,
      balls: secondInningsBalls,
      maxOversPerInnings: match.maxOversPerInnings,
      target,
    });
    inningsStates.push(reconstructedSecond);
    displayInnings = reconstructedSecond;

    if (reconstructedSecond.isCompleted) {
      status = 'completed';
      if (reconstructedSecond.totalRuns >= target) {
        winner = reconstructedSecond.battingTeam;
        const wicketsRemaining = 10 - reconstructedSecond.wickets;
        resultText = `${winner} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
      } else if (reconstructedSecond.totalRuns === target - 1) {
        winner = null;
        resultText = 'Match tied';
      } else {
        winner = reconstructedSecond.bowlingTeam;
        const margin = target - 1 - reconstructedSecond.totalRuns;
        resultText = `${winner} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  }

  const synced = await MatchModel.findOneAndUpdate(
    { matchId },
    {
      $set: {
        battingTeam: displayInnings.battingTeam,
        bowlingTeam: displayInnings.bowlingTeam,
        innings: currentInnings,
        status,
        totalRuns: displayInnings.totalRuns,
        wickets: displayInnings.wickets,
        legalBalls: displayInnings.legalBalls,
        currentOver: displayInnings.currentOver,
        currentBall: displayInnings.currentBall,
        currentRunRate: displayInnings.currentRunRate,
        target,
        winner,
        resultText,
        currentBatters: [displayInnings.striker, displayInnings.nonStriker],
        currentBowler: displayInnings.currentBowler,
        inningsState: inningsStates,
        lastSeq: highestSeq,
        lastCommittedSeq: highestSeq,
      },
    },
    { new: true },
  ).lean();

  return synced ?? match;
}

export async function listMatches(): Promise<MatchSummaryView[]> {
  const matches = await MatchModel.find({}).sort({ matchId: 1 }).lean();
  return matches.map(formatMatchSummary);
}

export async function getMatchById(matchId: string): Promise<MatchSummaryView> {
  const match = await MatchModel.findOne({ matchId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }
  return formatMatchSummary(match);
}

export async function getMatchBallsSince(
  matchId: string,
  since = 0,
  limit = 200,
): Promise<IBall[]> {
  const exists = await MatchModel.exists({ matchId });
  if (!exists) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  return BallModel.find({
    matchId,
    seq: { $gt: since },
  })
    .sort({ seq: 1 })
    .limit(limit)
    .lean();
}

export async function getMatchScorecard(matchId: string) {
  const match = await MatchModel.findOne({ matchId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  return {
    matchId: match.matchId,
    matchCycle: match.matchCycle,
    status: match.status,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    currentInnings: match.innings,
    target: match.target,
    winner: match.winner,
    resultText: match.resultText,
    lastSeq: match.lastCommittedSeq,
    innings: match.inningsState.map((inn) => ({
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      totalRuns: inn.totalRuns,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      overs: formatOvers(inn.legalBalls),
      runRate: inn.currentRunRate,
      isCompleted: inn.isCompleted,
      extras: inn.extras,
      batting: inn.batters,
      bowling: inn.bowlers.map((bowler) => ({
        ...bowler,
        overs: formatOvers(bowler.legalBalls),
      })),
      fallOfWickets: inn.fallOfWickets,
    })),
  };
}
