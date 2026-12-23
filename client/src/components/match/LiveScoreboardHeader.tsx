import type { ConnectionStatus } from '../../services/ballSocket.service';
import { computeChaseInfo } from '../../services/matchState.utils';
import type { MatchSummary } from '../../types/matchCenter';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';

interface LiveScoreboardHeaderProps {
  match: MatchSummary;
  connectionStatus: ConnectionStatus;
  onRefresh: () => void;
}

const STATUS_BADGE_STYLES: Record<MatchSummary['status'], string> = {
  live: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  completed: 'border-slate-600 bg-slate-800 text-slate-200',
  scheduled: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
};

export function LiveScoreboardHeader({
  match,
  connectionStatus,
  onRefresh,
}: LiveScoreboardHeaderProps) {
  const chase = computeChaseInfo({
    innings: match.innings,
    target: match.target,
    totalRuns: match.totalRuns,
    legalBalls: match.legalBalls,
    maxOversPerInnings: match.maxOversPerInnings,
  });

  return (
    <section
      aria-label="Live scoreboard"
      className="overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 shadow-xl"
    >
      {/* Top status bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${STATUS_BADGE_STYLES[match.status]}`}
          >
            {match.status}
          </span>
          <span className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 text-xs text-slate-300">
            Innings {match.innings}
          </span>
          <span className="rounded-full border border-slate-800 bg-slate-950/60 px-2.5 py-0.5 text-xs text-slate-400">
            Cycle #{match.matchCycle}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <ConnectionStatusBadge status={connectionStatus} />
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh match data"
            className="rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Main score area */}
      <div className="px-5 py-5 sm:px-6 sm:py-6">
        <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
          {match.homeTeam} vs {match.awayTeam}
        </p>

        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-emerald-400">{match.battingTeam} batting</p>
            <div className="mt-1 flex items-baseline gap-3">
              <span className="text-4xl font-extrabold tracking-tight text-white tabular-nums sm:text-5xl">
                {match.totalRuns}/{match.wickets}
              </span>
              <span className="text-lg font-medium text-slate-300 tabular-nums sm:text-xl">
                ({match.overs} ov)
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Bowling: <span className="text-slate-200">{match.bowlingTeam}</span>
            </p>
          </div>

          <div className="flex flex-wrap gap-3 text-sm sm:text-right">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">CRR</div>
              <div className="font-semibold text-white tabular-nums">
                {match.currentRunRate.toFixed(2)}
              </div>
            </div>

            {match.target !== null && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">Target</div>
                <div className="font-semibold text-amber-300 tabular-nums">{match.target}</div>
              </div>
            )}

            {chase && match.status === 'live' && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">RRR</div>
                <div className="font-semibold text-emerald-300 tabular-nums">
                  {chase.requiredRunRate.toFixed(2)}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Chase equation or result banner */}
        {match.status === 'completed' && match.resultText && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm font-medium text-emerald-200"
          >
            {match.resultText}
          </div>
        )}

        {match.status === 'live' && chase && (
          <p className="mt-4 text-sm text-slate-300">
            <span className="font-semibold text-white">{match.battingTeam}</span> need{' '}
            <span className="font-semibold text-amber-300 tabular-nums">{chase.runsNeeded}</span>{' '}
            {chase.runsNeeded === 1 ? 'run' : 'runs'} in{' '}
            <span className="font-semibold text-white tabular-nums">{chase.ballsRemaining}</span>{' '}
            {chase.ballsRemaining === 1 ? 'ball' : 'balls'}
          </p>
        )}

        {/* Current crease players */}
        <div className="mt-5 grid gap-3 border-t border-slate-800/80 pt-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Current Batters
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white">
              <span className="font-semibold">
                {match.currentBatters[0]}
                <span className="ml-1 text-emerald-400" aria-label="on strike">
                  *
                </span>
              </span>
              <span className="text-slate-300">{match.currentBatters[1]}</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Current Bowler
            </div>
            <div className="mt-1.5 text-sm font-semibold text-white">{match.currentBowler}</div>
          </div>
        </div>
      </div>
    </section>
  );
}
