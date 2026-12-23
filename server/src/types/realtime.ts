import type { DeliveryExtrasType, DismissalType } from './cricket.js';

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
  extrasType: Exclude<DeliveryExtrasType, 'none'> | null;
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

export interface WsErrorEvent {
  type: 'error';
  code: string;
  message: string;
}

export type WsServerEvent = WsBallEvent | WsErrorEvent;
