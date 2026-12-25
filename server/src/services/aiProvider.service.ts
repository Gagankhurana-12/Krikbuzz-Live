import { env } from '../config/env.js';

export interface LlmJsonRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  signal: AbortSignal;
}

export interface LlmJsonProvider {
  readonly name: string;
  readonly model: string;
  generateJson(request: LlmJsonRequest): Promise<unknown>;
}

export function parseJsonFromLlmOutput(raw: unknown): unknown {
  if (typeof raw === 'object' && raw !== null) {
    return raw;
  }
  if (typeof raw !== 'string') {
    throw new Error('LLM output is not a string or object');
  }
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const jsonText = fenceMatch ? fenceMatch[1] : trimmed;
  return JSON.parse(jsonText) as unknown;
}

class GroqJsonProvider implements LlmJsonProvider {
  public readonly name = 'groq';
  public readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async generateJson(request: LlmJsonRequest): Promise<unknown> {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: request.temperature ?? 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: request.systemPrompt },
          { role: 'user', content: request.userPrompt },
        ],
      }),
      signal: request.signal,
    });

    if (!response.ok) {
      throw new Error(`Groq API returned HTTP ${response.status}`);
    }

    const body = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = body.choices?.[0]?.message?.content;
    if (content === undefined || content === null) {
      throw new Error('Groq response missing message content');
    }
    return parseJsonFromLlmOutput(content);
  }
}

class GeminiJsonProvider implements LlmJsonProvider {
  public readonly name = 'gemini';
  public readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async generateJson(request: LlmJsonRequest): Promise<unknown> {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: request.userPrompt }] }],
        generationConfig: {
          temperature: request.temperature ?? 0,
          responseMimeType: 'application/json',
        },
      }),
      signal: request.signal,
    });

    if (!response.ok) {
      throw new Error(`Gemini API returned HTTP ${response.status}`);
    }

    const body = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
    };
    const rawText = body.candidates?.[0]?.content?.parts?.[0]?.text;
    if (rawText === undefined || rawText === null) {
      throw new Error('Gemini response missing text');
    }
    return parseJsonFromLlmOutput(rawText);
  }
}

let testAiProviderOverride: LlmJsonProvider | null = null;

/**
 * Allows automated tests to inject deterministic LLM providers.
 * Never used in production runtime code.
 */
export function setAiProviderOverride(provider: LlmJsonProvider | null): void {
  testAiProviderOverride = provider;
}

export function resolveConfiguredAiProvider(): LlmJsonProvider | null {
  if (testAiProviderOverride) {
    return testAiProviderOverride;
  }

  const groqKey = env.GROQ_API_KEY?.trim();
  const geminiKey = env.GEMINI_API_KEY?.trim();
  const hasRealGroq = Boolean(groqKey && !groqKey.startsWith('your_'));
  const hasRealGemini = Boolean(geminiKey && !geminiKey.startsWith('your_'));

  if (env.AI_PROVIDER === 'gemini') {
    return hasRealGemini ? new GeminiJsonProvider(geminiKey!, env.GEMINI_MODEL) : null;
  }
  if (env.AI_PROVIDER === 'groq') {
    return hasRealGroq ? new GroqJsonProvider(groqKey!, env.GROQ_MODEL) : null;
  }

  if (hasRealGroq) {
    return new GroqJsonProvider(groqKey!, env.GROQ_MODEL);
  }
  if (hasRealGemini) {
    return new GeminiJsonProvider(geminiKey!, env.GEMINI_MODEL);
  }
  return null;
}

/**
 * Resolves the provider for background AI commentary & innings summaries.
 * Prefers COMMENTARY_GROQ_API_KEY (separate Groq account quota) when configured,
 * otherwise falls back to the primary configured AI provider.
 */
export function resolveConfiguredCommentaryAiProvider(): LlmJsonProvider | null {
  if (testAiProviderOverride) {
    return testAiProviderOverride;
  }

  const commentaryGroqKey = env.COMMENTARY_GROQ_API_KEY?.trim();
  if (commentaryGroqKey && !commentaryGroqKey.startsWith('your_')) {
    return new GroqJsonProvider(commentaryGroqKey, env.GROQ_MODEL);
  }

  return resolveConfiguredAiProvider();
}

export async function runWithTimeout<T>(
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timeoutId);
  }
}
