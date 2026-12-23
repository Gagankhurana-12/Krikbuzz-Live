import { z } from 'zod';
import { env } from '../config/env.js';
import { BallModel } from '../models/ball.model.js';
import { MatchModel } from '../models/match.model.js';
import type { AskMatchResponse } from '../types/ai.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { formatOvers } from './cricketEngine.js';
import { resolveConfiguredAiProvider, runWithTimeout } from './aiProvider.service.js';

const MAX_CONTEXT_BALLS = 30;

const askResponseSchema = z.object({
  answer: z.string().trim().min(1).max(1200),
  citedSeqs: z.array(z.number().int().positive()).max(30),
  insufficientEvidence: z.boolean(),
});

const ASK_SYSTEM_PROMPT = `You are a strictly grounded cricket match analyst answering a fan's question using ONLY the persisted match data provided below.

Rules:
- Answer ONLY using facts explicitly present in the provided match context (scorecard, innings summary, and recent deliveries).
- Never invent player names, statistics, events, wickets, reasons, or outcomes not supported by the data.
- Whenever you cite specific deliveries, include their integer \`seq\` numbers in \`citedSeqs\`.
- Only include \`seq\` numbers that appear in the provided recentBalls array.
- If the provided match data does NOT contain enough evidence to answer the question reliably, set \`insufficientEvidence: true\` and clearly state that the available match data is insufficient rather than guessing.

Respond ONLY with a valid JSON object matching this exact schema:
{"answer": "clear concise answer", "citedSeqs": [1, 2], "insufficientEvidence": false}`;

export async function buildGroundedMatchContext(matchId: string) {
  const match = await MatchModel.findOne({ matchId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404, 'MATCH_NOT_FOUND');
  }

  // Strictly bounded window of the most recent persisted deliveries.
  const recentBallsDesc = await BallModel.find({
    matchId,
    matchCycle: match.matchCycle,
  })
    .sort({ seq: -1 })
    .limit(MAX_CONTEXT_BALLS)
    .lean();

  const recentBalls = [...recentBallsDesc].reverse();
  const availableSeqs = new Set(recentBalls.map((b) => b.seq));

  const context = {
    match: {
      matchId: match.matchId,
      matchCycle: match.matchCycle,
      status: match.status,
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      currentInnings: match.innings,
      battingTeam: match.battingTeam,
      bowlingTeam: match.bowlingTeam,
      totalRuns: match.totalRuns,
      wickets: match.wickets,
      overs: formatOvers(match.legalBalls),
      currentRunRate: match.currentRunRate,
      maxOversPerInnings: match.maxOversPerInnings,
      target: match.target,
      winner: match.winner,
      resultText: match.resultText,
      currentBatters: match.currentBatters,
      currentBowler: match.currentBowler,
    },
    inningsSummary: match.inningsState.map((inn) => ({
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      totalRuns: inn.totalRuns,
      wickets: inn.wickets,
      overs: formatOvers(inn.legalBalls),
      runRate: inn.currentRunRate,
      extras: inn.extras,
      topBatters: inn.batters.map((b) => ({
        name: b.name,
        runs: b.runs,
        ballsFaced: b.ballsFaced,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        isOut: b.isOut,
        dismissalText: b.dismissalText,
      })),
      bowlers: inn.bowlers.map((b) => ({
        name: b.name,
        overs: formatOvers(b.legalBalls),
        maidens: b.maidens,
        runsConceded: b.runsConceded,
        wickets: b.wickets,
        economyRate: b.economyRate,
      })),
      fallOfWickets: inn.fallOfWickets,
    })),
    recentBallsWindowSize: MAX_CONTEXT_BALLS,
    recentBalls: recentBalls.map((b) => ({
      seq: b.seq,
      innings: b.innings,
      over: `${b.over}.${b.ball}`,
      batsman: b.batsman,
      bowler: b.bowler,
      runs: b.runs,
      batRuns: b.batRuns,
      extraRuns: b.extraRuns,
      extrasType: b.extrasType === 'none' ? null : b.extrasType,
      isLegalDelivery: b.isLegalDelivery,
      wicket: b.wicket,
      wicketType: b.wicketType,
    })),
  };

  return { context, availableSeqs };
}

export async function askMatch(params: {
  matchId: string;
  question: string;
}): Promise<AskMatchResponse> {
  const { matchId, question } = params;

  // Validate match exists and build bounded grounded context first.
  const { context, availableSeqs } = await buildGroundedMatchContext(matchId);

  const provider = resolveConfiguredAiProvider();
  if (!provider) {
    throw new AppError(
      'AI Q&A service is temporarily unavailable. Configure a Groq or Gemini API key.',
      503,
      'AI_UNAVAILABLE',
    );
  }

  const userPrompt = `Match Data:\n${JSON.stringify(context)}\n\nFan Question:\n${question}`;

  try {
    const raw = await runWithTimeout(env.MODERATION_TIMEOUT_MS, (signal) =>
      provider.generateJson({
        systemPrompt: ASK_SYSTEM_PROMPT,
        userPrompt,
        temperature: 0.1,
        signal,
      }),
    );

    const parsed = askResponseSchema.safeParse(raw);
    if (!parsed.success) {
      logger.error('Malformed structured response from Ask the Match provider', {
        provider: provider.name,
        model: provider.model,
        issues: parsed.error.issues,
      });
      throw new AppError(
        'AI Q&A service returned an invalid response. Please try again.',
        503,
        'AI_UNAVAILABLE',
      );
    }

    // Filter out any citation seq that does not actually exist in the grounded window.
    const verifiedSeqs = Array.from(
      new Set(parsed.data.citedSeqs.filter((seq) => availableSeqs.has(seq))),
    ).sort((a, b) => a - b);

    return {
      answer: parsed.data.answer,
      citedSeqs: verifiedSeqs,
      insufficientEvidence: parsed.data.insufficientEvidence,
      provider: provider.name,
      model: provider.model,
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    const isAbort = error instanceof Error && error.name === 'AbortError';
    logger.error('Ask the Match provider failed', {
      provider: provider.name,
      model: provider.model,
      reason: isAbort ? 'timeout' : error instanceof Error ? error.message : String(error),
    });

    throw new AppError(
      'AI Q&A service is temporarily unavailable. Please try again later.',
      503,
      'AI_UNAVAILABLE',
    );
  }
}
