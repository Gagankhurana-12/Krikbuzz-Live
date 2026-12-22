import { Schema, model, type HydratedDocument, type Model } from 'mongoose';
import type { BallRecordData } from '../types/cricket.js';

export type IBall = BallRecordData;
export type BallDocument = HydratedDocument<IBall>;

const ballSchema = new Schema<IBall>(
  {
    matchId: { type: String, required: true, trim: true },
    matchCycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    seq: { type: Number, required: true, min: 1 },
    over: { type: Number, required: true, min: 0 },
    ball: { type: Number, required: true, min: 0, max: 6 },
    batsman: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    runs: { type: Number, required: true, min: 0 },
    batRuns: { type: Number, required: true, min: 0 },
    extraRuns: { type: Number, required: true, min: 0 },
    extrasType: {
      type: String,
      enum: ['none', 'wide', 'no_ball', 'bye', 'leg_bye'],
      required: true,
      default: 'none',
    },
    isLegalDelivery: { type: Boolean, required: true },
    wicket: { type: Boolean, required: true, default: false },
    wicketType: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket', null],
      default: null,
    },
    dismissedBatter: { type: String, default: null },
    commentary: { type: String, required: true, default: '' },
    timestamp: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
  },
);

// Guarantees global monotonic uniqueness per match across all innings and cycles.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

// Supports efficient replay queries by innings and match cycle.
ballSchema.index({ matchId: 1, innings: 1, seq: 1 });
ballSchema.index({ matchId: 1, matchCycle: 1, innings: 1, seq: 1 });

export const BallModel: Model<IBall> = model<IBall>('Ball', ballSchema);
