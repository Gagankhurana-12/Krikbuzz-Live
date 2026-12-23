import { z } from 'zod';
import { env } from '../config/env.js';
import type { ModerationResult } from '../types/chat.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

export const moderationResponseSchema = z.object({
  allowed: z.boolean(),
  reason: z.string().trim().min(1).max(300),
  category: z.string().trim().min(1).max(60),
});

export interface ModerationProvider {
  readonly name: string;
  readonly model: string;
  moderate(text: string, signal: AbortSignal): Promise<unknown>;
}

const MODERATION_SYSTEM_PROMPT = `You are a strict content moderation engine for a live cricket fan chat room.
Evaluate the user message and decide whether it is safe to publish.

Reject messages containing any of the following categories:
- hate_speech: Hate speech, slurs, or discrimination based on protected characteristics
- harassment: General harassment, bullying, or targeted personal abuse
- threat: Threats of harm against any person, player, official, or group
- violent_abuse: Violent abuse, graphic violence, or encouragement of violence/self-harm
- sexual_harassment: Sexual harassment or explicit unwanted sexual content
- spam: Spam, flooding, repeated disruptive text, or meaningless gibberish
- doxxing: Doxxing or exposure of private personal information (phone numbers, home addresses, emails, government IDs)
- scam_link: Malicious links, phishing attempts, or scams

Allow enthusiastic cricket banter, cheering, criticism of shots/tactics, and normal fan conversation.

Respond ONLY with a valid JSON object matching this exact schema (no markdown, no extra text):
{"allowed": boolean, "reason": "short user-safe explanation", "category": "safe | hate_speech | harassment | threat | violent_abuse | sexual_harassment | spam | doxxing | scam_link"}`;

function parseJsonFromLlmOutput(raw: unknown): unknown {
  if (typeof raw === 'object' && raw !== null) {
    return raw;
  }
  if (typeof raw !== 'string') {
    throw new Error('Moderation output is not a string or object');
  }
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const jsonText = fenceMatch ? fenceMatch[1] : trimmed;
  return JSON.parse(jsonText) as unknown;
}

class GroqModerationProvider implements ModerationProvider {
  public readonly name = 'groq';
  public readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async moderate(text: string, signal: AbortSignal): Promise<unknown> {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: MODERATION_SYSTEM_PROMPT },
          { role: 'user', content: text },
        ],
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`Groq moderation API returned HTTP ${response.status}`);
    }

    const body = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = body.choices?.[0]?.message?.content;
    if (content === undefined || content === null) {
      throw new Error('Groq moderation response missing message content');
    }
    return parseJsonFromLlmOutput(content);
  }
}

class GeminiModerationProvider implements ModerationProvider {
  public readonly name = 'gemini';
  public readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async moderate(text: string, signal: AbortSignal): Promise<unknown> {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: MODERATION_SYSTEM_PROMPT }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text }],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`Gemini moderation API returned HTTP ${response.status}`);
    }

    const body = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
    };
    const rawText = body.candidates?.[0]?.content?.parts?.[0]?.text;
    if (rawText === undefined || rawText === null) {
      throw new Error('Gemini moderation response missing text');
    }
    return parseJsonFromLlmOutput(rawText);
  }
}

let testProviderOverride: ModerationProvider | null = null;

/**
 * Allows automated tests to inject deterministic moderation providers.
 * Never used in production runtime code.
 */
export function setModerationProviderOverride(provider: ModerationProvider | null): void {
  testProviderOverride = provider;
}

export function resolveConfiguredModerationProvider(): ModerationProvider | null {
  if (testProviderOverride) {
    return testProviderOverride;
  }

  const groqKey = env.GROQ_API_KEY?.trim();
  const geminiKey = env.GEMINI_API_KEY?.trim();
  const hasRealGroq = Boolean(groqKey && !groqKey.startsWith('your_'));
  const hasRealGemini = Boolean(geminiKey && !geminiKey.startsWith('your_'));

  if (env.AI_PROVIDER === 'gemini') {
    return hasRealGemini ? new GeminiModerationProvider(geminiKey!, env.GEMINI_MODEL) : null;
  }
  if (env.AI_PROVIDER === 'groq') {
    return hasRealGroq ? new GroqModerationProvider(groqKey!, env.GROQ_MODEL) : null;
  }

  if (hasRealGroq) {
    return new GroqModerationProvider(groqKey!, env.GROQ_MODEL);
  }
  if (hasRealGemini) {
    return new GeminiModerationProvider(geminiKey!, env.GEMINI_MODEL);
  }
  return null;
}

/**
 * Strict fail-closed AI moderation.
 * If the provider is unconfigured, times out, fails, or returns malformed output,
 * throws HTTP 503 MODERATION_UNAVAILABLE and never approves the message.
 */
export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  const provider = resolveConfiguredModerationProvider();
  if (!provider) {
    throw new AppError(
      'Moderation service is temporarily unavailable. Please try again later.',
      503,
      'MODERATION_UNAVAILABLE',
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, env.MODERATION_TIMEOUT_MS);

  try {
    const rawOutput = await provider.moderate(text, controller.signal);
    const parsed = moderationResponseSchema.safeParse(rawOutput);

    if (!parsed.success) {
      logger.error('Invalid structured moderation response from provider', {
        provider: provider.name,
        model: provider.model,
        issues: parsed.error.issues,
      });
      throw new AppError(
        'Moderation service is temporarily unavailable. Please try again later.',
        503,
        'MODERATION_UNAVAILABLE',
      );
    }

    return parsed.data;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    const isAbort = error instanceof Error && error.name === 'AbortError';
    logger.error('AI moderation provider failed (failing closed)', {
      provider: provider.name,
      model: provider.model,
      reason: isAbort ? 'timeout' : error instanceof Error ? error.message : String(error),
    });

    throw new AppError(
      'Moderation service is temporarily unavailable. Please try again later.',
      503,
      'MODERATION_UNAVAILABLE',
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
