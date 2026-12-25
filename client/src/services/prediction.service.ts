import type { LeaderboardEntry } from '../types/extras';
import type {
  OverPredictionView,
  PredictionOverSummary,
  SubmitPredictionPayload,
} from '../types/prediction';
import { apiRequest } from './api';

export function fetchLeaderboardApi(
  matchId: string,
): Promise<{ leaderboard: LeaderboardEntry[] }> {
  return apiRequest<{ leaderboard: LeaderboardEntry[] }>(
    `/matches/${encodeURIComponent(matchId)}/leaderboard`,
  );
}

export function submitPredictionApi(
  matchId: string,
  payload: SubmitPredictionPayload,
  token: string,
): Promise<{ prediction: OverPredictionView }> {
  return apiRequest<{ prediction: OverPredictionView }>(
    `/matches/${encodeURIComponent(matchId)}/predictions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      token,
    },
  );
}

export function fetchMyPredictionsApi(
  matchId: string,
  token: string,
): Promise<{ predictions: OverPredictionView[] }> {
  return apiRequest<{ predictions: OverPredictionView[] }>(
    `/matches/${encodeURIComponent(matchId)}/predictions/me`,
    {
      method: 'GET',
      token,
    },
  );
}

export function fetchPredictionSummaryApi(
  matchId: string,
  token: string,
): Promise<{ summary: PredictionOverSummary[] }> {
  return apiRequest<{ summary: PredictionOverSummary[] }>(
    `/matches/${encodeURIComponent(matchId)}/predictions/summary`,
    {
      method: 'GET',
      token,
    },
  );
}
