import type { CommentaryView } from './ai';
import type { ChatMessageView } from './chat';

export type DeliveryExtrasType = 'wide' | 'no_ball' | 'bye' | 'leg_bye';

export type DismissalType =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'hit_wicket';

export interface WsBallPayload {
  matchCycle: number;
  innings: 1 | 2;
  over: number;
  ball: number;
  batsman: string;
  bowler: string;
  runs: number;
  batRuns: number;
  extraRuns: number;
  extrasType: DeliveryExtrasType | null;
  isLegalDelivery: boolean;
  wicket: boolean;
  wicketType: DismissalType | null;
  timestamp: string;
}

export interface WsBallEvent {
  type: 'ball';
  seq: number;
  matchId: string;
  ball: WsBallPayload;
}

export interface WsChatEvent {
  type: 'chat';
  message: ChatMessageView;
}

export interface WsCommentaryEvent {
  type: 'commentary';
  commentary: CommentaryView;
}
