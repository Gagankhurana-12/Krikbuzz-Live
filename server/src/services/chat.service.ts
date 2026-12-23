import { Types } from 'mongoose';
import { ChatMessageModel, toChatMessageView } from '../models/chatMessage.model.js';
import { MatchModel } from '../models/match.model.js';
import { UserModel } from '../models/user.model.js';
import { ballBroadcaster } from '../sockets/ballBroadcaster.js';
import type { ChatMessageView } from '../types/chat.js';
import { AppError } from '../utils/AppError.js';
import { decodeChatCursor, encodeChatCursor } from '../validators/chat.validators.js';
import { moderateChatMessage } from './moderation.service.js';

export async function sendChatMessage(params: {
  matchId: string;
  userId: string;
  text: string;
}): Promise<ChatMessageView> {
  const { matchId, userId, text } = params;

  const matchExists = await MatchModel.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const user = await UserModel.findById(userId).select({ name: 1 }).lean();
  if (!user) {
    throw new AppError('Authenticated user no longer exists', 401, 'UNAUTHORIZED');
  }

  // Run real AI moderation (strict fail-closed: throws 503 if unavailable/invalid).
  const moderation = await moderateChatMessage(text);

  if (!moderation.allowed) {
    throw new AppError(moderation.reason, 422, 'MESSAGE_REJECTED', {
      category: moderation.category,
    });
  }

  // Persist ONLY approved messages.
  const created = await ChatMessageModel.create({
    matchId,
    userId: new Types.ObjectId(userId),
    displayName: user.name,
    text,
    moderationStatus: 'approved',
    moderationReason: null,
    createdAt: new Date(),
  });

  const view = toChatMessageView(created);

  // Broadcast ONLY after persistence succeeds.
  ballBroadcaster.broadcastChatMessage(view);

  return view;
}

/**
 * Returns approved chat messages for a match sorted deterministically newest-first
 * (`createdAt: -1, _id: -1`).
 * Pagination uses an opaque compound cursor encoding `{ createdAt, id }` so messages
 * sharing the exact same timestamp are neither skipped nor duplicated across pages.
 */
export async function getChatHistory(params: {
  matchId: string;
  cursor?: string;
  limit: number;
}): Promise<{ messages: ChatMessageView[]; hasMore: boolean; nextCursor: string | null }> {
  const { matchId, cursor, limit } = params;

  const matchExists = await MatchModel.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const filter: Record<string, unknown> = {
    matchId,
    moderationStatus: 'approved',
  };

  if (cursor) {
    const decoded = decodeChatCursor(cursor);
    if (!decoded) {
      throw new AppError('Invalid chat pagination cursor', 400, 'VALIDATION_ERROR');
    }
    filter.$or = [
      { createdAt: { $lt: decoded.createdAt } },
      { createdAt: decoded.createdAt, _id: { $lt: decoded.id } },
    ];
  }

  const docs = await ChatMessageModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = docs.length > limit;
  const page = hasMore ? docs.slice(0, limit) : docs;
  const lastDoc = page[page.length - 1];
  const nextCursor =
    hasMore && lastDoc ? encodeChatCursor(lastDoc.createdAt, lastDoc._id) : null;

  return {
    messages: page.map((doc) => toChatMessageView(doc)),
    hasMore,
    nextCursor,
  };
}
