import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MatchBallSocketClient,
  type WebSocketLike,
} from './ballSocket.service.ts';

class FakeSocket implements WebSocketLike {
  readyState = 1;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  public readonly url: string;
  public closed = false;

  constructor(url: string) {
    this.url = url;
  }

  emitOpen(): void {
    this.onopen?.({});
  }

  emitMessage(data: unknown): void {
    this.onmessage?.({ data });
  }

  emitClose(code = 1006, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }
}

function makeBallEvent(seq: number, matchId = 'demo') {
  return JSON.stringify({
    type: 'ball',
    seq,
    matchId,
    ball: {
      matchCycle: 1,
      innings: 1,
      over: 0,
      ball: seq,
      batsman: 'Aarav Sharma',
      bowler: 'Bhuvan Kumar',
      runs: 4,
      batRuns: 4,
      extraRuns: 0,
      extrasType: null,
      isLegalDelivery: true,
      wicket: false,
      wicketType: null,
      timestamp: '2026-12-22T12:00:00.000Z',
    },
  });
}

describe('MatchBallSocketClient', () => {
  it('connects, deduplicates subscribers, and advances lastProcessedSeq', () => {
    const sockets: FakeSocket[] = [];
    const client = new MatchBallSocketClient('demo', {
      wsBaseUrl: 'ws://localhost:5000/ws',
      webSocketFactory: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    const received1: number[] = [];
    const received2: number[] = [];

    const unsub1 = client.subscribe((e) => received1.push(e.seq));
    const unsub2 = client.subscribe((e) => received2.push(e.seq));

    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].url, 'ws://localhost:5000/ws?matchId=demo&since=0');

    sockets[0].emitOpen();
    sockets[0].emitMessage(makeBallEvent(1));
    sockets[0].emitMessage(makeBallEvent(2));
    // Duplicate event should be ignored.
    sockets[0].emitMessage(makeBallEvent(2));

    assert.deepEqual(received1, [1, 2]);
    assert.deepEqual(received2, [1, 2]);
    assert.equal(client.getLastProcessedSeq(), 2);

    unsub1();
    assert.equal(sockets[0].closed, false);
    unsub2();
    assert.equal(sockets[0].closed, true);
  });

  it('ignores malformed, unknown, and wrong-match events without advancing sequence', () => {
    const sockets: FakeSocket[] = [];
    const client = new MatchBallSocketClient('demo', {
      wsBaseUrl: 'ws://localhost:5000/ws',
      webSocketFactory: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    const received: number[] = [];
    const unsub = client.subscribe((e) => received.push(e.seq));
    sockets[0].emitOpen();

    sockets[0].emitMessage('{not json');
    sockets[0].emitMessage(JSON.stringify({ type: 'ping' }));
    sockets[0].emitMessage(makeBallEvent(1, 'other-match'));
    sockets[0].emitMessage(JSON.stringify({ type: 'ball', seq: -1, matchId: 'demo', ball: {} }));

    assert.deepEqual(received, []);
    assert.equal(client.getLastProcessedSeq(), 0);

    sockets[0].emitMessage(makeBallEvent(3));
    assert.deepEqual(received, [3]);
    assert.equal(client.getLastProcessedSeq(), 3);

    unsub();
  });

  it('computes exponential backoff with jitter capped at maxReconnectDelayMs', () => {
    const client = new MatchBallSocketClient('demo', {
      baseReconnectDelayMs: 100,
      maxReconnectDelayMs: 1000,
      random: () => 1, // jitter multiplier = 1.0
    });

    assert.equal(client.computeReconnectDelayMs(0), 100);
    assert.equal(client.computeReconnectDelayMs(1), 200);
    assert.equal(client.computeReconnectDelayMs(2), 400);
    assert.equal(client.computeReconnectDelayMs(5), 1000);
  });

  it('reconnects using preserved lastProcessedSeq after unexpected disconnect', async () => {
    const sockets: FakeSocket[] = [];
    const client = new MatchBallSocketClient('demo', {
      wsBaseUrl: 'ws://localhost:5000/ws',
      baseReconnectDelayMs: 20,
      maxReconnectDelayMs: 100,
      random: () => 0,
      webSocketFactory: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    const received: number[] = [];
    const unsub = client.subscribe((e) => received.push(e.seq));

    sockets[0].emitOpen();
    sockets[0].emitMessage(makeBallEvent(5));
    assert.equal(client.getLastProcessedSeq(), 5);

    sockets[0].emitClose(1006, 'Network drop');
    await new Promise((r) => setTimeout(r, 60));

    assert.equal(sockets.length, 2);
    assert.equal(sockets[1].url, 'ws://localhost:5000/ws?matchId=demo&since=5');

    unsub();
  });

  it('routes valid chat events to subscribeChat without advancing ball sequence', () => {
    const sockets: FakeSocket[] = [];
    const client = new MatchBallSocketClient('demo', {
      wsBaseUrl: 'ws://localhost:5000/ws',
      webSocketFactory: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    const receivedChatIds: string[] = [];
    const receivedBallSeqs: number[] = [];

    const unsubBall = client.subscribe((e) => receivedBallSeqs.push(e.seq));
    const unsubChat = client.subscribeChat((e) => receivedChatIds.push(e.message.id));

    sockets[0].emitOpen();
    sockets[0].emitMessage(
      JSON.stringify({
        type: 'chat',
        message: {
          id: 'msg-1',
          matchId: 'demo',
          userId: 'user-1',
          displayName: 'Gagan',
          text: 'Great bowling!',
          createdAt: '2026-12-23T10:00:00.000Z',
        },
      }),
    );
    // Wrong match chat event ignored.
    sockets[0].emitMessage(
      JSON.stringify({
        type: 'chat',
        message: {
          id: 'msg-other',
          matchId: 'other-match',
          userId: 'user-1',
          displayName: 'Gagan',
          text: 'Ignored',
          createdAt: '2026-12-23T10:00:01.000Z',
        },
      }),
    );

    assert.deepEqual(receivedChatIds, ['msg-1']);
    assert.deepEqual(receivedBallSeqs, []);
    assert.equal(client.getLastProcessedSeq(), 0);

    unsubBall();
    assert.equal(sockets[0].closed, false);
    unsubChat();
    assert.equal(sockets[0].closed, true);
  });

  it('routes valid commentary events to subscribeCommentary without advancing ball sequence', () => {
    const sockets: FakeSocket[] = [];
    const client = new MatchBallSocketClient('demo', {
      wsBaseUrl: 'ws://localhost:5000/ws',
      webSocketFactory: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    const receivedSeqs: number[] = [];
    const unsubCommentary = client.subscribeCommentary((e) =>
      receivedSeqs.push(e.commentary.seq),
    );

    sockets[0].emitOpen();
    sockets[0].emitMessage(
      JSON.stringify({
        type: 'commentary',
        commentary: {
          id: 'com-1',
          matchId: 'demo',
          matchCycle: 1,
          innings: 1,
          seq: 7,
          over: 1,
          ball: 1,
          text: 'Worked smoothly into the gap for a single.',
          provider: 'groq',
          model: 'llama-3.1-8b-instant',
          createdAt: '2026-12-23T12:00:00.000Z',
        },
      }),
    );

    // Wrong match ignored.
    sockets[0].emitMessage(
      JSON.stringify({
        type: 'commentary',
        commentary: {
          id: 'com-other',
          matchId: 'other-match',
          matchCycle: 1,
          innings: 1,
          seq: 8,
          over: 1,
          ball: 2,
          text: 'Ignored',
          provider: 'groq',
          model: 'llama-3.1-8b-instant',
          createdAt: '2026-12-23T12:00:01.000Z',
        },
      }),
    );

    assert.deepEqual(receivedSeqs, [7]);
    assert.equal(client.getLastProcessedSeq(), 0);

    unsubCommentary();
    assert.equal(sockets[0].closed, true);
  });
});
