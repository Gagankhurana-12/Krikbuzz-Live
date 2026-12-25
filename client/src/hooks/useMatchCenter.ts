import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getMatchBallSocket,
  type ConnectionStatus,
} from '../services/ballSocket.service';
import {
  fetchMatchBallsApi,
  fetchMatchByIdApi,
  fetchMatchesApi,
  fetchMatchScorecardApi,
} from '../services/match.service';
import {
  ballRecordToItem,
  mergeBallItems,
  wsBallEventToItem,
} from '../services/matchState.utils';
import { showWicketNotification } from '../services/wicketNotifications.service';
import type {
  MatchScorecard,
  MatchSummary,
  NormalizedBallItem,
} from '../types/matchCenter';

const BALL_PAGE_SIZE = 50;
const RECONCILE_DEBOUNCE_MS = 300;

export interface UseMatchCenterResult {
  matches: MatchSummary[];
  selectedMatchId: string;
  selectMatch: (matchId: string) => void;
  match: MatchSummary | null;
  scorecard: MatchScorecard | null;
  balls: NormalizedBallItem[];
  connectionStatus: ConnectionStatus;
  isLoading: boolean;
  isLoadingHistory: boolean;
  hasMoreHistory: boolean;
  error: string | null;
  latestWicketAlert: string | null;
  refreshNow: () => Promise<void>;
  loadMoreHistory: () => Promise<void>;
}

export function useMatchCenter(initialMatchId = 'demo'): UseMatchCenterResult {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>(initialMatchId);
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [balls, setBalls] = useState<NormalizedBallItem[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [hasMoreHistory, setHasMoreHistory] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [latestWicketAlert, setLatestWicketAlert] = useState<string | null>(null);

  const activeMatchRef = useRef<MatchSummary | null>(null);
  const prevStatusRef = useRef<ConnectionStatus>('idle');
  const reconcileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isReconcilingRef = useRef<boolean>(false);
  const pendingReconcileRef = useRef<boolean>(false);
  const ballsRef = useRef<NormalizedBallItem[]>([]);
  const notifiedWicketSeqsRef = useRef<Set<number>>(new Set());
  const initialSeqThresholdRef = useRef<number>(0);
  const hasLoadedInitialRef = useRef<boolean>(false);

  activeMatchRef.current = match;
  ballsRef.current = balls;

  const reconcileAuthoritativeState = useCallback(async (matchId: string) => {
    if (isReconcilingRef.current) {
      pendingReconcileRef.current = true;
      return;
    }

    isReconcilingRef.current = true;
    try {
      const [matchRes, scorecardRes] = await Promise.all([
        fetchMatchByIdApi(matchId),
        fetchMatchScorecardApi(matchId),
      ]);
      setMatch(matchRes.match);
      setScorecard(scorecardRes.scorecard);
      setMatches((prev) => {
        const exists = prev.some((m) => m.matchId === matchRes.match.matchId);
        if (!exists) return [...prev, matchRes.match];
        return prev.map((m) => (m.matchId === matchRes.match.matchId ? matchRes.match : m));
      });
    } catch {
      // Keep last known authoritative state during transient reconnect issues.
    } finally {
      isReconcilingRef.current = false;
      if (pendingReconcileRef.current) {
        pendingReconcileRef.current = false;
        if (reconcileTimerRef.current) {
          clearTimeout(reconcileTimerRef.current);
        }
        reconcileTimerRef.current = setTimeout(() => {
          reconcileTimerRef.current = null;
          void reconcileAuthoritativeState(matchId);
        }, RECONCILE_DEBOUNCE_MS);
      }
    }
  }, []);

  const scheduleReconcile = useCallback(
    (matchId: string, immediate = false) => {
      if (reconcileTimerRef.current) {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = null;
      }

      if (immediate) {
        void reconcileAuthoritativeState(matchId);
        return;
      }

      reconcileTimerRef.current = setTimeout(() => {
        reconcileTimerRef.current = null;
        void reconcileAuthoritativeState(matchId);
      }, RECONCILE_DEBOUNCE_MS);
    },
    [reconcileAuthoritativeState],
  );

  const loadInitialMatchData = useCallback(async (matchId: string) => {
    setIsLoading(true);
    setError(null);
    setMatch(null);
    setScorecard(null);
    setBalls([]);
    setHasMoreHistory(false);
    notifiedWicketSeqsRef.current.clear();
    hasLoadedInitialRef.current = false;

    try {
      const [matchesRes, matchRes, scorecardRes, ballsRes] = await Promise.all([
        fetchMatchesApi(),
        fetchMatchByIdApi(matchId),
        fetchMatchScorecardApi(matchId),
        fetchMatchBallsApi(matchId, 0, BALL_PAGE_SIZE),
      ]);

      const normalizedBalls = mergeBallItems([], ballsRes.balls.map(ballRecordToItem));

      setMatches(matchesRes.matches);
      setMatch(matchRes.match);
      setScorecard(scorecardRes.scorecard);
      setBalls(normalizedBalls);
      setHasMoreHistory(ballsRes.balls.length === BALL_PAGE_SIZE);
      initialSeqThresholdRef.current = matchRes.match.lastSeq;
      hasLoadedInitialRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load match data.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadMoreHistory = useCallback(async () => {
    if (isLoadingHistory) return;

    const currentBalls = ballsRef.current;
    const highestSeq = currentBalls.length > 0 ? currentBalls[currentBalls.length - 1].seq : 0;

    setIsLoadingHistory(true);
    try {
      const res = await fetchMatchBallsApi(selectedMatchId, highestSeq, BALL_PAGE_SIZE);
      if (res.balls.length > 0) {
        const incoming = res.balls.map(ballRecordToItem);
        setBalls((prev) => mergeBallItems(prev, incoming));
      }
      setHasMoreHistory(res.balls.length === BALL_PAGE_SIZE);
    } catch {
      // Non-fatal: user can retry pagination.
    } finally {
      setIsLoadingHistory(false);
    }
  }, [isLoadingHistory, selectedMatchId]);

  const refreshNow = useCallback(async () => {
    await loadInitialMatchData(selectedMatchId);
  }, [loadInitialMatchData, selectedMatchId]);

  // Initial load & WebSocket lifecycle tied cleanly to selectedMatchId.
  useEffect(() => {
    let cancelled = false;
    prevStatusRef.current = 'idle';

    void loadInitialMatchData(selectedMatchId);

    const socketClient = getMatchBallSocket(selectedMatchId);
    const unsubscribe = socketClient.subscribe(
      (event) => {
        if (cancelled) return;

        const incomingItem = wsBallEventToItem(event);
        setBalls((prev) => mergeBallItems(prev, [incomingItem]));

        // Trigger browser + in-app wicket alert only for new live wickets (never replay flood).
        if (
          event.ball.wicket &&
          event.seq > initialSeqThresholdRef.current &&
          !notifiedWicketSeqsRef.current.has(event.seq)
        ) {
          notifiedWicketSeqsRef.current.add(event.seq);
          const dismissalLabel = event.ball.wicketType
            ? event.ball.wicketType.replace('_', ' ')
            : 'out';
          setLatestWicketAlert(
            `WICKET! ${event.ball.batsman} (${dismissalLabel} off ${event.ball.bowler}, ${event.ball.over}.${event.ball.ball} ov)`,
          );
          showWicketNotification(event);
        }

        // Skip per-ball API reconciliation for historical replay bursts on initial load.
        // The initial REST load already fetched the authoritative match & scorecard snapshot.
        if (!hasLoadedInitialRef.current || event.seq <= initialSeqThresholdRef.current) {
          return;
        }

        const currentMatch = activeMatchRef.current;
        const cycleChanged =
          currentMatch !== null && event.ball.matchCycle !== currentMatch.matchCycle;
        const inningsChanged =
          currentMatch !== null && event.ball.innings !== currentMatch.innings;
        const isCriticalEvent =
          cycleChanged ||
          inningsChanged ||
          event.ball.wicket ||
          (event.ball.isLegalDelivery && event.ball.ball === 0);

        scheduleReconcile(selectedMatchId, isCriticalEvent);
      },
      (nextStatus) => {
        if (cancelled) return;
        const prevStatus = prevStatusRef.current;
        prevStatusRef.current = nextStatus;
        setConnectionStatus(nextStatus);

        // Reconcile authoritative backend state after recovering from disconnection.
        if (
          nextStatus === 'open' &&
          (prevStatus === 'reconnecting' || prevStatus === 'closed')
        ) {
          void reconcileAuthoritativeState(selectedMatchId);
        }
      },
    );

    return () => {
      cancelled = true;
      if (reconcileTimerRef.current) {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = null;
      }
      unsubscribe();
    };
  }, [selectedMatchId, loadInitialMatchData, reconcileAuthoritativeState, scheduleReconcile]);

  useEffect(() => {
    if (!latestWicketAlert) return;
    const timer = setTimeout(() => setLatestWicketAlert(null), 6000);
    return () => clearTimeout(timer);
  }, [latestWicketAlert]);

  const selectMatch = useCallback((matchId: string) => {
    setSelectedMatchId(matchId);
  }, []);

  return {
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
  };
}
