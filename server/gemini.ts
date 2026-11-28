import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const SUPPORTED_MODELS = [
  {
    id: 'gemini-3.1-flash-lite',
    name: 'LUNA Swift (Ultra Fast)',
    description: 'Ultra-low latency model for instant chat, coding, search grounding, and document generation.',
    tier: 'standard',
    supportsThinking: true,
    supportsSearch: true,
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'LUNA Hydrogen (Deep)',
    description: 'Deep reasoning, complex synthesis, and extended analysis.',
    tier: 'standard',
    supportsThinking: true,
    supportsSearch: true,
  },
] as const;

export function resolveModel(requestedModel?: string): string {
  if (requestedModel === 'gemini-4-hydrogen') return 'gemini-4-hydrogen';
  return 'gemini-3.1-flash-lite';
}

export function resolveThinkingLevel(level?: string): ThinkingLevel {
  switch ((level || '').toUpperCase()) {
    case 'MINIMAL':
      return ThinkingLevel.MINIMAL;
    case 'LOW':
      return ThinkingLevel.LOW;
    case 'MEDIUM':
      return ThinkingLevel.MEDIUM;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    case 'XHIGH':
      return ThinkingLevel.XHIGH;
    default:
      return ThinkingLevel.LOW;
  }
}

export function buildThinkingConfig(
  modelId: string,
  requestedLevel?: string,
): { thinkingConfig: { thinkingLevel: ThinkingLevel } } | Record<string, never> {
  const upper = (requestedLevel || '').toUpperCase();
  if (modelId === 'gemini-4-hydrogen') {
    const safeLevel =
      upper === 'MEDIUM'
        ? ThinkingLevel.MEDIUM
        : upper === 'HIGH'
          ? ThinkingLevel.HIGH
          : upper === 'XHIGH'
            ? ThinkingLevel.XHIGH
            : ThinkingLevel.LOW;
    return { thinkingConfig: { thinkingLevel: safeLevel } };
  }
  // gemini-3.1-flash-lite defaults to MINIMAL and does not support XHIGH
  if (!upper || upper === 'MINIMAL') {
    return {};
  }
  const safeLiteLevel =
    upper === 'LOW'
      ? ThinkingLevel.LOW
      : upper === 'MEDIUM'
        ? ThinkingLevel.MEDIUM
        : ThinkingLevel.HIGH;
  return { thinkingConfig: { thinkingLevel: safeLiteLevel } };
}

function isTransientError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('Service Unavailable') ||
    raw.includes('high demand') ||
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('ECONNRESET') ||
    raw.includes('ETIMEDOUT')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes a Gemini SDK call with backoff retry on transient 503/429/network errors,
 * and falls back between gemini-4-hydrogen and gemini-3.1-flash-lite immediately when needed.
 */
export async function withGeminiFallback<T>(
  primaryModel: string,
  fn: (modelToUse: string) => Promise<T>,
): Promise<{ result: T; modelUsed: string }> {
  const attempts: Array<{ model: string; delayMs: number }> = [
    { model: primaryModel, delayMs: 0 },
  ];
  if (primaryModel !== 'gemini-3.1-flash-lite') {
    attempts.push({ model: 'gemini-3.1-flash-lite', delayMs: 150 });
  } else {
    attempts.push({ model: 'gemini-3.1-flash-lite', delayMs: 350 });
  }

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const result = await fn(attempt.model);
      return { result, modelUsed: attempt.model };
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

function extractReadableMessage(raw: string): string {
  let current = raw;
  for (let i = 0; i < 3; i++) {
    try {
      const parsed = JSON.parse(current) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string') {
        current = parsed.error;
        continue;
      }
      if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
        current = parsed.error.message;
        continue;
      }
      if (parsed.message) {
        current = parsed.message;
        continue;
      }
      break;
    } catch {
      break;
    }
  }
  return current.trim();
}

export function formatGeminiError(err: unknown): { status: number; message: string; code: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const clean = extractReadableMessage(raw);

  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message: 'Gemini API access requires a valid API key configured in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message: 'API rate limit or quota reached. Please wait a moment or check your key tier in Settings > Secrets.',
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      code: 'MODEL_BUSY',
      message: 'The AI model is temporarily experiencing high demand. Please retry in a few seconds.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: 'Requested Gemini model is unavailable.',
    };
  }
  return {
    status: 500,
    code: 'GEMINI_ERROR',
    message: clean || 'An unexpected error occurred while processing the AI request.',
  };
}

export function parseGeminiJson<T = Record<string, unknown>>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

