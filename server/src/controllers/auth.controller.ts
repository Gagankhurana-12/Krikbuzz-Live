import type { NextFunction, Request, Response } from 'express';
import { getUserProfile, loginUser, signupUser } from '../services/auth.service.js';
import { AppError } from '../utils/AppError.js';
import { loginSchema, signupSchema } from '../validators/auth.validators.js';

export async function signupController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new AppError(
          'Validation failed',
          400,
          'VALIDATION_ERROR',
          parsed.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const result = await signupUser(parsed.data);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new AppError(
          'Validation failed',
          400,
          'VALIDATION_ERROR',
          parsed.error.flatten().fieldErrors,
        ),
      );
      return;
    }

    const result = await loginUser(parsed.data);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function meController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }

    const profile = await getUserProfile(req.user.id);
    res.status(200).json(profile);
  } catch (error) {
    next(error);
  }
}
