import { useEffect, useState } from 'react';
import { fetchLeaderboardApi } from '../../services/prediction.service';
import type { LeaderboardEntry } from '../../types/extras';

interface LeaderboardPanelProps {
  matchId: string;
  refreshKey: string;
}

export function LeaderboardPanel({ matchId, refreshKey }: LeaderboardPanelProps) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);

    fetchLeaderboardApi(matchId)
      .then((res) => {
        if (!active) return;
        setEntries(res.leaderboard);
      })
      .catch(() => {
        if (!active) return;
        setError('Unable to load leaderboard.');
      })
      .finally(() => {
        if (!active) return;
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [matchId, refreshKey]);

  return (
    <section
      aria-label="Prediction leaderboard"
      className="flex h-full flex-col rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-lg"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-white">Leaderboard</h2>
          <p className="text-xs text-slate-400">Ranked by scored over predictions</p>
        </div>
        <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
          Live
        </span>
      </div>

      <div className="p-5">
        {isLoading ? (
          <p className="py-4 text-center text-xs text-slate-400">Loading leaderboard...</p>
        ) : error ? (
          <p className="py-4 text-center text-xs text-rose-300">{error}</p>
        ) : entries.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-400">
            No scored predictions yet. Predict an upcoming over to climb the board!
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/80 text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Fan</th>
                  <th className="px-2 py-2 text-right font-medium">Exact</th>
                  <th className="px-2 py-2 text-right font-medium">Played</th>
                  <th className="px-3 py-2 text-right font-medium">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {entries.map((entry) => (
                  <tr key={`${entry.rank}-${entry.name}`} className="hover:bg-slate-800/30">
                    <td className="px-3 py-2 font-semibold text-amber-300 tabular-nums">
                      {entry.rank}
                    </td>
                    <td className="px-3 py-2 font-medium text-white">{entry.name}</td>
                    <td className="px-2 py-2 text-right text-slate-300 tabular-nums">
                      {entry.correctPredictions}
                    </td>
                    <td className="px-2 py-2 text-right text-slate-400 tabular-nums">
                      {entry.totalScoredPredictions}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-emerald-400 tabular-nums">
                      {entry.totalPoints}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
