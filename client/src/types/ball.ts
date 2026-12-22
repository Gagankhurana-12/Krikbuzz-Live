export type ExtraType = 'wide' | 'no_ball' | 'bye' | 'leg_bye' | 'penalty';

export type WicketType =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'hit_wicket'
  | 'retired_out';

export interface Ball {
  id: string;
  matchId: string;
  inningsNumber: number;
  overNumber: number;
  ballNumber: number;
  batterName: string;
  bowlerName: string;
  runs: number;
  extras: number;
  extraType?: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  wicketType?: WicketType;
  commentary?: string;
  timestamp: string;
}
