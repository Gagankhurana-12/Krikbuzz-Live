import { Schema, model, type HydratedDocument, type Model } from 'mongoose';
import type {
  BatterStats,
  BowlerStats,
  ExtrasBreakdown,
  FallOfWicket,
  InningsState,
  MatchLifecycleStatus,
} from '../types/cricket.js';

export interface IMatch {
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
  currentRunRate: number;
  target: number | null;
  winner: string | null;
  resultText: string | null;
  maxOversPerInnings: number;
  matchCycle: number;
  lastSeq: number;
  lastCommittedSeq: number;
  currentBatters: [string, string];
  currentBowler: string;
  inningsState: InningsState[];
  createdAt: Date;
  updatedAt: Date;
}

export type MatchDocument = HydratedDocument<IMatch>;

const batterStatsSchema = new Schema<BatterStats>(
  {
    name: { type: String, required: true },
    runs: { type: Number, required: true, default: 0 },
    ballsFaced: { type: Number, required: true, default: 0 },
    fours: { type: Number, required: true, default: 0 },
    sixes: { type: Number, required: true, default: 0 },
    strikeRate: { type: Number, required: true, default: 0 },
    isOut: { type: Boolean, required: true, default: false },
    wicketType: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket', null],
      default: null,
    },
    dismissalText: { type: String, default: null },
    dismissedBy: { type: String, default: null },
  },
  { _id: false },
);

const bowlerStatsSchema = new Schema<BowlerStats>(
  {
    name: { type: String, required: true },
    legalBalls: { type: Number, required: true, default: 0 },
    overs: { type: String, required: true, default: '0.0' },
    runsConceded: { type: Number, required: true, default: 0 },
    wickets: { type: Number, required: true, default: 0 },
    maidens: { type: Number, required: true, default: 0 },
    economyRate: { type: Number, required: true, default: 0 },
    wides: { type: Number, required: true, default: 0 },
    noBalls: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const extrasBreakdownSchema = new Schema<ExtrasBreakdown>(
  {
    wides: { type: Number, required: true, default: 0 },
    noBalls: { type: Number, required: true, default: 0 },
    byes: { type: Number, required: true, default: 0 },
    legByes: { type: Number, required: true, default: 0 },
    total: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const fallOfWicketSchema = new Schema<FallOfWicket>(
  {
    wicketNumber: { type: Number, required: true },
    runs: { type: Number, required: true },
    legalBalls: { type: Number, required: true },
    overs: { type: String, required: true },
    batter: { type: String, required: true },
    wicketType: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket'],
      required: true,
    },
    seq: { type: Number, required: true },
  },
  { _id: false },
);

const inningsStateSchema = new Schema<InningsState>(
  {
    inningsNumber: { type: Number, enum: [1, 2], required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    totalRuns: { type: Number, required: true, default: 0 },
    wickets: { type: Number, required: true, default: 0 },
    legalBalls: { type: Number, required: true, default: 0 },
    currentOver: { type: Number, required: true, default: 0 },
    currentBall: { type: Number, required: true, default: 0 },
    overs: { type: String, required: true, default: '0.0' },
    currentRunRate: { type: Number, required: true, default: 0 },
    extras: { type: extrasBreakdownSchema, required: true },
    batters: { type: [batterStatsSchema], required: true, default: [] },
    bowlers: { type: [bowlerStatsSchema], required: true, default: [] },
    fallOfWickets: { type: [fallOfWicketSchema], required: true, default: [] },
    striker: { type: String, required: true },
    nonStriker: { type: String, required: true },
    currentBowler: { type: String, required: true },
    nextBatterIndex: { type: Number, required: true, default: 2 },
    currentBowlerIndex: { type: Number, required: true, default: 0 },
    currentOverBowlerRuns: { type: Number, required: true, default: 0 },
    currentOverLegalBalls: { type: Number, required: true, default: 0 },
    isCompleted: { type: Boolean, required: true, default: false },
  },
  { _id: false },
);

const matchSchema = new Schema<IMatch>(
  {
    matchId: { type: String, required: true, unique: true, trim: true },
    homeTeam: { type: String, required: true },
    awayTeam: { type: String, required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    innings: { type: Number, enum: [1, 2], required: true, default: 1 },
    status: {
      type: String,
      enum: ['scheduled', 'live', 'completed'],
      required: true,
      default: 'live',
    },
    totalRuns: { type: Number, required: true, default: 0 },
    wickets: { type: Number, required: true, default: 0 },
    legalBalls: { type: Number, required: true, default: 0 },
    currentOver: { type: Number, required: true, default: 0 },
    currentBall: { type: Number, required: true, default: 0 },
    currentRunRate: { type: Number, required: true, default: 0 },
    target: { type: Number, default: null },
    winner: { type: String, default: null },
    resultText: { type: String, default: null },
    maxOversPerInnings: { type: Number, required: true, default: 5 },
    matchCycle: { type: Number, required: true, default: 1 },
    lastSeq: { type: Number, required: true, default: 0 },
    lastCommittedSeq: { type: Number, required: true, default: 0 },
    currentBatters: {
      type: [String],
      required: true,
      validate: [(arr: string[]) => arr.length === 2, 'currentBatters must have exactly 2 names'],
    },
    currentBowler: { type: String, required: true },
    inningsState: { type: [inningsStateSchema], required: true, default: [] },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        delete ret.__v;
        return ret;
      },
    },
  },
);

export const MatchModel: Model<IMatch> = model<IMatch>('Match', matchSchema);
