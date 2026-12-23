import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ballRecordToItem,
  computeChaseInfo,
  formatExtrasLabel,
  getBallBadge,
  mergeBallItems,
  wsBallEventToItem,
} from './matchState.utils.ts';
import type { NormalizedBallItem, PersistedBallRecord } from '../types/matchCenter.ts';
import type { WsBallEvent } from '../types/realtime.ts';

function makeApiBall(seq: number, overrides: Partial<PersistedBallRecord> = {}): PersistedBallRecord {
  return {
    matchId: 'demo',
    matchCycle: 1,
    innings: 1,
    seq,
    over: 0,
    ball: seq,
    batsman: 'Aarav Sharma',
    bowler: 'Bhuvan Kumar',
    runs: 1,
    batRuns: 1,
    extraRuns: 0,
    extrasType: 'none',
    isLegalDelivery: true,
    wicket: false,
    wicketType: null,
    commentary: '1 run',
    timestamp: '2026-12-22T12:00:00.000Z',
    ...overrides,
  };
}

function makeWsEvent(seq: number, overrides: Partial<WsBallEvent['ball']> = {}): WsBallEvent {
  return {
    type: 'ball',
    seq,
    matchId: 'demo',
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
      timestamp: '2026-12-22T12:00:01.000Z',
      ...overrides,
    },
  };
}

describe('matchState.utils', () => {
  it('merges historical API balls and WS events without duplicates and preserves sequence gaps', () => {
    const apiItems = [
      ballRecordToItem(makeApiBall(1)),
      ballRecordToItem(makeApiBall(3, { commentary: 'FOUR!' })),
    ];
    const wsItems = [
      wsBallEventToItem(makeWsEvent(3)), // duplicate of seq 3
      wsBallEventToItem(makeWsEvent(5)), // gap at seq 2 and 4 preserved
    ];

    const merged = mergeBallItems(apiItems, wsItems);
    assert.deepEqual(
      merged.map((m) => m.seq),
      [1, 3, 5],
    );
    // Retains richer commentary from API record on overlap.
    assert.equal(merged[1].commentary, 'FOUR!');
  });

  it('normalizes extrasType "none" to null', () => {
    const item = ballRecordToItem(makeApiBall(1, { extrasType: 'none' }));
    assert.equal(item.extrasType, null);
    assert.equal(formatExtrasLabel(item), null);
  });

  it('computes chase info and required run rate strictly during 2nd innings', () => {
    assert.equal(
      computeChaseInfo({
        innings: 1,
        target: null,
        totalRuns: 20,
        legalBalls: 12,
        maxOversPerInnings: 5,
      }),
      null,
    );

    const chase = computeChaseInfo({
      innings: 2,
      target: 41,
      totalRuns: 17,
      legalBalls: 12,
      maxOversPerInnings: 5,
    });

    assert.deepEqual(chase, {
      runsNeeded: 24,
      ballsRemaining: 18,
      requiredRunRate: 8,
    });
  });

  it('formats badges clearly for wickets, boundaries, extras, and dot balls', () => {
    const base: NormalizedBallItem = ballRecordToItem(makeApiBall(1));
    assert.equal(getBallBadge({ ...base, wicket: true, wicketType: 'bowled' }).label, 'W');
    assert.equal(getBallBadge({ ...base, batRuns: 6, runs: 6 }).label, '6');
    assert.equal(getBallBadge({ ...base, batRuns: 4, runs: 4 }).label, '4');
    assert.equal(getBallBadge({ ...base, batRuns: 0, runs: 0 }).label, '•');
    assert.equal(
      getBallBadge({ ...base, extrasType: 'wide', extraRuns: 1, batRuns: 0, runs: 1 }).label,
      'Wd',
    );
    assert.equal(
      getBallBadge({ ...base, extrasType: 'no_ball', extraRuns: 1, batRuns: 1, runs: 2 }).label,
      '1+Nb',
    );
    assert.equal(
      getBallBadge({ ...base, extrasType: 'leg_bye', extraRuns: 2, batRuns: 0, runs: 2 }).label,
      '2Lb',
    );
  });
});
