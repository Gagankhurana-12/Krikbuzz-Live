import { z } from 'zod';
import { env } from '../config/env.js';
import {
  InningsSummaryModel,
  toInningsSummaryView,
  type InningsSummaryView,
} from '../models/inningsSummary.model.js';
import { MatchModel } from '../models/match.model.js';
import type { InningsState } from '../types/cricket.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import {
  resolveConfiguredCommentaryAiProvider,
  runWithTimeout,
} from './aiProvider.service.js';
import { formatOvers } from './cricketEngine.js';

const inningsSummaryOutputSchema = z.object({
  headline: z.string().trim().min(1).max(180),
  highlights: z.tuple([
    z.string().trim().min(1).max(220),
    z.string().trim().min(1).max(220),
    z.string().trim().min(1).max(220),
  ]),
});

const INNINGS_SUMMARY_SYSTEM_PROMPT = `You are a concise cricket analyst summarizing a completed innings.
Using ONLY the persisted innings statistics provided below, write:
- headline: one punchy sentence summarizing the innings (max 180 chars)
- highlights: an array of EXACTLY 3 grounded bullet highlights referencing actual players, runs, wickets, extras, or overs from the data

Never invent statistics, players, or events not present in the input.
Respond ONLY with valid JSON:
{"headline": "...", "highlights": ["...", "...", "..."]}`;

export async function generateInningsSummary(params: {
  matchId: string;
  matchCycle: number;
  innings: InningsState;
  target?: number | null;
}): Promise<InningsSummaryView | null> {
  const provider = resolveConfiguredCommentaryAiProvider();
  if (!provider) {
    return null;
  }

  const existing = await InningsSummaryModel.findOne({
    matchId: params.matchId,
    matchCycle: params.matchCycle,
    innings: params.innings.inningsNumber,
  }).lean();
  if (existing) {
    return null;
  }

  const facts = {
    matchId: params.matchId,
    matchCycle: params.matchCycle,
    innings: params.innings.inningsNumber,
    battingTeam: params.innings.battingTeam,
    bowlingTeam: params.innings.bowlingTeam,
    totalRuns: params.innings.totalRuns,
    wickets: params.innings.wickets,
    overs: formatOvers(params.innings.legalBalls),
    runRate: params.innings.currentRunRate,
    target: params.target ?? null,
    extras: params.innings.extras,
    batters: params.innings.batters.map((b) => ({
      name: b.name,
      runs: b.runs,
      ballsFaced: b.ballsFaced,
      fours: b.fours,
      sixes: b.sixes,
      isOut: b.isOut,
      dismissalText: b.dismissalText,
    })),
    bowlers: params.innings.bowlers.map((b) => ({
      name: b.name,
      overs: formatOvers(b.legalBalls),
      maidens: b.maidens,
      runsConceded: b.runsConceded,
      wickets: b.wickets,
      economyRate: b.economyRate,
    })),
    fallOfWickets: params.innings.fallOfWickets,
  };

  const raw = await runWithTimeout(env.MODERATION_TIMEOUT_MS, (signal) =>
    provider.generateJson({
      systemPrompt: INNINGS_SUMMARY_SYSTEM_PROMPT,
      userPrompt: `Summarize this completed innings strictly from the facts:\n${JSON.stringify(facts)}`,
      temperature: 0.2,
      signal,
    }),
  );

  const parsed = inningsSummaryOutputSchema.safeParse(raw);
  if (!parsed.success) {
    logger.warn('Malformed AI innings summary response', {
      matchId: params.matchId,
      innings: params.innings.inningsNumber,
      issues: parsed.error.issues,
    });
    return null;
  }

  try {
    const created = await InningsSummaryModel.create({
      matchId: params.matchId,
      matchCycle: params.matchCycle,
      innings: params.innings.inningsNumber,
      battingTeam: params.innings.battingTeam,
      bowlingTeam: params.innings.bowlingTeam,
      totalRuns: params.innings.totalRuns,
      wickets: params.innings.wickets,
      overs: formatOvers(params.innings.legalBalls),
      headline: parsed.data.headline,
      highlights: [...parsed.data.highlights],
      provider: provider.name,
      model: provider.model,
      createdAt: new Date(),
    });
    return toInningsSummaryView(created);
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
    ) {
      return null;
    }
    throw error;
  }
}

export function triggerInningsSummaryAsync(params: {
  matchId: string;
  matchCycle: number;
  innings: InningsState;
  target?: number | null;
}): void {
  if (!resolveConfiguredCommentaryAiProvider()) {
    return;
  }
  void generateInningsSummary(params).catch((error: unknown) => {
    logger.warn('Failed to generate AI innings summary', {
      matchId: params.matchId,
      matchCycle: params.matchCycle,
      innings: params.innings.inningsNumber,
      error: error instanceof Error ? error.message : String(error),
    });
  });
}

export async function getInningsSummaries(matchId: string): Promise<InningsSummaryView[]> {
  const exists = await MatchModel.exists({ matchId });
  if (!exists) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  const docs = await InningsSummaryModel.find({ matchId })
    .sort({ matchCycle: -1, innings: -1 })
    .limit(10)
    .lean();

  return docs.map((doc) => toInningsSummaryView(doc));
}
