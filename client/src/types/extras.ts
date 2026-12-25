export interface LeaderboardEntry {
  rank: number;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  totalScoredPredictions: number;
}

export interface InningsSummaryView {
  id: string;
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  headline: string;
  highlights: [string, string, string];
  provider: string;
  model: string;
  createdAt: string;
}
