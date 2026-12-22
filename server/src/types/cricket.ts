export type DeliveryExtrasType = 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';

export type DismissalType =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'hit_wicket';

export type MatchLifecycleStatus = 'scheduled' | 'live' | 'completed';

export interface BatterStats {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  wicketType: DismissalType | null;
  dismissalText: string | null;
  dismissedBy: string | null;
}

export interface BowlerStats {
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

export interface ExtrasBreakdown {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  total: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  runs: number;
  legalBalls: number;
  overs: string;
  batter: string;
  wicketType: DismissalType;
  seq: number;
}

export interface InningsState {
  inningsNumber: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  currentOver: number;
  currentBall: number;
  overs: string;
  currentRunRate: number;
  extras: ExtrasBreakdown;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  striker: string;
  nonStriker: string;
  currentBowler: string;
  nextBatterIndex: number;
  currentBowlerIndex: number;
  currentOverBowlerRuns: number;
  currentOverLegalBalls: number;
  isCompleted: boolean;
}

export interface DeliveryInput {
  batRuns?: number;
  extraRuns?: number;
  extrasType?: DeliveryExtrasType;
  wicket?: boolean;
  wicketType?: DismissalType | null;
  dismissedBatter?: 'striker' | 'non_striker';
  commentary?: string;
}

export interface BallRecordData {
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  seq: number;
  over: number;
  ball: number;
  batsman: string;
  nonStriker: string;
  bowler: string;
  runs: number;
  batRuns: number;
  extraRuns: number;
  extrasType: DeliveryExtrasType;
  isLegalDelivery: boolean;
  wicket: boolean;
  wicketType: DismissalType | null;
  dismissedBatter: string | null;
  commentary: string;
  timestamp: Date;
}

export interface TeamSquad {
  name: string;
  shortName: string;
  batters: string[];
  bowlers: string[];
}
