import type { NextFunction, Request, Response } from 'express';
import {
  getMatchLeaderboard,
  getPredictionSummaryForMatch,
  getUserPredictionsForMatch,
  submitPrediction,
} from '../services/prediction.service.js';
import { AppError } from '../utils/AppError.js';
import { matchIdParamSchema } from '../validators/match.validators.js';
import { createPredictionBodySchema } from '../validators/prediction.validators.js';

export async function submitPredictionController(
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

    const bodyResult = createPredictionBodySchema.safeParse(req.body);
    if (!bodyResult.success) {
      next(
        new AppError(
          'Invalid prediction payload',
          400,
          'VALIDATION_ERROR',
          bodyResult.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const prediction = await submitPrediction({
      userId: req.user.id,
      matchId: paramResult.data.id,
      innings: bodyResult.data.innings,
      over: bodyResult.data.over,
      bucket: bodyResult.data.bucket,
    });

    res.status(201).json({ prediction });
  } catch (error) {
    next(error);
  }
}

export async function getMyPredictionsController(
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

    const predictions = await getUserPredictionsForMatch(req.user.id, paramResult.data.id);
    res.status(200).json({ predictions });
  } catch (error) {
    next(error);
  }
}

export async function getPredictionSummaryController(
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

    const summary = await getPredictionSummaryForMatch(paramResult.data.id);
    res.status(200).json({ summary });
  } catch (error) {
    next(error);
  }
}

export async function getLeaderboardController(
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

    const leaderboard = await getMatchLeaderboard(paramResult.data.id);
    res.status(200).json({ leaderboard });
  } catch (error) {
    next(error);
  }
}
