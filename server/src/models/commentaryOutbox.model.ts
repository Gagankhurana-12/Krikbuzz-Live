import { Schema, model, type HydratedDocument, type Model } from 'mongoose';

export type CommentaryOutboxStatus = 'pending' | 'enqueued' | 'completed' | 'failed';

export interface ICommentaryOutbox {
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  seq: number;
  status: CommentaryOutboxStatus;
  attempts: number;
  lastError: string | null;
  nextRetryAt: Date;
  enqueuedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CommentaryOutboxDocument = HydratedDocument<ICommentaryOutbox>;

const commentaryOutboxSchema = new Schema<ICommentaryOutbox>(
  {
    matchId: { type: String, required: true, trim: true },
    matchCycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    seq: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['pending', 'enqueued', 'completed', 'failed'],
      required: true,
      default: 'pending',
    },
    attempts: { type: Number, required: true, default: 0 },
    lastError: { type: String, default: null },
    nextRetryAt: { type: Date, required: true, default: () => new Date() },
    enqueuedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Guarantees at most one outbox entry per persisted delivery.
commentaryOutboxSchema.index({ matchId: 1, seq: 1 }, { unique: true });

// Supports fast relay polling of due pending jobs.
commentaryOutboxSchema.index({ status: 1, nextRetryAt: 1, createdAt: 1 });

export const CommentaryOutboxModel: Model<ICommentaryOutbox> = model<ICommentaryOutbox>(
  'CommentaryOutbox',
  commentaryOutboxSchema,
);
