import type { MatchScorecard, MatchSummary, PersistedBallRecord } from '../types/matchCenter';
import { apiRequest } from './api';

export function fetchMatchesApi(): Promise<{ matches: MatchSummary[] }> {
  return apiRequest<{ matches: MatchSummary[] }>('/matches');
}

export function fetchMatchByIdApi(matchId: string): Promise<{ match: MatchSummary }> {
  return apiRequest<{ match: MatchSummary }>(`/matches/${encodeURIComponent(matchId)}`);
}

export function fetchMatchScorecardApi(matchId: string): Promise<{ scorecard: MatchScorecard }> {
  return apiRequest<{ scorecard: MatchScorecard }>(
    `/matches/${encodeURIComponent(matchId)}/scorecard`,
  );
}

export function fetchMatchBallsApi(
  matchId: string,
  since = 0,
  limit = 50,
): Promise<{ balls: PersistedBallRecord[] }> {
  const params = new URLSearchParams({
    since: String(since),
    limit: String(limit),
  });
  return apiRequest<{ balls: PersistedBallRecord[] }>(
    `/matches/${encodeURIComponent(matchId)}/balls?${params.toString()}`,
  );
}
