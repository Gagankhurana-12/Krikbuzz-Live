import { Router } from 'express';
import {
  getMatchBallsController,
  getMatchController,
  getMatchScorecardController,
  listMatchesController,
  simulateMatchController,
} from '../controllers/match.controller.js';
import {
  askMatchController,
  getCommentaryController,
  getInningsSummariesController,
} from '../controllers/ai.controller.js';
import {
  getChatHistoryController,
  sendChatController,
} from '../controllers/chat.controller.js';
import {
  getLeaderboardController,
  getMyPredictionsController,
  getPredictionSummaryController,
  submitPredictionController,
} from '../controllers/prediction.controller.js';
import { askRateLimiter } from '../middleware/askRateLimit.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { chatRateLimiter } from '../middleware/chatRateLimit.js';

export const matchRouter = Router();

// Read-only match APIs
matchRouter.get('/', listMatchesController);
matchRouter.get('/:id', getMatchController);
matchRouter.get('/:id/scorecard', getMatchScorecardController);
matchRouter.get('/:id/balls', getMatchBallsController);
matchRouter.get('/:id/leaderboard', getLeaderboardController);

// Authenticated prediction APIs
matchRouter.post('/:id/predictions', requireAuth, submitPredictionController);
matchRouter.get('/:id/predictions/me', requireAuth, getMyPredictionsController);
matchRouter.get('/:id/predictions/summary', requireAuth, getPredictionSummaryController);

// Fan chat APIs (history public approved-only; posting requires auth + rate limit + AI moderation)
matchRouter.get('/:id/chat', getChatHistoryController);
matchRouter.post('/:id/chat', requireAuth, chatRateLimiter, sendChatController);

// AI commentary, innings summaries & grounded Q&A APIs
matchRouter.get('/:id/commentary', getCommentaryController);
matchRouter.get('/:id/summaries', getInningsSummariesController);
matchRouter.post('/:id/ask', requireAuth, askRateLimiter, askMatchController);

// Admin-only manual delivery simulation
matchRouter.post('/:id/simulate', requireAuth, requireRole('admin'), simulateMatchController);
