export interface ChatMessageView {
  id: string;
  matchId: string;
  userId: string;
  displayName: string;
  text: string;
  createdAt: string;
}

export interface ChatHistoryResponse {
  messages: ChatMessageView[];
  hasMore: boolean;
  nextCursor: string | null;
}
