import type { NextFunction, Request, Response } from 'express';
import { askMatch } from '../services/askMatch.service.js';
import { getCommentarySince } from '../services/commentary.service.js';
import { getInningsSummaries } from '../services/inningsSummary.service.js';
import { AppError } from '../utils/AppError.js';
import { askMatchBodySchema, commentaryQuerySchema } from '../validators/ai.validators.js';
import { matchIdParamSchema } from '../validators/match.validators.js';

export async function getCommentaryController(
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

    const queryResult = commentaryQuerySchema.safeParse(req.query);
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

    const commentary = await getCommentarySince(
      paramResult.data.id,
      queryResult.data.since,
      queryResult.data.limit,
    );
    res.status(200).json({ commentary });
  } catch (error) {
    next(error);
  }
}

export async function getInningsSummariesController(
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

    const summaries = await getInningsSummaries(paramResult.data.id);
    res.status(200).json({ summaries });
  } catch (error) {
    next(error);
  }
}

export async function askMatchController(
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

    const bodyResult = askMatchBodySchema.safeParse(req.body);
    if (!bodyResult.success) {
      next(
        new AppError(
          'Invalid question',
          400,
          'VALIDATION_ERROR',
          bodyResult.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const result = await askMatch({
      matchId: paramResult.data.id,
      question: bodyResult.data.question,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
