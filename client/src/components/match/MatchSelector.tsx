import type { MatchSummary } from '../../types/matchCenter';

interface MatchSelectorProps {
  matches: MatchSummary[];
  selectedMatchId: string;
  onSelect: (matchId: string) => void;
}

export function MatchSelector({ matches, selectedMatchId, onSelect }: MatchSelectorProps) {
  if (matches.length <= 1) {
    return null;
  }

  return (
    <div
      role="tablist"
      aria-label="Available matches"
      className="mb-4 flex gap-2 overflow-x-auto pb-1"
    >
      {matches.map((item) => {
        const isSelected = item.matchId === selectedMatchId;
        return (
          <button
            key={item.matchId}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => onSelect(item.matchId)}
            className={`shrink-0 rounded-lg border px-3.5 py-2 text-left text-xs transition ${
              isSelected
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-white'
            }`}
          >
            <div className="font-semibold">
              {item.homeTeam} vs {item.awayTeam}
            </div>
            <div className="mt-0.5 text-[11px] uppercase tracking-wide text-slate-400">
              {item.matchId} &middot; {item.status}
            </div>
          </button>
        );
      })}
    </div>
  );
}
