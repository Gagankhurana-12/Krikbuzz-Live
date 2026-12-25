import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';

export interface InningsSummaryView {
  id: string;
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  headline: string;
  highlights: [string, string, string];
  provider: string;
  model: string;
  createdAt: string;
}

export interface IInningsSummary {
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  headline: string;
  highlights: string[];
  provider: string;
  model: string;
  createdAt: Date;
}

export type InningsSummaryDocument = HydratedDocument<IInningsSummary>;

export function toInningsSummaryView(
  doc: InningsSummaryDocument | (IInningsSummary & { _id: Types.ObjectId }),
): InningsSummaryView {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    matchCycle: doc.matchCycle,
    innings: doc.innings,
    battingTeam: doc.battingTeam,
    bowlingTeam: doc.bowlingTeam,
    totalRuns: doc.totalRuns,
    wickets: doc.wickets,
    overs: doc.overs,
    headline: doc.headline,
    highlights: [
      doc.highlights[0] ?? '',
      doc.highlights[1] ?? '',
      doc.highlights[2] ?? '',
    ],
    provider: doc.provider,
    model: doc.model,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
  };
}

const inningsSummarySchema = new Schema<IInningsSummary>(
  {
    matchId: { type: String, required: true, trim: true },
    matchCycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    totalRuns: { type: Number, required: true },
    wickets: { type: Number, required: true },
    overs: { type: String, required: true },
    headline: { type: String, required: true, trim: true, maxlength: 200 },
    highlights: {
      type: [String],
      required: true,
      validate: [(arr: string[]) => arr.length === 3, 'highlights must have exactly 3 items'],
    },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

inningsSummarySchema.index({ matchId: 1, matchCycle: 1, innings: 1 }, { unique: true });

export const InningsSummaryModel: Model<IInningsSummary> = model<IInningsSummary>(
  'InningsSummary',
  inningsSummarySchema,
);
