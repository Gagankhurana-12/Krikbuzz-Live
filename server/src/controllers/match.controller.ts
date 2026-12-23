import type { NextFunction, Request, Response } from 'express';
import { simulateDeliveryForAdmin } from '../services/demoSimulator.service.js';
import {
  getMatchBallsSince,
  getMatchById,
  getMatchScorecard,
  listMatches,
} from '../services/matchPersistence.service.js';
import { AppError } from '../utils/AppError.js';
import {
  ballsQuerySchema,
  matchIdParamSchema,
  simulateDeliveryBodySchema,
} from '../validators/match.validators.js';

export async function listMatchesController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matches = await listMatches();
    res.status(200).json({ matches });
  } catch (error) {
    next(error);
  }
}

export async function getMatchController(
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

    const match = await getMatchById(paramResult.data.id);
    res.status(200).json({ match });
  } catch (error) {
    next(error);
  }
}

export async function getMatchScorecardController(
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

    const scorecard = await getMatchScorecard(paramResult.data.id);
    res.status(200).json({ scorecard });
  } catch (error) {
    next(error);
  }
}

export async function getMatchBallsController(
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

    const queryResult = ballsQuerySchema.safeParse(req.query);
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

    const balls = await getMatchBallsSince(
      paramResult.data.id,
      queryResult.data.since,
      queryResult.data.limit,
    );
    res.status(200).json({ balls });
  } catch (error) {
    next(error);
  }
}

export async function simulateMatchController(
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

    const bodyResult = simulateDeliveryBodySchema.safeParse(
      req.body && Object.keys(req.body).length > 0 ? req.body : undefined,
    );
    if (!bodyResult.success) {
      next(
        new AppError(
          'Invalid simulation payload',
          400,
          'VALIDATION_ERROR',
          bodyResult.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const hasManualInput = Boolean(bodyResult.data && Object.keys(bodyResult.data).length > 0);
    const result = await simulateDeliveryForAdmin(
      paramResult.data.id,
      hasManualInput ? bodyResult.data : undefined,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof Error && error.message.includes('cannot be dismissed')) {
      next(new AppError(error.message, 400, 'INVALID_DELIVERY'));
      return;
    }
    if (error instanceof Error && error.message.includes('wicketType is required')) {
      next(new AppError(error.message, 400, 'INVALID_DELIVERY'));
      return;
    }
    next(error);
  }
}
