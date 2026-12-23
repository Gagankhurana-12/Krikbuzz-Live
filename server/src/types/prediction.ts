export type OverPredictionBucket = '0-5' | '6-10' | '11+';

export type OverPredictionStatus = 'pending' | 'locked' | 'scored';

export interface OverPredictionView {
  id: string;
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  over: number;
  bucket: OverPredictionBucket;
  status: OverPredictionStatus;
  actualRuns: number | null;
  pointsAwarded: number | null;
  createdAt: string;
  lockedAt: string | null;
  scoredAt: string | null;
}

export interface PredictionOverSummary {
  matchCycle: number;
  innings: 1 | 2;
  over: number;
  totalPredictions: number;
  buckets: {
    '0-5': number;
    '6-10': number;
    '11+': number;
  };
  actualRuns: number | null;
  status: OverPredictionStatus | 'mixed';
}

export interface LeaderboardEntry {
  rank: number;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  totalScoredPredictions: number;
}
