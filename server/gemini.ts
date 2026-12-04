import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  OPENAI_MODELS,
  callOpenAiChatCompletion,
  getUsableOpenAiKeys,
  isOpenAiAuthOrQuotaError,
  isOpenAiKeyUsable,
  isOpenAiModel,
  normalizeApiKey,
  openOpenAiChatStream,
  parseApiKeyList,
  resolveOpenAiModel,
} from './openai.ts';

const geminiClients = new Map<string, GoogleGenAI>();
const geminiKeyCooldowns = new Map<string, { until: number; authDead: boolean }>();

export function getGeminiApiKeys(): string[] {
  return parseApiKeyList(
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEYS,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GOOGLE_API_KEY,
  );
}

export function getOpenAiApiKeys(): string[] {
  return parseApiKeyList(
    process.env.OPENAI_API_KEY,
    process.env.OPENAI_API_KEYS,
    process.env.OPENAI_API_KEY_2,
    process.env.OPENAI_API_KEY_3,
  );
}

export function getGeminiClientForKey(apiKey: string): GoogleGenAI {
  const cleaned = normalizeApiKey(apiKey);
  const existing = geminiClients.get(cleaned);
  if (existing) return existing;
  const client = new GoogleGenAI({
    apiKey: cleaned,
    httpOptions: {
      timeout: 35000,
      retryOptions: {
        attempts: 1,
      },
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  geminiClients.set(cleaned, client);
  return client;
}

export function isGeminiAuthError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key not valid') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('401') ||
    raw.includes('403')
  );
}

export function markGeminiKeyFailed(rawKey: string | undefined, err: unknown): void {
  const cleaned = normalizeApiKey(rawKey);
  if (!cleaned) return;
  const raw = err instanceof Error ? err.message : String(err);
  if (isGeminiAuthError(err)) {
    geminiKeyCooldowns.set(cleaned, { until: Date.now() + 24 * 60 * 60 * 1000, authDead: true });
  } else if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    geminiKeyCooldowns.set(cleaned, { until: Date.now() + 5 * 60 * 1000, authDead: false });
  } else {
    geminiKeyCooldowns.set(cleaned, { until: Date.now() + 30 * 1000, authDead: false });
  }
}

export function getUsableGeminiKeys(keys = getGeminiApiKeys()): string[] {
  const now = Date.now();
  const active: string[] = [];
  const tempFallback: string[] = [];
  for (const k of keys) {
    const entry = geminiKeyCooldowns.get(k);
    if (!entry || entry.until <= now) {
      if (entry) geminiKeyCooldowns.delete(k);
      active.push(k);
    } else if (!entry.authDead) {
      tempFallback.push(k);
    }
  }
  return active.length > 0 ? active : tempFallback;
}

export const SUPPORTED_MODELS = [
  ...OPENAI_MODELS,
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

export function getOpenAiApiKey(): string {
  return getUsableOpenAiKeys(getOpenAiApiKeys())[0] || getOpenAiApiKeys()[0] || '';
}

export function getGeminiApiKey(): string {
  return getUsableGeminiKeys()[0] || getGeminiApiKeys()[0] || '';
}

export function hasUsableOpenAiKey(): boolean {
  return getUsableOpenAiKeys(getOpenAiApiKeys()).length > 0;
}

export function hasUsableGeminiKey(): boolean {
  return getUsableGeminiKeys().length > 0;
}

export function detectPromptLanguage(text?: string): string {
  if (!text) return 'auto';
  if (/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text)) return 'ar';
  return 'auto';
}

export function getDefaultInternalModel(): string {
  if (hasUsableGeminiKey()) return 'gemini-3.1-flash-lite';
  return hasUsableOpenAiKey() ? 'gpt-4o-mini' : 'gemini-3.1-flash-lite';
}

export function resolveModel(requestedModel?: string): string {
  if (requestedModel === 'gpt-4o') return 'gpt-4o';
  if (requestedModel === 'gpt-4o-mini') return 'gpt-4o-mini';
  if (requestedModel === 'gemini-4-hydrogen') return 'gemini-4-hydrogen';
  if (requestedModel === 'gemini-3.1-flash-lite') return 'gemini-3.1-flash-lite';
  return getDefaultInternalModel();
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

function isDailyQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('PerDay') ||
    raw.includes('per day') ||
    raw.includes('GenerateRequestsPerDay') ||
    raw.includes('free_tier_requests')
  );
}

function isTransientError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  return (
    raw.includes('503') ||
    raw.includes('502') ||
    raw.includes('504') ||
    raw.includes('500') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('Service Unavailable') ||
    raw.includes('high demand') ||
    raw.includes('overloaded') ||
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('Rate limit') ||
    raw.includes('server_error') ||
    raw.includes('ECONNRESET') ||
    raw.includes('ETIMEDOUT') ||
    raw.includes('fetch failed') ||
    raw.includes('timed out') ||
    raw.includes('This operation was aborted') ||
    name === 'TimeoutError'
  );
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Executes a Gemini SDK call with exponential backoff retry on transient 503/429/network errors,
 * and falls back bidirectionally between gemini-4-hydrogen and gemini-3.1-flash-lite without
 * burning extra retries on daily quota-exhausted models.
 */
export async function withGeminiFallback<T>(
  primaryModel: string,
  fn: (modelToUse: string) => Promise<T>,
  signal?: AbortSignal,
  allowThirdRetry = true,
): Promise<{ result: T; modelUsed: string }> {
  const secondaryModel =
    primaryModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  let primaryError: unknown;
  let secondaryError: unknown;

  // Attempt 1: primary model
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  try {
    const result = await fn(primaryModel);
    return { result, modelUsed: primaryModel };
  } catch (err) {
    primaryError = err;
    if (signal?.aborted || !isTransientError(err)) {
      throw err;
    }
  }

  // Attempt 2: immediate cross-model fallback
  await sleep(60, signal);
  try {
    const result = await fn(secondaryModel);
    return { result, modelUsed: secondaryModel };
  } catch (err) {
    secondaryError = err;
    if (signal?.aborted || !isTransientError(err)) {
      throw err;
    }
  }

  // Attempt 3: one brief retry of whichever model did NOT fail with a hard daily quota limit
  const retryModel = allowThirdRetry
    ? !isDailyQuotaError(primaryError)
      ? primaryModel
      : !isDailyQuotaError(secondaryError)
        ? secondaryModel
        : null
    : null;

  if (retryModel) {
    await sleep(180, signal);
    try {
      const result = await fn(retryModel);
      return { result, modelUsed: retryModel };
    } catch (err) {
      if (retryModel === primaryModel) primaryError = err;
      else secondaryError = err;
    }
  }

  // Prefer surfacing primaryError (what the user explicitly selected), or quota error if both failed
  throw primaryError || secondaryError;
}

function withHandshakeTimeout<T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`AI stream handshake timed out after ${ms}ms`));
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

/**
 * Opens a Gemini stream and eagerly pulls the first chunk inside the retry/fallback wrapper,
 * so mid-handshake 503 UNAVAILABLE or stalled connections trigger fallback fast before SSE bytes are flushed.
 */
export async function withGeminiStreamFallback<TChunk>(
  primaryModel: string,
  openStream: (modelToUse: string) => Promise<AsyncIterable<TChunk>>,
  signal?: AbortSignal,
  allowThirdRetry = true,
): Promise<{ chunks: AsyncIterable<TChunk>; modelUsed: string }> {
  const { result, modelUsed } = await withGeminiFallback(
    primaryModel,
    async (modelToUse) => {
      const handshakeMs = modelToUse === 'gemini-4-hydrogen' ? 10000 : 7500;
      const firstAndIterator = await withHandshakeTimeout(
        (async () => {
          const iterable = await openStream(modelToUse);
          const iterator = iterable[Symbol.asyncIterator]();
          const first = await iterator.next();
          return { iterator, first };
        })(),
        handshakeMs,
        signal,
      );
      async function* replayStream(): AsyncGenerator<TChunk> {
        if (!firstAndIterator.first.done) {
          yield firstAndIterator.first.value;
        }
        while (true) {
          const next = await firstAndIterator.iterator.next();
          if (next.done) break;
          yield next.value;
        }
      }
      return replayStream();
    },
    signal,
    allowThirdRetry,
  );
  return { chunks: result, modelUsed };
}

export type UnifiedContentPart = {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
  [key: string]: unknown;
};

export type UnifiedContent =
  | string
  | { role?: string; parts?: UnifiedContentPart[] }
  | Array<{ role?: string; parts?: UnifiedContentPart[] }>;

export interface UnifiedStreamChunk {
  text?: string;
  candidates?: Array<{
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
    };
  }>;
}

export async function runWithGeminiKeyRotation<T>(
  fn: (client: GoogleGenAI, apiKey: string) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const keys = getUsableGeminiKeys();
  if (keys.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured or has been rejected.');
  }
  let lastError: unknown;
  for (const key of keys) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      return await fn(getGeminiClientForKey(key), key);
    } catch (err) {
      lastError = err;
      if (signal?.aborted) throw err;
      markGeminiKeyFailed(key, err);
      console.info('[KeyRouter] Gemini key failed, switching to next available key.');
    }
  }
  throw lastError;
}

export async function generateUnifiedText(opts: {
  primaryModel?: string;
  contents: UnifiedContent;
  systemInstruction?: string;
  thinkingLevel?: string;
  jsonMode?: boolean;
  responseSchema?: unknown;
  signal?: AbortSignal;
}): Promise<{ text: string; modelUsed: string }> {
  const targetModel = resolveModel(opts.primaryModel);
  const openAiKeys = getUsableOpenAiKeys(getOpenAiApiKeys());
  const geminiKeys = getUsableGeminiKeys();

  const callGeminiWithClient = async (client: GoogleGenAI, geminiModel: string) => {
    const response = await client.models.generateContent({
      model: geminiModel,
      contents: opts.contents as never,
      config: {
        ...(opts.systemInstruction ? { systemInstruction: opts.systemInstruction } : {}),
        ...buildThinkingConfig(geminiModel, opts.thinkingLevel),
        ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
        ...(opts.responseSchema ? { responseSchema: opts.responseSchema as never } : {}),
      },
    });
    return {
      text: (response.text || '').trim(),
      modelUsed: geminiModel,
    };
  };

  const tryOpenAiPool = async (modelToUse: 'gpt-4o-mini' | 'gpt-4o') => {
    let lastErr: unknown;
    for (const key of openAiKeys) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        return await callOpenAiChatCompletion({
          apiKey: key,
          model: modelToUse,
          contents: opts.contents,
          systemInstruction: opts.systemInstruction,
          jsonMode: opts.jsonMode,
          responseSchema: opts.responseSchema,
          signal: opts.signal,
        });
      } catch (err) {
        lastErr = err;
        if (opts.signal?.aborted) throw err;
        console.info('[KeyRouter] OpenAI key unavailable, switching to next available key.');
      }
    }
    throw lastErr;
  };

  const tryGeminiPool = async (preferredModel: string, allowModelFallback: boolean) => {
    let lastErr: unknown;
    for (const key of geminiKeys) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const client = getGeminiClientForKey(key);
      try {
        if (allowModelFallback) {
          const { result, modelUsed } = await withGeminiFallback(
            preferredModel,
            async (m) => (await callGeminiWithClient(client, m)).text,
            opts.signal,
          );
          return { text: result, modelUsed };
        }
        return await callGeminiWithClient(client, preferredModel);
      } catch (err) {
        lastErr = err;
        if (opts.signal?.aborted) throw err;
        markGeminiKeyFailed(key, err);
        console.info('[KeyRouter] Switching to next Gemini key or provider.');
      }
    }
    throw lastErr;
  };

  if (isOpenAiModel(targetModel)) {
    let openAiError: unknown;
    if (openAiKeys.length > 0) {
      try {
        return await tryOpenAiPool(resolveOpenAiModel(targetModel));
      } catch (err) {
        openAiError = err;
        if (opts.signal?.aborted) throw err;
      }
    }

    if (geminiKeys.length > 0) {
      try {
        return await tryGeminiPool('gemini-3.1-flash-lite', true);
      } catch (geminiErr) {
        if (opts.signal?.aborted) throw geminiErr;
        if (openAiError && !isOpenAiAuthOrQuotaError(openAiError)) throw openAiError;
        throw geminiErr;
      }
    }

    throw openAiError || new Error('OpenAI API key is not configured in Settings > Secrets.');
  }

  // Gemini model selected: rotate across healthy Gemini keys, then fail over to OpenAI pool
  let geminiError: unknown;
  if (geminiKeys.length > 0) {
    try {
      return await tryGeminiPool(targetModel, geminiKeys.length === 1);
    } catch (err) {
      geminiError = err;
      if (opts.signal?.aborted) throw err;
    }
  }

  if (openAiKeys.length > 0) {
    try {
      return await tryOpenAiPool('gpt-4o-mini');
    } catch (openAiFallbackErr) {
      if (opts.signal?.aborted) throw openAiFallbackErr;
      if (geminiKeys.length === 0) throw openAiFallbackErr;
    }
  }

  if (geminiKeys.length > 1) {
    return await tryGeminiPool(targetModel, true);
  }

  throw geminiError || new Error('No AI API key configured. Please add GEMINI_API_KEY or OPENAI_API_KEY in Settings > Secrets.');
}

export async function streamUnifiedText(opts: {
  primaryModel?: string;
  contents: UnifiedContent;
  systemInstruction?: string;
  thinkingLevel?: string;
  signal?: AbortSignal;
}): Promise<{ chunks: AsyncIterable<UnifiedStreamChunk>; modelUsed: string }> {
  const targetModel = resolveModel(opts.primaryModel);
  const openAiKeys = getUsableOpenAiKeys(getOpenAiApiKeys());
  const geminiKeys = getUsableGeminiKeys();

  const openGeminiWithClient = (
    client: GoogleGenAI,
    geminiModel: string,
    overrideThinking?: string,
  ) =>
    client.models.generateContentStream({
      model: geminiModel,
      contents: opts.contents as never,
      config: {
        ...(opts.systemInstruction ? { systemInstruction: opts.systemInstruction } : {}),
        ...buildThinkingConfig(geminiModel, overrideThinking ?? opts.thinkingLevel),
      },
    }) as Promise<AsyncIterable<UnifiedStreamChunk>>;

  const tryOpenAiStreamPool = async (modelToUse: 'gpt-4o-mini' | 'gpt-4o') => {
    let lastErr: unknown;
    for (const key of openAiKeys) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        return await openOpenAiChatStream({
          apiKey: key,
          model: modelToUse,
          contents: opts.contents,
          systemInstruction: opts.systemInstruction,
          signal: opts.signal,
        });
      } catch (err) {
        lastErr = err;
        if (opts.signal?.aborted) throw err;
        console.info('[KeyRouter] OpenAI stream key unavailable, switching to next key.');
      }
    }
    throw lastErr;
  };

  const tryGeminiStreamPool = async (
    preferredModel: string,
    allowModelFallback: boolean,
    overrideThinking?: string,
    allowThirdRetry = true,
  ) => {
    let lastErr: unknown;
    for (const key of geminiKeys) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const client = getGeminiClientForKey(key);
      try {
        if (allowModelFallback) {
          return await withGeminiStreamFallback(
            preferredModel,
            (m) => openGeminiWithClient(client, m, overrideThinking),
            opts.signal,
            allowThirdRetry,
          );
        }
        const handshakeMs = preferredModel === 'gemini-4-hydrogen' ? 10000 : 7500;
        const firstAndIterator = await withHandshakeTimeout(
          (async () => {
            const iterable = await openGeminiWithClient(client, preferredModel, overrideThinking);
            const iterator = iterable[Symbol.asyncIterator]();
            const first = await iterator.next();
            return { iterator, first };
          })(),
          handshakeMs,
          opts.signal,
        );
        async function* replayStream(): AsyncGenerator<UnifiedStreamChunk> {
          if (!firstAndIterator.first.done) yield firstAndIterator.first.value;
          while (true) {
            const next = await firstAndIterator.iterator.next();
            if (next.done) break;
            yield next.value;
          }
        }
        return { chunks: replayStream(), modelUsed: preferredModel };
      } catch (err) {
        lastErr = err;
        if (opts.signal?.aborted) throw err;
        markGeminiKeyFailed(key, err);
        console.info('[KeyRouter] Switching to next Gemini stream key or provider.');
      }
    }
    throw lastErr;
  };

  if (isOpenAiModel(targetModel)) {
    let openAiError: unknown;
    if (openAiKeys.length > 0) {
      try {
        return await tryOpenAiStreamPool(resolveOpenAiModel(targetModel));
      } catch (err) {
        openAiError = err;
        if (opts.signal?.aborted) throw err;
      }
    }

    if (geminiKeys.length > 0) {
      try {
        return await tryGeminiStreamPool(
          'gemini-3.1-flash-lite',
          true,
          targetModel === 'gpt-4o-mini' ? 'MINIMAL' : opts.thinkingLevel,
          false,
        );
      } catch (geminiErr) {
        if (opts.signal?.aborted) throw geminiErr;
        if (openAiError && !isOpenAiAuthOrQuotaError(openAiError)) throw openAiError;
        throw geminiErr;
      }
    }

    throw openAiError || new Error('OpenAI API key is not configured in Settings > Secrets.');
  }

  // Gemini model selected: rotate across healthy Gemini keys, then fail over to OpenAI pool
  let geminiError: unknown;
  if (geminiKeys.length > 0) {
    try {
      return await tryGeminiStreamPool(targetModel, geminiKeys.length === 1);
    } catch (err) {
      geminiError = err;
      if (opts.signal?.aborted) throw err;
    }
  }

  if (openAiKeys.length > 0) {
    try {
      return await tryOpenAiStreamPool('gpt-4o-mini');
    } catch (openAiFallbackErr) {
      if (opts.signal?.aborted) throw openAiFallbackErr;
      if (geminiKeys.length === 0) throw openAiFallbackErr;
    }
  }

  if (geminiKeys.length > 1) {
    const fallbackModel =
      targetModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
    return await tryGeminiStreamPool(fallbackModel, false);
  }

  throw geminiError || new Error('No AI API key configured. Please add GEMINI_API_KEY or OPENAI_API_KEY in Settings > Secrets.');
}

function extractReadableMessage(raw: string): string {
  let current = raw.replace(/^OpenAI\s+\d+(?:\s*\([^)]+\))?:\s*/i, '').trim();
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

export function formatGeminiError(err: unknown): { status: number; message: string; code: string; detail?: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const errName = err instanceof Error ? err.name : '';
  const clean = extractReadableMessage(raw).replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***');
  const isTimeoutOrAbort =
    errName === 'AbortError' ||
    errName === 'TimeoutError' ||
    raw.includes('This operation was aborted') ||
    raw.includes('timed out');

  if (!isTimeoutOrAbort) {
    if (isOpenAiAuthOrQuotaError(err)) {
      console.warn('[AIKeyNotice]', clean || raw);
    } else {
      console.error('[AIError]', clean || raw);
    }
  }

  if (isTimeoutOrAbort) {
    return {
      status: 504,
      code: 'REQUEST_TIMEOUT',
      message: 'The AI request timed out while waiting for a response. Please retry.',
      detail: clean,
    };
  }
  if (
    raw.includes('invalid_api_key') ||
    raw.includes('Incorrect API key') ||
    raw.includes('OpenAI 401') ||
    raw.includes('OpenAI 403')
  ) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message: clean
        ? `OpenAI API access error: ${clean}`
        : 'OpenAI API access requires a valid OPENAI_API_KEY configured in Settings > Secrets.',
      detail: clean,
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message: 'AI API access requires a valid OPENAI_API_KEY or GEMINI_API_KEY configured in Settings > Secrets.',
      detail: clean,
    };
  }
  if (raw.includes('insufficient_quota')) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message: clean || 'OpenAI API quota exceeded. Check billing and usage limits on your OpenAI account.',
      detail: clean,
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message: isDailyQuotaError(err)
        ? 'Daily free-tier API request limit reached. Please wait for the quota reset or select a billing-enabled API key in Settings > Secrets.'
        : 'API rate limit or quota reached. Please wait a moment or check your key tier in Settings > Secrets.',
      detail: clean,
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      code: 'MODEL_BUSY',
      message: 'The AI model is temporarily experiencing high demand. Please retry in a few seconds.',
      detail: clean,
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: 'Requested AI model is unavailable.',
      detail: clean,
    };
  }
  return {
    status: 500,
    code: 'AI_ERROR',
    message: clean || 'An unexpected error occurred while processing the AI request.',
    detail: clean,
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
