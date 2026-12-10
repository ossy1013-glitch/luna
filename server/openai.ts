export const OPENAI_MODELS = [
  {
    id: 'gpt-4o-mini',
    name: 'Luna Mini',
    description: 'Fast, reliable LUNA Mini model for daily chat, coding, research, and document generation.',
    tier: 'standard',
    supportsThinking: false,
    supportsSearch: true,
  },
  {
    id: 'gpt-4o',
    name: 'Luna Pro',
    description: 'Flagship LUNA Pro model for complex reasoning, coding, vision, and synthesis.',
    tier: 'pro',
    supportsThinking: false,
    supportsSearch: true,
  },
] as const;

export function normalizeApiKey(raw?: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/^(OPENAI_API_KEY(?:_\d+)?|OPENAI_KEY|CHATGPT_API_KEY(?:_\d+)?|GEMINI_API_KEY(?:_\d+)?|GOOGLE_API_KEY|GROQ_API_KEY(?:_\d+)?|Groq_Api)\s*=\s*/i, '')
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  if (
    !cleaned ||
    cleaned === 'MY_OPENAI_API_KEY' ||
    cleaned === 'MY_GEMINI_API_KEY' ||
    cleaned === 'MY_GROQ_API_KEY' ||
    /^MY_[A-Z0-9_]+$/.test(cleaned)
  ) {
    return '';
  }
  return cleaned;
}

export function parseApiKeyList(...rawValues: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawValues) {
    if (!raw) continue;
    for (const part of raw.split(/[\r\n,;]+/)) {
      const normalizedPart = normalizeApiKey(part);
      if (!normalizedPart) continue;
      const subParts = /\s+(?:sk-|gsk_|AIza)/i.test(normalizedPart)
        ? normalizedPart.split(/\s+/)
        : [normalizedPart];
      for (const sub of subParts) {
        const cleaned = normalizeApiKey(sub);
        if (cleaned && !seen.has(cleaned)) {
          seen.add(cleaned);
          out.push(cleaned);
        }
      }
    }
  }
  return out;
}

export function isOpenAiModel(modelId?: string): boolean {
  return modelId === 'gpt-4o-mini' || modelId === 'gpt-4o';
}

export function resolveOpenAiModel(modelId?: string): 'gpt-4o-mini' | 'gpt-4o' {
  return modelId === 'gpt-4o' ? 'gpt-4o' : 'gpt-4o-mini';
}

const OPENAI_AUTH_REJECTED_TTL_MS = 15 * 60 * 1000;
const OPENAI_QUOTA_REJECTED_TTL_MS = 15 * 60 * 1000;
const OPENAI_TRANSIENT_REJECTED_TTL_MS = 30 * 1000;
const rejectedOpenAiKeys = new Map<
  string,
  { until: number; authDead: boolean; quotaDead?: boolean }
>();
let lastOpenAiFailureCategory:
  | 'none'
  | 'auth_error'
  | 'quota_exceeded'
  | 'rate_limited'
  | 'timeout'
  | 'error' = 'none';
let lastOpenAiErrorDetail = '';

export function isOpenAiAuthOrQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('OpenAI 401') ||
    raw.includes('OpenAI 403') ||
    raw.includes('invalid_api_key') ||
    raw.includes('Incorrect API key') ||
    raw.includes('insufficient_quota') ||
    raw.includes('credit_balance_exhausted') ||
    raw.includes('You have no credits remaining') ||
    raw.includes('billing_hard_limit_reached') ||
    raw.includes('account_deactivated') ||
    raw.includes('You must provide an API key')
  );
}

export function markOpenAiKeyRejected(rawKey: string | undefined, err: unknown): void {
  const cleaned = normalizeApiKey(rawKey);
  if (!cleaned) return;
  const raw = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  const maskedDetail = raw.replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***').slice(0, 240);
  lastOpenAiErrorDetail = maskedDetail;
  console.warn('[OpenAIKeyNotice]', maskedDetail);

  if (
    raw.includes('insufficient_quota') ||
    raw.includes('credit_balance_exhausted') ||
    raw.includes('You have no credits remaining') ||
    raw.includes('billing_hard_limit_reached') ||
    raw.includes('exceeded your current quota')
  ) {
    lastOpenAiFailureCategory = 'quota_exceeded';
    rejectedOpenAiKeys.set(cleaned, {
      until: Date.now() + OPENAI_QUOTA_REJECTED_TTL_MS,
      authDead: false,
      quotaDead: true,
    });
  } else if (isOpenAiAuthOrQuotaError(err)) {
    lastOpenAiFailureCategory = 'auth_error';
    rejectedOpenAiKeys.set(cleaned, {
      until: Date.now() + OPENAI_AUTH_REJECTED_TTL_MS,
      authDead: true,
    });
  } else if (/OpenAI 429/.test(raw)) {
    lastOpenAiFailureCategory = 'rate_limited';
    rejectedOpenAiKeys.set(cleaned, {
      until: Date.now() + OPENAI_TRANSIENT_REJECTED_TTL_MS,
      authDead: false,
    });
  } else if (
    name === 'TimeoutError' ||
    /timed out|timeout|fetch failed|ECONNRESET|ETIMEDOUT/i.test(raw)
  ) {
    lastOpenAiFailureCategory = 'timeout';
    rejectedOpenAiKeys.set(cleaned, {
      until: Date.now() + OPENAI_TRANSIENT_REJECTED_TTL_MS,
      authDead: false,
    });
  } else {
    lastOpenAiFailureCategory = 'error';
    rejectedOpenAiKeys.set(cleaned, {
      until: Date.now() + OPENAI_TRANSIENT_REJECTED_TTL_MS,
      authDead: false,
    });
  }
}

export function getOpenAiFailureCategory(): string {
  return lastOpenAiFailureCategory;
}

export function getLastOpenAiErrorDetail(): string {
  return lastOpenAiErrorDetail;
}

export function isOpenAiKeyUsable(rawKey?: string): boolean {
  const cleaned = normalizeApiKey(rawKey);
  if (!cleaned) return false;
  const entry = rejectedOpenAiKeys.get(cleaned);
  if (entry && entry.until > Date.now()) {
    return false;
  }
  if (entry) {
    rejectedOpenAiKeys.delete(cleaned);
  }
  return true;
}

export function getActiveOpenAiKeys(keys: string[]): string[] {
  const now = Date.now();
  const active: string[] = [];
  for (const k of keys) {
    const cleaned = normalizeApiKey(k);
    if (!cleaned) continue;
    const entry = rejectedOpenAiKeys.get(cleaned);
    if (!entry || entry.until <= now) {
      if (entry) rejectedOpenAiKeys.delete(cleaned);
      active.push(cleaned);
    }
  }
  return active;
}

export function getUsableOpenAiKeys(keys: string[]): string[] {
  const now = Date.now();
  const active: string[] = [];
  const transientFallback: string[] = [];
  for (const k of keys) {
    const cleaned = normalizeApiKey(k);
    if (!cleaned) continue;
    const entry = rejectedOpenAiKeys.get(cleaned);
    if (!entry || entry.until <= now) {
      if (entry) rejectedOpenAiKeys.delete(cleaned);
      active.push(cleaned);
    } else if (!entry.authDead && !entry.quotaDead) {
      transientFallback.push(cleaned);
    }
  }
  return active.length > 0 ? active : transientFallback;
}

function buildOpenAiHttpError(status: number, rawBody: string, fallbackText?: string): Error {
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
  const masked = cleanMessage.replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***');
  return new Error(`OpenAI ${status}${code ? ` (${code})` : ''}: ${masked}`);
}

type ContentPart = {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
};

type GeminiLikeContent =
  | string
  | { role?: string; parts?: ContentPart[] }
  | Array<{ role?: string; parts?: ContentPart[] }>;

type OpenAiMessageContent =
  | string
  | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant';
  content: OpenAiMessageContent;
}

function convertPartsToOpenAiContent(parts: ContentPart[]): OpenAiMessageContent {
  const hasImages = parts.some((p) => p.inlineData?.mimeType?.startsWith('image/') && p.inlineData?.data);
  if (!hasImages) {
    return parts
      .map((p) => {
        if (typeof p.text === 'string') return p.text;
        if (p.inlineData?.mimeType) {
          return `[Attached binary file: ${p.inlineData.mimeType}]`;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n\n');
  }

  const blocks: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [];
  for (const p of parts) {
    if (typeof p.text === 'string' && p.text) {
      blocks.push({ type: 'text', text: p.text });
    } else if (p.inlineData?.data && p.inlineData?.mimeType?.startsWith('image/')) {
      blocks.push({
        type: 'image_url',
        image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` },
      });
    } else if (p.inlineData?.mimeType) {
      blocks.push({ type: 'text', text: `[Attached binary file: ${p.inlineData.mimeType}]` });
    }
  }
  return blocks.length > 0 ? blocks : '';
}

export function toOpenAiMessages(
  contents: GeminiLikeContent,
  systemInstruction?: string,
): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [];
  if (systemInstruction?.trim()) {
    messages.push({ role: 'system', content: systemInstruction.trim() });
  }

  if (typeof contents === 'string') {
    messages.push({ role: 'user', content: contents });
    return messages;
  }

  const items = Array.isArray(contents) ? contents : [contents];
  for (const item of items) {
    const role: 'user' | 'assistant' = item.role === 'model' || item.role === 'assistant' ? 'assistant' : 'user';
    const parts = Array.isArray(item.parts) ? item.parts : [];
    const converted = convertPartsToOpenAiContent(parts);
    if (typeof converted === 'string' && !converted.trim()) continue;
    messages.push({
      role,
      content: converted,
    });
  }
  if (messages.length === 0 || (messages.length === 1 && messages[0].role === 'system')) {
    messages.push({ role: 'user', content: 'Hello' });
  }
  return messages;
}

export function schemaToCompactHint(schema: unknown): string {
  if (!schema || typeof schema !== 'object') return '';
  const s = schema as {
    type?: unknown;
    properties?: Record<string, unknown>;
    items?: unknown;
    required?: string[];
  };
  const typeStr = String(s.type || '').toUpperCase();
  if (typeStr === 'OBJECT' && s.properties) {
    const entries = Object.entries(s.properties).map(
      ([k, v]) => `"${k}": ${schemaToCompactHint(v) || '"string"'}`,
    );
    return `{ ${entries.join(', ')} }`;
  }
  if (typeStr === 'ARRAY') {
    return `[${schemaToCompactHint(s.items) || '"string"'}]`;
  }
  if (typeStr === 'NUMBER' || typeStr === 'INTEGER') return '0';
  if (typeStr === 'BOOLEAN') return 'true';
  return '"string"';
}

function combineSignals(signal?: AbortSignal, timeoutMs = 90000): AbortSignal {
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

export async function callOpenAiChatCompletion(opts: {
  apiKey: string;
  model?: string;
  contents: GeminiLikeContent;
  systemInstruction?: string;
  jsonMode?: boolean;
  responseSchema?: unknown;
  signal?: AbortSignal;
}): Promise<{ text: string; modelUsed: string }> {
  const apiKey = normalizeApiKey(opts.apiKey);
  const model = resolveOpenAiModel(opts.model);
  let sys = opts.systemInstruction || '';
  if (opts.jsonMode) {
    const hint = opts.responseSchema ? schemaToCompactHint(opts.responseSchema) : '';
    const suffix = hint
      ? `\n\nRespond ONLY with a valid JSON object matching this exact schema:\n${hint}`
      : '\n\nRespond strictly with valid JSON only.';
    sys = `${sys}${suffix}`.trim();
  }

  const body: Record<string, unknown> = {
    model,
    messages: toOpenAiMessages(opts.contents, sys),
  };
  if (opts.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const timeoutMs = model === 'gpt-4o-mini' ? 22000 : 35000;
  let res: Response;
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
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
      markOpenAiKeyRejected(apiKey, err);
    }
    throw err;
  }

  const rawText = await res.text();
  if (!res.ok) {
    const err = buildOpenAiHttpError(res.status, rawText, res.statusText);
    markOpenAiKeyRejected(apiKey, err);
    throw err;
  }

  const parsed = JSON.parse(rawText) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return {
    text: parsed.choices?.[0]?.message?.content || '',
    modelUsed: model,
  };
}

export async function openOpenAiChatStream(opts: {
  apiKey: string;
  model?: string;
  contents: GeminiLikeContent;
  systemInstruction?: string;
  signal?: AbortSignal;
}): Promise<{ chunks: AsyncIterable<{ text?: string }>; modelUsed: string }> {
  const apiKey = normalizeApiKey(opts.apiKey);
  const model = resolveOpenAiModel(opts.model);
  const handshakeTimeoutMs = model === 'gpt-4o-mini' ? 10000 : 14000;

  const handshakeController = new AbortController();
  const handshakeTimer = setTimeout(() => {
    handshakeController.abort(new Error(`OpenAI stream handshake timed out after ${handshakeTimeoutMs}ms`));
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
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: handshakeController.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: true,
        messages: toOpenAiMessages(opts.contents, opts.systemInstruction),
      }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      const err = buildOpenAiHttpError(res.status, errText, res.statusText);
      markOpenAiKeyRejected(apiKey, err);
      throw err;
    }

    reader = res.body.getReader();
    firstRead = await reader.read();
  } catch (err) {
    if (!opts.signal?.aborted) {
      const mapped = handshakeController.signal.aborted && !opts.signal?.aborted
        ? new Error(`OpenAI stream handshake timed out after ${handshakeTimeoutMs}ms`)
        : err;
      markOpenAiKeyRejected(apiKey, mapped);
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
}

export async function callOpenAiImageGeneration(opts: {
  apiKey: string;
  prompt: string;
  aspectRatio?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const size =
    opts.aspectRatio === '16:9'
      ? '1792x1024'
      : opts.aspectRatio === '3:4'
        ? '1024x1792'
        : '1024x1024';

  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    signal: combineSignals(opts.signal, 60000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${normalizeApiKey(opts.apiKey)}`,
    },
    body: JSON.stringify({
      model: 'dall-e-3',
      prompt: opts.prompt,
      size,
      n: 1,
      response_format: 'b64_json',
    }),
  });

  const rawText = await res.text();
  if (!res.ok) {
    const err = buildOpenAiHttpError(res.status, rawText, res.statusText);
    markOpenAiKeyRejected(opts.apiKey, err);
    throw err;
  }
  const parsed = JSON.parse(rawText) as { data?: Array<{ b64_json?: string; url?: string }> };
  const b64 = parsed.data?.[0]?.b64_json;
  if (b64) return `data:image/png;base64,${b64}`;
  const url = parsed.data?.[0]?.url;
  if (url) return url;
  throw new Error('OpenAI image generation returned no image data.');
}

export async function callOpenAiTranscribe(opts: {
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
  form.append('model', 'whisper-1');
  if (opts.language && opts.language !== 'auto' && /^[a-z]{2}$/i.test(opts.language)) {
    form.append('language', opts.language.toLowerCase());
  }

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    signal: combineSignals(opts.signal, 45000),
    headers: {
      Authorization: `Bearer ${normalizeApiKey(opts.apiKey)}`,
    },
    body: form,
  });

  const rawText = await res.text();
  if (!res.ok) {
    const err = buildOpenAiHttpError(res.status, rawText, res.statusText);
    markOpenAiKeyRejected(opts.apiKey, err);
    throw err;
  }
  const parsed = JSON.parse(rawText) as { text?: string };
  return (parsed.text || '').trim();
}

export async function callOpenAiTts(opts: {
  apiKey: string;
  text: string;
  voiceName?: string;
  signal?: AbortSignal;
}): Promise<{ base64Audio: string; mimeType: string }> {
  const voiceMap: Record<string, string> = {
    Puck: 'echo',
    Charon: 'onyx',
    Kore: 'nova',
    Fenrir: 'fable',
    Zephyr: 'shimmer',
  };
  const voice = voiceMap[opts.voiceName || ''] || 'alloy';

  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    signal: combineSignals(opts.signal, 45000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${normalizeApiKey(opts.apiKey)}`,
    },
    body: JSON.stringify({
      model: 'tts-1',
      input: opts.text.slice(0, 4096),
      voice,
      response_format: 'mp3',
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = buildOpenAiHttpError(res.status, errText, res.statusText);
    markOpenAiKeyRejected(opts.apiKey, err);
    throw err;
  }

  const arr = new Uint8Array(await res.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize));
  }
  return {
    base64Audio: btoa(binary),
    mimeType: 'audio/mpeg',
  };
}
