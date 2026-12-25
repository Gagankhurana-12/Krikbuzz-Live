import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Container } from '../components';
import {
  AskMatchPanel,
  BallFeedPanel,
  ChatPanel,
  CommentaryPanel,
  InningsSummaryPanel,
  LeaderboardPanel,
  LiveScoreboardHeader,
  MatchSelector,
  PredictionPanel,
  ScorecardPanel,
} from '../components/match';
import { useMatchCenter } from '../hooks';

type MatchTab = 'live' | 'scorecard' | 'predict' | 'fanzone';

const MATCH_TABS: Array<{ id: MatchTab; label: string; hint: string }> = [
  { id: 'live', label: 'Live', hint: 'Ball-by-ball & AI commentary' },
  { id: 'scorecard', label: 'Scorecard', hint: 'Batting & bowling tables' },
  { id: 'predict', label: 'Predict', hint: 'Over calls & leaderboard' },
  { id: 'fanzone', label: 'Fan Zone', hint: 'Fan chat & Ask the Match' },
];

export function MatchCenterPage() {
  const { matchId: routeMatchId } = useParams<{ matchId?: string }>();
  const [activeTab, setActiveTab] = useState<MatchTab>('live');
  const {
    matches,
    selectedMatchId,
    selectMatch,
    match,
    scorecard,
    balls,
    connectionStatus,
    isLoading,
    isLoadingHistory,
    hasMoreHistory,
    error,
    latestWicketAlert,
    refreshNow,
    loadMoreHistory,
  } = useMatchCenter(routeMatchId ?? 'demo');

  useEffect(() => {
    if (routeMatchId && routeMatchId !== selectedMatchId) {
      selectMatch(routeMatchId);
    }
  }, [routeMatchId, selectedMatchId, selectMatch]);

  if (isLoading && !match) {
    return (
      <section className="py-8">
        <Container className="max-w-7xl space-y-6">
          <div className="h-56 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70" />
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="h-96 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70 lg:col-span-7" />
            <div className="h-96 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70 lg:col-span-5" />
          </div>
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70 lg:col-span-6" />
            <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70 lg:col-span-6" />
          </div>
          <p className="text-center text-xs text-slate-400">Loading live match centre...</p>
        </Container>
      </section>
    );
  }

  if (error && !match) {
    return (
      <section className="flex flex-1 items-center justify-center py-20">
        <Container className="max-w-md text-center">
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6">
            <h1 className="text-lg font-semibold text-white">Unable to load match</h1>
            <p className="mt-2 text-sm text-rose-200">{error}</p>
            <button
              type="button"
              onClick={() => void refreshNow()}
              className="mt-5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Retry
            </button>
          </div>
        </Container>
      </section>
    );
  }

  if (!match) {
    return (
      <section className="flex flex-1 items-center justify-center py-20">
        <Container className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-white">No matches available</h1>
          <p className="mt-2 text-sm text-slate-400">
            Start the backend server to initialize the live demo match.
          </p>
        </Container>
      </section>
    );
  }

  return (
    <div className="py-6 sm:py-8">
      <Container className="max-w-7xl space-y-6">
        {latestWicketAlert && (
          <div
            role="alert"
            aria-live="assertive"
            className="flex items-center gap-3 rounded-xl border border-rose-500/60 bg-rose-500/20 px-4 py-3 text-sm font-semibold text-rose-100 shadow-lg"
          >
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-500 text-xs font-bold text-white">
              W
            </span>
            <span>{latestWicketAlert}</span>
          </div>
        )}

        <MatchSelector
          matches={matches}
          selectedMatchId={selectedMatchId}
          onSelect={selectMatch}
        />

        {/* Row 1: Full-width Broadcast Scoreboard Hero (always visible) */}
        <LiveScoreboardHeader
          match={match}
          connectionStatus={connectionStatus}
          onRefresh={() => void refreshNow()}
        />

        {/* Sticky Section Navigation Tabs — keeps all views on one live page */}
        <div
          role="tablist"
          aria-label="Match centre sections"
          className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-800/90 bg-slate-900/90 p-1.5 shadow-lg backdrop-blur"
        >
          {MATCH_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={isActive}
                aria-controls={`panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-1 flex-col items-center justify-center rounded-xl px-4 py-2 text-center transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 sm:flex-initial sm:min-w-[140px] sm:py-2.5 ${
                  isActive
                    ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/20'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <span className="text-xs font-semibold sm:text-sm">{tab.label}</span>
                <span
                  className={`hidden text-[10px] sm:block ${
                    isActive ? 'text-slate-900/80' : 'text-slate-500'
                  }`}
                >
                  {tab.hint}
                </span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Live — Ball-by-Ball Feed + AI Commentary + Innings Highlights */}
        <div
          role="tabpanel"
          id="panel-live"
          aria-labelledby="tab-live"
          className={activeTab === 'live' ? 'space-y-6' : 'hidden'}
        >
          <InningsSummaryPanel
            matchId={match.matchId}
            refreshKey={`${match.matchCycle}-${match.innings}-${match.status}`}
          />

          <div className="grid gap-6 lg:grid-cols-12 lg:items-stretch">
            <div className="flex flex-col lg:col-span-7">
              <BallFeedPanel
                balls={balls}
                currentMatchCycle={match.matchCycle}
                hasMoreHistory={hasMoreHistory}
                isLoadingHistory={isLoadingHistory}
                onLoadMoreHistory={() => void loadMoreHistory()}
              />
            </div>
            <div className="flex flex-col lg:col-span-5">
              <CommentaryPanel matchId={match.matchId} currentMatchCycle={match.matchCycle} />
            </div>
          </div>
        </div>

        {/* Tab 2: Scorecard */}
        <div
          role="tabpanel"
          id="panel-scorecard"
          aria-labelledby="tab-scorecard"
          className={activeTab === 'scorecard' ? 'block' : 'hidden'}
        >
          {scorecard ? (
            <ScorecardPanel scorecard={scorecard} />
          ) : (
            <div className="flex h-48 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-400">
              Loading scorecard...
            </div>
          )}
        </div>

        {/* Tab 3: Predict — Over Predictions + Live Leaderboard */}
        <div
          role="tabpanel"
          id="panel-predict"
          aria-labelledby="tab-predict"
          className={activeTab === 'predict' ? 'grid gap-6 lg:grid-cols-12 lg:items-stretch' : 'hidden'}
        >
          <div className="flex flex-col lg:col-span-6">
            <PredictionPanel match={match} />
          </div>
          <div className="flex flex-col lg:col-span-6">
            <LeaderboardPanel
              matchId={match.matchId}
              refreshKey={`${match.matchCycle}-${match.innings}-${match.currentOver}-${match.status}`}
            />
          </div>
        </div>

        {/* Tab 4: Fan Zone — Fan Chat + Ask the Match */}
        <div
          role="tabpanel"
          id="panel-fanzone"
          aria-labelledby="tab-fanzone"
          className={activeTab === 'fanzone' ? 'grid gap-6 lg:grid-cols-12 lg:items-stretch' : 'hidden'}
        >
          <div className="flex flex-col lg:col-span-6">
            <ChatPanel matchId={match.matchId} />
          </div>
          <div className="flex flex-col lg:col-span-6">
            <AskMatchPanel matchId={match.matchId} />
          </div>
        </div>
      </Container>
    </div>
  );
}
