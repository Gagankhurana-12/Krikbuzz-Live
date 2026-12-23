import { Schema, model, Types, type HydratedDocument, type Model } from 'mongoose';
import type { ChatMessageView, ChatModerationStatus } from '../types/chat.js';

export interface IChatMessage {
  matchId: string;
  userId: Types.ObjectId;
  displayName: string;
  text: string;
  moderationStatus: ChatModerationStatus;
  moderationReason: string | null;
  createdAt: Date;
}

export type ChatMessageDocument = HydratedDocument<IChatMessage>;

export function toChatMessageView(
  doc: ChatMessageDocument | (IChatMessage & { _id: Types.ObjectId }),
): ChatMessageView {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    userId: doc.userId.toString(),
    displayName: doc.displayName,
    text: doc.text,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
  };
}

const chatMessageSchema = new Schema<IChatMessage>(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    moderationStatus: {
      type: String,
      enum: ['approved', 'rejected'],
      required: true,
      default: 'approved',
    },
    moderationReason: {
      type: String,
      default: null,
    },
    createdAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
  },
  {
    versionKey: false,
  },
);

// Supports fast chronological pagination for approved match chat history.
chatMessageSchema.index({ matchId: 1, moderationStatus: 1, createdAt: -1, _id: -1 });

export const ChatMessageModel: Model<IChatMessage> = model<IChatMessage>(
  'ChatMessage',
  chatMessageSchema,
);
