import { normalizeApiKey, parseApiKeyList, schemaToCompactHint } from './apiUtils.ts';

export const GROQ_FAST_MODEL = 'openai/gpt-oss-20b';
export const GROQ_PRO_MODEL = 'openai/gpt-oss-120b';

export const GROQ_MODELS = [
  {
    id: GROQ_FAST_MODEL,
    name: 'LUNA Groq Instant',
    description: 'Ultra-fast Groq inference (GPT-OSS 20B) for near-instant chat, summaries, and quick coding.',
    tier: 'standard',
    supportsThinking: false,
    supportsSearch: true,
  },
  {
    id: GROQ_PRO_MODEL,
    name: 'LUNA Groq Pro',
    description: 'Flagship Groq reasoning intelligence (GPT-OSS 120B) for deep analysis, coding, and synthesis.',
    tier: 'pro',
    supportsThinking: false,
    supportsSearch: true,
  },
] as const;

export function isGroqModel(modelId?: string): boolean {
  if (!modelId) return false;
  const id = modelId.toLowerCase();
  return (
    id === GROQ_FAST_MODEL ||
    id === GROQ_PRO_MODEL ||
    id.startsWith('openai/gpt-oss') ||
    id.startsWith('llama-3') ||
    id.startsWith('meta-llama/') ||
    id.startsWith('qwen/') ||
    id.startsWith('moonshotai/') ||
    id.startsWith('allam-') ||
    id.startsWith('mixtral-') ||
    id.startsWith('gemma2-') ||
    id.startsWith('deepseek-') ||
    id.startsWith('groq/')
  );
}

export function resolveGroqModel(modelId?: string): string {
  if (!modelId) return GROQ_FAST_MODEL;
  if (modelId === GROQ_FAST_MODEL || modelId === 'llama-3.1-8b-instant') {
    return GROQ_FAST_MODEL;
  }
  if (modelId === GROQ_PRO_MODEL || modelId === 'llama-3.3-70b-versatile') {
    return GROQ_PRO_MODEL;
  }
  if (isGroqModel(modelId)) {
    return modelId;
  }
  return GROQ_PRO_MODEL;
}

const GROQ_AUTH_REJECTED_TTL_MS = 15 * 60 * 1000;
const GROQ_QUOTA_REJECTED_TTL_MS = 3 * 60 * 1000;
const GROQ_TRANSIENT_REJECTED_TTL_MS = 30 * 1000;
const GROQ_MODELS_CACHE_TTL_MS = 5 * 60 * 1000;

const rejectedGroqKeys = new Map<
  string,
  { until: number; authDead: boolean; quotaDead?: boolean }
>();
const groqModelCache = new Map<string, { until: number; models: string[] }>();

let lastGroqFailureCategory:
  | 'none'
  | 'auth_error'
  | 'quota_exceeded'
  | 'rate_limited'
  | 'timeout'
  | 'error' = 'none';
let lastGroqErrorDetail = '';

export function isGroqAuthOrQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('Groq 401') ||
    raw.includes('Groq 403') ||
    raw.includes('invalid_api_key') ||
    raw.includes('Invalid API Key') ||
    raw.includes('insufficient_quota') ||
    raw.includes('organization_restricted') ||
    raw.includes('account_deactivated')
  );
}

export function isGroqModelNotFoundError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return /Groq 404/.test(raw) || raw.includes('model_not_found');
}

export function markGroqKeyRejected(rawKey: string | undefined, err: unknown): void {
  const cleaned = normalizeApiKey(rawKey);
  if (!cleaned) return;
  const raw = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  const maskedDetail = raw.replace(/gsk_[A-Za-z0-9_-]{6,}/g, 'gsk_***').slice(0, 240);
  lastGroqErrorDetail = maskedDetail;
  console.warn('[GroqKeyNotice]', maskedDetail);

  if (isGroqModelNotFoundError(err)) {
    lastGroqFailureCategory = 'error';
    return;
  }

  if (
    raw.includes('insufficient_quota') ||
    raw.includes('quota') ||
    raw.includes('credit_balance_exhausted')
  ) {
    lastGroqFailureCategory = 'quota_exceeded';
    rejectedGroqKeys.set(cleaned, {
      until: Date.now() + GROQ_QUOTA_REJECTED_TTL_MS,
      authDead: false,
      quotaDead: true,
    });
  } else if (isGroqAuthOrQuotaError(err)) {
    lastGroqFailureCategory = 'auth_error';
    rejectedGroqKeys.set(cleaned, {
      until: Date.now() + GROQ_AUTH_REJECTED_TTL_MS,
      authDead: true,
    });
  } else if (/Groq 429/.test(raw) || raw.includes('rate_limit_exceeded')) {
    lastGroqFailureCategory = 'rate_limited';
    rejectedGroqKeys.set(cleaned, {
      until: Date.now() + GROQ_TRANSIENT_REJECTED_TTL_MS,
      authDead: false,
    });
  } else if (
    name === 'TimeoutError' ||
    /timed out|timeout|fetch failed|ECONNRESET|ETIMEDOUT/i.test(raw)
  ) {
    lastGroqFailureCategory = 'timeout';
    rejectedGroqKeys.set(cleaned, {
      until: Date.now() + GROQ_TRANSIENT_REJECTED_TTL_MS,
      authDead: false,
    });
  } else {
    lastGroqFailureCategory = 'error';
    rejectedGroqKeys.set(cleaned, {
      until: Date.now() + GROQ_TRANSIENT_REJECTED_TTL_MS,
      authDead: false,
    });
  }
}

export async function fetchGroqModelIds(rawKey: string): Promise<string[]> {
  const apiKey = normalizeApiKey(rawKey);
  if (!apiKey) return [];
  const cached = groqModelCache.get(apiKey);
  if (cached && cached.until > Date.now()) {
    return cached.models;
  }
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<{ id?: string; active?: boolean }> };
    const models = (data.data || [])
      .filter((m) => m.id && m.active !== false)
      .map((m) => m.id as string);
    groqModelCache.set(apiKey, { until: Date.now() + GROQ_MODELS_CACHE_TTL_MS, models });
    return models;
  } catch {
    return [];
  }
}

async function pickFallbackGroqChatModel(apiKey: string, failedModel: string): Promise<string | null> {
  const available = await fetchGroqModelIds(apiKey);
  const chatCandidates = available.filter(
    (id) =>
      id !== failedModel &&
      !/whisper|guard|orpheus|tts|safeguard|playai/i.test(id),
  );
  if (chatCandidates.length === 0) return null;
  const preferredOrder = [
    GROQ_PRO_MODEL,
    GROQ_FAST_MODEL,
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant',
    'qwen/qwen3.8-27b',
    'qwen/qwen3-32b',
    'allam-2-7b',
  ];
  for (const pref of preferredOrder) {
    if (chatCandidates.includes(pref)) return pref;
  }
  return chatCandidates[0];
}

export function getGroqFailureCategory(): string {
  return lastGroqFailureCategory;
}

export function getLastGroqErrorDetail(): string {
  return lastGroqErrorDetail;
}

export function getActiveGroqKeys(keys: string[]): string[] {
  const now = Date.now();
  const active: string[] = [];
  for (const k of keys) {
    const cleaned = normalizeApiKey(k);
    if (!cleaned) continue;
    const entry = rejectedGroqKeys.get(cleaned);
    if (!entry || entry.until <= now) {
      if (entry) rejectedGroqKeys.delete(cleaned);
      active.push(cleaned);
    }
  }
  return active;
}

export function getUsableGroqKeys(keys: string[]): string[] {
  const now = Date.now();
  const active: string[] = [];
  const transientFallback: string[] = [];
  for (const k of keys) {
    const cleaned = normalizeApiKey(k);
    if (!cleaned) continue;
    const entry = rejectedGroqKeys.get(cleaned);
    if (!entry || entry.until <= now) {
      if (entry) rejectedGroqKeys.delete(cleaned);
      active.push(cleaned);
    } else if (!entry.authDead && !entry.quotaDead) {
      transientFallback.push(cleaned);
    }
  }
  return active.length > 0 ? active : transientFallback;
}

export function parseGroqApiKeysFromEnv(envObj: Record<string, string | undefined>): string[] {
  const dynamicExtraKeys: Array<string | undefined> = [];
  for (const [envName, envVal] of Object.entries(envObj)) {
    if (!envVal) continue;
    const trimmed = envVal.trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '');
    const isGroqName = /groq/i.test(envName);
    const looksLikeGroqKey = /^gsk_[A-Za-z0-9_-]{16,}/.test(trimmed);
    if (
      (isGroqName || looksLikeGroqKey) &&
      ![
        'GROQ_API_KEY',
        'GROQ_API_KEYS',
        'GROQ_API_KEY_2',
        'GROQ_API_KEY_3',
        'Groq_Api',
      ].includes(envName)
    ) {
      dynamicExtraKeys.push(envVal);
    }
  }
  return parseApiKeyList(
    envObj.GROQ_API_KEY,
    envObj.GROQ_API_KEYS,
    envObj.GROQ_API_KEY_2,
    envObj.GROQ_API_KEY_3,
    envObj.Groq_Api,
    ...dynamicExtraKeys,
  );
}

function buildGroqHttpError(status: number, rawBody: string, fallbackText?: string): Error {
  let cleanMessage = fallbackText || `HTTP ${status}`;
  let code = '';
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string; code?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      cleanMessage = parsed.error.trim();
    } else if (parsed.error && typeof parsed.error === 'object') {
      if (parsed.error.message) cleanMessage = parsed.error.message.trim();
      if (parsed.error.code) code = parsed.error.code.trim();
    } else if (parsed.message) {
      cleanMessage = parsed.message.trim();
    }
  } catch {
    const trimmed = rawBody.replace(/\s+/g, ' ').trim();
    if (trimmed) cleanMessage = trimmed.slice(0, 300);
  }
  const masked = cleanMessage.replace(/gsk_[A-Za-z0-9_-]{6,}/g, 'gsk_***');
  return new Error(`Groq ${status}${code ? ` (${code})` : ''}: ${masked}`);
}

type ContentPart = {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
};

type GeminiLikeContent =
  | string
  | { role?: string; parts?: ContentPart[] }
  | Array<{ role?: string; parts?: ContentPart[] }>;

interface GroqMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export function contentsHasImages(contents: GeminiLikeContent): boolean {
  if (typeof contents === 'string') return false;
  const items = Array.isArray(contents) ? contents : [contents];
  return items.some((item) =>
    Array.isArray(item.parts)
      ? item.parts.some((p) => Boolean(p.inlineData?.mimeType?.startsWith('image/') && p.inlineData?.data))
      : false,
  );
}

function toGroqMessages(contents: GeminiLikeContent, systemInstruction?: string): GroqMessage[] {
  const messages: GroqMessage[] = [];
  if (systemInstruction?.trim()) {
    messages.push({ role: 'system', content: systemInstruction.trim() });
  }
  if (typeof contents === 'string') {
    messages.push({ role: 'user', content: contents });
    return messages;
  }
  const items = Array.isArray(contents) ? contents : [contents];
  for (const item of items) {
    const role: 'user' | 'assistant' =
      item.role === 'model' || item.role === 'assistant' ? 'assistant' : 'user';
    const parts = Array.isArray(item.parts) ? item.parts : [];
    const text = parts
      .map((p) => {
        if (typeof p.text === 'string') return p.text;
        if (p.inlineData?.mimeType) {
          return `[Attached file: ${p.inlineData.mimeType}]`;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n\n')
      .trim();
    if (text) {
      messages.push({ role, content: text });
    }
  }
  if (messages.length === 0 || (messages.length === 1 && messages[0].role === 'system')) {
    messages.push({ role: 'user', content: 'Hello' });
  }
  return messages;
}

function combineSignals(signal?: AbortSignal, timeoutMs = 45000): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([signal, timeoutSignal]);
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  timeoutSignal.addEventListener('abort', abort, { once: true });
  return controller.signal;
}

export async function callGroqChatCompletion(opts: {
  apiKey: string;
  model?: string;
  contents: GeminiLikeContent;
  systemInstruction?: string;
  jsonMode?: boolean;
  responseSchema?: unknown;
  signal?: AbortSignal;
}): Promise<{ text: string; modelUsed: string }> {
  const apiKey = normalizeApiKey(opts.apiKey);
  const requestedModel = resolveGroqModel(opts.model);
  let sys = opts.systemInstruction || '';
  if (opts.jsonMode) {
    const hint = opts.responseSchema ? schemaToCompactHint(opts.responseSchema) : '';
    const suffix = hint
      ? `\n\nRespond ONLY with a valid JSON object matching this exact JSON schema:\n${hint}`
      : '\n\nRespond strictly with valid JSON only.';
    sys = `${sys}${suffix}`.trim();
  }

  const runOnce = async (
    model: string,
    includeReasoningEffort = true,
  ): Promise<{ text: string; modelUsed: string }> => {
    const body: Record<string, unknown> = {
      model,
      messages: toGroqMessages(opts.contents, sys),
    };
    if (includeReasoningEffort && model === GROQ_FAST_MODEL) {
      body.reasoning_effort = 'low';
    }
    if (opts.jsonMode) {
      body.response_format = { type: 'json_object' };
    }

    const timeoutMs = model === GROQ_FAST_MODEL ? 16000 : 25000;
    let res: Response;
    try {
      res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: combineSignals(opts.signal, timeoutMs),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      if (!opts.signal?.aborted) {
        markGroqKeyRejected(apiKey, err);
      }
      throw err;
    }

    const rawText = await res.text();
    if (!res.ok) {
      if (
        res.status === 400 &&
        includeReasoningEffort &&
        /reasoning_effort|unsupported/i.test(rawText) &&
        !opts.signal?.aborted
      ) {
        return await runOnce(model, false);
      }
      const err = buildGroqHttpError(res.status, rawText, res.statusText);
      markGroqKeyRejected(apiKey, err);
      throw err;
    }

    const parsed = JSON.parse(rawText) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return {
      text: parsed.choices?.[0]?.message?.content || '',
      modelUsed: model,
    };
  };

  try {
    return await runOnce(requestedModel);
  } catch (err) {
    if (isGroqModelNotFoundError(err) && !opts.signal?.aborted) {
      const fallbackModel = await pickFallbackGroqChatModel(apiKey, requestedModel);
      if (fallbackModel) {
        return await runOnce(fallbackModel, false);
      }
    }
    throw err;
  }
}

export async function openGroqChatStream(opts: {
  apiKey: string;
  model?: string;
  contents: GeminiLikeContent;
  systemInstruction?: string;
  signal?: AbortSignal;
}): Promise<{ chunks: AsyncIterable<{ text?: string }>; modelUsed: string }> {
  const apiKey = normalizeApiKey(opts.apiKey);
  const requestedModel = resolveGroqModel(opts.model);

  const openOnce = async (
    model: string,
    includeReasoningEffort = true,
  ): Promise<{ chunks: AsyncIterable<{ text?: string }>; modelUsed: string }> => {
    const handshakeTimeoutMs = model === GROQ_FAST_MODEL ? 12000 : 18000;

    const handshakeController = new AbortController();
    const handshakeTimer = setTimeout(() => {
      handshakeController.abort(new Error(`Groq stream handshake timed out after ${handshakeTimeoutMs}ms`));
    }, handshakeTimeoutMs);
    const onParentAbort = () => handshakeController.abort(opts.signal?.reason);
    if (opts.signal) {
      if (opts.signal.aborted) {
        clearTimeout(handshakeTimer);
        throw new DOMException('Aborted', 'AbortError');
      }
      opts.signal.addEventListener('abort', onParentAbort, { once: true });
    }

    let res: Response;
    let reader: ReadableStreamDefaultReader<Uint8Array>;
    let firstRead: ReadableStreamReadResult<Uint8Array>;

    try {
      res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: handshakeController.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          stream: true,
          ...(includeReasoningEffort && model === GROQ_FAST_MODEL ? { reasoning_effort: 'low' } : {}),
          messages: toGroqMessages(opts.contents, opts.systemInstruction),
        }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        if (
          res.status === 400 &&
          includeReasoningEffort &&
          /reasoning_effort|unsupported/i.test(errText) &&
          !opts.signal?.aborted
        ) {
          clearTimeout(handshakeTimer);
          opts.signal?.removeEventListener('abort', onParentAbort);
          return await openOnce(model, false);
        }
        const err = buildGroqHttpError(res.status, errText, res.statusText);
        markGroqKeyRejected(apiKey, err);
        throw err;
      }

      reader = res.body.getReader();
      firstRead = await reader.read();
    } catch (err) {
      if (!opts.signal?.aborted) {
        const mapped =
          handshakeController.signal.aborted && !opts.signal?.aborted
            ? new Error(`Groq stream handshake timed out after ${handshakeTimeoutMs}ms`)
            : err;
        markGroqKeyRejected(apiKey, mapped);
        throw mapped;
      }
      throw err;
    } finally {
      clearTimeout(handshakeTimer);
      opts.signal?.removeEventListener('abort', onParentAbort);
    }

    async function* streamGenerator(): AsyncGenerator<{ text?: string }> {
      let buffer = '';
      const processBytes = (bytes?: Uint8Array): string[] => {
        if (!bytes) return [];
        buffer += decoder.decode(bytes, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        const out: string[] = [];
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(jsonStr) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const text = parsed.choices?.[0]?.delta?.content;
            if (text) out.push(text);
          } catch {
            // ignore partial JSON line
          }
        }
        return out;
      };

      const decoder = new TextDecoder();
      if (!firstRead.done && firstRead.value) {
        for (const text of processBytes(firstRead.value)) {
          yield { text };
        }
      }

      while (true) {
        if (opts.signal?.aborted) break;
        const { done, value } = await reader.read();
        if (done) break;
        for (const text of processBytes(value)) {
          yield { text };
        }
      }
    }

    return {
      chunks: streamGenerator(),
      modelUsed: model,
    };
  };

  try {
    return await openOnce(requestedModel);
  } catch (err) {
    if (isGroqModelNotFoundError(err) && !opts.signal?.aborted) {
      const fallbackModel = await pickFallbackGroqChatModel(apiKey, requestedModel);
      if (fallbackModel) {
        return await openOnce(fallbackModel, false);
      }
    }
    throw err;
  }
}

export async function callGroqTranscribe(opts: {
  apiKey: string;
  audioBase64: string;
  mimeType?: string;
  language?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const cleanB64 = opts.audioBase64.replace(/\s+/g, '');
  const binary = atob(cleanB64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const mime = opts.mimeType || 'audio/webm';
  const ext = mime.includes('mp3') || mime.includes('mpeg')
    ? 'mp3'
    : mime.includes('wav')
      ? 'wav'
      : mime.includes('ogg')
        ? 'ogg'
        : mime.includes('mp4') || mime.includes('m4a')
          ? 'm4a'
          : 'webm';

  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), `audio.${ext}`);
  form.append('model', 'whisper-large-v3-turbo');
  if (opts.language && opts.language !== 'auto' && /^[a-z]{2}$/i.test(opts.language)) {
    form.append('language', opts.language.toLowerCase());
  }

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    signal: combineSignals(opts.signal, 45000),
    headers: {
      Authorization: `Bearer ${normalizeApiKey(opts.apiKey)}`,
    },
    body: form,
  });

  const rawText = await res.text();
  if (!res.ok) {
    const err = buildGroqHttpError(res.status, rawText, res.statusText);
    markGroqKeyRejected(opts.apiKey, err);
    throw err;
  }
  const parsed = JSON.parse(rawText) as { text?: string };
  return (parsed.text || '').trim();
}
