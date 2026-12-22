export type MatchFormat = 'T20' | 'ODI' | 'TEST';

export type MatchStatus = 'scheduled' | 'live' | 'innings_break' | 'completed' | 'abandoned';

export interface Team {
  id: string;
  name: string;
  shortName: string;
  logoUrl?: string;
}

export interface InningsSummary {
  inningsNumber: number;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  overs: number;
  balls: number;
  runRate: number;
}

export interface Match {
  id: string;
  title: string;
  series?: string;
  format: MatchFormat;
  status: MatchStatus;
  venue: string;
  startTime: string;
  teams: [Team, Team];
  currentInnings?: number;
  innings: InningsSummary[];
  result?: string;
  createdAt: string;
  updatedAt: string;
}
