import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { DEMO_MATCH_ID } from '../config/demoSquads.js';
import { env } from '../config/env.js';
import type { DeliveryInput, DismissalType } from '../types/cricket.js';
import { logger } from '../utils/logger.js';
import {
  commitDelivery,
  ensureDemoMatch,
  formatMatchSummary,
  startNextMatchCycle,
} from './matchPersistence.service.js';
import { acquireOrRenewLease, releaseLease } from './simulatorLease.service.js';

const WICKET_TYPES: DismissalType[] = [
  'caught',
  'bowled',
  'lbw',
  'run_out',
  'stumped',
  'hit_wicket',
];

/**
 * Generates a realistic cricket delivery outcome using weighted probabilities.
 */
export function generateRealisticDelivery(random: () => number = Math.random): DeliveryInput {
  const roll = random();

  // ~34% dot balls
  if (roll < 0.34) {
    return { extrasType: 'none', batRuns: 0, extraRuns: 0, wicket: false };
  }
  // ~28% singles
  if (roll < 0.62) {
    return { extrasType: 'none', batRuns: 1, extraRuns: 0, wicket: false };
  }
  // ~11% doubles
  if (roll < 0.73) {
    return { extrasType: 'none', batRuns: 2, extraRuns: 0, wicket: false };
  }
  // ~1.5% triples
  if (roll < 0.745) {
    return { extrasType: 'none', batRuns: 3, extraRuns: 0, wicket: false };
  }
  // ~10% fours
  if (roll < 0.845) {
    return { extrasType: 'none', batRuns: 4, extraRuns: 0, wicket: false };
  }
  // ~4.5% sixes
  if (roll < 0.89) {
    return { extrasType: 'none', batRuns: 6, extraRuns: 0, wicket: false };
  }
  // ~3% wides
  if (roll < 0.92) {
    return { extrasType: 'wide', batRuns: 0, extraRuns: 1, wicket: false };
  }
  // ~1.5% no-balls
  if (roll < 0.935) {
    const batRuns = random() < 0.35 ? 1 : random() < 0.15 ? 4 : 0;
    return { extrasType: 'no_ball', batRuns, extraRuns: 1, wicket: false };
  }
  // ~1% byes
  if (roll < 0.945) {
    return { extrasType: 'bye', batRuns: 0, extraRuns: random() < 0.7 ? 1 : 2, wicket: false };
  }
  // ~1% leg-byes
  if (roll < 0.955) {
    return { extrasType: 'leg_bye', batRuns: 0, extraRuns: random() < 0.75 ? 1 : 2, wicket: false };
  }

  // ~4.5% wickets
  const wicketRoll = random();
  let wicketType: DismissalType;
  if (wicketRoll < 0.45) wicketType = 'caught';
  else if (wicketRoll < 0.68) wicketType = 'bowled';
  else if (wicketRoll < 0.82) wicketType = 'lbw';
  else if (wicketRoll < 0.92) wicketType = 'run_out';
  else if (wicketRoll < 0.97) wicketType = 'stumped';
  else wicketType = WICKET_TYPES[5];

  if (wicketType === 'run_out') {
    const completedRuns = random() < 0.45 ? 1 : 0;
    const dismissedBatter = random() < 0.4 ? 'non_striker' : 'striker';
    return {
      extrasType: 'none',
      batRuns: completedRuns,
      extraRuns: 0,
      wicket: true,
      wicketType,
      dismissedBatter,
    };
  }

  return {
    extrasType: 'none',
    batRuns: 0,
    extraRuns: 0,
    wicket: true,
    wicketType,
  };
}

class DemoSimulatorController {
  private readonly ownerId = `sim-${process.pid}-${randomUUID()}`;
  private timer: NodeJS.Timeout | null = null;
  private isTickRunning = false;
  private isRunning = false;

  getOwnerId(): string {
    return this.ownerId;
  }

  isActive(): boolean {
    return this.isRunning;
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      return;
    }

    if (mongoose.connection.readyState !== 1) {
      logger.warn('Demo simulator not started because MongoDB is not connected');
      return;
    }

    await ensureDemoMatch(DEMO_MATCH_ID, env.DEMO_MAX_OVERS);

    this.isRunning = true;
    logger.info('Demo match simulator starting', {
      matchId: DEMO_MATCH_ID,
      ownerId: this.ownerId,
      tickIntervalMs: env.DEMO_TICK_INTERVAL_MS,
      maxOversPerInnings: env.DEMO_MAX_OVERS,
    });

    // Execute first tick immediately so a live delivery is generated promptly.
    void this.tick();

    this.timer = setInterval(() => {
      void this.tick();
    }, env.DEMO_TICK_INTERVAL_MS);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isRunning = false;

    if (mongoose.connection.readyState === 1) {
      await releaseLease(DEMO_MATCH_ID, this.ownerId).catch((error: unknown) => {
        logger.warn('Failed to release simulator lease during shutdown', {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }

    logger.info('Demo match simulator stopped', { ownerId: this.ownerId });
  }

  /**
   * Executes one lease-guarded simulation step. Safe to call concurrently;
   * only the MongoDB lease holder commits deliveries.
   */
  async tick(): Promise<boolean> {
    if (this.isTickRunning || mongoose.connection.readyState !== 1) {
      return false;
    }

    this.isTickRunning = true;
    try {
      const hasLease = await acquireOrRenewLease(
        DEMO_MATCH_ID,
        this.ownerId,
        env.SIMULATOR_LEASE_MS,
      );

      if (!hasLease) {
        return false;
      }

      const match = await ensureDemoMatch(DEMO_MATCH_ID, env.DEMO_MAX_OVERS);

      if (match.status === 'completed') {
        const nextCycleMatch = await startNextMatchCycle(DEMO_MATCH_ID);
        logger.info('Demo match cycle transitioned', {
          matchId: DEMO_MATCH_ID,
          matchCycle: nextCycleMatch.matchCycle,
          battingTeam: nextCycleMatch.battingTeam,
          bowlingTeam: nextCycleMatch.bowlingTeam,
        });
        return true;
      }

      const delivery = generateRealisticDelivery();
      const result = await commitDelivery(DEMO_MATCH_ID, delivery);

      logger.info('Demo delivery simulated', {
        matchId: DEMO_MATCH_ID,
        matchCycle: result.match.matchCycle,
        seq: result.ball.seq,
        innings: result.ball.innings,
        over: `${result.ball.over}.${result.ball.ball}`,
        score: `${result.match.totalRuns}/${result.match.wickets}`,
        extrasType: result.ball.extrasType,
        wicket: result.ball.wicket,
        inningsTransitioned: result.inningsTransitioned,
        matchCompleted: result.matchCompleted,
      });

      return true;
    } catch (error) {
      logger.error('Demo simulator tick failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    } finally {
      this.isTickRunning = false;
    }
  }
}

export const demoSimulator = new DemoSimulatorController();

/**
 * Admin-triggered single delivery simulation.
 * Does NOT start a second background simulator loop.
 */
export async function simulateDeliveryForAdmin(
  matchId: string,
  deliveryInput?: DeliveryInput,
) {
  const existing =
    matchId === DEMO_MATCH_ID
      ? await ensureDemoMatch(DEMO_MATCH_ID, env.DEMO_MAX_OVERS)
      : null;

  if (existing?.status === 'completed') {
    await startNextMatchCycle(matchId);
  }

  const delivery = deliveryInput ?? generateRealisticDelivery();
  const result = await commitDelivery(matchId, delivery);

  return {
    match: formatMatchSummary(result.match),
    ball: result.ball,
    inningsTransitioned: result.inningsTransitioned,
    matchCompleted: result.matchCompleted,
  };
}
