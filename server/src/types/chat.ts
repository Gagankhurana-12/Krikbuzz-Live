export type ChatModerationStatus = 'approved' | 'rejected';

export interface ChatMessageView {
  id: string;
  matchId: string;
  userId: string;
  displayName: string;
  text: string;
  createdAt: string;
}

export interface ModerationResult {
  allowed: boolean;
  reason: string;
  category: string;
}
