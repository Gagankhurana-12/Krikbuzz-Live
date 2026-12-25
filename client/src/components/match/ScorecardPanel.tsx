import { useEffect, useState } from 'react';
import type { InningsScorecard, MatchScorecard } from '../../types/matchCenter';

interface ScorecardPanelProps {
  scorecard: MatchScorecard;
}

export function ScorecardPanel({ scorecard }: ScorecardPanelProps) {
  const [selectedInningsNumber, setSelectedInningsNumber] = useState<1 | 2>(
    scorecard.currentInnings,
  );

  // Follow innings transition automatically when a new innings starts or cycle resets.
  useEffect(() => {
    setSelectedInningsNumber(scorecard.currentInnings);
  }, [scorecard.currentInnings, scorecard.matchCycle]);

  const activeInnings: InningsScorecard | undefined =
    scorecard.innings.find((inn) => inn.inningsNumber === selectedInningsNumber) ??
    scorecard.innings[scorecard.innings.length - 1];

  if (!activeInnings) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-sm text-slate-400">
        Scorecard data is not available yet.
      </section>
    );
  }

  return (
    <section
      aria-label="Detailed match scorecard"
      className="flex h-full flex-col rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-lg"
    >
      {/* Header & innings tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-white">Scorecard</h2>
          <p className="text-xs text-slate-400">
            Cycle #{scorecard.matchCycle}
            {scorecard.target !== null ? ` · Target ${scorecard.target}` : ''}
          </p>
        </div>

        <div role="tablist" aria-label="Innings selector" className="flex gap-1.5">
          {scorecard.innings.map((inn) => {
            const isActive = inn.inningsNumber === activeInnings.inningsNumber;
            return (
              <button
                key={inn.inningsNumber}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSelectedInningsNumber(inn.inningsNumber)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  isActive
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-slate-700 bg-slate-800/70 text-slate-300 hover:text-white'
                }`}
              >
                {inn.inningsNumber === 1 ? '1st Inn' : '2nd Inn'}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-6 p-5">
        {/* Innings summary */}
        <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
          <div>
            <span className="text-sm font-semibold text-white">{activeInnings.battingTeam}</span>
            <span className="ml-2 text-xs text-slate-400">vs {activeInnings.bowlingTeam}</span>
          </div>
          <div className="flex items-baseline gap-3 tabular-nums">
            <span className="text-lg font-bold text-white">
              {activeInnings.totalRuns}/{activeInnings.wickets}
            </span>
            <span className="text-xs text-slate-300">({activeInnings.overs} ov)</span>
            <span className="text-xs text-emerald-400">
              RR {activeInnings.runRate.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Batting table */}
        <div>
          <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Batting
          </h3>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead className="bg-slate-950/80 text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Batter</th>
                  <th className="px-2 py-2.5 text-right font-medium">R</th>
                  <th className="px-2 py-2.5 text-right font-medium">B</th>
                  <th className="px-2 py-2.5 text-right font-medium">4s</th>
                  <th className="px-2 py-2.5 text-right font-medium">6s</th>
                  <th className="px-3 py-2.5 text-right font-medium">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {activeInnings.batting.map((batter) => (
                  <tr key={batter.name} className="hover:bg-slate-800/30">
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-white">{batter.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {batter.isOut ? (batter.dismissalText ?? batter.wicketType ?? 'out') : 'not out'}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-semibold text-white tabular-nums">
                      {batter.runs}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {batter.ballsFaced}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {batter.fours}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {batter.sixes}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">
                      {batter.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Extras */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
            <span className="font-medium text-slate-400">Extras</span>
            <span className="tabular-nums">
              <strong className="text-white">{activeInnings.extras.total}</strong> (w{' '}
              {activeInnings.extras.wides}, nb {activeInnings.extras.noBalls}, b{' '}
              {activeInnings.extras.byes}, lb {activeInnings.extras.legByes})
            </span>
          </div>
        </div>

        {/* Bowling table */}
        <div>
          <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Bowling
          </h3>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead className="bg-slate-950/80 text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Bowler</th>
                  <th className="px-2 py-2.5 text-right font-medium">O</th>
                  <th className="px-2 py-2.5 text-right font-medium">M</th>
                  <th className="px-2 py-2.5 text-right font-medium">R</th>
                  <th className="px-2 py-2.5 text-right font-medium">W</th>
                  <th className="px-2 py-2.5 text-right font-medium">Econ</th>
                  <th className="px-3 py-2.5 text-right font-medium">Wd/Nb</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {activeInnings.bowling.map((bowler) => (
                  <tr key={bowler.name} className="hover:bg-slate-800/30">
                    <td className="px-3 py-2.5 font-medium text-white">{bowler.name}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {bowler.overs}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {bowler.maidens}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {bowler.runsConceded}
                    </td>
                    <td className="px-2 py-2.5 text-right font-semibold text-white tabular-nums">
                      {bowler.wickets}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">
                      {bowler.economyRate.toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-400 tabular-nums">
                      {bowler.wides}/{bowler.noBalls}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Fall of Wickets */}
        {activeInnings.fallOfWickets.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Fall of Wickets
            </h3>
            <div className="flex flex-wrap gap-2">
              {activeInnings.fallOfWickets.map((fow) => (
                <span
                  key={fow.wicketNumber}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs text-slate-300 tabular-nums"
                >
                  <strong className="text-rose-300">
                    {fow.wicketNumber}-{fow.runs}
                  </strong>{' '}
                  ({fow.batter}, {fow.overs})
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Match result */}
        {scorecard.status === 'completed' && scorecard.resultText && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-200">
            Result: {scorecard.resultText}
          </div>
        )}
      </div>
    </section>
  );
}
