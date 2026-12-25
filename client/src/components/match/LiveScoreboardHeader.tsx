import type { ConnectionStatus } from '../../services/ballSocket.service';
import { computeChaseInfo } from '../../services/matchState.utils';
import type { MatchSummary } from '../../types/matchCenter';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import { WicketAlertsToggle } from './WicketAlertsToggle';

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

function getInitials(teamName: string): string {
  return teamName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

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
      className="relative overflow-hidden rounded-2xl border border-slate-800/90 bg-gradient-to-br from-slate-900/95 via-slate-900/90 to-slate-950 shadow-2xl shadow-black/40"
    >
      {/* Top broadcast accent bar */}
      <div
        aria-hidden="true"
        className="h-1 w-full bg-gradient-to-r from-emerald-500 via-teal-400 to-sky-500"
      />

      {/* Top status bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${STATUS_BADGE_STYLES[match.status]}`}
          >
            {match.status === 'live' && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
            )}
            {match.status}
          </span>
          <span className="rounded-full border border-slate-700/80 bg-slate-800/70 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
            Innings {match.innings} of 2
          </span>
          <span className="rounded-full border border-slate-800 bg-slate-950/60 px-2.5 py-0.5 text-[11px] text-slate-400">
            Cycle #{match.matchCycle} &middot; {match.maxOversPerInnings} ov
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ConnectionStatusBadge status={connectionStatus} />
          <WicketAlertsToggle />
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh match data"
            className="rounded-lg border border-slate-700/80 bg-slate-800/70 px-3 py-1 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Main score area */}
      <div className="px-5 py-6 sm:px-6">
        {/* Teams fixture line */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500/15 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-500/30">
            {getInitials(match.homeTeam)}
          </span>
          <span className={match.battingTeam === match.homeTeam ? 'text-white' : ''}>
            {match.homeTeam}
          </span>
          <span className="text-slate-600">vs</span>
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-sky-500/15 text-[10px] font-bold text-sky-300 ring-1 ring-sky-500/30">
            {getInitials(match.awayTeam)}
          </span>
          <span className={match.battingTeam === match.awayTeam ? 'text-white' : ''}>
            {match.awayTeam}
          </span>
        </div>

        <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              {match.battingTeam} &middot; Batting
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-3">
              <span className="text-5xl font-extrabold tracking-tight text-white tabular-nums sm:text-6xl">
                {match.totalRuns}/{match.wickets}
              </span>
              <span className="text-xl font-semibold text-slate-300 tabular-nums sm:text-2xl">
                ({match.overs} ov)
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              Bowling: <span className="font-medium text-slate-200">{match.bowlingTeam}</span>
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:flex sm:gap-3">
            <div className="min-w-[84px] rounded-xl border border-slate-800 bg-slate-950/75 px-4 py-2.5 text-center sm:text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                CRR
              </div>
              <div className="mt-0.5 text-lg font-bold text-white tabular-nums">
                {match.currentRunRate.toFixed(2)}
              </div>
            </div>

            {match.target !== null && (
              <div className="min-w-[84px] rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-2.5 text-center sm:text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">
                  Target
                </div>
                <div className="mt-0.5 text-lg font-bold text-amber-300 tabular-nums">
                  {match.target}
                </div>
              </div>
            )}

            {chase && match.status === 'live' && (
              <div className="min-w-[84px] rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-4 py-2.5 text-center sm:text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/80">
                  RRR
                </div>
                <div className="mt-0.5 text-lg font-bold text-emerald-300 tabular-nums">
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
            className="mt-5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-200"
          >
            {match.resultText}
          </div>
        )}

        {match.status === 'live' && chase && (
          <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-2.5 text-sm text-slate-300">
            <span className="font-semibold text-white">{match.battingTeam}</span> need{' '}
            <span className="font-bold text-amber-300 tabular-nums">{chase.runsNeeded}</span>{' '}
            {chase.runsNeeded === 1 ? 'run' : 'runs'} in{' '}
            <span className="font-bold text-white tabular-nums">{chase.ballsRemaining}</span>{' '}
            {chase.ballsRemaining === 1 ? 'ball' : 'balls'}
          </div>
        )}

        {/* Current crease players */}
        <div className="mt-5 grid gap-3 border-t border-slate-800/80 pt-4 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/55 px-4 py-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Current Batters
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-semibold text-white">
                  {match.currentBatters[0]}
                  <span className="ml-1 text-emerald-400" aria-label="on strike">
                    *
                  </span>
                </span>
                <span className="text-slate-300">{match.currentBatters[1]}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/55 px-4 py-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Current Bowler
              </div>
              <div className="mt-1 text-sm font-semibold text-white">{match.currentBowler}</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
