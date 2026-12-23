export type MatchLifecycleStatus = 'scheduled' | 'live' | 'completed';

export type DeliveryExtrasApiType = 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';

export type DismissalApiType =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'hit_wicket';

export interface MatchSummary {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  battingTeam: string;
  bowlingTeam: string;
  innings: 1 | 2;
  status: MatchLifecycleStatus;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  currentOver: number;
  currentBall: number;
  overs: string;
  currentRunRate: number;
  target: number | null;
  winner: string | null;
  resultText: string | null;
  maxOversPerInnings: number;
  matchCycle: number;
  lastSeq: number;
  currentBatters: [string, string];
  currentBowler: string;
  updatedAt: string;
}

export interface BatterScorecardRow {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  wicketType: DismissalApiType | null;
  dismissalText: string | null;
  dismissedBy: string | null;
}

export interface BowlerScorecardRow {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  maidens: number;
  economyRate: number;
  wides: number;
  noBalls: number;
}

export interface ExtrasScorecardBreakdown {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  total: number;
}

export interface FallOfWicketEntry {
  wicketNumber: number;
  runs: number;
  legalBalls: number;
  overs: string;
  batter: string;
  wicketType: DismissalApiType;
  seq: number;
}

export interface InningsScorecard {
  inningsNumber: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  isCompleted: boolean;
  extras: ExtrasScorecardBreakdown;
  batting: BatterScorecardRow[];
  bowling: BowlerScorecardRow[];
  fallOfWickets: FallOfWicketEntry[];
}

export interface MatchScorecard {
  matchId: string;
  matchCycle: number;
  status: MatchLifecycleStatus;
  homeTeam: string;
  awayTeam: string;
  currentInnings: 1 | 2;
  target: number | null;
  winner: string | null;
  resultText: string | null;
  lastSeq: number;
  innings: InningsScorecard[];
}

export interface PersistedBallRecord {
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  seq: number;
  over: number;
  ball: number;
  batsman: string;
  nonStriker?: string;
  bowler: string;
  runs: number;
  batRuns: number;
  extraRuns: number;
  extrasType: DeliveryExtrasApiType | null;
  isLegalDelivery: boolean;
  wicket: boolean;
  wicketType: DismissalApiType | null;
  dismissedBatter?: string | null;
  commentary?: string;
  timestamp: string;
}

export interface NormalizedBallItem {
  seq: number;
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  over: number;
  ball: number;
  batsman: string;
  bowler: string;
  runs: number;
  batRuns: number;
  extraRuns: number;
  extrasType: Exclude<DeliveryExtrasApiType, 'none'> | null;
  isLegalDelivery: boolean;
  wicket: boolean;
  wicketType: DismissalApiType | null;
  commentary?: string;
  timestamp: string;
}
