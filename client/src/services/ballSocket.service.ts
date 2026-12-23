import type { WsBallEvent, WsChatEvent, WsCommentaryEvent } from '../types/realtime';

const DEFAULT_WS_BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_WS_URL
    ? import.meta.env.VITE_WS_URL
    : 'ws://localhost:5000/ws';

export type BallEventListener = (event: WsBallEvent) => void;
export type ChatEventListener = (event: WsChatEvent) => void;
export type CommentaryEventListener = (event: WsCommentaryEvent) => void;
export type ConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';
export type StatusListener = (status: ConnectionStatus) => void;

export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  close(code?: number, reason?: string): void;
}

export interface BallSocketOptions {
  wsBaseUrl?: string;
  initialSince?: number;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  maxRetries?: number;
  webSocketFactory?: (url: string) => WebSocketLike;
  random?: () => number;
}

const VALID_EXTRAS = new Set(['wide', 'no_ball', 'bye', 'leg_bye', null]);
const VALID_WICKET_TYPES = new Set([
  'bowled',
  'caught',
  'lbw',
  'run_out',
  'stumped',
  'hit_wicket',
  null,
]);

export function isValidBallEvent(payload: unknown, expectedMatchId: string): payload is WsBallEvent {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }

  const record = payload as Record<string, unknown>;
  if (record.type !== 'ball') return false;
  if (record.matchId !== expectedMatchId) return false;
  if (typeof record.seq !== 'number' || !Number.isSafeInteger(record.seq) || record.seq <= 0) {
    return false;
  }

  if (typeof record.ball !== 'object' || record.ball === null) {
    return false;
  }

  const ball = record.ball as Record<string, unknown>;
  return (
    (ball.innings === 1 || ball.innings === 2) &&
    typeof ball.matchCycle === 'number' &&
    typeof ball.over === 'number' &&
    typeof ball.ball === 'number' &&
    typeof ball.batsman === 'string' &&
    typeof ball.bowler === 'string' &&
    typeof ball.runs === 'number' &&
    typeof ball.batRuns === 'number' &&
    typeof ball.extraRuns === 'number' &&
    VALID_EXTRAS.has(ball.extrasType as string | null) &&
    typeof ball.isLegalDelivery === 'boolean' &&
    typeof ball.wicket === 'boolean' &&
    VALID_WICKET_TYPES.has(ball.wicketType as string | null) &&
    typeof ball.timestamp === 'string'
  );
}

export function isValidChatEvent(payload: unknown, expectedMatchId: string): payload is WsChatEvent {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }

  const record = payload as Record<string, unknown>;
  if (record.type !== 'chat') return false;
  if (typeof record.message !== 'object' || record.message === null) return false;

  const msg = record.message as Record<string, unknown>;
  return (
    typeof msg.id === 'string' &&
    msg.id.length > 0 &&
    msg.matchId === expectedMatchId &&
    typeof msg.userId === 'string' &&
    typeof msg.displayName === 'string' &&
    typeof msg.text === 'string' &&
    typeof msg.createdAt === 'string'
  );
}

export function isValidCommentaryEvent(
  payload: unknown,
  expectedMatchId: string,
): payload is WsCommentaryEvent {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }

  const record = payload as Record<string, unknown>;
  if (record.type !== 'commentary') return false;
  if (typeof record.commentary !== 'object' || record.commentary === null) return false;

  const item = record.commentary as Record<string, unknown>;
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    item.matchId === expectedMatchId &&
    typeof item.seq === 'number' &&
    Number.isSafeInteger(item.seq) &&
    item.seq > 0 &&
    typeof item.text === 'string' &&
    typeof item.provider === 'string' &&
    typeof item.createdAt === 'string'
  );
}

/**
 * Reusable, component-independent WebSocket client for a single match feed.
 * Handles replay sequence tracking, validation, deduplication, and exponential
 * backoff reconnection with jitter.
 */
export class MatchBallSocketClient {
  public readonly matchId: string;
  private readonly wsBaseUrl: string;
  private readonly baseReconnectDelayMs: number;
  private readonly maxReconnectDelayMs: number;
  private readonly maxRetries: number;
  private readonly webSocketFactory: (url: string) => WebSocketLike;
  private readonly random: () => number;

  private readonly ballListeners = new Set<BallEventListener>();
  private readonly chatListeners = new Set<ChatEventListener>();
  private readonly commentaryListeners = new Set<CommentaryEventListener>();
  private readonly statusListeners = new Set<StatusListener>();

  private socket: WebSocketLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private lastProcessedSeq: number;
  private status: ConnectionStatus = 'idle';
  private manuallyClosed = false;

  constructor(matchId: string, options: BallSocketOptions = {}) {
    this.matchId = matchId;
    this.wsBaseUrl = options.wsBaseUrl ?? DEFAULT_WS_BASE_URL;
    this.lastProcessedSeq = options.initialSince ?? 0;
    this.baseReconnectDelayMs = options.baseReconnectDelayMs ?? 500;
    this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? 30000;
    this.maxRetries = options.maxRetries ?? Number.POSITIVE_INFINITY;
    this.random = options.random ?? Math.random;
    this.webSocketFactory =
      options.webSocketFactory ?? ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
  }

  getLastProcessedSeq(): number {
    return this.lastProcessedSeq;
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getSubscriberCount(): number {
    return this.ballListeners.size;
  }

  subscribe(onBall: BallEventListener, onStatus?: StatusListener): () => void {
    this.ballListeners.add(onBall);
    if (onStatus) {
      this.statusListeners.add(onStatus);
      onStatus(this.status);
    }

    if (!this.socket && !this.reconnectTimer) {
      this.manuallyClosed = false;
      this.openConnection();
    }

    return () => {
      this.ballListeners.delete(onBall);
      if (onStatus) {
        this.statusListeners.delete(onStatus);
      }

      if (
        this.ballListeners.size === 0 &&
        this.chatListeners.size === 0 &&
        this.commentaryListeners.size === 0 &&
        this.statusListeners.size === 0
      ) {
        this.disconnect();
      }
    };
  }

  subscribeChat(onChat: ChatEventListener): () => void {
    this.chatListeners.add(onChat);

    if (!this.socket && !this.reconnectTimer) {
      this.manuallyClosed = false;
      this.openConnection();
    }

    return () => {
      this.chatListeners.delete(onChat);

      if (
        this.ballListeners.size === 0 &&
        this.chatListeners.size === 0 &&
        this.commentaryListeners.size === 0 &&
        this.statusListeners.size === 0
      ) {
        this.disconnect();
      }
    };
  }

  subscribeCommentary(onCommentary: CommentaryEventListener): () => void {
    this.commentaryListeners.add(onCommentary);

    if (!this.socket && !this.reconnectTimer) {
      this.manuallyClosed = false;
      this.openConnection();
    }

    return () => {
      this.commentaryListeners.delete(onCommentary);

      if (
        this.ballListeners.size === 0 &&
        this.chatListeners.size === 0 &&
        this.commentaryListeners.size === 0 &&
        this.statusListeners.size === 0
      ) {
        this.disconnect();
      }
    };
  }

  computeReconnectDelayMs(attempt: number): number {
    const exponential = Math.min(
      this.maxReconnectDelayMs,
      this.baseReconnectDelayMs * Math.pow(2, attempt),
    );
    // Jitter between 0.5x and 1.0x of the computed exponential delay.
    const jitterMultiplier = 0.5 + this.random() * 0.5;
    return Math.round(exponential * jitterMultiplier);
  }

  buildConnectionUrl(): string {
    const separator = this.wsBaseUrl.includes('?') ? '&' : '?';
    return `${this.wsBaseUrl}${separator}matchId=${encodeURIComponent(this.matchId)}&since=${this.lastProcessedSeq}`;
  }

  private setStatus(next: ConnectionStatus): void {
    if (this.status === next) {
      return;
    }
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }

  private openConnection(): void {
    if (this.socket || this.manuallyClosed) {
      return;
    }

    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    const url = this.buildConnectionUrl();
    const socket = this.webSocketFactory(url);
    this.socket = socket;

    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.reconnectAttempt = 0;
      this.setStatus('open');
    };

    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      this.handleRawMessage(event.data);
    };

    socket.onerror = () => {
      // Errors are always followed by onclose, where reconnection is handled cleanly.
    };

    socket.onclose = () => {
      if (this.socket === socket) {
        this.socket = null;
      }

      if (this.manuallyClosed) {
        this.setStatus('closed');
        return;
      }

      this.scheduleReconnect();
    };
  }

  private handleRawMessage(rawData: unknown): void {
    if (typeof rawData !== 'string') {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return; // Ignore malformed JSON without advancing sequence.
    }

    if (isValidChatEvent(parsed, this.matchId)) {
      for (const listener of this.chatListeners) {
        listener(parsed);
      }
      return;
    }

    if (isValidCommentaryEvent(parsed, this.matchId)) {
      for (const listener of this.commentaryListeners) {
        listener(parsed);
      }
      return;
    }

    if (!isValidBallEvent(parsed, this.matchId)) {
      return; // Ignore unknown or invalid events without advancing sequence.
    }

    // Safely ignore duplicate or out-of-order already-processed deliveries.
    if (parsed.seq <= this.lastProcessedSeq) {
      return;
    }

    this.lastProcessedSeq = parsed.seq;

    for (const listener of this.ballListeners) {
      listener(parsed);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.manuallyClosed) {
      return;
    }

    if (this.reconnectAttempt >= this.maxRetries) {
      this.setStatus('closed');
      return;
    }

    const delay = this.computeReconnectDelayMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.setStatus('reconnecting');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openConnection();
    }, delay);
  }

  disconnect(): void {
    this.manuallyClosed = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const currentSocket = this.socket;
    this.socket = null;

    if (currentSocket) {
      currentSocket.onopen = null;
      currentSocket.onmessage = null;
      currentSocket.onerror = null;
      currentSocket.onclose = null;
      try {
        currentSocket.close(1000, 'Client disconnected');
      } catch {
        // Ignore close errors.
      }
    }

    this.setStatus('closed');
  }
}

/**
 * Shared registry ensuring duplicate WebSocket connections are never opened for the same matchId.
 */
const matchClients = new Map<string, MatchBallSocketClient>();

export function getMatchBallSocket(
  matchId: string,
  options?: BallSocketOptions,
): MatchBallSocketClient {
  let client = matchClients.get(matchId);
  if (!client) {
    client = new MatchBallSocketClient(matchId, options);
    matchClients.set(matchId, client);
  }
  return client;
}

export function disposeMatchBallSocket(matchId: string): void {
  const client = matchClients.get(matchId);
  if (!client) return;
  client.disconnect();
  matchClients.delete(matchId);
}
