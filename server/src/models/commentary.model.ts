import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import type { CommentaryView } from '../types/ai.js';

export interface ICommentary {
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  seq: number;
  over: number;
  ball: number;
  text: string;
  provider: string;
  model: string;
  createdAt: Date;
}

export type CommentaryDocument = HydratedDocument<ICommentary>;

export function toCommentaryView(
  doc: CommentaryDocument | (ICommentary & { _id: Types.ObjectId }),
): CommentaryView {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    matchCycle: doc.matchCycle,
    innings: doc.innings,
    seq: doc.seq,
    over: doc.over,
    ball: doc.ball,
    text: doc.text,
    provider: doc.provider,
    model: doc.model,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
  };
}

const commentarySchema = new Schema<ICommentary>(
  {
    matchId: { type: String, required: true, trim: true },
    matchCycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    seq: { type: Number, required: true, min: 1 },
    over: { type: Number, required: true, min: 0 },
    ball: { type: Number, required: true, min: 0, max: 6 },
    text: { type: String, required: true, trim: true, minlength: 1, maxlength: 500 },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

// Guarantees at most one persisted commentary entry per delivery sequence.
commentarySchema.index({ matchId: 1, seq: 1 }, { unique: true });

// Supports efficient replay queries by match cycle / innings / sequence.
commentarySchema.index({ matchId: 1, matchCycle: 1, innings: 1, seq: 1 });

export const CommentaryModel: Model<ICommentary> = model<ICommentary>(
  'Commentary',
  commentarySchema,
);
