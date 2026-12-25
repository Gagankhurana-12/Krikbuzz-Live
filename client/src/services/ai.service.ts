import type { AskMatchResponse, CommentaryView } from '../types/ai';
import type { InningsSummaryView } from '../types/extras';
import { apiRequest } from './api';

export function fetchInningsSummariesApi(
  matchId: string,
): Promise<{ summaries: InningsSummaryView[] }> {
  return apiRequest<{ summaries: InningsSummaryView[] }>(
    `/matches/${encodeURIComponent(matchId)}/summaries`,
  );
}

export function fetchCommentaryApi(
  matchId: string,
  since = 0,
  limit = 100,
): Promise<{ commentary: CommentaryView[] }> {
  const params = new URLSearchParams({
    since: String(since),
    limit: String(limit),
  });
  return apiRequest<{ commentary: CommentaryView[] }>(
    `/matches/${encodeURIComponent(matchId)}/commentary?${params.toString()}`,
  );
}

export function askMatchApi(
  matchId: string,
  question: string,
  token: string,
): Promise<AskMatchResponse> {
  return apiRequest<AskMatchResponse>(
    `/matches/${encodeURIComponent(matchId)}/ask`,
    {
      method: 'POST',
      body: JSON.stringify({ question }),
      token,
    },
  );
}
