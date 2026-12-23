import { Schema, model, Types, type HydratedDocument, type Model } from 'mongoose';
import type {
  OverPredictionBucket,
  OverPredictionStatus,
  OverPredictionView,
} from '../types/prediction.js';

export interface IPrediction {
  userId: Types.ObjectId;
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  over: number;
  bucket: OverPredictionBucket;
  status: OverPredictionStatus;
  actualRuns: number | null;
  pointsAwarded: number | null;
  lockedAt: Date | null;
  scoredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PredictionDocument = HydratedDocument<IPrediction>;

export function toPredictionView(doc: PredictionDocument | (IPrediction & { _id: Types.ObjectId })): OverPredictionView {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    matchCycle: doc.matchCycle,
    innings: doc.innings,
    over: doc.over,
    bucket: doc.bucket,
    status: doc.status,
    actualRuns: doc.actualRuns,
    pointsAwarded: doc.pointsAwarded,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
    lockedAt: doc.lockedAt instanceof Date ? doc.lockedAt.toISOString() : null,
    scoredAt: doc.scoredAt instanceof Date ? doc.scoredAt.toISOString() : null,
  };
}

const predictionSchema = new Schema<IPrediction>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    matchCycle: {
      type: Number,
      required: true,
      min: 1,
    },
    innings: {
      type: Number,
      enum: [1, 2],
      required: true,
    },
    over: {
      type: Number,
      required: true,
      min: 1,
    },
    bucket: {
      type: String,
      enum: ['0-5', '6-10', '11+'],
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'locked', 'scored'],
      required: true,
      default: 'pending',
    },
    actualRuns: {
      type: Number,
      default: null,
    },
    pointsAwarded: {
      type: Number,
      default: null,
    },
    lockedAt: {
      type: Date,
      default: null,
    },
    scoredAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Strictly prevents duplicate predictions per user, match, cycle, innings, and over.
predictionSchema.index(
  { userId: 1, matchId: 1, matchCycle: 1, innings: 1, over: 1 },
  { unique: true },
);

// Supports fast locking and scoring queries for an exact over scope.
predictionSchema.index({ matchId: 1, matchCycle: 1, innings: 1, over: 1, status: 1 });

// Supports fast leaderboard aggregation per match.
predictionSchema.index({ matchId: 1, status: 1, userId: 1 });

export const PredictionModel: Model<IPrediction> = model<IPrediction>(
  'Prediction',
  predictionSchema,
);
