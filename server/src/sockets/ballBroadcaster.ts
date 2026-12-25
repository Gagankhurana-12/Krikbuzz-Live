import { WebSocket } from 'ws';
import type { IBall } from '../models/ball.model.js';
import type { CommentaryView } from '../types/ai.js';
import type { ChatMessageView } from '../types/chat.js';
import type { WsBallEvent, WsChatEvent, WsCommentaryEvent, WsServerEvent } from '../types/realtime.js';
import { logger } from '../utils/logger.js';
import { formatBallEvent } from './ballEvent.js';
import { publishRedisEvent, serializeBallForPubSub } from './redisPubSub.js';

export interface SubscribedClient {
  socket: WebSocket;
  matchId: string;
  isAlive: boolean;
  state: 'replaying' | 'live';
  initialSince: number;
  lastSentSeq: number;
  sentSeqs: Set<number>;
  replayBuffer: WsBallEvent[];
}

const DEFAULT_MAX_BUFFERED_AMOUNT_BYTES = 64 * 1024;
const MAX_TRACKED_BROADCAST_SEQS = 10000;

class BallBroadcaster {
  private readonly subscriptionsByMatch = new Map<string, Set<SubscribedClient>>();
  private readonly broadcastedSeqsByMatch = new Map<string, Set<number>>();
  private readonly broadcastedCommentarySeqsByMatch = new Map<string, Set<number>>();
  private maxBufferedAmountBytes = DEFAULT_MAX_BUFFERED_AMOUNT_BYTES;

  configure(options: { maxBufferedAmountBytes?: number }): void {
    if (
      typeof options.maxBufferedAmountBytes === 'number' &&
      options.maxBufferedAmountBytes > 0
    ) {
      this.maxBufferedAmountBytes = options.maxBufferedAmountBytes;
    }
  }

  getMaxBufferedAmountBytes(): number {
    return this.maxBufferedAmountBytes;
  }

  registerClient(client: SubscribedClient): void {
    let group = this.subscriptionsByMatch.get(client.matchId);
    if (!group) {
      group = new Set<SubscribedClient>();
      this.subscriptionsByMatch.set(client.matchId, group);
    }
    group.add(client);
  }

  unregisterClient(client: SubscribedClient): void {
    const group = this.subscriptionsByMatch.get(client.matchId);
    if (!group) {
      return;
    }
    group.delete(client);
    if (group.size === 0) {
      this.subscriptionsByMatch.delete(client.matchId);
    }
  }

  getSubscriberCount(matchId?: string): number {
    if (matchId !== undefined) {
      return this.subscriptionsByMatch.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const group of this.subscriptionsByMatch.values()) {
      total += group.size;
    }
    return total;
  }

  getAllClients(): SubscribedClient[] {
    const all: SubscribedClient[] = [];
    for (const group of this.subscriptionsByMatch.values()) {
      for (const client of group) {
        all.push(client);
      }
    }
    return all;
  }

  /**
   * Sends a single event to one client with slow-consumer protection.
   * Returns true if the event was written, false if skipped or disconnected.
   */
  sendEvent(client: SubscribedClient, event: WsServerEvent): boolean {
    if (client.socket.readyState !== WebSocket.OPEN) {
      return false;
    }

    if (client.socket.bufferedAmount > this.maxBufferedAmountBytes) {
      logger.warn('Disconnecting slow WebSocket client due to buffer limit', {
        matchId: client.matchId,
        bufferedAmount: client.socket.bufferedAmount,
        maxBufferedAmountBytes: this.maxBufferedAmountBytes,
      });
      this.unregisterClient(client);
      try {
        client.socket.close(1008, 'Slow consumer buffer limit exceeded');
      } catch {
        client.socket.terminate();
      }
      return false;
    }

    try {
      client.socket.send(JSON.stringify(event));
      return true;
    } catch (error) {
      logger.warn('Failed to send WebSocket message', {
        matchId: client.matchId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  /**
   * Safely delivers a ball event to a client without duplicating previously sent sequences.
   */
  deliverBallToClient(client: SubscribedClient, event: WsBallEvent): boolean {
    if (event.seq <= client.initialSince || client.sentSeqs.has(event.seq)) {
      return false;
    }
    const sent = this.sendEvent(client, event);
    if (sent) {
      client.sentSeqs.add(event.seq);
      if (event.seq > client.lastSentSeq) {
        client.lastSentSeq = event.seq;
      }
      // Keep memory bounded per client.
      if (client.sentSeqs.size > MAX_TRACKED_BROADCAST_SEQS) {
        const oldest = client.sentSeqs.values().next().value;
        if (oldest !== undefined) client.sentSeqs.delete(oldest);
      }
    }
    return sent;
  }

  /**
   * Transitions a replaying client to live mode by draining its buffered live events
   * in ascending sequence order without duplicates or gaps.
   */
  finishReplayAndGoLive(client: SubscribedClient): void {
    const sortedBuffer = [...client.replayBuffer].sort((a, b) => a.seq - b.seq);
    client.replayBuffer = [];

    for (const bufferedEvent of sortedBuffer) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        return;
      }
      this.deliverBallToClient(client, bufferedEvent);
    }

    client.state = 'live';
  }

  /**
   * Broadcasts a committed persisted Ball to all subscribers of its match.
   * Ensures at-most-once broadcast per (matchId, seq) on this server instance.
   */
  broadcastCommittedBall(ball: IBall, origin: 'local' | 'remote' = 'local'): boolean {
    let seenSeqs = this.broadcastedSeqsByMatch.get(ball.matchId);
    if (!seenSeqs) {
      seenSeqs = new Set<number>();
      this.broadcastedSeqsByMatch.set(ball.matchId, seenSeqs);
    }

    if (seenSeqs.has(ball.seq)) {
      return false;
    }

    // Keep memory bounded for long-running always-live matches.
    if (seenSeqs.size >= MAX_TRACKED_BROADCAST_SEQS) {
      const oldest = seenSeqs.values().next().value;
      if (oldest !== undefined) {
        seenSeqs.delete(oldest);
      }
    }
    seenSeqs.add(ball.seq);

    if (origin === 'local') {
      void publishRedisEvent(serializeBallForPubSub(ball));
    }

    const group = this.subscriptionsByMatch.get(ball.matchId);
    if (!group || group.size === 0) {
      return true;
    }

    const event = formatBallEvent(ball);

    for (const client of Array.from(group)) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        this.unregisterClient(client);
        continue;
      }

      if (client.state === 'replaying') {
        client.replayBuffer.push(event);
      } else {
        this.deliverBallToClient(client, event);
      }
    }

    return true;
  }

  /**
   * Broadcasts an approved, persisted chat message to clients subscribed to its match.
   * Reuses the same slow-consumer and error policies as ball events.
   */
  broadcastChatMessage(message: ChatMessageView, origin: 'local' | 'remote' = 'local'): void {
    if (origin === 'local') {
      void publishRedisEvent({ kind: 'chat', message });
    }

    const group = this.subscriptionsByMatch.get(message.matchId);
    if (!group || group.size === 0) {
      return;
    }

    const event: WsChatEvent = {
      type: 'chat',
      message,
    };

    for (const client of Array.from(group)) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        this.unregisterClient(client);
        continue;
      }
      this.sendEvent(client, event);
    }
  }

  /**
   * Broadcasts persisted AI commentary to clients subscribed to its match.
   * Deduplicates at-most-once per (matchId, seq) on this server instance.
   */
  broadcastCommentary(commentary: CommentaryView, origin: 'local' | 'remote' = 'local'): boolean {
    let seen = this.broadcastedCommentarySeqsByMatch.get(commentary.matchId);
    if (!seen) {
      seen = new Set<number>();
      this.broadcastedCommentarySeqsByMatch.set(commentary.matchId, seen);
    }

    if (seen.has(commentary.seq)) {
      return false;
    }

    if (seen.size >= MAX_TRACKED_BROADCAST_SEQS) {
      const oldest = seen.values().next().value;
      if (oldest !== undefined) seen.delete(oldest);
    }
    seen.add(commentary.seq);

    if (origin === 'local') {
      void publishRedisEvent({ kind: 'commentary', commentary });
    }

    const group = this.subscriptionsByMatch.get(commentary.matchId);
    if (!group || group.size === 0) {
      return true;
    }

    const event: WsCommentaryEvent = {
      type: 'commentary',
      commentary,
    };

    for (const client of Array.from(group)) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        this.unregisterClient(client);
        continue;
      }
      this.sendEvent(client, event);
    }

    return true;
  }

  reset(): void {
    this.subscriptionsByMatch.clear();
    this.broadcastedSeqsByMatch.clear();
    this.broadcastedCommentarySeqsByMatch.clear();
    this.maxBufferedAmountBytes = DEFAULT_MAX_BUFFERED_AMOUNT_BYTES;
  }
}

export const ballBroadcaster = new BallBroadcaster();
