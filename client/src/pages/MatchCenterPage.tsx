import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Container } from '../components';
import {
  AskMatchPanel,
  BallFeedPanel,
  ChatPanel,
  CommentaryPanel,
  LiveScoreboardHeader,
  MatchSelector,
  PredictionPanel,
  ScorecardPanel,
} from '../components/match';
import { useMatchCenter } from '../hooks';

export function MatchCenterPage() {
  const { matchId: routeMatchId } = useParams<{ matchId?: string }>();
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
      <section className="py-10">
        <Container className="max-w-6xl space-y-5">
          <div className="h-52 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70" />
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="h-80 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70 lg:col-span-5" />
            <div className="h-80 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70 lg:col-span-7" />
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
      <Container className="max-w-6xl space-y-6">
        <MatchSelector
          matches={matches}
          selectedMatchId={selectedMatchId}
          onSelect={selectMatch}
        />

        <LiveScoreboardHeader
          match={match}
          connectionStatus={connectionStatus}
          onRefresh={() => void refreshNow()}
        />

        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="space-y-6 lg:col-span-5">
            <PredictionPanel match={match} />
            <BallFeedPanel
              balls={balls}
              currentMatchCycle={match.matchCycle}
              hasMoreHistory={hasMoreHistory}
              isLoadingHistory={isLoadingHistory}
              onLoadMoreHistory={() => void loadMoreHistory()}
            />
            <CommentaryPanel matchId={match.matchId} currentMatchCycle={match.matchCycle} />
          </div>

          <div className="space-y-6 lg:col-span-7">
            {scorecard ? (
              <ScorecardPanel scorecard={scorecard} />
            ) : (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-sm text-slate-400">
                Loading scorecard...
              </div>
            )}
            <AskMatchPanel matchId={match.matchId} />
            <ChatPanel matchId={match.matchId} />
          </div>
        </div>
      </Container>
    </div>
  );
}
