import { Router } from 'express';
import {
  getMatchBallsController,
  getMatchController,
  getMatchScorecardController,
  listMatchesController,
  simulateMatchController,
} from '../controllers/match.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const matchRouter = Router();

// Read-only match APIs
matchRouter.get('/', listMatchesController);
matchRouter.get('/:id', getMatchController);
matchRouter.get('/:id/scorecard', getMatchScorecardController);
matchRouter.get('/:id/balls', getMatchBallsController);

// Admin-only manual delivery simulation
matchRouter.post('/:id/simulate', requireAuth, requireRole('admin'), simulateMatchController);
