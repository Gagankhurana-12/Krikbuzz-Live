import type { NormalizedBallItem, PersistedBallRecord } from '../types/matchCenter';
import type { WsBallEvent } from '../types/realtime';

export function ballRecordToItem(ball: PersistedBallRecord): NormalizedBallItem {
  return {
    seq: ball.seq,
    matchId: ball.matchId,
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
    commentary: ball.commentary,
    timestamp: ball.timestamp,
  };
}

export function wsBallEventToItem(event: WsBallEvent): NormalizedBallItem {
  return {
    seq: event.seq,
    matchId: event.matchId,
    matchCycle: event.ball.matchCycle,
    innings: event.ball.innings,
    over: event.ball.over,
    ball: event.ball.ball,
    batsman: event.ball.batsman,
    bowler: event.ball.bowler,
    runs: event.ball.runs,
    batRuns: event.ball.batRuns,
    extraRuns: event.ball.extraRuns,
    extrasType: event.ball.extrasType,
    isLegalDelivery: event.ball.isLegalDelivery,
    wicket: event.ball.wicket,
    wicketType: event.ball.wicketType,
    timestamp: event.ball.timestamp,
  };
}

/**
 * Merges historical API balls and live WebSocket deliveries strictly by unique `seq`.
 * Preserves sequence gaps (never fabricates missing integers) and returns ascending order.
 */
export function mergeBallItems(
  existing: NormalizedBallItem[],
  incoming: NormalizedBallItem[],
): NormalizedBallItem[] {
  const bySeq = new Map<number, NormalizedBallItem>();

  for (const item of existing) {
    bySeq.set(item.seq, item);
  }
  for (const item of incoming) {
    // Prefer richer record with commentary when merging same seq.
    const prev = bySeq.get(item.seq);
    if (!prev) {
      bySeq.set(item.seq, item);
    } else if (!prev.commentary && item.commentary) {
      bySeq.set(item.seq, { ...prev, ...item });
    }
  }

  return Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
}

/**
 * Computes chase display metrics strictly from authoritative backend values during innings 2.
 */
export function computeChaseInfo(params: {
  innings: 1 | 2;
  target: number | null;
  totalRuns: number;
  legalBalls: number;
  maxOversPerInnings: number;
}): { runsNeeded: number; ballsRemaining: number; requiredRunRate: number } | null {
  if (params.innings !== 2 || params.target === null) {
    return null;
  }

  const runsNeeded = Math.max(0, params.target - params.totalRuns);
  const maxLegalBalls = params.maxOversPerInnings * 6;
  const ballsRemaining = Math.max(0, maxLegalBalls - params.legalBalls);
  const requiredRunRate =
    runsNeeded === 0 || ballsRemaining === 0
      ? 0
      : Math.round((runsNeeded / (ballsRemaining / 6)) * 100) / 100;

  return { runsNeeded, ballsRemaining, requiredRunRate };
}

export interface BallBadgeStyle {
  label: string;
  className: string;
  category: 'wicket' | 'boundary' | 'extra' | 'dot' | 'runs';
}

export function getBallBadge(item: NormalizedBallItem): BallBadgeStyle {
  if (item.wicket) {
    return {
      label: 'W',
      className: 'bg-rose-500 text-white border-rose-400',
      category: 'wicket',
    };
  }
  if (item.batRuns === 6) {
    return {
      label: '6',
      className: 'bg-emerald-500 text-slate-950 border-emerald-300',
      category: 'boundary',
    };
  }
  if (item.batRuns === 4) {
    return {
      label: '4',
      className: 'bg-sky-500 text-slate-950 border-sky-300',
      category: 'boundary',
    };
  }
  if (item.extrasType === 'wide') {
    return {
      label: item.extraRuns > 1 ? `${item.extraRuns}Wd` : 'Wd',
      className: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
      category: 'extra',
    };
  }
  if (item.extrasType === 'no_ball') {
    return {
      label: item.batRuns > 0 ? `${item.batRuns}+Nb` : 'Nb',
      className: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
      category: 'extra',
    };
  }
  if (item.extrasType === 'bye') {
    return {
      label: `${item.extraRuns}B`,
      className: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/50',
      category: 'extra',
    };
  }
  if (item.extrasType === 'leg_bye') {
    return {
      label: `${item.extraRuns}Lb`,
      className: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/50',
      category: 'extra',
    };
  }
  if (item.runs === 0) {
    return {
      label: '•',
      className: 'bg-slate-800 text-slate-400 border-slate-700',
      category: 'dot',
    };
  }
  return {
    label: String(item.runs),
    className: 'bg-slate-800 text-slate-100 border-slate-600',
    category: 'runs',
  };
}

export function formatExtrasLabel(item: NormalizedBallItem): string | null {
  if (!item.extrasType) {
    return null;
  }
  const label = item.extrasType.replace('_', '-');
  return `${item.extraRuns} ${label}`;
}
