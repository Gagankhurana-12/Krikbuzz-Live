export type PredictionType = 'match_winner' | 'next_ball' | 'over_runs' | 'custom';

export type PredictionStatus = 'pending' | 'won' | 'lost' | 'void';

export interface Prediction {
  id: string;
  matchId: string;
  userId: string;
  type: PredictionType;
  selection: string;
  pointsWagered?: number;
  pointsAwarded?: number;
  status: PredictionStatus;
  createdAt: string;
  updatedAt: string;
}
