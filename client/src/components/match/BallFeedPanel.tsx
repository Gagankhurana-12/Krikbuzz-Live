import { useEffect, useRef, useState } from 'react';
import { formatExtrasLabel, getBallBadge } from '../../services/matchState.utils';
import type { NormalizedBallItem } from '../../types/matchCenter';

interface BallFeedPanelProps {
  balls: NormalizedBallItem[];
  currentMatchCycle: number;
  hasMoreHistory: boolean;
  isLoadingHistory: boolean;
  onLoadMoreHistory: () => void;
}

export function BallFeedPanel({
  balls,
  currentMatchCycle,
  hasMoreHistory,
  isLoadingHistory,
  onLoadMoreHistory,
}: BallFeedPanelProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);
  const [showAllCycles, setShowAllCycles] = useState(false);

  const visibleBalls = showAllCycles
    ? balls
    : balls.filter((b) => b.matchCycle === currentMatchCycle);

  // Display newest delivery first so mobile users immediately see the latest ball at top.
  const orderedBalls = [...visibleBalls].reverse();
  const latestSeq = visibleBalls.length > 0 ? visibleBalls[visibleBalls.length - 1].seq : 0;

  useEffect(() => {
    if (!autoFollow) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    container.scrollTo({ top: 0, behavior: 'smooth' });
  }, [latestSeq, autoFollow]);

  const handleScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    setAutoFollow(container.scrollTop < 48);
  };

  return (
    <section
      aria-label="Ball-by-ball commentary feed"
      className="flex h-full flex-col rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-white">Ball-by-Ball</h2>
          <p className="text-xs text-slate-400">
            Showing {orderedBalls.length} {orderedBalls.length === 1 ? 'delivery' : 'deliveries'}
            {!showAllCycles ? ` (Cycle #${currentMatchCycle})` : ' (All cycles)'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAllCycles((prev) => !prev)}
            className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            {showAllCycles ? 'Current cycle' : 'All cycles'}
          </button>

          {!autoFollow && (
            <button
              type="button"
              onClick={() => {
                setAutoFollow(true);
                scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25"
            >
              Jump to latest
            </button>
          )}
        </div>
      </div>

      {/* Recent over strip */}
      {orderedBalls.length > 0 && (
        <div
          aria-label="Recent deliveries summary"
          className="flex items-center gap-2 overflow-x-auto border-b border-slate-800/80 bg-slate-950/50 px-5 py-2.5"
        >
          {orderedBalls.slice(0, 12).map((item) => {
            const badge = getBallBadge(item);
            return (
              <span
                key={`pill-${item.seq}`}
                title={`${item.over}.${item.ball} — ${item.batsman}`}
                className={`inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full border px-1.5 text-xs font-bold tabular-nums ${badge.className}`}
              >
                {badge.label}
              </span>
            );
          })}
        </div>
      )}

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="max-h-[440px] flex-1 divide-y divide-slate-800/70 overflow-y-auto"
      >
        {orderedBalls.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-slate-400">
            Waiting for the first delivery of this match cycle...
          </div>
        ) : (
          orderedBalls.map((item) => {
            const badge = getBallBadge(item);
            const extrasLabel = formatExtrasLabel(item);

            return (
              <article
                key={item.seq}
                className="flex items-start gap-3.5 px-5 py-3.5 transition hover:bg-slate-800/30"
              >
                <div className="flex w-12 shrink-0 flex-col items-center gap-1 pt-0.5">
                  <span
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full border px-2 text-xs font-bold tabular-nums ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                    {item.over}.{item.ball}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium text-white">
                      {item.bowler} <span className="text-slate-400">to</span> {item.batsman}
                    </p>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      seq #{item.seq}
                    </span>
                  </div>

                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {item.commentary ||
                      (item.wicket && item.wicketType
                        ? `WICKET (${item.wicketType.replace('_', ' ')})`
                        : `${item.runs} run${item.runs === 1 ? '' : 's'}`)}
                  </p>

                  <div className="mt-1.5 flex flex-wrap gap-2 text-[11px]">
                    <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-slate-400">
                      Inn {item.innings}
                    </span>
                    {extrasLabel && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                        Extra: {extrasLabel}
                      </span>
                    )}
                    {item.wicket && item.wicketType && (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-medium text-rose-300">
                        {item.wicketType.replace('_', ' ')}
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {hasMoreHistory && (
        <div className="border-t border-slate-800 px-5 py-3 text-center">
          <button
            type="button"
            disabled={isLoadingHistory}
            onClick={onLoadMoreHistory}
            className="w-full rounded-lg border border-slate-700 bg-slate-800/70 px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-60"
          >
            {isLoadingHistory ? 'Loading deliveries...' : 'Load more deliveries'}
          </button>
        </div>
      )}
    </section>
  );
}
