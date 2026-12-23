import type { NextFunction, Request, Response } from 'express';
import { getChatHistory, sendChatMessage } from '../services/chat.service.js';
import { AppError } from '../utils/AppError.js';
import { chatHistoryQuerySchema, sendChatBodySchema } from '../validators/chat.validators.js';
import { matchIdParamSchema } from '../validators/match.validators.js';

export async function sendChatController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }

    const paramResult = matchIdParamSchema.safeParse(req.params);
    if (!paramResult.success) {
      next(
        new AppError(
          'Invalid match ID',
          400,
          'VALIDATION_ERROR',
          paramResult.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const bodyResult = sendChatBodySchema.safeParse(req.body);
    if (!bodyResult.success) {
      next(
        new AppError(
          'Invalid chat message',
          400,
          'VALIDATION_ERROR',
          bodyResult.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const message = await sendChatMessage({
      matchId: paramResult.data.id,
      userId: req.user.id,
      text: bodyResult.data.text,
    });

    res.status(201).json({ message });
  } catch (error) {
    next(error);
  }
}

export async function getChatHistoryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const paramResult = matchIdParamSchema.safeParse(req.params);
    if (!paramResult.success) {
      next(
        new AppError(
          'Invalid match ID',
          400,
          'VALIDATION_ERROR',
          paramResult.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const queryResult = chatHistoryQuerySchema.safeParse(req.query);
    if (!queryResult.success) {
      next(
        new AppError(
          'Invalid query parameters',
          400,
          'VALIDATION_ERROR',
          queryResult.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const result = await getChatHistory({
      matchId: paramResult.data.id,
      cursor: queryResult.data.cursor,
      limit: queryResult.data.limit,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
