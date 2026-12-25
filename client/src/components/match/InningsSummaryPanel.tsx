import { useEffect, useState } from 'react';
import { fetchInningsSummariesApi } from '../../services/ai.service';
import type { InningsSummaryView } from '../../types/extras';

interface InningsSummaryPanelProps {
  matchId: string;
  refreshKey: string;
}

export function InningsSummaryPanel({ matchId, refreshKey }: InningsSummaryPanelProps) {
  const [summaries, setSummaries] = useState<InningsSummaryView[]>([]);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let active = true;
    fetchInningsSummariesApi(matchId)
      .then((res) => {
        if (!active) return;
        setSummaries(res.summaries);
      })
      .catch(() => {
        // Non-fatal: panel stays hidden when unavailable.
      });
    return () => {
      active = false;
    };
  }, [matchId, refreshKey]);

  if (summaries.length === 0) {
    return null;
  }

  const orderedSummaries = [...summaries].sort(
    (a, b) => b.matchCycle - a.matchCycle || b.innings - a.innings,
  );
  const visibleSummaries = showAll ? orderedSummaries : orderedSummaries.slice(0, 1);
  const hiddenCount = orderedSummaries.length - 1;

  return (
    <section
      aria-label="AI innings summaries"
      className="rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3">
        <div>
          <h2 className="text-base font-semibold text-white">Innings Highlights</h2>
          <p className="text-xs text-slate-400">Latest completed innings AI summary</p>
        </div>
        <div className="flex items-center gap-2">
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
            >
              {showAll ? 'Show latest only' : `Show earlier (${hiddenCount})`}
            </button>
          )}
          <span className="rounded-full border border-violet-500/40 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
            AI Summary
          </span>
        </div>
      </div>

      <div className="divide-y divide-slate-800/70">
        {visibleSummaries.map((summary) => (
          <article key={summary.id} className="space-y-2.5 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
                Cycle #{summary.matchCycle} &middot; Innings {summary.innings} &middot;{' '}
                {summary.battingTeam}
              </span>
              <span className="text-xs font-semibold text-white tabular-nums">
                {summary.totalRuns}/{summary.wickets} ({summary.overs} ov)
              </span>
            </div>
            <p className="text-sm font-medium text-white">{summary.headline}</p>
            <ul className="grid gap-2.5 pt-1 text-xs text-slate-300 sm:grid-cols-3">
              {summary.highlights.map((highlight, idx) => (
                <li
                  key={idx}
                  className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 leading-relaxed"
                >
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-violet-300">
                    Highlight {idx + 1}
                  </span>
                  {highlight}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
