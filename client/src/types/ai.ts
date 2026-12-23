export interface CommentaryView {
  id: string;
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  seq: number;
  over: number;
  ball: number;
  text: string;
  provider: string;
  model: string;
  createdAt: string;
}

export interface AskMatchResponse {
  answer: string;
  citedSeqs: number[];
  insufficientEvidence: boolean;
  provider: string;
  model: string;
}
