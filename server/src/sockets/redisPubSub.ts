import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  getRedisCommandClient,
  getRedisStatus,
  getRedisSubscriberClient,
} from '../config/redis.js';
import type { IBall } from '../models/ball.model.js';
import type { CommentaryView } from '../types/ai.js';
import type { ChatMessageView } from '../types/chat.js';
import { logger } from '../utils/logger.js';

export const REDIS_EVENTS_CHANNEL = 'krikbuzz:events';

const INSTANCE_ID = `inst-${process.pid}-${randomUUID()}`;

const ballPayloadSchema = z.object({
  matchId: z.string().min(1),
  matchCycle: z.number().int().min(1),
  innings: z.union([z.literal(1), z.literal(2)]),
  seq: z.number().int().positive(),
  over: z.number().int().min(0),
  ball: z.number().int().min(0).max(6),
  batsman: z.string(),
  nonStriker: z.string(),
  bowler: z.string(),
  runs: z.number().int().min(0),
  batRuns: z.number().int().min(0),
  extraRuns: z.number().int().min(0),
  extrasType: z.enum(['none', 'wide', 'no_ball', 'bye', 'leg_bye']),
  isLegalDelivery: z.boolean(),
  wicket: z.boolean(),
  wicketType: z
    .enum(['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket'])
    .nullable(),
  dismissedBatter: z.string().nullable(),
  commentary: z.string(),
  timestamp: z.string(),
});

const chatPayloadSchema = z.object({
  id: z.string().min(1),
  matchId: z.string().min(1),
  userId: z.string().min(1),
  displayName: z.string(),
  text: z.string(),
  createdAt: z.string(),
});

const commentaryPayloadSchema = z.object({
  id: z.string().min(1),
  matchId: z.string().min(1),
  matchCycle: z.number().int().min(1),
  innings: z.union([z.literal(1), z.literal(2)]),
  seq: z.number().int().positive(),
  over: z.number().int().min(0),
  ball: z.number().int().min(0).max(6),
  text: z.string(),
  provider: z.string(),
  model: z.string(),
  createdAt: z.string(),
});

export const redisEventEnvelopeSchema = z.object({
  instanceId: z.string().min(1),
  event: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ball'), ball: ballPayloadSchema }),
    z.object({ kind: z.literal('chat'), message: chatPayloadSchema }),
    z.object({ kind: z.literal('commentary'), commentary: commentaryPayloadSchema }),
  ]),
});

export type RedisEventEnvelope = z.infer<typeof redisEventEnvelopeSchema>;

export interface PubSubHandlers {
  onBall(ball: IBall): void;
  onChat(message: ChatMessageView): void;
  onCommentary(commentary: CommentaryView): void;
}

export function getInstanceId(): string {
  return INSTANCE_ID;
}

export function parseAndDispatchEnvelope(
  rawMessage: string,
  handlers: PubSubHandlers,
  localInstanceId = INSTANCE_ID,
): boolean {
  let json: unknown;
  try {
    json = JSON.parse(rawMessage) as unknown;
  } catch {
    logger.warn('Ignoring malformed JSON received on Redis Pub/Sub channel');
    return false;
  }

  const parsed = redisEventEnvelopeSchema.safeParse(json);
  if (!parsed.success) {
    logger.warn('Ignoring invalid event envelope received on Redis Pub/Sub channel', {
      issues: parsed.error.issues,
    });
    return false;
  }

  // Prevent infinite republish/echo loops back into the originating instance.
  if (parsed.data.instanceId === localInstanceId) {
    return false;
  }

  const { event } = parsed.data;
  if (event.kind === 'ball') {
    handlers.onBall({
      ...event.ball,
      timestamp: new Date(event.ball.timestamp),
    });
  } else if (event.kind === 'chat') {
    handlers.onChat(event.message);
  } else if (event.kind === 'commentary') {
    handlers.onCommentary(event.commentary);
  }

  return true;
}

export async function subscribeRedisEvents(handlers: PubSubHandlers): Promise<boolean> {
  const subscriber = getRedisSubscriberClient();
  if (!subscriber || getRedisStatus() !== 'ready') {
    return false;
  }

  subscriber.on('message', (channel: string, message: string) => {
    if (channel !== REDIS_EVENTS_CHANNEL) return;
    parseAndDispatchEnvelope(message, handlers);
  });

  await subscriber.subscribe(REDIS_EVENTS_CHANNEL);
  logger.info('Subscribed to Redis Pub/Sub events channel', {
    channel: REDIS_EVENTS_CHANNEL,
    instanceId: INSTANCE_ID,
  });
  return true;
}

export async function publishRedisEvent(
  event: RedisEventEnvelope['event'],
): Promise<boolean> {
  const client = getRedisCommandClient();
  if (!client || getRedisStatus() !== 'ready') {
    return false;
  }

  const envelope: RedisEventEnvelope = {
    instanceId: INSTANCE_ID,
    event,
  };

  try {
    await client.publish(REDIS_EVENTS_CHANNEL, JSON.stringify(envelope));
    return true;
  } catch (error) {
    logger.warn('Failed to publish event to Redis Pub/Sub', {
      kind: event.kind,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export function serializeBallForPubSub(ball: IBall): RedisEventEnvelope['event'] {
  return {
    kind: 'ball',
    ball: {
      matchId: ball.matchId,
      matchCycle: ball.matchCycle,
      innings: ball.innings,
      seq: ball.seq,
      over: ball.over,
      ball: ball.ball,
      batsman: ball.batsman,
      nonStriker: ball.nonStriker,
      bowler: ball.bowler,
      runs: ball.runs,
      batRuns: ball.batRuns,
      extraRuns: ball.extraRuns,
      extrasType: ball.extrasType,
      isLegalDelivery: ball.isLegalDelivery,
      wicket: ball.wicket,
      wicketType: ball.wicketType ?? null,
      dismissedBatter: ball.dismissedBatter ?? null,
      commentary: ball.commentary,
      timestamp:
        ball.timestamp instanceof Date ? ball.timestamp.toISOString() : String(ball.timestamp),
    },
  };
}
