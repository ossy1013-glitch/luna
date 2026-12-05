import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  OPENAI_MODELS,
  callOpenAiChatCompletion,
  getActiveOpenAiKeys,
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
const geminiModelDailyQuota = new Map<string, number>();

const GEMINI_DAILY_QUOTA_TTL_MS = 15 * 60 * 1000;

function getGeminiModelQuotaKey(rawKey: string | undefined, modelId: string): string {
  const cleaned = normalizeApiKey(rawKey);
  return cleaned ? `${cleaned}::${modelId}` : '';
}

export function markGeminiModelDailyQuota(rawKey: string | undefined, modelId: string): void {
  const quotaKey = getGeminiModelQuotaKey(rawKey, modelId);
  if (!quotaKey) return;
  geminiModelDailyQuota.set(quotaKey, Date.now() + GEMINI_DAILY_QUOTA_TTL_MS);
}

export function isGeminiModelQuotaExhausted(rawKey: string | undefined, modelId: string): boolean {
  const quotaKey = getGeminiModelQuotaKey(rawKey, modelId);
  if (!quotaKey) return false;
  const until = geminiModelDailyQuota.get(quotaKey);
  if (!until) return false;
  if (until <= Date.now()) {
    geminiModelDailyQuota.delete(quotaKey);
    return false;
  }
  return true;
}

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
  const dynamicExtraKeys: Array<string | undefined> = [];
  for (const [envName, envVal] of Object.entries(process.env)) {
    if (
      envVal &&
      /^(?:OPEN_?AI|CHATGPT|GPT)(?:_?API)?_?KEYS?(?:_\d+)?$/i.test(envName) &&
      ![
        'OPENAI_API_KEY',
        'OPENAI_API_KEYS',
        'OPENAI_API_KEY_2',
        'OPENAI_API_KEY_3',
        'OPENAI_API_KEY_4',
        'OPENAI_KEY',
        'CHATGPT_API_KEY',
        'CHATGPT_API_KEYS',
      ].includes(envName)
    ) {
      dynamicExtraKeys.push(envVal);
    }
  }
  return parseApiKeyList(
    process.env.OPENAI_API_KEY,
    process.env.OPENAI_API_KEYS,
    process.env.OPENAI_API_KEY_2,
    process.env.OPENAI_API_KEY_3,
    process.env.OPENAI_API_KEY_4,
    process.env.OPENAI_KEY,
    process.env.CHATGPT_API_KEY,
    process.env.CHATGPT_API_KEYS,
    ...dynamicExtraKeys,
  );
}

export function getGeminiClientForKey(apiKey: string): GoogleGenAI {
  const cleaned = normalizeApiKey(apiKey);
  const existing = geminiClients.get(cleaned);
  if (existing) return existing;
  const client = new GoogleGenAI({
    apiKey: cleaned,
    httpOptions: {
      timeout: 30000,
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

export function markGeminiKeyFailed(rawKey: string | undefined, err: unknown, modelId?: string): void {
  const cleaned = normalizeApiKey(rawKey);
  if (!cleaned) return;
  const raw = err instanceof Error ? err.message : String(err);
  if (isGeminiAuthError(err)) {
    geminiKeyCooldowns.set(cleaned, { until: Date.now() + 24 * 60 * 60 * 1000, authDead: true });
  } else if (isDailyQuotaError(err)) {
    if (modelId) {
      markGeminiModelDailyQuota(cleaned, modelId);
    } else {
      geminiKeyCooldowns.set(cleaned, { until: Date.now() + 5 * 60 * 1000, authDead: false });
    }
  } else if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    geminiKeyCooldowns.set(cleaned, { until: Date.now() + 60 * 1000, authDead: false });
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

export function hasActiveOpenAiKey(): boolean {
  return getActiveOpenAiKeys(getOpenAiApiKeys()).length > 0;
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

function createAttemptSignal(timeoutMs: number, parentSignal?: AbortSignal): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  disarmTimeout: () => void;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  if (parentSignal?.aborted) {
    controller.abort(parentSignal.reason);
    return {
      signal: controller.signal,
      didTimeout: () => false,
      disarmTimeout: () => {},
      cleanup: () => {},
    };
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`AI request timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  const onParentAbort = () => {
    clearTimeout(timer);
    controller.abort(parentSignal?.reason);
  };
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  return {
    signal: controller.signal,
    didTimeout: () => timedOut && !parentSignal?.aborted,
    disarmTimeout: () => clearTimeout(timer),
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

export interface GeminiFallbackOptions {
  signal?: AbortSignal;
  allowThirdRetry?: boolean;
  apiKeyHint?: string;
  preferPrimaryRetryOnly?: boolean;
}

/**
 * Executes a Gemini SDK call with bounded retry and smart fallback:
 * - Skips models whose daily quota is already exhausted for the current key.
 * - When `preferPrimaryRetryOnly` is set (OpenAI Luna Mini/Pro fallback), retries fast
 *   gemini-3.1-flash-lite cleanly instead of bouncing to quota-exhausted gemini-4-hydrogen.
 */
export async function withGeminiFallback<T>(
  primaryModel: string,
  fn: (modelToUse: string, attemptNumber: number) => Promise<T>,
  signalOrOpts?: AbortSignal | GeminiFallbackOptions,
  allowThirdRetryArg = true,
): Promise<{ result: T; modelUsed: string }> {
  const opts: GeminiFallbackOptions =
    signalOrOpts && 'aborted' in signalOrOpts
      ? { signal: signalOrOpts, allowThirdRetry: allowThirdRetryArg }
      : (signalOrOpts as GeminiFallbackOptions | undefined) || {};
  const signal = opts.signal;
  const allowThirdRetry = opts.allowThirdRetry ?? allowThirdRetryArg;
  const apiKeyHint = opts.apiKeyHint;
  const preferPrimaryRetryOnly = Boolean(opts.preferPrimaryRetryOnly);

  const secondaryModel =
    primaryModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  const primaryExhausted = isGeminiModelQuotaExhausted(apiKeyHint, primaryModel);
  const secondaryExhausted = isGeminiModelQuotaExhausted(apiKeyHint, secondaryModel);

  let primaryError: unknown;
  let secondaryError: unknown;

  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  // If primary is known daily-quota-exhausted and secondary isn't, go straight to secondary
  if (primaryExhausted && !secondaryExhausted) {
    try {
      const result = await fn(secondaryModel, 1);
      return { result, modelUsed: secondaryModel };
    } catch (err) {
      if (isDailyQuotaError(err)) markGeminiModelDailyQuota(apiKeyHint, secondaryModel);
      throw err;
    }
  }

  // Attempt 1: primary model
  try {
    const result = await fn(primaryModel, 1);
    return { result, modelUsed: primaryModel };
  } catch (err) {
    primaryError = err;
    if (isDailyQuotaError(err)) {
      markGeminiModelDailyQuota(apiKeyHint, primaryModel);
    }
    if (signal?.aborted || !isTransientError(err)) {
      throw err;
    }
  }

  // Fast-lane mode (Luna Mini/Pro failover): retry primary gemini-3.1-flash-lite on transient error;
  // only fall back to secondary if primary actually hit daily quota.
  if (preferPrimaryRetryOnly) {
    if (!isDailyQuotaError(primaryError)) {
      await sleep(60, signal);
      try {
        const result = await fn(primaryModel, 2);
        return { result, modelUsed: primaryModel };
      } catch (err) {
        if (isDailyQuotaError(err)) {
          markGeminiModelDailyQuota(apiKeyHint, primaryModel);
          primaryError = err;
        } else {
          throw err;
        }
      }
    }
    if (!secondaryExhausted) {
      await sleep(60, signal);
      try {
        const result = await fn(secondaryModel, 2);
        return { result, modelUsed: secondaryModel };
      } catch (err) {
        if (isDailyQuotaError(err)) markGeminiModelDailyQuota(apiKeyHint, secondaryModel);
        secondaryError = err;
      }
    }
    throw primaryError || secondaryError;
  }

  // Attempt 2: immediate cross-model fallback (skip if secondary daily quota is already known exhausted)
  if (!secondaryExhausted) {
    await sleep(60, signal);
    try {
      const result = await fn(secondaryModel, 2);
      return { result, modelUsed: secondaryModel };
    } catch (err) {
      secondaryError = err;
      if (isDailyQuotaError(err)) {
        markGeminiModelDailyQuota(apiKeyHint, secondaryModel);
      }
      if (signal?.aborted || !isTransientError(err)) {
        throw err;
      }
    }
  }

  // Attempt 3: one brief retry of whichever model did NOT fail with a hard daily quota limit
  const retryModel = allowThirdRetry
    ? !isDailyQuotaError(primaryError)
      ? primaryModel
      : secondaryError && !isDailyQuotaError(secondaryError)
        ? secondaryModel
        : null
    : null;

  if (retryModel) {
    await sleep(180, signal);
    try {
      const result = await fn(retryModel, 3);
      return { result, modelUsed: retryModel };
    } catch (err) {
      if (isDailyQuotaError(err)) markGeminiModelDailyQuota(apiKeyHint, retryModel);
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
 * Opens a Gemini stream and eagerly pulls the first chunk inside an abortable handshake wrapper,
 * aborting stalled upstream sockets cleanly so slow handshakes trigger fast recovery.
 */
export async function withGeminiStreamFallback<TChunk>(
  primaryModel: string,
  openStream: (modelToUse: string, attemptSignal?: AbortSignal) => Promise<AsyncIterable<TChunk>>,
  signalOrOpts?: AbortSignal | GeminiFallbackOptions,
  allowThirdRetryArg = true,
): Promise<{ chunks: AsyncIterable<TChunk>; modelUsed: string }> {
  const opts: GeminiFallbackOptions =
    signalOrOpts && 'aborted' in signalOrOpts
      ? { signal: signalOrOpts, allowThirdRetry: allowThirdRetryArg }
      : (signalOrOpts as GeminiFallbackOptions | undefined) || {};
  const parentSignal = opts.signal;

  const { result, modelUsed } = await withGeminiFallback(
    primaryModel,
    async (modelToUse, attemptNumber) => {
      const handshakeMs =
        modelToUse === 'gemini-4-hydrogen'
          ? 20000
          : opts.preferPrimaryRetryOnly
            ? attemptNumber === 1
              ? 9500
              : 16000
            : 16000;
      const attempt = createAttemptSignal(handshakeMs, parentSignal);
      let firstAndIterator: {
        iterator: AsyncIterator<TChunk>;
        first: IteratorResult<TChunk>;
      };
      try {
        firstAndIterator = await withHandshakeTimeout(
          (async () => {
            const iterable = await openStream(modelToUse, attempt.signal);
            const iterator = iterable[Symbol.asyncIterator]();
            const first = await iterator.next();
            return { iterator, first };
          })(),
          handshakeMs + 250,
          parentSignal,
        );
        attempt.disarmTimeout();
      } catch (err) {
        const timedOut = attempt.didTimeout();
        attempt.cleanup();
        if (timedOut) {
          throw new Error(`AI stream handshake timed out after ${handshakeMs}ms`);
        }
        throw err;
      }

      async function* replayStream(): AsyncGenerator<TChunk> {
        try {
          if (!firstAndIterator.first.done) {
            yield firstAndIterator.first.value;
          }
          while (true) {
            const next = await firstAndIterator.iterator.next();
            if (next.done) break;
            yield next.value;
          }
        } finally {
          attempt.cleanup();
        }
      }
      return replayStream();
    },
    opts,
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

  const callGeminiWithClient = async (
    client: GoogleGenAI,
    geminiModel: string,
    attemptNumber = 1,
    overrideThinking?: string,
  ) => {
    const attemptTimeoutMs = attemptNumber === 1 ? 12000 : 20000;
    const attempt = createAttemptSignal(attemptTimeoutMs, opts.signal);
    try {
      const response = await client.models.generateContent({
        model: geminiModel,
        contents: opts.contents as never,
        config: {
          abortSignal: attempt.signal,
          ...(opts.systemInstruction ? { systemInstruction: opts.systemInstruction } : {}),
          ...buildThinkingConfig(geminiModel, overrideThinking ?? opts.thinkingLevel),
          ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
          ...(opts.responseSchema ? { responseSchema: opts.responseSchema as never } : {}),
        },
      });
      return {
        text: (response.text || '').trim(),
        modelUsed: geminiModel,
      };
    } catch (err) {
      if (attempt.didTimeout()) {
        throw new Error(`AI request timed out after ${attemptTimeoutMs}ms`);
      }
      throw err;
    } finally {
      attempt.cleanup();
    }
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

  const tryGeminiPool = async (
    preferredModel: string,
    allowModelFallback: boolean,
    overrideThinking?: string,
    preferPrimaryRetryOnly = false,
  ) => {
    let lastErr: unknown;
    for (const key of geminiKeys) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const client = getGeminiClientForKey(key);
      try {
        if (allowModelFallback) {
          const { result, modelUsed } = await withGeminiFallback(
            preferredModel,
            async (m, attemptNumber) =>
              (await callGeminiWithClient(client, m, attemptNumber, overrideThinking)).text,
            {
              signal: opts.signal,
              apiKeyHint: key,
              preferPrimaryRetryOnly,
            },
          );
          return { text: result, modelUsed };
        }
        return await callGeminiWithClient(client, preferredModel, 1, overrideThinking);
      } catch (err) {
        lastErr = err;
        if (opts.signal?.aborted) throw err;
        markGeminiKeyFailed(key, err, preferredModel);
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
        return await tryGeminiPool(
          'gemini-3.1-flash-lite',
          true,
          targetModel === 'gpt-4o-mini' ? 'MINIMAL' : opts.thinkingLevel,
          true,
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
    attemptSignal?: AbortSignal,
  ) =>
    client.models.generateContentStream({
      model: geminiModel,
      contents: opts.contents as never,
      config: {
        ...(attemptSignal ? { abortSignal: attemptSignal } : {}),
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
    preferPrimaryRetryOnly = false,
  ) => {
    let lastErr: unknown;
    for (const key of geminiKeys) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const client = getGeminiClientForKey(key);
      try {
        if (allowModelFallback) {
          return await withGeminiStreamFallback(
            preferredModel,
            (m, attemptSignal) => openGeminiWithClient(client, m, overrideThinking, attemptSignal),
            {
              signal: opts.signal,
              allowThirdRetry,
              apiKeyHint: key,
              preferPrimaryRetryOnly,
            },
          );
        }
        const handshakeMs = preferredModel === 'gemini-4-hydrogen' ? 20000 : 16000;
        const attempt = createAttemptSignal(handshakeMs, opts.signal);
        let firstAndIterator: {
          iterator: AsyncIterator<UnifiedStreamChunk>;
          first: IteratorResult<UnifiedStreamChunk>;
        };
        try {
          firstAndIterator = await withHandshakeTimeout(
            (async () => {
              const iterable = await openGeminiWithClient(
                client,
                preferredModel,
                overrideThinking,
                attempt.signal,
              );
              const iterator = iterable[Symbol.asyncIterator]();
              const first = await iterator.next();
              return { iterator, first };
            })(),
            handshakeMs + 250,
            opts.signal,
          );
          attempt.disarmTimeout();
        } catch (err) {
          const timedOut = attempt.didTimeout();
          attempt.cleanup();
          if (timedOut) {
            throw new Error(`AI stream handshake timed out after ${handshakeMs}ms`);
          }
          throw err;
        }
        async function* replayStream(): AsyncGenerator<UnifiedStreamChunk> {
          try {
            if (!firstAndIterator.first.done) yield firstAndIterator.first.value;
            while (true) {
              const next = await firstAndIterator.iterator.next();
              if (next.done) break;
              yield next.value;
            }
          } finally {
            attempt.cleanup();
          }
        }
        return { chunks: replayStream(), modelUsed: preferredModel };
      } catch (err) {
        lastErr = err;
        if (opts.signal?.aborted) throw err;
        markGeminiKeyFailed(key, err, preferredModel);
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
          true,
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
