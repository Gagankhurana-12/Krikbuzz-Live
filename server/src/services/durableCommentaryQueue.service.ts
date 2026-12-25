import { randomUUID } from 'node:crypto';
import { getRedisCommandClient, getRedisStatus } from '../config/redis.js';
import { BallModel } from '../models/ball.model.js';
import { CommentaryOutboxModel } from '../models/commentaryOutbox.model.js';
import { MatchModel } from '../models/match.model.js';
import { logger } from '../utils/logger.js';
import { resolveConfiguredCommentaryAiProvider } from './aiProvider.service.js';
import { generateAndPersistCommentary } from './commentary.service.js';

export const COMMENTARY_STREAM_KEY = 'krikbuzz:stream:commentary';
export const COMMENTARY_DLQ_STREAM_KEY = 'krikbuzz:stream:commentary:dlq';
export const COMMENTARY_CONSUMER_GROUP = 'commentary-workers';

const MAX_STREAM_LEN = 1000;
const MAX_DLQ_LEN = 500;
const MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 1000;
const STALE_PENDING_IDLE_MS = 30_000;
const RELAY_BATCH_SIZE = 20;
const WORKER_INTERVAL_MS = 1500;

/**
 * Records a durable outbox entry for a persisted delivery so Redis outages or
 * crashes between MongoDB ball commit and Redis XADD never lose commentary jobs.
 */
export async function recordCommentaryOutbox(params: {
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  seq: number;
}): Promise<boolean> {
  try {
    await CommentaryOutboxModel.updateOne(
      { matchId: params.matchId, seq: params.seq },
      {
        $setOnInsert: {
          matchId: params.matchId,
          matchCycle: params.matchCycle,
          innings: params.innings,
          seq: params.seq,
          status: 'pending',
          attempts: 0,
          lastError: null,
          nextRetryAt: new Date(),
          enqueuedAt: null,
          completedAt: null,
        },
      },
      { upsert: true },
    );
    return true;
  } catch (error) {
    logger.warn('Failed to record commentary outbox entry', {
      matchId: params.matchId,
      seq: params.seq,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export async function ensureCommentaryConsumerGroup(): Promise<boolean> {
  const redis = getRedisCommandClient();
  if (!redis || getRedisStatus() !== 'ready') return false;

  try {
    await redis.xgroup('CREATE', COMMENTARY_STREAM_KEY, COMMENTARY_CONSUMER_GROUP, '0', 'MKSTREAM');
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('BUSYGROUP')) {
      return true;
    }
    throw error;
  }
}

/**
 * Publishes due MongoDB outbox entries into the durable Redis Stream.
 */
export async function flushCommentaryOutboxToStream(): Promise<number> {
  const redis = getRedisCommandClient();
  if (!redis || getRedisStatus() !== 'ready') return 0;

  const dueEntries = await CommentaryOutboxModel.find({
    status: 'pending',
    nextRetryAt: { $lte: new Date() },
  })
    .sort({ createdAt: 1 })
    .limit(RELAY_BATCH_SIZE)
    .lean();

  let enqueued = 0;
  for (const entry of dueEntries) {
    try {
      await redis.xadd(
        COMMENTARY_STREAM_KEY,
        'MAXLEN',
        '~',
        String(MAX_STREAM_LEN),
        '*',
        'matchId',
        entry.matchId,
        'seq',
        String(entry.seq),
        'matchCycle',
        String(entry.matchCycle),
        'innings',
        String(entry.innings),
      );

      await CommentaryOutboxModel.updateOne(
        { _id: entry._id, status: 'pending' },
        { $set: { status: 'enqueued', enqueuedAt: new Date() } },
      );
      enqueued += 1;
    } catch (error) {
      logger.warn('Failed to relay outbox item to Redis Stream (will retry)', {
        matchId: entry.matchId,
        seq: entry.seq,
        error: error instanceof Error ? error.message : String(error),
      });
      break;
    }
  }

  return enqueued;
}

function parseStreamFields(fields: string[]): { matchId: string; seq: number } | null {
  const map: Record<string, string> = {};
  for (let i = 0; i < fields.length; i += 2) {
    map[fields[i]] = fields[i + 1];
  }
  const matchId = map.matchId;
  const seq = Number(map.seq);
  if (!matchId || !Number.isSafeInteger(seq) || seq <= 0) {
    return null;
  }
  return { matchId, seq };
}

class DurableCommentaryWorker {
  private readonly consumerId = `cw-${process.pid}-${randomUUID().slice(0, 8)}`;
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;

  start(): void {
    if (this.timer) return;

    this.timer = setInterval(() => {
      void this.tick();
    }, WORKER_INTERVAL_MS);
    this.timer.unref();
    logger.info('Durable commentary worker started', { consumerId: this.consumerId });
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.isTicking) return;
    const redis = getRedisCommandClient();
    if (!redis || getRedisStatus() !== 'ready') return;

    this.isTicking = true;
    try {
      await ensureCommentaryConsumerGroup();
      await flushCommentaryOutboxToStream();

      if (!resolveConfiguredCommentaryAiProvider()) {
        return;
      }

      // Recover stale pending entries from crashed workers first.
      const claimed = (await redis.xautoclaim(
        COMMENTARY_STREAM_KEY,
        COMMENTARY_CONSUMER_GROUP,
        this.consumerId,
        String(STALE_PENDING_IDLE_MS),
        '0-0',
        'COUNT',
        5,
      )) as [string, Array<[string, string[]]>];

      const recoveredEntries = Array.isArray(claimed?.[1]) ? claimed[1] : [];
      for (const [entryId, fields] of recoveredEntries) {
        await this.processEntry(entryId, fields);
      }

      // Read newly arrived entries.
      const read = (await redis.xreadgroup(
        'GROUP',
        COMMENTARY_CONSUMER_GROUP,
        this.consumerId,
        'COUNT',
        5,
        'STREAMS',
        COMMENTARY_STREAM_KEY,
        '>',
      )) as Array<[string, Array<[string, string[]]>]> | null;

      if (read && read[0]?.[1]) {
        for (const [entryId, fields] of read[0][1]) {
          await this.processEntry(entryId, fields);
        }
      }
    } catch (error) {
      logger.warn('Durable commentary worker tick error', {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      this.isTicking = false;
    }
  }

  private async processEntry(entryId: string, fields: string[]): Promise<void> {
    const redis = getRedisCommandClient();
    if (!redis) return;

    const payload = parseStreamFields(fields);
    if (!payload) {
      await redis.xack(COMMENTARY_STREAM_KEY, COMMENTARY_CONSUMER_GROUP, entryId);
      return;
    }

    const { matchId, seq } = payload;

    try {
      const [ball, match] = await Promise.all([
        BallModel.findOne({ matchId, seq }).lean(),
        MatchModel.findOne({ matchId }).lean(),
      ]);

      if (!ball || !match) {
        await redis.xack(COMMENTARY_STREAM_KEY, COMMENTARY_CONSUMER_GROUP, entryId);
        return;
      }

      const inningsState = match.inningsState.find((inn) => inn.inningsNumber === ball.innings);
      await generateAndPersistCommentary(
        ball,
        {
          battingTeam: inningsState?.battingTeam ?? match.battingTeam,
          bowlingTeam: inningsState?.bowlingTeam ?? match.bowlingTeam,
          totalRuns: inningsState?.totalRuns ?? match.totalRuns,
          wickets: inningsState?.wickets ?? match.wickets,
          legalBalls: inningsState?.legalBalls ?? match.legalBalls,
          target: match.target,
        },
        { maxRetries: 0 },
      );

      await CommentaryOutboxModel.updateOne(
        { matchId, seq },
        { $set: { status: 'completed', completedAt: new Date(), lastError: null } },
      );
      await redis.xack(COMMENTARY_STREAM_KEY, COMMENTARY_CONSUMER_GROUP, entryId);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      const outbox = await CommentaryOutboxModel.findOneAndUpdate(
        { matchId, seq },
        { $inc: { attempts: 1 }, $set: { lastError: errorMsg } },
        { new: true },
      ).lean();

      await redis.xack(COMMENTARY_STREAM_KEY, COMMENTARY_CONSUMER_GROUP, entryId);

      const attempts = outbox?.attempts ?? MAX_ATTEMPTS;
      if (attempts >= MAX_ATTEMPTS) {
        await CommentaryOutboxModel.updateOne(
          { matchId, seq },
          { $set: { status: 'failed' } },
        );
        await redis.xadd(
          COMMENTARY_DLQ_STREAM_KEY,
          'MAXLEN',
          '~',
          String(MAX_DLQ_LEN),
          '*',
          'matchId',
          matchId,
          'seq',
          String(seq),
          'error',
          errorMsg,
        );
      } else {
        const nextRetryAt = new Date(Date.now() + BASE_BACKOFF_MS * Math.pow(2, attempts - 1));
        await CommentaryOutboxModel.updateOne(
          { matchId, seq },
          { $set: { status: 'pending', nextRetryAt } },
        );
      }
    }
  }
}

export const durableCommentaryWorker = new DurableCommentaryWorker();
