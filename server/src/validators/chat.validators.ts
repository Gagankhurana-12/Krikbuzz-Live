import { Types } from 'mongoose';
import { z } from 'zod';

export interface DecodedChatCursor {
  createdAt: Date;
  id: Types.ObjectId;
}

const cursorPayloadSchema = z.object({
  createdAt: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
  id: z.string().refine((value) => Types.ObjectId.isValid(value)),
});

export function encodeChatCursor(createdAt: Date, id: Types.ObjectId): string {
  const payload = JSON.stringify({
    createdAt: createdAt.toISOString(),
    id: id.toString(),
  });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeChatCursor(cursor: string): DecodedChatCursor | null {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const json = JSON.parse(raw) as unknown;
    const parsed = cursorPayloadSchema.safeParse(json);
    if (!parsed.success) {
      return null;
    }
    return {
      createdAt: new Date(parsed.data.createdAt),
      id: new Types.ObjectId(parsed.data.id),
    };
  } catch {
    return null;
  }
}

export const sendChatBodySchema = z.object({
  text: z
    .string({ required_error: 'Message text is required' })
    .trim()
    .min(1, 'Message cannot be empty')
    .max(500, 'Message cannot exceed 500 characters'),
});

export const chatHistoryQuerySchema = z.object({
  cursor: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value.trim() === '' ? undefined : value.trim()))
    .refine(
      (value) => value === undefined || decodeChatCursor(value) !== null,
      'cursor must be a valid chat pagination cursor',
    ),
  limit: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value.trim() === '' ? '30' : value.trim()))
    .refine((value) => /^\d+$/.test(value), 'limit must be a positive integer')
    .transform((value) => Number(value))
    .refine(
      (value) => Number.isSafeInteger(value) && value >= 1 && value <= 100,
      'limit must be between 1 and 100',
    ),
});

export type SendChatBody = z.infer<typeof sendChatBodySchema>;
export type ChatHistoryQuery = z.infer<typeof chatHistoryQuerySchema>;
