import type { IBall } from '../models/ball.model.js';
import type { WsBallEvent } from '../types/realtime.js';

/**
 * Formats a persisted Ball document strictly into the Phase 3 WebSocket ball event contract.
 * Never invents or recomputes delivery values.
 */
export function formatBallEvent(ball: IBall): WsBallEvent {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.matchId,
    ball: {
      matchCycle: ball.matchCycle,
      innings: ball.innings,
      over: ball.over,
      ball: ball.ball,
      batsman: ball.batsman,
      bowler: ball.bowler,
      runs: ball.runs,
      batRuns: ball.batRuns,
      extraRuns: ball.extraRuns,
      extrasType: ball.extrasType === 'none' ? null : ball.extrasType,
      isLegalDelivery: ball.isLegalDelivery,
      wicket: ball.wicket,
      wicketType: ball.wicketType ?? null,
      timestamp:
        ball.timestamp instanceof Date ? ball.timestamp.toISOString() : String(ball.timestamp),
    },
  };
}
