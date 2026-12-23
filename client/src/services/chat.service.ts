import type { ChatHistoryResponse, ChatMessageView } from '../types/chat';
import { apiRequest } from './api';

export function fetchChatHistoryApi(
  matchId: string,
  options: { cursor?: string; limit?: number } = {},
): Promise<ChatHistoryResponse> {
  const params = new URLSearchParams();
  if (options.cursor) {
    params.set('cursor', options.cursor);
  }
  params.set('limit', String(options.limit ?? 30));

  return apiRequest<ChatHistoryResponse>(
    `/matches/${encodeURIComponent(matchId)}/chat?${params.toString()}`,
  );
}

export function sendChatMessageApi(
  matchId: string,
  text: string,
  token: string,
): Promise<{ message: ChatMessageView }> {
  return apiRequest<{ message: ChatMessageView }>(
    `/matches/${encodeURIComponent(matchId)}/chat`,
    {
      method: 'POST',
      body: JSON.stringify({ text }),
      token,
    },
  );
}
