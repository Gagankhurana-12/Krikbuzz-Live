import { z } from 'zod';
import { env } from '../config/env.js';
import type { IBall } from '../models/ball.model.js';
import { CommentaryModel, toCommentaryView } from '../models/commentary.model.js';
import { MatchModel, type IMatch } from '../models/match.model.js';
import { ballBroadcaster } from '../sockets/ballBroadcaster.js';
import type { CommentaryView } from '../types/ai.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { formatOvers } from './cricketEngine.js';
import {
  resolveConfiguredCommentaryAiProvider,
  runWithTimeout,
} from './aiProvider.service.js';

const commentaryOutputSchema = z.object({
  text: z.string().trim().min(1).max(400),
});

const MAX_QUEUE_SIZE = 50;
const MAX_RETRIES = 2;
const BASE_RETRY_DELAY_MS = 400;
let lastCommentaryCallAt = 0;

const COMMENTARY_SYSTEM_PROMPT = `You are a concise, energetic live cricket commentator.
Write ONE short natural-language commentary sentence (max 220 characters) describing ONLY the exact delivery facts provided.
Rules:
- Never invent player names, scores, wickets, shots, fielders, or events not present in the facts.
- Keep factual numbers (runs, wickets, overs) accurate.
- Respond ONLY with a valid JSON object: {"text": "..."}`;

export interface CommentaryJob {
  ball: IBall;
  matchContext: {
    battingTeam: string;
    bowlingTeam: string;
    totalRuns: number;
    wickets: number;
    legalBalls: number;
    target: number | null;
  };
}

class CommentaryQueue {
  private readonly inFlightKeys = new Set<string>();
  private readonly pendingKeys = new Set<string>();
  private readonly queue: CommentaryJob[] = [];
  private isProcessing = false;

  enqueue(job: CommentaryJob): boolean {
    const key = `${job.ball.matchId}:${job.ball.seq}`;
    if (this.inFlightKeys.has(key) || this.pendingKeys.has(key)) {
      return false;
    }

    if (this.queue.length >= MAX_QUEUE_SIZE) {
      logger.warn('Commentary queue full; dropping oldest unstarted job to stay bounded', {
        matchId: job.ball.matchId,
        seq: job.ball.seq,
        maxQueueSize: MAX_QUEUE_SIZE,
      });
      return false;
    }

    this.pendingKeys.add(key);
    this.queue.push(job);
    void this.drain();
    return true;
  }

  private async drain(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()!;
        const key = `${job.ball.matchId}:${job.ball.seq}`;
        this.pendingKeys.delete(key);
        this.inFlightKeys.add(key);

        try {
          await generateAndPersistCommentary(job.ball, job.matchContext);
        } catch (error) {
          logger.warn('Commentary job failed after retries', {
            matchId: job.ball.matchId,
            seq: job.ball.seq,
            error: error instanceof Error ? error.message : String(error),
          });
        } finally {
          this.inFlightKeys.delete(key);
        }
      }
    } finally {
      this.isProcessing = false;
    }
  }

  getQueueSize(): number {
    return this.queue.length;
  }

  reset(): void {
    this.queue.length = 0;
    this.pendingKeys.clear();
    this.inFlightKeys.clear();
  }
}

export const commentaryQueue = new CommentaryQueue();

function buildCommentaryUserPrompt(
  ball: IBall,
  ctx: CommentaryJob['matchContext'],
): string {
  const facts = {
    matchId: ball.matchId,
    matchCycle: ball.matchCycle,
    innings: ball.innings,
    seq: ball.seq,
    over: `${ball.over}.${ball.ball}`,
    battingTeam: ctx.battingTeam,
    bowlingTeam: ctx.bowlingTeam,
    teamScoreAfterBall: `${ctx.totalRuns}/${ctx.wickets} (${formatOvers(ctx.legalBalls)} ov)`,
    target: ctx.target,
    batsman: ball.batsman,
    bowler: ball.bowler,
    runs: ball.runs,
    batRuns: ball.batRuns,
    extraRuns: ball.extraRuns,
    extrasType: ball.extrasType === 'none' ? null : ball.extrasType,
    isLegalDelivery: ball.isLegalDelivery,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
  };
  return `Generate one grounded commentary sentence strictly from these delivery facts:\n${JSON.stringify(facts)}`;
}

/**
 * Generates, validates, persists, and broadcasts AI commentary for a single persisted delivery.
 * Uses bounded retries with exponential backoff and unique index deduplication.
 * Returns null if no provider is configured or if commentary already exists.
 */
export async function generateAndPersistCommentary(
  ball: IBall,
  matchContext: CommentaryJob['matchContext'],
  options: { maxRetries?: number; retryBaseDelayMs?: number } = {},
): Promise<CommentaryView | null> {
  const provider = resolveConfiguredCommentaryAiProvider();
  if (!provider) {
    return null;
  }

  const existing = await CommentaryModel.findOne({ matchId: ball.matchId, seq: ball.seq }).lean();
  if (existing) {
    return null;
  }

  const maxRetries = options.maxRetries ?? MAX_RETRIES;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? BASE_RETRY_DELAY_MS;
  const userPrompt = buildCommentaryUserPrompt(ball, matchContext);

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const raw = await runWithTimeout(env.MODERATION_TIMEOUT_MS, (signal) =>
        provider.generateJson({
          systemPrompt: COMMENTARY_SYSTEM_PROMPT,
          userPrompt,
          temperature: 0.3,
          signal,
        }),
      );

      const parsed = commentaryOutputSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Malformed structured commentary response from LLM');
      }

      // Persist FIRST before broadcasting over WebSocket.
      try {
        const created = await CommentaryModel.create({
          matchId: ball.matchId,
          matchCycle: ball.matchCycle,
          innings: ball.innings,
          seq: ball.seq,
          over: ball.over,
          ball: ball.ball,
          text: parsed.data.text,
          provider: provider.name,
          model: provider.model,
          createdAt: new Date(),
        });

        const view = toCommentaryView(created);
        ballBroadcaster.broadcastCommentary(view);
        return view;
      } catch (dbError) {
        if (
          typeof dbError === 'object' &&
          dbError !== null &&
          'code' in dbError &&
          (dbError as { code?: unknown }).code === 11000
        ) {
          // Another concurrent worker already persisted commentary for this delivery.
          return null;
        }
        throw dbError;
      }
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries) {
        const delayMs = retryBaseDelayMs * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Non-blocking hook called strictly AFTER a Ball is persisted in MongoDB.
 */
export function enqueueCommentaryGeneration(ball: IBall, matchSnapshot: IMatch): void {
  if (!env.AI_COMMENTARY_ENABLED || !resolveConfiguredCommentaryAiProvider()) {
    return;
  }

  // Respect minimum cooldown so background commentary never exhausts LLM quota
  // needed by Fan Chat moderation and Ask the Match.
  const now = Date.now();
  if (env.COMMENTARY_MIN_INTERVAL_MS > 0 && now - lastCommentaryCallAt < env.COMMENTARY_MIN_INTERVAL_MS) {
    return;
  }
  lastCommentaryCallAt = now;

  const inningsForBall = matchSnapshot.inningsState.find(
    (inn) => inn.inningsNumber === ball.innings,
  );

  commentaryQueue.enqueue({
    ball,
    matchContext: {
      battingTeam: inningsForBall?.battingTeam ?? matchSnapshot.battingTeam,
      bowlingTeam: inningsForBall?.bowlingTeam ?? matchSnapshot.bowlingTeam,
      totalRuns: inningsForBall?.totalRuns ?? matchSnapshot.totalRuns,
      wickets: inningsForBall?.wickets ?? matchSnapshot.wickets,
      legalBalls: inningsForBall?.legalBalls ?? matchSnapshot.legalBalls,
      target: matchSnapshot.target,
    },
  });
}

export async function getCommentarySince(
  matchId: string,
  since = 0,
  limit = 100,
): Promise<CommentaryView[]> {
  const exists = await MatchModel.exists({ matchId });
  if (!exists) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const docs = await CommentaryModel.find({
    matchId,
    seq: { $gt: since },
  })
    .sort({ seq: 1 })
    .limit(limit)
    .lean();

  return docs.map((doc) => toCommentaryView(doc));
}
