import JSZip from 'jszip';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import firebaseConfig from './firebase-applet-config.json';
import firebaseJson from './firebase.json';
import {
  generateEdgeDocxBytes,
  generateEdgePdfBytes,
  generateEdgePptxBytes,
  generateEdgeXlsxBytes,
  type EdgeDocumentSpec,
  type EdgePresentationSpec,
  type EdgeSpreadsheetSpec,
} from './server/edgeDocGenerator.ts';
import {
  formatDeckForSlideSpeak,
  SLIDESPEAK_ALLOWED_TEMPLATES,
  SLIDESPEAK_ALLOWED_TONES,
} from './src/lib/slidespeak.ts';

import {
  OPENAI_MODELS,
  callOpenAiChatCompletion,
  callOpenAiTranscribe,
  callOpenAiTts,
  getActiveOpenAiKeys,
  getLastOpenAiErrorDetail,
  getOpenAiFailureCategory,
  getUsableOpenAiKeys,
  isOpenAiAuthOrQuotaError,
  isOpenAiModel,
  normalizeApiKey,
  openOpenAiChatStream,
  parseApiKeyList,
  resolveOpenAiModel,
} from './server/openai.ts';
import {
  GROQ_MODELS,
  callGroqChatCompletion,
  callGroqTranscribe,
  contentsHasImages,
  fetchGroqModelIds,
  getActiveGroqKeys,
  getGroqFailureCategory,
  getLastGroqErrorDetail,
  getUsableGroqKeys,
  isGroqAuthOrQuotaError,
  isGroqModel,
  openGroqChatStream,
  parseGroqApiKeysFromEnv,
  resolveGroqModel,
} from './server/groq.ts';

interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: Fetcher;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  GEMINI_API_KEY_2?: string;
  GEMINI_API_KEY_3?: string;
  GOOGLE_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENAI_API_KEYS?: string;
  OPENAI_API_KEY_2?: string;
  OPENAI_API_KEY_3?: string;
  OPENAI_API_KEY_4?: string;
  OPENAI_KEY?: string;
  CHATGPT_API_KEY?: string;
  CHATGPT_API_KEYS?: string;
  GROQ_API_KEY?: string;
  GROQ_API_KEYS?: string;
  GROQ_API_KEY_2?: string;
  GROQ_API_KEY_3?: string;
  Groq_Api?: string;
  SLIDESPEAK_API_KEY?: string;
  APP_URL?: string;
  NODE_BACKEND_URL?: string;
  [key: string]: unknown;
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

interface HostedSiteFile {
  path: string;
  language: 'html' | 'css' | 'javascript' | 'json' | 'text';
  content: string;
}

interface HostedSiteRecord {
  slug: string;
  title: string;
  description: string;
  customDomain?: string;
  siteType?: string;
  files: HostedSiteFile[];
  updatedAt: string;
}

interface SlideSpec {
  id: string;
  layout:
    | 'cover'
    | 'agenda'
    | 'two-column'
    | 'comparison'
    | 'timeline'
    | 'chart-data'
    | 'metrics'
    | 'conclusion';
  title: string;
  subtitle?: string;
  bullets?: string[];
  leftTitle?: string;
  leftPoints?: string[];
  rightTitle?: string;
  rightPoints?: string[];
  metrics?: Array<{ label: string; value: string; note?: string }>;
  chart?: {
    title: string;
    type?: 'bar' | 'line' | 'pie';
    labels: string[];
    values: number[];
  };
  visualNote?: string;
  speakerNotes?: string;
}

interface PresentationSpec {
  title: string;
  subtitle?: string;
  theme: 'corporate' | 'academic' | 'minimalist' | 'modern' | 'creative' | 'educational' | 'scientific';
  language?: string;
  audience?: string;
  objective?: string;
  slides: SlideSpec[];
  sources?: Array<{ title: string; uri: string }>;
}

interface DocumentSection {
  heading: string;
  body: string;
  bullets?: string[];
  imageQuery?: string;
  table?: {
    headers: string[];
    rows: string[][];
  };
  chart?: {
    title: string;
    labels: string[];
    values: number[];
    unit?: string;
  };
  image?: {
    imageUrl?: string;
    thumbnailUrl?: string;
    dataUrl?: string;
    caption?: string;
    sourceUrl?: string;
  };
}

interface DocumentSpec {
  title: string;
  subtitle?: string;
  author?: string;
  docType?: string;
  language?: string;
  executiveSummary?: string;
  hideLunaBranding?: boolean;
  sections: DocumentSection[];
  sources?: Array<{ title: string; uri: string }>;
}

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const ADMIN_EMAIL = 'nity.sama@gmail.com';
const SUPPORTED_MODELS = [
  ...OPENAI_MODELS,
  ...GROQ_MODELS,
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

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

const sitesBySlug = new Map<string, HostedSiteRecord>();
const slugByDomain = new Map<string, string>();
const workerStartedAt = Date.now();

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  return uint8ToBase64(new TextEncoder().encode(text));
}

function base64ToUint8(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64ToUtf8(base64: string): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(base64ToUint8(base64));
}

async function readJsonBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

async function verifyFirebaseToken(authHeader: string | null): Promise<VerifiedUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ') || !firebaseConfig.projectId) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      audience: firebaseConfig.projectId,
    });
    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    const emailVerified = payload.email_verified === true;
    const name = typeof payload.name === 'string' ? payload.name : undefined;
    if (!uid) return null;
    return { uid, email, emailVerified, name };
  } catch {
    return null;
  }
}

function extractGoogleBearerToken(authHeader: string | null): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 16 || /\s/.test(token)) return null;
  return token;
}

const geminiKeyCooldowns = new Map<string, { until: number; authDead: boolean }>();
const geminiModelDailyQuota = new Map<string, number>();
const GEMINI_DAILY_QUOTA_TTL_MS = 15 * 60 * 1000;

function getGeminiModelQuotaKey(rawKey: string | undefined, modelId: string): string {
  const cleaned = normalizeApiKey(rawKey);
  return cleaned ? `${cleaned}::${modelId}` : '';
}

function markGeminiModelDailyQuota(rawKey: string | undefined, modelId: string): void {
  const quotaKey = getGeminiModelQuotaKey(rawKey, modelId);
  if (!quotaKey) return;
  geminiModelDailyQuota.set(quotaKey, Date.now() + GEMINI_DAILY_QUOTA_TTL_MS);
}

function isGeminiModelQuotaExhausted(rawKey: string | undefined, modelId: string): boolean {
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

function isLikelyWorkerSystemEnvName(envName: string): boolean {
  return /^(?:FIREBASE|GOOGLE_CLOUD|GCLOUD|GCP|CLOUD|CF_|ASSETS|APP_URL|NODE_BACKEND_URL)/i.test(
    envName,
  );
}

function getWorkerGeminiKeys(env: WorkerEnv): string[] {
  const dynamicExtraKeys: Array<string | undefined> = [];
  for (const [envName, envVal] of Object.entries(env)) {
    if (typeof envVal !== 'string' || !envVal || isLikelyWorkerSystemEnvName(envName)) continue;
    const isGeminiName = /^(?:GEMINI|GOOGLE_?GEMINI)(?:_?API)?_?KEYS?(?:_[A-Z0-9_]+)?$/i.test(envName);
    const trimmed = envVal.trim().replace(/^["']|["']$/g, '');
    const looksLikeGoogleKey = /^AIza[0-9A-Za-z_-]{20,}/.test(trimmed);
    if (
      (isGeminiName || (looksLikeGoogleKey && /KEY|API|GEMINI|GOOGLE|LUNA/i.test(envName))) &&
      !['GEMINI_API_KEY', 'GEMINI_API_KEYS', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY_3', 'GOOGLE_API_KEY'].includes(
        envName,
      )
    ) {
      dynamicExtraKeys.push(envVal);
    }
  }
  return parseApiKeyList(
    env.GEMINI_API_KEY,
    env.GEMINI_API_KEYS,
    env.GEMINI_API_KEY_2,
    env.GEMINI_API_KEY_3,
    env.GOOGLE_API_KEY,
    ...dynamicExtraKeys,
  );
}

function getWorkerOpenAiKeys(env: WorkerEnv): string[] {
  const dynamicExtraKeys: Array<string | undefined> = [];
  for (const [envName, envVal] of Object.entries(env)) {
    if (typeof envVal !== 'string' || !envVal || isLikelyWorkerSystemEnvName(envName)) continue;
    const isOpenAiName = /^(?:OPEN_?AI|CHATGPT|GPT)(?:_?API)?_?KEYS?(?:_[A-Z0-9_]+)?$/i.test(envName);
    const trimmed = envVal.trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '');
    const looksLikeOpenAiKey =
      /^sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{16,}/.test(trimmed) && !/^sk-(?:ant|or)-/i.test(trimmed);
    if (
      (isOpenAiName || (looksLikeOpenAiKey && !/ANTHROPIC|CLAUDE|OPENROUTER/i.test(envName))) &&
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
    env.OPENAI_API_KEY,
    env.OPENAI_API_KEYS,
    env.OPENAI_API_KEY_2,
    env.OPENAI_API_KEY_3,
    env.OPENAI_API_KEY_4,
    env.OPENAI_KEY,
    env.CHATGPT_API_KEY,
    env.CHATGPT_API_KEYS,
    ...dynamicExtraKeys,
  );
}

function getWorkerGroqKeys(env: WorkerEnv): string[] {
  const stringEnv: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'string') stringEnv[k] = v;
  }
  return parseGroqApiKeysFromEnv(stringEnv);
}

function getWorkerDetectedAiEnvSummary(env: WorkerEnv): Array<{ envName: string; provider: string }> {
  const results: Array<{ envName: string; provider: string }> = [];
  for (const [envName, envVal] of Object.entries(env)) {
    if (typeof envVal !== 'string' || !envVal || isLikelyWorkerSystemEnvName(envName)) continue;
    const trimmed = normalizeApiKey(envVal);
    if (!trimmed) continue;
    let provider = '';
    if (/^AIza/.test(trimmed) || /GEMINI|GOOGLE_API_KEY/i.test(envName)) {
      provider = 'gemini';
    } else if (/^gsk_/i.test(trimmed) || /GROQ/i.test(envName)) {
      provider = 'groq';
    } else if (/^sk-/i.test(trimmed) || /OPEN_?AI|CHATGPT|\bGPT\b/i.test(envName)) {
      provider = 'openai';
    } else if (/API_?KEY|AI_?KEY/i.test(envName)) {
      provider = 'other';
    }
    if (provider) results.push({ envName, provider });
  }
  return results;
}

function isGeminiAuthError(err: unknown): boolean {
  const status = err instanceof ApiError ? err.status : 0;
  const raw = err instanceof Error ? err.message : String(err);
  return (
    status === 401 ||
    status === 403 ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key not valid') ||
    raw.includes('PERMISSION_DENIED')
  );
}

function markGeminiKeyFailed(rawKey: string | undefined, err: unknown, modelId?: string): void {
  const cleaned = normalizeApiKey(rawKey);
  if (!cleaned) return;
  const status = err instanceof ApiError ? err.status : 0;
  const raw = err instanceof Error ? err.message : String(err);
  if (isGeminiAuthError(err)) {
    geminiKeyCooldowns.set(cleaned, { until: Date.now() + 24 * 60 * 60 * 1000, authDead: true });
  } else if (isDailyQuotaError(err)) {
    if (modelId) {
      markGeminiModelDailyQuota(cleaned, modelId);
    } else {
      geminiKeyCooldowns.set(cleaned, { until: Date.now() + 5 * 60 * 1000, authDead: false });
    }
  } else if (status === 429 || raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    geminiKeyCooldowns.set(cleaned, { until: Date.now() + 60 * 1000, authDead: false });
  } else {
    geminiKeyCooldowns.set(cleaned, { until: Date.now() + 15 * 1000, authDead: false });
  }
}

function getUsableGeminiKeys(env: WorkerEnv): string[] {
  const keys = getWorkerGeminiKeys(env);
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

function hasUsableGeminiKey(env: WorkerEnv): boolean {
  return getUsableGeminiKeys(env).length > 0;
}

function hasUsableOpenAiKey(env: WorkerEnv): boolean {
  return getUsableOpenAiKeys(getWorkerOpenAiKeys(env)).length > 0;
}

function hasUsableGroqKey(env: WorkerEnv): boolean {
  return getUsableGroqKeys(getWorkerGroqKeys(env)).length > 0;
}

function detectPromptLanguage(text?: string): string {
  if (!text) return 'auto';
  if (/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text)) return 'ar';
  return 'auto';
}

function getDefaultInternalModel(env: WorkerEnv): string {
  if (hasUsableGroqKey(env)) return 'openai/gpt-oss-20b';
  if (hasUsableOpenAiKey(env)) return 'gpt-4o-mini';
  if (hasUsableGeminiKey(env)) return 'gemini-3.1-flash-lite';
  return 'openai/gpt-oss-20b';
}

function resolveModel(requestedModel: string | undefined, env?: WorkerEnv): string {
  if (requestedModel === 'gpt-4o') return 'gpt-4o';
  if (requestedModel === 'gpt-4o-mini') return 'gpt-4o-mini';
  if (isGroqModel(requestedModel)) return resolveGroqModel(requestedModel);
  if (requestedModel === 'gemini-4-hydrogen') return 'gemini-4-hydrogen';
  if (requestedModel === 'gemini-3.1-flash-lite') return 'gemini-3.1-flash-lite';
  return env ? getDefaultInternalModel(env) : 'openai/gpt-oss-20b';
}

function buildThinkingConfig(
  modelId: string,
  requestedLevel?: string,
): Record<string, unknown> {
  const upper = (requestedLevel || '').toUpperCase();
  if (modelId === 'gemini-4-hydrogen') {
    const safeLevel =
      upper === 'MEDIUM'
        ? 'MEDIUM'
        : upper === 'HIGH'
          ? 'HIGH'
          : upper === 'XHIGH'
            ? 'XHIGH'
            : 'LOW';
    return { thinkingConfig: { thinkingLevel: safeLevel } };
  }
  if (!upper || upper === 'MINIMAL') {
    return {};
  }
  const safeLiteLevel = upper === 'LOW' ? 'LOW' : upper === 'MEDIUM' ? 'MEDIUM' : 'HIGH';
  return { thinkingConfig: { thinkingLevel: safeLiteLevel } };
}

class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isTransientError(err: unknown): boolean {
  if (err instanceof ApiError && (err.status === 503 || err.status === 502 || err.status === 504 || err.status === 429)) {
    return true;
  }
  const raw = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  return (
    raw.includes('503') ||
    raw.includes('502') ||
    raw.includes('504') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('Service Unavailable') ||
    raw.includes('high demand') ||
    raw.includes('overloaded') ||
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('ECONNRESET') ||
    raw.includes('ETIMEDOUT') ||
    raw.includes('fetch failed') ||
    raw.includes('timed out') ||
    raw.includes('This operation was aborted') ||
    name === 'TimeoutError'
  );
}

function extractReadableMessage(raw: string): string {
  let current = raw.replace(/^(?:OpenAI|Groq)\s+\d+(?:\s*\([^)]+\))?:\s*/i, '').trim();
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

function formatGeminiError(err: unknown): { status: number; message: string; code: string } {
  if (
    err instanceof ApiError &&
    (err.code === 'MISSING_API_KEY' ||
      err.code === 'GOOGLE_SLIDES_ERROR' ||
      err.code === 'GOOGLE_DRIVE_ERROR')
  ) {
    return { status: err.status, message: err.message, code: err.code };
  }
  const raw = err instanceof Error ? err.message : String(err);
  const errName = err instanceof Error ? err.name : '';
  const clean = extractReadableMessage(raw)
    .replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***')
    .replace(/gsk_[A-Za-z0-9_-]{6,}/g, 'gsk_***');
  const statusHint = err instanceof ApiError ? err.status : 0;

  if (
    errName === 'AbortError' ||
    errName === 'TimeoutError' ||
    raw.includes('This operation was aborted') ||
    raw.includes('timed out')
  ) {
    return {
      status: 504,
      code: 'REQUEST_TIMEOUT',
      message: 'The AI request timed out while waiting for a response. Please retry.',
    };
  }

  if (
    raw.includes('invalid_api_key') ||
    raw.includes('Invalid API Key') ||
    raw.includes('Incorrect API key') ||
    raw.includes('OpenAI 401') ||
    raw.includes('OpenAI 403') ||
    raw.includes('Groq 401') ||
    raw.includes('Groq 403')
  ) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message: clean
        ? `AI provider access error: ${clean}`
        : 'AI API access requires a valid API key configured in Worker Variables and Secrets.',
    };
  }
  if (statusHint === 403 || statusHint === 401 || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message: 'AI API access requires a valid API key configured in Worker Variables and Secrets.',
    };
  }
  if (raw.includes('insufficient_quota')) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message: clean || 'OpenAI API quota exceeded. Check billing and usage limits on your OpenAI account.',
    };
  }
  if (statusHint === 429 || raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message: isDailyQuotaError(err)
        ? 'Daily free-tier API request limit reached. Please wait for the quota reset or select a billing-enabled API key in Settings > Secrets.'
        : 'API rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  if (statusHint === 503 || raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      code: 'MODEL_BUSY',
      message: 'The AI model is temporarily experiencing high demand. Please retry in a few seconds.',
    };
  }
  if (statusHint === 404 || raw.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: 'Requested AI model is unavailable.',
    };
  }
  return {
    status: statusHint >= 400 && statusHint < 600 ? statusHint : 500,
    code: 'AI_ERROR',
    message: clean || 'An unexpected error occurred while processing the AI request.',
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function createAttemptSignal(timeoutMs: number): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  disarmTimeout: () => void;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`AI request timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    disarmTimeout: () => clearTimeout(timer),
    cleanup: () => clearTimeout(timer),
  };
}

interface WorkerGeminiFallbackOptions {
  allowThirdRetry?: boolean;
  apiKeyHint?: string;
  preferPrimaryRetryOnly?: boolean;
  handshakeTimeoutMs?: number;
}

async function withGeminiFallback<T>(
  primaryModel: string,
  fn: (modelToUse: string, attemptNumber: number) => Promise<T>,
  optsOrRetry: boolean | WorkerGeminiFallbackOptions = true,
): Promise<{ result: T; modelUsed: string }> {
  const opts: WorkerGeminiFallbackOptions =
    typeof optsOrRetry === 'boolean' ? { allowThirdRetry: optsOrRetry } : optsOrRetry;
  const allowThirdRetry = opts.allowThirdRetry ?? true;
  const apiKeyHint = opts.apiKeyHint;
  const preferPrimaryRetryOnly = Boolean(opts.preferPrimaryRetryOnly);

  const secondaryModel =
    primaryModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  const primaryExhausted = isGeminiModelQuotaExhausted(apiKeyHint, primaryModel);
  const secondaryExhausted = isGeminiModelQuotaExhausted(apiKeyHint, secondaryModel);

  let primaryError: unknown;
  let secondaryError: unknown;

  if (primaryExhausted && !secondaryExhausted) {
    try {
      const result = await fn(secondaryModel, 1);
      return { result, modelUsed: secondaryModel };
    } catch (err) {
      if (isDailyQuotaError(err)) markGeminiModelDailyQuota(apiKeyHint, secondaryModel);
      throw err;
    }
  }

  try {
    const result = await fn(primaryModel, 1);
    return { result, modelUsed: primaryModel };
  } catch (err) {
    primaryError = err;
    if (isDailyQuotaError(err)) {
      markGeminiModelDailyQuota(apiKeyHint, primaryModel);
    }
    if (!isTransientError(err)) throw err;
  }

  if (preferPrimaryRetryOnly) {
    if (!isDailyQuotaError(primaryError)) {
      await sleep(60);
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
      await sleep(60);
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

  if (!secondaryExhausted) {
    await sleep(60);
    try {
      const result = await fn(secondaryModel, 2);
      return { result, modelUsed: secondaryModel };
    } catch (err) {
      secondaryError = err;
      if (isDailyQuotaError(err)) {
        markGeminiModelDailyQuota(apiKeyHint, secondaryModel);
      }
      if (!isTransientError(err)) throw err;
    }
  }

  const retryModel = allowThirdRetry
    ? !isDailyQuotaError(primaryError)
      ? primaryModel
      : secondaryError && !isDailyQuotaError(secondaryError)
        ? secondaryModel
        : null
    : null;

  if (retryModel) {
    await sleep(180);
    try {
      const result = await fn(retryModel, 3);
      return { result, modelUsed: retryModel };
    } catch (err) {
      if (isDailyQuotaError(err)) markGeminiModelDailyQuota(apiKeyHint, retryModel);
      if (retryModel === primaryModel) primaryError = err;
      else secondaryError = err;
    }
  }

  throw primaryError || secondaryError;
}

function withWorkerTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`AI stream handshake timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function withGeminiStreamFallback(
  primaryModel: string,
  openStream: (modelToUse: string, attemptSignal?: AbortSignal) => Promise<Response>,
  optsOrRetry: boolean | WorkerGeminiFallbackOptions = true,
): Promise<{
  reader: ReadableStreamDefaultReader<Uint8Array>;
  firstValue?: Uint8Array;
  modelUsed: string;
}> {
  const opts: WorkerGeminiFallbackOptions =
    typeof optsOrRetry === 'boolean' ? { allowThirdRetry: optsOrRetry } : optsOrRetry;

  const { result, modelUsed } = await withGeminiFallback(
    primaryModel,
    async (modelToUse, attemptNumber) => {
      const handshakeMs =
        opts.handshakeTimeoutMs ??
        (modelToUse === 'gemini-4-hydrogen'
          ? 20000
          : opts.preferPrimaryRetryOnly
            ? attemptNumber === 1
              ? 6500
              : 12000
            : 12000);
      const attempt = createAttemptSignal(handshakeMs);
      try {
        const res = await withWorkerTimeout(
          (async () => {
            const streamRes = await openStream(modelToUse, attempt.signal);
            const reader = streamRes.body!.getReader();
            const first = await reader.read();
            if (!first.done && first.value) {
              const preview = new TextDecoder().decode(first.value, { stream: true }).trim();
              if (preview.startsWith('{') && preview.includes('"error"')) {
                reader.cancel().catch(() => {});
                throw new ApiError(503, 'GEMINI_STREAM_ERROR', preview);
              }
            }
            return {
              reader,
              firstValue: first.done ? undefined : first.value,
            };
          })(),
          handshakeMs + 250,
        );
        attempt.disarmTimeout();
        return res;
      } catch (err) {
        const timedOut = attempt.didTimeout();
        attempt.cleanup();
        if (timedOut) {
          throw new Error(`AI stream handshake timed out after ${handshakeMs}ms`);
        }
        throw err;
      }
    },
    opts,
  );
  return {
    reader: result.reader,
    firstValue: result.firstValue,
    modelUsed,
  };
}

interface GeminiCandidatePart {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType?: string; data?: string };
}

interface GeminiCandidate {
  content?: { parts?: GeminiCandidatePart[] };
  groundingMetadata?: {
    groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
  };
}

interface GeminiResponsePayload {
  candidates?: GeminiCandidate[];
  error?: { code?: number; message?: string; status?: string };
}

function extractTextFromPayload(data: GeminiResponsePayload): string {
  const parts = data.candidates?.[0]?.content?.parts || [];
  return parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text || '')
    .join('');
}

function buildRestPayload(opts: {
  contents: unknown;
  systemInstruction?: string;
  generationConfig?: Record<string, unknown>;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    contents: Array.isArray(opts.contents)
      ? opts.contents
      : typeof opts.contents === 'string'
        ? [{ role: 'user', parts: [{ text: opts.contents }] }]
        : [opts.contents],
  };
  if (opts.systemInstruction) {
    body.systemInstruction = { parts: [{ text: opts.systemInstruction }] };
  }
  if (opts.generationConfig && Object.keys(opts.generationConfig).length > 0) {
    body.generationConfig = opts.generationConfig;
  }
  return body;
}

async function callGeminiGenerateContent(
  env: WorkerEnv,
  model: string,
  payload: Record<string, unknown>,
  explicitKey?: string,
  attemptSignal?: AbortSignal,
): Promise<GeminiResponsePayload> {
  const apiKey = (explicitKey || getUsableGeminiKeys(env)[0] || '').trim();
  if (!apiKey) {
    throw new ApiError(
      503,
      'MISSING_API_KEY',
      'GEMINI_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
    );
  }

  const res = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    signal: attemptSignal || AbortSignal.timeout(30000),
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
      'User-Agent': 'aistudio-build',
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new ApiError(res.status, 'GEMINI_HTTP_ERROR', text || `Gemini returned status ${res.status}`);
  }
  return JSON.parse(text) as GeminiResponsePayload;
}

async function runWithWorkerGeminiKeyRotation<T>(
  env: WorkerEnv,
  fn: (apiKey: string) => Promise<T>,
): Promise<T> {
  const keys = getUsableGeminiKeys(env);
  if (keys.length === 0) {
    throw new ApiError(
      503,
      'MISSING_API_KEY',
      'GEMINI_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
    );
  }
  let lastError: unknown;
  for (const key of keys) {
    try {
      return await fn(key);
    } catch (err) {
      lastError = err;
      markGeminiKeyFailed(key, err);
    }
  }
  throw lastError;
}

async function openGeminiStream(
  env: WorkerEnv,
  model: string,
  payload: Record<string, unknown>,
  explicitKey?: string,
  attemptSignal?: AbortSignal,
): Promise<Response> {
  const apiKey = (explicitKey || getUsableGeminiKeys(env)[0] || '').trim();
  if (!apiKey) {
    throw new ApiError(
      503,
      'MISSING_API_KEY',
      'GEMINI_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
    );
  }

  const res = await fetch(
    `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    {
      method: 'POST',
      signal: attemptSignal || AbortSignal.timeout(30000),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify(payload),
    },
  );

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new ApiError(
      res.status || 502,
      'GEMINI_HTTP_ERROR',
      errText || `Gemini stream returned status ${res.status}`,
    );
  }
  return res;
}

type UnifiedContentPart = {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
  [key: string]: unknown;
};

type UnifiedContent =
  | string
  | { role?: string; parts?: UnifiedContentPart[] }
  | Array<{ role?: string; parts?: UnifiedContentPart[] }>;

interface UnifiedStreamChunk {
  text?: string;
  candidates?: GeminiCandidate[];
}

async function* geminiStreamToChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  firstValue?: Uint8Array,
): AsyncGenerator<UnifiedStreamChunk> {
  const decoder = new TextDecoder();
  let buffer = '';
  let pendingFirst = firstValue;
  while (true) {
    let value: Uint8Array | undefined;
    let done = false;
    if (pendingFirst) {
      value = pendingFirst;
      pendingFirst = undefined;
    } else {
      const next = await reader.read();
      done = next.done;
      value = next.value;
    }
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;
      try {
        const payload = JSON.parse(jsonStr) as GeminiResponsePayload;
        yield {
          text: extractTextFromPayload(payload),
          candidates: payload.candidates,
        };
      } catch {
        // Ignore partial chunk JSON
      }
    }
  }
}

async function generateUnifiedTextWorker(
  env: WorkerEnv,
  opts: {
    primaryModel?: string;
    contents: UnifiedContent;
    systemInstruction?: string;
    thinkingLevel?: string;
    jsonMode?: boolean;
    responseSchema?: unknown;
  },
): Promise<{ text: string; modelUsed: string }> {
  const targetModel = resolveModel(opts.primaryModel, env);
  const openAiKeys = getUsableOpenAiKeys(getWorkerOpenAiKeys(env));
  const groqKeys = getUsableGroqKeys(getWorkerGroqKeys(env));
  const geminiKeys = getUsableGeminiKeys(env);
  const hasImages = contentsHasImages(opts.contents);

  const hasAltTextProvider = !hasImages && (groqKeys.length > 0 || openAiKeys.length > 0);
  const callGeminiWithKey = async (
    geminiModel: string,
    apiKey: string,
    attemptNumber = 1,
    overrideThinking?: string,
  ) => {
    const attemptTimeoutMs = opts.jsonMode
      ? geminiModel === 'gemini-4-hydrogen'
        ? 22000
        : 15000
      : hasAltTextProvider
        ? geminiModel === 'gemini-4-hydrogen'
          ? 11000
          : 6500
        : attemptNumber === 1
          ? 12000
          : 20000;
    const attempt = createAttemptSignal(attemptTimeoutMs);
    try {
      const payload = await callGeminiGenerateContent(
        env,
        geminiModel,
        buildRestPayload({
          contents: opts.contents,
          systemInstruction: opts.systemInstruction,
          generationConfig: {
            ...buildThinkingConfig(geminiModel, overrideThinking ?? opts.thinkingLevel),
            ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
            ...(opts.responseSchema ? { responseSchema: opts.responseSchema } : {}),
          },
        }),
        apiKey,
        attempt.signal,
      );
      return {
        text: extractTextFromPayload(payload).trim(),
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
      try {
        return await callOpenAiChatCompletion({
          apiKey: key,
          model: modelToUse,
          contents: opts.contents,
          systemInstruction: opts.systemInstruction,
          jsonMode: opts.jsonMode,
          responseSchema: opts.responseSchema,
        });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  };

  const tryGroqPool = async (modelToUse: string) => {
    let lastErr: unknown;
    for (const key of groqKeys) {
      try {
        return await callGroqChatCompletion({
          apiKey: key,
          model: modelToUse,
          contents: opts.contents,
          systemInstruction: opts.systemInstruction,
          jsonMode: opts.jsonMode,
          responseSchema: opts.responseSchema,
        });
      } catch (err) {
        lastErr = err;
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
      try {
        if (allowModelFallback) {
          const { result, modelUsed } = await withGeminiFallback(
            preferredModel,
            async (m, attemptNumber) =>
              (await callGeminiWithKey(m, key, attemptNumber, overrideThinking)).text,
            {
              apiKeyHint: key,
              preferPrimaryRetryOnly,
            },
          );
          return { text: result, modelUsed };
        }
        return await callGeminiWithKey(preferredModel, key, 1, overrideThinking);
      } catch (err) {
        lastErr = err;
        markGeminiKeyFailed(key, err, preferredModel);
      }
    }
    throw lastErr;
  };

  if (isGroqModel(targetModel)) {
    if (hasImages) {
      if (geminiKeys.length > 0) {
        try {
          return await tryGeminiPool('gemini-3.1-flash-lite', true, 'MINIMAL', true);
        } catch {
          // continue
        }
      }
      if (openAiKeys.length > 0) {
        try {
          return await tryOpenAiPool('gpt-4o-mini');
        } catch {
          // continue
        }
      }
    }

    let groqError: unknown;
    if (groqKeys.length > 0) {
      try {
        return await tryGroqPool(resolveGroqModel(targetModel));
      } catch (err) {
        groqError = err;
      }
    }

    if (geminiKeys.length > 0) {
      try {
        return await tryGeminiPool(
          'gemini-3.1-flash-lite',
          true,
          targetModel === 'openai/gpt-oss-20b' ? 'MINIMAL' : opts.thinkingLevel,
          true,
        );
      } catch (geminiErr) {
        if (groqError && !isGroqAuthOrQuotaError(groqError)) throw groqError;
        if (openAiKeys.length === 0) throw geminiErr;
      }
    }

    if (openAiKeys.length > 0) {
      return await tryOpenAiPool('gpt-4o-mini');
    }

    throw (
      groqError ||
      new ApiError(
        503,
        'MISSING_API_KEY',
        'GROQ_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
      )
    );
  }

  if (isOpenAiModel(targetModel)) {
    let openAiError: unknown;
    if (openAiKeys.length > 0) {
      try {
        return await tryOpenAiPool(resolveOpenAiModel(targetModel));
      } catch (err) {
        openAiError = err;
      }
    }

    if (groqKeys.length > 0 && !hasImages) {
      try {
        return await tryGroqPool(
          targetModel === 'gpt-4o' ? 'openai/gpt-oss-120b' : 'openai/gpt-oss-20b',
        );
      } catch {
        // fall through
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
        if (openAiError && !isOpenAiAuthOrQuotaError(openAiError)) throw openAiError;
        throw geminiErr;
      }
    }

    throw (
      openAiError ||
      new ApiError(
        503,
        'MISSING_API_KEY',
        'OPENAI_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
      )
    );
  }

  let geminiError: unknown;
  if (geminiKeys.length > 0) {
    try {
      return await tryGeminiPool(targetModel, geminiKeys.length === 1 && !hasAltTextProvider);
    } catch (err) {
      geminiError = err;
    }
  }

  if (groqKeys.length > 0 && !hasImages) {
    try {
      return await tryGroqPool(
        targetModel === 'gemini-4-hydrogen' ? 'openai/gpt-oss-120b' : 'openai/gpt-oss-20b',
      );
    } catch (groqFallbackErr) {
      if (geminiKeys.length === 0 && openAiKeys.length === 0) throw groqFallbackErr;
    }
  }

  if (openAiKeys.length > 0) {
    try {
      return await tryOpenAiPool('gpt-4o-mini');
    } catch (openAiFallbackErr) {
      if (geminiKeys.length === 0 && groqKeys.length === 0) throw openAiFallbackErr;
    }
  }

  if (geminiKeys.length > 0) {
    const secondaryGemini =
      targetModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
    return await tryGeminiPool(secondaryGemini, false);
  }

  throw (
    geminiError ||
    new ApiError(
      503,
      'MISSING_API_KEY',
      'OPENAI_API_KEY, GROQ_API_KEY, or GEMINI_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
    )
  );
}

async function streamUnifiedChunksWorker(
  env: WorkerEnv,
  opts: {
    primaryModel?: string;
    contents: UnifiedContent;
    systemInstruction?: string;
    thinkingLevel?: string;
  },
): Promise<{ chunks: AsyncIterable<UnifiedStreamChunk>; modelUsed: string; fallbackReason?: string }> {
  const targetModel = resolveModel(opts.primaryModel, env);
  const openAiKeys = getUsableOpenAiKeys(getWorkerOpenAiKeys(env));
  const groqKeys = getUsableGroqKeys(getWorkerGroqKeys(env));
  const geminiKeys = getUsableGeminiKeys(env);
  const hasImages = contentsHasImages(opts.contents);

  const openGeminiForKey = (
    geminiModel: string,
    apiKey: string,
    overrideThinking?: string,
    attemptSignal?: AbortSignal,
  ) =>
    openGeminiStream(
      env,
      geminiModel,
      buildRestPayload({
        contents: opts.contents,
        systemInstruction: opts.systemInstruction,
        generationConfig: buildThinkingConfig(geminiModel, overrideThinking ?? opts.thinkingLevel),
      }),
      apiKey,
      attemptSignal,
    );

  const tryOpenAiStreamPool = async (modelToUse: 'gpt-4o-mini' | 'gpt-4o') => {
    let lastErr: unknown;
    for (const key of openAiKeys) {
      try {
        return await openOpenAiChatStream({
          apiKey: key,
          model: modelToUse,
          contents: opts.contents,
          systemInstruction: opts.systemInstruction,
        });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  };

  const tryGroqStreamPool = async (modelToUse: string) => {
    let lastErr: unknown;
    for (const key of groqKeys) {
      try {
        return await openGroqChatStream({
          apiKey: key,
          model: modelToUse,
          contents: opts.contents,
          systemInstruction: opts.systemInstruction,
        });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  };

  const hasAltTextProvider = !hasImages && (groqKeys.length > 0 || openAiKeys.length > 0);
  const tryGeminiStreamPool = async (
    preferredModel: string,
    allowModelFallback: boolean,
    overrideThinking?: string,
    allowThirdRetry = true,
    preferPrimaryRetryOnly = false,
    handshakeMsOverride?: number,
  ) => {
    let lastErr: unknown;
    for (const key of geminiKeys) {
      try {
        if (allowModelFallback) {
          const { reader, firstValue, modelUsed } = await withGeminiStreamFallback(
            preferredModel,
            (m, attemptSignal) => openGeminiForKey(m, key, overrideThinking, attemptSignal),
            {
              allowThirdRetry,
              apiKeyHint: key,
              preferPrimaryRetryOnly,
              handshakeTimeoutMs: handshakeMsOverride,
            },
          );
          return { chunks: geminiStreamToChunks(reader, firstValue), modelUsed };
        }
        const handshakeMs =
          handshakeMsOverride ?? (preferredModel === 'gemini-4-hydrogen' ? 14000 : 8000);
        const attempt = createAttemptSignal(handshakeMs);
        try {
          const res = await withWorkerTimeout(
            (async () => {
              const streamRes = await openGeminiForKey(
                preferredModel,
                key,
                overrideThinking,
                attempt.signal,
              );
              const reader = streamRes.body!.getReader();
              const first = await reader.read();
              if (!first.done && first.value) {
                const preview = new TextDecoder().decode(first.value, { stream: true }).trim();
                if (preview.startsWith('{') && preview.includes('"error"')) {
                  reader.cancel().catch(() => {});
                  throw new ApiError(503, 'GEMINI_STREAM_ERROR', preview);
                }
              }
              return {
                chunks: geminiStreamToChunks(reader, first.done ? undefined : first.value),
                modelUsed: preferredModel,
              };
            })(),
            handshakeMs + 250,
          );
          attempt.disarmTimeout();
          return res;
        } catch (err) {
          const timedOut = attempt.didTimeout();
          attempt.cleanup();
          if (timedOut) {
            throw new Error(`AI stream handshake timed out after ${handshakeMs}ms`);
          }
          throw err;
        }
      } catch (err) {
        lastErr = err;
        markGeminiKeyFailed(key, err, preferredModel);
      }
    }
    throw lastErr;
  };

  if (isGroqModel(targetModel)) {
    const summarizeGroqFallback = (err: unknown): string => {
      const raw = err instanceof Error ? err.message : String(err || '');
      if (isGroqAuthOrQuotaError(err)) return 'Groq key rejected or quota reached';
      if (/429|rate_limit/i.test(raw)) return 'Groq rate limited';
      if (/timed? ?out/i.test(raw)) return 'Groq timed out';
      if (groqKeys.length === 0) return 'GROQ_API_KEY not configured';
      return 'Groq temporarily unavailable';
    };

    if (hasImages) {
      if (geminiKeys.length > 0) {
        try {
          const res = await tryGeminiStreamPool('gemini-3.1-flash-lite', true, 'MINIMAL', false, true);
          return { ...res, fallbackReason: 'images require a vision model' };
        } catch {
          // continue
        }
      }
      if (openAiKeys.length > 0) {
        try {
          const res = await tryOpenAiStreamPool('gpt-4o-mini');
          return { ...res, fallbackReason: 'images require a vision model' };
        } catch {
          // continue
        }
      }
    }

    let groqError: unknown;
    if (groqKeys.length > 0) {
      try {
        return await tryGroqStreamPool(resolveGroqModel(targetModel));
      } catch (err) {
        groqError = err;
      }
    }

    const fallbackReason = summarizeGroqFallback(groqError);

    if (geminiKeys.length > 0) {
      try {
        const res = await tryGeminiStreamPool(
          'gemini-3.1-flash-lite',
          true,
          targetModel === 'openai/gpt-oss-20b' ? 'MINIMAL' : opts.thinkingLevel,
          false,
          true,
        );
        return { ...res, fallbackReason };
      } catch (geminiErr) {
        if (groqError && !isGroqAuthOrQuotaError(groqError)) throw groqError;
        if (openAiKeys.length === 0) throw geminiErr;
      }
    }

    if (openAiKeys.length > 0) {
      const res = await tryOpenAiStreamPool('gpt-4o-mini');
      return { ...res, fallbackReason };
    }

    throw (
      groqError ||
      new ApiError(
        503,
        'MISSING_API_KEY',
        'GROQ_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
      )
    );
  }

  if (isOpenAiModel(targetModel)) {
    let openAiError: unknown;
    if (openAiKeys.length > 0) {
      try {
        return await tryOpenAiStreamPool(resolveOpenAiModel(targetModel));
      } catch (err) {
        openAiError = err;
      }
    }

    if (groqKeys.length > 0 && !hasImages) {
      try {
        return await tryGroqStreamPool(
          targetModel === 'gpt-4o' ? 'openai/gpt-oss-120b' : 'openai/gpt-oss-20b',
        );
      } catch {
        // fall through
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
          5500,
        );
      } catch (geminiErr) {
        if (openAiError && !isOpenAiAuthOrQuotaError(openAiError)) throw openAiError;
        throw geminiErr;
      }
    }

    throw (
      openAiError ||
      new ApiError(
        503,
        'MISSING_API_KEY',
        'OPENAI_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
      )
    );
  }

  let geminiError: unknown;
  if (geminiKeys.length > 0) {
    try {
      const fastHandshake = hasAltTextProvider
        ? targetModel === 'gemini-4-hydrogen'
          ? 8500
          : 4500
        : undefined;
      return await tryGeminiStreamPool(
        targetModel,
        geminiKeys.length === 1 && !hasAltTextProvider,
        undefined,
        !hasAltTextProvider,
        false,
        fastHandshake,
      );
    } catch (err) {
      geminiError = err;
    }
  }

  if (groqKeys.length > 0 && !hasImages) {
    try {
      return await tryGroqStreamPool(
        targetModel === 'gemini-4-hydrogen' ? 'openai/gpt-oss-120b' : 'openai/gpt-oss-20b',
      );
    } catch (groqFallbackErr) {
      if (geminiKeys.length === 0 && openAiKeys.length === 0) throw groqFallbackErr;
    }
  }

  if (openAiKeys.length > 0) {
    try {
      return await tryOpenAiStreamPool('gpt-4o-mini');
    } catch (openAiFallbackErr) {
      if (geminiKeys.length === 0 && groqKeys.length === 0) throw openAiFallbackErr;
    }
  }

  if (geminiKeys.length > 0) {
    const fallbackModel =
      targetModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
    return await tryGeminiStreamPool(fallbackModel, false);
  }

  throw (
    geminiError ||
    new ApiError(
      503,
      'MISSING_API_KEY',
      'OPENAI_API_KEY, GROQ_API_KEY, or GEMINI_API_KEY is not configured in Cloudflare Workers > Settings > Variables and Secrets.',
    )
  );
}

function parseGeminiJson<T = Record<string, unknown>>(rawText: string | undefined, fallback: T): T {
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

// ---------- Web Search Helpers (Pure Fetch) ----------

interface WebSearchItem {
  title: string;
  uri: string;
  snippet: string;
  source: 'bing' | 'wikipedia' | 'news' | 'url';
  publishedAt?: string;
}

interface TopicResearchBundle {
  searchQuery: string;
  items: WebSearchItem[];
  sources: Array<{ title: string; uri: string }>;
  contextText: string;
}

const ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

function decodeEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => ENTITY_MAP[m] || m)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCleanSearchQuery(rawPrompt: string): string {
  let cleaned = rawPrompt
    .replace(/\b(please|can you|could you|help me|i want you to|i need)\b/gi, ' ')
    .replace(
      /\b(create|generate|make|build|export|write|produce|draft|prepare|download|give me|convert|save|turn)\b/gi,
      ' ',
    )
    .replace(
      /\b(a|an|the|detailed|comprehensive|professional|executive|full|short|brief|quick|direct|editable)\b/gi,
      ' ',
    )
    .replace(
      /\b(pdf|word|docx|doc|powerpoint|pptx|ppt|excel|xlsx|spreadsheet|presentation|slide deck|slides|document|report|overview|file)\b/gi,
      ' ',
    )
    .replace(/\b(about|on|regarding|for|covering|with|into)\b/gi, ' ')
    .replace(
      /(انشئ|أنشئ|اعمل|اكتب|اصنع|صمم|جهز|حول|صدر|ملف|تقرير|عرض تقديمي|شرائح|باوربوينت|بوربوينت|وورد|بي دي اف|عن|حول|بشأن)/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 3) cleaned = rawPrompt.trim();
  return cleaned.slice(0, 140);
}

function isSafePublicUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      host.startsWith('[::1]')
    ) {
      return false;
    }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const parts = host.split('.').map(Number);
      if (
        parts[0] === 10 ||
        parts[0] === 127 ||
        parts[0] === 0 ||
        (parts[0] === 169 && parts[1] === 254) ||
        (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
        (parts[0] === 192 && parts[1] === 168)
      ) {
        return false;
      }
    }
    if (host.includes(':') && (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80'))) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 2200,
  extraHeaders?: Record<string, string>,
): Promise<Response> {
  return fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'application/json, application/xml, text/xml, text/html;q=0.9, */*;q=0.8',
      ...(extraHeaders || {}),
    },
  });
}

async function searchBingRss(query: string, limit = 6): Promise<WebSearchItem[]> {
  try {
    const res = await fetchWithTimeout(
      `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&count=${limit}`,
      2000,
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const items: WebSearchItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
      const block = match[1];
      const title = decodeEntities(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
      const uri = decodeEntities(block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '');
      const snippet = decodeEntities(block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '');
      const publishedAt = decodeEntities(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
      if (title && uri.startsWith('http')) {
        items.push({
          title,
          uri,
          snippet: snippet || title,
          source: 'bing',
          publishedAt: publishedAt || undefined,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

async function searchGoogleNewsRss(query: string, lang = 'en', limit = 4): Promise<WebSearchItem[]> {
  try {
    const hl = lang === 'ar' ? 'ar' : 'en-US';
    const ceid = lang === 'ar' ? 'EG:ar' : 'US:en';
    const res = await fetchWithTimeout(
      `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${lang === 'ar' ? 'EG' : 'US'}&ceid=${ceid}`,
      2000,
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const items: WebSearchItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
      const block = match[1];
      const title = decodeEntities(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
      const uri = decodeEntities(block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '');
      const publisher = decodeEntities(block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '');
      const publishedAt = decodeEntities(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
      if (title && uri.startsWith('http')) {
        items.push({
          title,
          uri,
          snippet: publisher ? `${title} (${publisher}${publishedAt ? `, ${publishedAt}` : ''})` : title,
          source: 'news',
          publishedAt: publishedAt || undefined,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

async function searchWikipedia(query: string, lang = 'en'): Promise<WebSearchItem[]> {
  const safeLang = /^[a-z]{2}$/.test(lang) ? lang : 'en';
  const tryWiki = async (wikiLang: string): Promise<WebSearchItem[]> => {
    try {
      const searchUrl = `https://${wikiLang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`;
      const res = await fetchWithTimeout(searchUrl, 1600);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        query?: { search?: Array<{ title: string; snippet?: string }> };
      };
      const hits = data.query?.search || [];
      if (hits.length === 0) return [];
      const titles = hits.map((h) => h.title).join('|');
      const extractUrl = `https://${wikiLang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles)}&prop=extracts&explaintext=true&exchars=1200&format=json`;
      const exRes = await fetchWithTimeout(extractUrl, 1600);
      const extractsMap = new Map<string, string>();
      if (exRes.ok) {
        const exData = (await exRes.json()) as {
          query?: { pages?: Record<string, { title?: string; extract?: string }> };
        };
        for (const page of Object.values(exData.query?.pages || {})) {
          if (page.title && page.extract) extractsMap.set(page.title, page.extract.trim());
        }
      }
      return hits.map((h) => ({
        title: `${h.title} - Wikipedia`,
        uri: `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/\s+/g, '_'))}`,
        snippet: extractsMap.get(h.title) || decodeEntities(h.snippet || h.title),
        source: 'wikipedia' as const,
      }));
    } catch {
      return [];
    }
  };
  const primary = await tryWiki(safeLang);
  if (primary.length > 0 || safeLang === 'en') return primary;
  return tryWiki('en');
}

async function fetchSpecificUrlsContext(urls: string[]): Promise<WebSearchItem[]> {
  const safeUrls = urls.filter(isSafePublicUrl).slice(0, 5);
  if (safeUrls.length === 0) return [];
  const settled = await Promise.allSettled(
    safeUrls.map(async (uri): Promise<WebSearchItem | null> => {
      const res = await fetchWithTimeout(uri, 2200);
      if (!res.ok) return null;
      const html = await res.text();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const cleaned = decodeEntities(
        html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' '),
      ).slice(0, 1400);
      return {
        title: decodeEntities(titleMatch?.[1] || uri),
        uri,
        snippet: cleaned || uri,
        source: 'url',
      };
    }),
  );
  return settled
    .filter((r): r is PromiseFulfilledResult<WebSearchItem | null> => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((item): item is WebSearchItem => Boolean(item));
}

async function performLiveWebSearch(
  rawTopic: string,
  language = 'en',
  extraUrls: string[] = [],
): Promise<TopicResearchBundle> {
  const searchQuery = extractCleanSearchQuery(rawTopic);
  const langCode = language && language !== 'auto' ? language : /[\u0600-\u06FF]/.test(rawTopic) ? 'ar' : 'en';

  const [bingRes, wikiRes, newsRes, urlRes] = await Promise.allSettled([
    searchBingRss(searchQuery, 6),
    searchWikipedia(searchQuery, langCode),
    searchGoogleNewsRss(searchQuery, langCode, 4),
    fetchSpecificUrlsContext(extraUrls),
  ]);

  const combined: WebSearchItem[] = [
    ...(urlRes.status === 'fulfilled' ? urlRes.value : []),
    ...(wikiRes.status === 'fulfilled' ? wikiRes.value : []),
    ...(bingRes.status === 'fulfilled' ? bingRes.value : []),
    ...(newsRes.status === 'fulfilled' ? newsRes.value : []),
  ];

  const dedupedMap = new Map<string, WebSearchItem>();
  for (const item of combined) {
    if (!item.uri) continue;
    const key = item.uri.replace(/\/$/, '').toLowerCase();
    if (!dedupedMap.has(key)) dedupedMap.set(key, item);
  }

  const items = Array.from(dedupedMap.values()).slice(0, 10);
  const sources = items.map((item) => ({ title: item.title, uri: item.uri }));
  const contextText = items
    .map(
      (item, idx) =>
        `[Source ${idx + 1}] ${item.title}\nURL: ${item.uri}${item.publishedAt ? `\nPublished: ${item.publishedAt}` : ''}\nKey Information: ${item.snippet.slice(0, 1100)}`,
    )
    .join('\n\n');

  return { searchQuery, items, sources, contextText };
}

function detectHideLunaBranding(text: string): boolean {
  const normalized = (text || '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    /\b(without|no|remove|erase|delete|hide|strip|omit|drop|exclude|skip)\s+(the\s+)?(luna(?:\s*ai)?|luna\s+header|luna\s+part|luna\s+branding|luna\s+logo|luna\s+banner|branding|logo|watermark|header\s+logo)\b/i.test(
      normalized,
    ) ||
    /\b(erase|remove|delete|hide)\s+(the\s+)?(top|above|upper)\s+(luna|banner|header|logo)\b/i.test(
      normalized,
    ) ||
    /\b(unbranded|white[\s-]?label|no\s+brand(?:ing)?|clean\s+no\s+luna)\b/i.test(normalized) ||
    /(بدون|بلا|ازالة|إزالة|امسح|مسح|شيل|احذف|حذف|اخفي|إخفاء)\s+(شعار\s+|اسم\s+|كلمة\s+|جزء\s+|بانر\s+|رأس\s+|ترويسة\s+)?(لونا|luna|الشعار|العلامة التجارية)/i.test(
      normalized,
    )
  );
}

function cleanWorkerImageCaption(raw: string, fallback: string): string {
  const cleaned = decodeEntities(raw || '')
    .replace(/^File:/i, '')
    .replace(/\.(jpe?g|png|webp|gif|svg|tiff?)$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s*\([^)]*(?:Wikimedia|Commons|crop|cropped|px|dpi|scan)[^)]*\)/gi, '')
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 3) return fallback;
  return cleaned.slice(0, 76);
}

const WORKER_IMAGE_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its', 'this', 'that', 'these', 'those', 'into', 'over', 'under', 'about', 'through', 'between', 'after', 'before', 'during', 'without', 'within', 'more', 'most', 'some', 'such', 'all', 'any', 'both', 'each', 'few', 'other', 'new', 'old', 'high', 'low', 'big', 'small', 'best', 'top', 'key', 'how', 'why', 'what', 'when', 'where', 'who', 'your', 'our', 'their', 'can', 'will', 'would', 'should', 'could', 'may', 'might', 'must', 'also', 'very', 'just', 'only', 'than', 'then', 'not', 'no', 'yes', 'using', 'used', 'based', 'towards', 'toward', 'across', 'per', 'vs', 'versus',
  'pdf', 'docx', 'doc', 'word', 'document', 'report', 'reports', 'guide', 'handbook', 'manual', 'overview', 'analysis', 'introduction', 'intro', 'conclusion', 'conclusions', 'summary', 'executive', 'abstract', 'future', 'outlook', 'forecast', 'trend', 'trends', 'impact', 'impacts', 'strategy', 'strategies', 'strategic', 'global', 'world', 'modern', 'market', 'markets', 'system', 'systems', 'process', 'processes', 'management', 'development', 'review', 'study', 'studies', 'plan', 'plans', 'planning', 'proposal', 'whitepaper', 'brief', 'article', 'paper', 'essay', 'presentation', 'slide', 'slides', 'pptx', 'luna', 'ai', 'remove', 'erase', 'delete', 'hide', 'branding', 'header', 'logo', 'watermark', 'generate', 'create', 'make', 'write', 'build', 'prepare', 'draft', 'professional', 'comprehensive', 'detailed', 'complete', 'ultimate', 'edition', 'benefits', 'benefit', 'challenge', 'challenges', 'risk', 'risks', 'opportunity', 'opportunities', 'recommendation', 'recommendations', 'takeaway', 'takeaways', 'next', 'step', 'steps', 'methodology', 'method', 'framework', 'model', 'case', 'example', 'examples', 'feature', 'features', 'factor', 'factors', 'role', 'value', 'growth', 'cost', 'costs', 'pricing', 'budget', 'timeline', 'roadmap', 'phase', 'phases', 'implementation', 'section', 'chapter', 'part', 'page', 'data', 'metric', 'metrics', 'chart', 'table', 'figure', 'background', 'context', 'history', 'current', 'state', 'policy', 'policies', 'regulation', 'regulations', 'economics', 'economic', 'financial', 'finance', 'business', 'industry', 'sector', 'technology', 'technologies', 'tech', 'innovation', 'innovations', 'solution', 'solutions', 'application', 'applications', 'performance', 'quality', 'safety', 'security', 'efficiency', 'sustainability', 'sustainable', 'comparison', 'compare', 'vs', 'pros', 'cons', 'appendix', 'glossary', 'faq', 'sources', 'references', 'citations', 'bibliography', 'insight', 'insights', 'perspective', 'perspectives', 'adoption', 'transformation', 'digital',
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي', 'الذين', 'ما', 'لا', 'أن', 'ان', 'إن', 'أو', 'او', 'ثم', 'بين', 'كل', 'بعض', 'غير', 'حول', 'تقرير', 'ملف', 'مستند', 'وورد', 'مقدمة', 'خاتمة', 'ملخص', 'تنفيذي', 'نظرة', 'عامة', 'تحليل', 'دراسة', 'خطة', 'استراتيجية', 'توصيات', 'تحديات', 'مخاطر', 'فوائد', 'مستقبل', 'توقعات', 'المصادر', 'المراجع', 'بدون', 'لونا', 'ازالة', 'إزالة', 'امسح', 'انشئ', 'أنشئ', 'اعمل', 'اكتب', 'قسم', 'الفصل', 'بي', 'دي', 'اف',
]);

function normalizeWorkerKeyword(word: string): string {
  let w = word.toLowerCase().trim();
  if (/^[\u0600-\u06FF]{4,}$/.test(w) && w.startsWith('ال')) {
    w = w.slice(2);
  }
  if (/^[a-z]{5,}$/.test(w)) {
    if (w.endsWith('ies')) w = w.slice(0, -3) + 'y';
    else if (w.endsWith('ses') || w.endsWith('xes') || w.endsWith('zes') || w.endsWith('ches') || w.endsWith('shes')) {
      w = w.slice(0, -2);
    } else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
      w = w.slice(0, -1);
    }
  }
  return w;
}

function extractWorkerTopicKeywords(text: string): string[] {
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !WORKER_IMAGE_STOPWORDS.has(t));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    const norm = normalizeWorkerKeyword(t);
    if (norm.length < 3 || WORKER_IMAGE_STOPWORDS.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

function isAbstractWorkerSection(heading?: string): boolean {
  const h = (heading || '').trim();
  if (!h) return true;
  return /^(sources|references|citations|bibliography|appendix|glossary|faq|legal|disclaimer|acknowledgements?|index|contents|table of contents|executive summary|summary|key takeaways|takeaways|conclusion|conclusions|next steps|recommendations?|implementation(?: plan| roadmap)?|roadmap|timeline|budget|pricing|cost breakdown|financial(?: model| projections?| summary)?|risks?(?: &| and)? mitigation|challenges?(?: &| and)? risks?|methodology|limitations?|policy recommendations?|action plan|key metrics|kpi|summary & outlook|final thoughts|المصادر|المراجع|الملخص|الملخص التنفيذي|الخاتمة|الخلاصة|التوصيات|الخطوات القادمة|الجدول الزمني|الميزانية|التكاليف|المخاطر|التحديات|المنهجية|الملحق)$/i.test(
    h.replace(/^\d+[\s.)\-:]*/, '').trim(),
  );
}

function stripWorkerHtml(raw: string): string {
  return decodeEntities((raw || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function isBadWorkerImageTitleOrUrl(title: string, url: string, extraText = ''): boolean {
  const urlLower = (url || '').toLowerCase();
  if (/\.(svg|tif|tiff|pdf|gif|djvu|ogg|webm|mp4)(\?|$)/i.test(urlLower)) return true;
  const combined = `${title} ${url} ${extraText}`.toLowerCase();
  return /(^|[\s_\-/.,()])(logo|icon|favicon|flag[\s_]+of|coat[\s_]+of[\s_]+arms|blank[\s_]+map|locator[\s_]+map|map[\s_]+of|stub|symbol|pictogram|emblem|seal[\s_]+of|stamp|coin|banknote|wordmark|signature|diagram|flowchart|infographic|screenshot|screen[\s_]+shot|book[\s_]+cover|magazine[\s_]+cover|album[\s_]+cover|newspaper|manuscript|receipt|ticket|brochure|flyer|poster|certificate|diploma|plaque|gravestone|tombstone|cemetery|obituary|caricature|cartoon|comic|clipart|placeholder|question[\s_]+mark|commons-logo|wikimedia[\s_]+foundation|wiki)([\s_\-/.,()\d]|$)/i.test(
    combined,
  );
}

function countWorkerKeywordHits(keywords: string[], textNormalized: string): number {
  if (keywords.length === 0 || !textNormalized) return 0;
  const words = new Set(
    textNormalized
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .map(normalizeWorkerKeyword),
  );
  let hits = 0;
  for (const kw of keywords) {
    if (words.has(kw)) {
      hits++;
    } else if (kw.length >= 5) {
      for (const w of words) {
        if (w.length >= 5 && (w.startsWith(kw) || kw.startsWith(w))) {
          hits++;
          break;
        }
      }
    }
  }
  return hits;
}

function scoreWorkerImageRelevance({
  title,
  description = '',
  categories = '',
  topic,
  query,
  hasRichMetadata = false,
}: {
  title: string;
  description?: string;
  categories?: string;
  topic: string;
  query: string;
  hasRichMetadata?: boolean;
}): { ok: boolean; score: number } {
  const topicKeywords = extractWorkerTopicKeywords(topic);
  const queryKeywords = extractWorkerTopicKeywords(query);
  const topicHasArabic = /[\u0600-\u06FF]/.test(topic || '');
  const queryHasArabic = /[\u0600-\u06FF]/.test(query || '');
  const crossScript = topicHasArabic !== queryHasArabic && queryKeywords.length > 0;
  const activeTopicKeywords = crossScript ? queryKeywords : topicKeywords;
  const activeKeywords = activeTopicKeywords.length > 0 ? activeTopicKeywords : queryKeywords;
  if (activeKeywords.length === 0) return { ok: false, score: 0 };

  const titleClean = cleanWorkerImageCaption(title, '').toLowerCase();
  const fullText = `${titleClean} ${description} ${categories}`.toLowerCase();

  const topicTitleHits = countWorkerKeywordHits(activeTopicKeywords, titleClean);
  const topicAllHits = countWorkerKeywordHits(activeTopicKeywords, fullText);
  const queryTitleHits = countWorkerKeywordHits(queryKeywords, titleClean);
  const queryAllHits = countWorkerKeywordHits(queryKeywords, fullText);

  if (activeTopicKeywords.length > 0 && topicAllHits === 0) {
    return { ok: false, score: 0 };
  }

  const score =
    topicTitleHits * 3 +
    Math.max(0, topicAllHits - topicTitleHits) * 1.5 +
    queryTitleHits * 2 +
    Math.max(0, queryAllHits - queryTitleHits) * 1;

  if (activeTopicKeywords.length >= 2) {
    if (hasRichMetadata) {
      const strongTopicMatch = topicTitleHits >= 1 && (topicAllHits >= 2 || queryAllHits >= 2);
      const strongMetaMatch = topicAllHits >= 2 && queryAllHits >= 1;
      if (!strongTopicMatch && !strongMetaMatch) {
        return { ok: false, score };
      }
    } else if (topicTitleHits < 1 || (topicTitleHits < 2 && queryTitleHits < 2)) {
      return { ok: false, score };
    }
  } else {
    if (topicTitleHits < 1 && topicAllHits < 1) {
      return { ok: false, score };
    }
    if (!hasRichMetadata && topicTitleHits < 1) {
      return { ok: false, score };
    }
  }

  if (queryKeywords.length >= 2 && queryAllHits === 0 && topicTitleHits < 2) {
    return { ok: false, score };
  }

  return { ok: score >= 3, score };
}

async function searchWikimediaImagesWorker(
  rawTopic: string,
  limit = 6,
  topicContext?: string,
): Promise<Array<{ title: string; imageUrl: string; thumbnailUrl?: string; sourceUrl?: string }>> {
  const query = extractCleanSearchQuery(rawTopic)
    .replace(/\b(pdf|docx|word|document|report|presentation|slides?|without|remove|erase|luna|ai|header|branding|generate|create|make|write|professional)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!query || query.length < 2) return [];

  const topicForRelevance = (topicContext || rawTopic).trim();
  const topicKeywords = extractWorkerTopicKeywords(topicForRelevance);
  const queryKeywords = extractWorkerTopicKeywords(query);
  const searchTerms = queryKeywords.length > 0 ? [...queryKeywords.slice(0, 4)] : [...topicKeywords.slice(0, 4)];
  for (const tk of topicKeywords.slice(0, 2)) {
    if (!searchTerms.includes(tk) && searchTerms.length < 5) {
      searchTerms.unshift(tk);
    }
  }
  const effectiveSearch = searchTerms.join(' ').trim() || query;

  try {
    const endpoint =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
      `&gsrnamespace=6&gsrlimit=${Math.min(18, Math.max(8, limit * 3))}` +
      `&gsrsearch=${encodeURIComponent(`${effectiveSearch} filetype:bitmap`)}` +
      `&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=960&format=json&origin=*`;
    const res = await fetchWithTimeout(endpoint, 3800, {
      'User-Agent': 'LunaDocumentStudio/1.0 (https://luna-ai.local; document-images)',
      Accept: 'application/json',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            index?: number;
            imageinfo?: Array<{
              url?: string;
              thumburl?: string;
              mime?: string;
              width?: number;
              height?: number;
              descriptionurl?: string;
              extmetadata?: {
                ImageDescription?: { value?: string };
                Categories?: { value?: string };
                ObjectName?: { value?: string };
              };
            }>;
          }
        >;
      };
    };
    const pages = Object.values(data.query?.pages || {}).sort((a, b) => (a.index || 999) - (b.index || 999));
    const scored: Array<{
      score: number;
      item: { title: string; imageUrl: string; thumbnailUrl?: string; sourceUrl?: string };
    }> = [];
    const seen = new Set<string>();
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      if (!info) continue;
      const mime = (info.mime || '').toLowerCase();
      if (mime !== 'image/jpeg' && mime !== 'image/png') continue;
      const w = Number(info.width || 0);
      const h = Number(info.height || 0);
      if (w < 400 || h < 250) continue;
      const ratio = w / Math.max(1, h);
      if (ratio > 2.4 || ratio < 0.55) continue;
      const candidate = (info.thumburl || info.url || '').trim();
      if (!isSafePublicUrl(candidate)) continue;

      const objectName = stripWorkerHtml(info.extmetadata?.ObjectName?.value || '');
      const description = stripWorkerHtml(info.extmetadata?.ImageDescription?.value || '').slice(0, 400);
      const categories = stripWorkerHtml(info.extmetadata?.Categories?.value || '').replace(/\|/g, ' ').slice(0, 400);
      const combinedTitle = `${p.title || ''} ${objectName}`.trim();

      if (isBadWorkerImageTitleOrUrl(combinedTitle, candidate, `${description.slice(0, 140)} ${categories.slice(0, 180)}`)) {
        continue;
      }

      const relevance = scoreWorkerImageRelevance({
        title: combinedTitle,
        description,
        categories,
        topic: topicForRelevance,
        query: effectiveSearch,
        hasRichMetadata: Boolean(description || categories),
      });
      if (!relevance.ok) continue;

      const key = candidate.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      scored.push({
        score: relevance.score,
        item: {
          title: cleanWorkerImageCaption(objectName || p.title || '', query),
          imageUrl: candidate,
          thumbnailUrl: isSafePublicUrl(info.thumburl || '') ? info.thumburl : undefined,
          sourceUrl: info.descriptionurl && isSafePublicUrl(info.descriptionurl) ? info.descriptionurl : undefined,
        },
      });
    }
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((s) => s.item);
  } catch {
    return [];
  }
}

async function searchWebImages(
  rawTopic: string,
  limit = 6,
  topicContext?: string,
): Promise<Array<{ title: string; imageUrl: string; thumbnailUrl?: string; sourceUrl?: string }>> {
  const query = extractCleanSearchQuery(rawTopic);
  if (!query) return [];
  const topicForRelevance = (topicContext || rawTopic).trim();
  const results: Array<{ title: string; imageUrl: string; thumbnailUrl?: string; sourceUrl?: string }> = [];
  const seen = new Set<string>();
  const pushUnique = (item: { title: string; imageUrl: string; thumbnailUrl?: string; sourceUrl?: string }) => {
    if (results.length >= limit) return;
    const key = item.imageUrl.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };

  const wiki = await searchWikimediaImagesWorker(rawTopic, limit, topicForRelevance).catch(() => []);
  for (const item of wiki) pushUnique(item);
  if (results.length >= limit) return results;

  try {
    const topicKws = extractWorkerTopicKeywords(topicForRelevance);
    const bingQuery = topicKws.length > 0 && extractWorkerTopicKeywords(query).every((k) => !topicKws.includes(k))
      ? `${topicKws.slice(0, 2).join(' ')} ${query}`
      : query;
    const res = await fetchWithTimeout(
      `https://www.bing.com/images/search?q=${encodeURIComponent(bingQuery)}&form=HDRSC2&first=1`,
      3800,
    );
    if (!res.ok) return results;
    const html = await res.text();
    const blocks = [...html.matchAll(/m="(\{[^"]*?murl[^"]*?\})"/g)];
    for (const block of blocks) {
      if (results.length >= limit) break;
      const rawJson = block[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      try {
        const parsed = JSON.parse(rawJson) as { murl?: string; turl?: string; purl?: string; t?: string };
        const murl = (parsed.murl || '').trim();
        const turl = (parsed.turl || '').trim();
        const candidate = isSafePublicUrl(murl) ? murl : isSafePublicUrl(turl) ? turl : '';
        if (!candidate) continue;
        const rawTitle = decodeEntities(parsed.t || '');
        if (!rawTitle || isBadWorkerImageTitleOrUrl(rawTitle, candidate)) continue;

        const relevance = scoreWorkerImageRelevance({
          title: rawTitle,
          topic: topicForRelevance,
          query: bingQuery,
          hasRichMetadata: false,
        });
        if (!relevance.ok) continue;

        pushUnique({
          title: cleanWorkerImageCaption(rawTitle, query),
          imageUrl: candidate,
          thumbnailUrl: isSafePublicUrl(turl) ? turl : undefined,
          sourceUrl: parsed.purl && isSafePublicUrl(parsed.purl) ? parsed.purl : undefined,
        });
      } catch {
        // Ignore malformed item
      }
    }
    return results;
  } catch {
    return results;
  }
}

// ---------- Hosted Website Helpers ----------

function normalizeSiteSlug(raw: string): string {
  const cleaned = (raw || '')
    .toLowerCase()
    .replace(/\.com$/i, '-com')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (cleaned.length >= 3) return cleaned;
  return `luna-site-${Date.now().toString(36).slice(-4)}`;
}

function isValidSiteSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug);
}

function normalizeCustomDomain(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .slice(0, 120);
  if (!cleaned) return '';
  if (!cleaned.includes('.')) {
    const label = cleaned.replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return label ? `${label}.com` : '';
  }
  return cleaned;
}

function isValidDomainName(domain: string): boolean {
  return /^[a-z0-9][a-z0-9.-]{1,116}\.[a-z]{2,12}$/.test(domain);
}

function upsertHostedSiteCache(site: HostedSiteRecord): HostedSiteRecord {
  const cleanSlug = normalizeSiteSlug(site.slug);
  const cleanDomain = site.customDomain ? normalizeCustomDomain(site.customDomain) : '';
  const safeFiles: HostedSiteFile[] = (site.files || []).slice(0, 16).map((f) => ({
    path: String(f.path || 'index.html').replace(/^\/+/, '').replace(/\.\./g, '').slice(0, 120),
    language: f.language || 'html',
    content: String(f.content || '').slice(0, 180000),
  }));

  const existing = sitesBySlug.get(cleanSlug);
  if (existing?.customDomain && existing.customDomain !== cleanDomain) {
    slugByDomain.delete(existing.customDomain.toLowerCase());
  }

  const normalized: HostedSiteRecord = {
    slug: cleanSlug,
    title: (site.title || cleanSlug).slice(0, 140),
    description: (site.description || '').slice(0, 500),
    customDomain: isValidDomainName(cleanDomain) ? cleanDomain : undefined,
    siteType: (site.siteType || 'website').slice(0, 40),
    files: safeFiles,
    updatedAt: site.updatedAt || new Date().toISOString(),
  };

  sitesBySlug.set(cleanSlug, normalized);
  if (normalized.customDomain) {
    slugByDomain.set(normalized.customDomain.toLowerCase(), cleanSlug);
  }
  return normalized;
}

function removeHostedSiteCache(slug: string): void {
  const cleanSlug = normalizeSiteSlug(slug);
  const existing = sitesBySlug.get(cleanSlug);
  if (existing?.customDomain) {
    slugByDomain.delete(existing.customDomain.toLowerCase());
  }
  sitesBySlug.delete(cleanSlug);
}

interface FirestoreValue {
  stringValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

async function fetchSiteFromFirestore(slug: string): Promise<HostedSiteRecord | null> {
  if (!isValidSiteSlug(slug)) return null;
  const projectId = firebaseConfig.projectId;
  const apiKey = firebaseConfig.apiKey;
  if (!projectId || !apiKey) return null;
  const dbId =
    (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
    (firebaseJson as { firestore?: { database?: string } }).firestore?.database ||
    '(default)';
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/published_sites/${encodeURIComponent(slug)}?key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const docData = (await res.json()) as { fields?: Record<string, FirestoreValue> };
    const fields = docData.fields;
    if (!fields) return null;

    const rawFiles = fields.files?.arrayValue?.values || [];
    const files: HostedSiteFile[] = rawFiles
      .map((item) => {
        const f = item.mapValue?.fields;
        if (!f) return null;
        return {
          path: f.path?.stringValue || 'index.html',
          language: (f.language?.stringValue as HostedSiteFile['language']) || 'html',
          content: f.content?.stringValue || '',
        };
      })
      .filter((x): x is HostedSiteFile => Boolean(x && x.path));

    if (files.length === 0) return null;
    return upsertHostedSiteCache({
      slug: fields.slug?.stringValue || slug,
      title: fields.title?.stringValue || slug,
      description: fields.description?.stringValue || '',
      customDomain: fields.customDomain?.stringValue || undefined,
      siteType: fields.siteType?.stringValue || 'website',
      files,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    return null;
  }
}

async function getHostedSite(slug: string): Promise<HostedSiteRecord | null> {
  if (!isValidSiteSlug(slug)) return null;
  return sitesBySlug.get(slug) || (await fetchSiteFromFirestore(slug));
}

function getSlugByCustomDomain(hostname: string): string | null {
  const cleanHost = (hostname || '').toLowerCase().replace(/^www\./, '').split(':')[0];
  if (!cleanHost) return null;
  return slugByDomain.get(cleanHost) || null;
}

function getContentTypeForSiteFile(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml; charset=utf-8';
  return 'text/plain; charset=utf-8';
}

async function serveHostedSiteResponse(
  slug: string,
  requestedFilePath: string,
  url: URL,
): Promise<Response | null> {
  const site = await getHostedSite(slug);
  if (!site) return null;

  if (requestedFilePath === '' && url.pathname.startsWith('/sites/') && !url.pathname.endsWith('/')) {
    return Response.redirect(`${url.origin}${url.pathname}/`, 302);
  }

  let relPath = (requestedFilePath || 'index.html').replace(/^\/+/, '').trim();
  if (!relPath) relPath = 'index.html';
  if (relPath.includes('..') || relPath.length > 120) {
    return new Response('Invalid file path.', { status: 400 });
  }

  let file = site.files.find((f) => f.path.toLowerCase() === relPath.toLowerCase());
  if (!file && !relPath.includes('.')) {
    file =
      site.files.find((f) => f.path.toLowerCase() === `${relPath.toLowerCase()}.html`) ||
      site.files.find((f) => f.path.toLowerCase() === 'index.html');
  }
  if (!file) {
    return new Response('Page not found on this LUNA hosted website.', { status: 404 });
  }

  const contentType = getContentTypeForSiteFile(file.path);
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=60',
  };
  if (contentType.startsWith('text/html')) {
    headers['Content-Security-Policy'] = 'sandbox allow-scripts allow-forms allow-popups allow-modals';
  }
  return new Response(file.content, { status: 200, headers });
}

async function checkDomainDns(rawDomain: string) {
  const domain = normalizeCustomDomain(rawDomain);
  const validFormat = isValidDomainName(domain);
  const slug = normalizeSiteSlug(domain || rawDomain);

  if (!validFormat) {
    return {
      domain: rawDomain.trim(),
      validFormat: false,
      slug,
      dnsRegistered: false,
      hasActiveWebsiteRecords: false,
      slugTakenInLuna: false,
      statusMessage: 'Enter a valid domain such as mybrand.com.',
    };
  }

  const existingInLuna = await getHostedSite(slug);
  const slugTakenInLuna = Boolean(existingInLuna);

  try {
    const [nsRes, aRes] = await Promise.all([
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=NS`, {
        signal: AbortSignal.timeout(3500),
      }),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A`, {
        signal: AbortSignal.timeout(3500),
      }),
    ]);

    const nsJson = nsRes.ok ? ((await nsRes.json()) as { Status?: number; Answer?: unknown[] }) : {};
    const aJson = aRes.ok ? ((await aRes.json()) as { Status?: number; Answer?: unknown[] }) : {};
    const hasNs = Array.isArray(nsJson.Answer) && nsJson.Answer.length > 0;
    const hasA = Array.isArray(aJson.Answer) && aJson.Answer.length > 0;
    const dnsRegistered = hasNs || hasA || nsJson.Status === 0;
    const hasActiveWebsiteRecords = hasA;

    const isFirebaseDomain = domain.endsWith('.web.app') || domain.endsWith('.firebaseapp.com');
    const firebaseSiteId = domain.replace(/\.(web\.app|firebaseapp\.com)$/, '');

    const statusMessage = isFirebaseDomain
      ? dnsRegistered
        ? `${domain} is already taken on Firebase Hosting. Try another site ID like ${firebaseSiteId}-site.web.app.`
        : `${domain} looks available! Create Site ID "${firebaseSiteId}" in Firebase Console → Hosting → Add another site (free .web.app domain), then deploy the .ZIP.`
      : dnsRegistered
        ? hasActiveWebsiteRecords
          ? `${domain} already has active DNS/website records. If you own it, point a CNAME record to connect it.`
          : `${domain} has existing DNS registration (NS records found).`
        : `No active DNS records found for ${domain} (NXDOMAIN). Ready to claim as a free LUNA site URL now, and check with a domain registrar if you want to purchase ${domain}.`;

    return {
      domain,
      validFormat: true,
      slug,
      dnsRegistered,
      hasActiveWebsiteRecords,
      slugTakenInLuna,
      statusMessage,
    };
  } catch {
    return {
      domain,
      validFormat: true,
      slug,
      dnsRegistered: false,
      hasActiveWebsiteRecords: false,
      slugTakenInLuna,
      statusMessage: `Live DNS check timed out, but LUNA site slug /sites/${slug}/ is ready.`,
    };
  }
}

// ---------- Document & Presentation Planning ----------

function appendSourcesToDocument(
  docSpec: DocumentSpec,
  sources: Array<{ title: string; uri: string }>,
  language?: string,
): DocumentSpec {
  if (!Array.isArray(docSpec.sections)) docSpec.sections = [];
  if (sources.length === 0) return docSpec;
  docSpec.sources = sources;
  const alreadyHasSources = docSpec.sections.some((s) =>
    /sources|references|citations|المصادر|المراجع/i.test(s.heading || ''),
  );
  if (!alreadyHasSources) {
    const isAr = language === 'ar' || /[\u0600-\u06FF]/.test(docSpec.title || '');
    docSpec.sections.push({
      heading: isAr ? 'المصادر والمراجع الموثقة' : 'Verified Sources & References',
      body: isAr
        ? 'تم جمع الحقائق والبيانات الواردة في هذا المستند والتحقق منها عبر بحث الويب المباشر:'
        : 'Key facts, metrics, and context in this document were grounded via live web search from the following sources:',
      bullets: sources.map((s) => `${s.title} — ${s.uri}`),
    });
  }
  return docSpec;
}

function appendSourcesToPresentation(
  deck: PresentationSpec,
  sources: Array<{ title: string; uri: string }>,
  language?: string,
): PresentationSpec {
  if (!Array.isArray(deck.slides)) deck.slides = [];
  if (sources.length === 0) return deck;
  deck.sources = sources;
  const alreadyHasSources = deck.slides.some((s) =>
    /sources|references|citations|المصادر|المراجع/i.test(s.title || ''),
  );
  if (!alreadyHasSources) {
    const isAr = language === 'ar' || /[\u0600-\u06FF]/.test(deck.title || '');
    deck.slides.push({
      id: `slide_sources_${deck.slides.length + 1}`,
      layout: 'conclusion',
      title: isAr ? 'المصادر والمراجع الموثقة' : 'Verified Sources & References',
      subtitle: isAr ? 'مراجع البحث المباشر' : 'Live Web Search Grounding',
      bullets: sources.slice(0, 6).map((s) => `${s.title} — ${s.uri}`),
      speakerNotes: sources.map((s) => `${s.title}: ${s.uri}`).join('\n'),
    });
  }
  return deck;
}

async function generateResearchedDocumentSpec(
  env: WorkerEnv,
  {
    prompt,
    format,
    language,
    pageTarget,
    contextText,
    useWebSearch = true,
    hideLunaBranding,
  }: {
    prompt: string;
    format: 'pdf' | 'docx';
    language?: string;
    pageTarget?: number;
    contextText?: string;
    useWebSearch?: boolean;
    hideLunaBranding?: boolean;
  },
): Promise<{ document: DocumentSpec; sources: Array<{ title: string; uri: string }>; searchQuery: string; modelUsed: string }> {
  const sectionTarget = Math.min(10, Math.max(4, Math.round((pageTarget || 6) * 0.75)));
  const isPdf = format === 'pdf';
  const shouldHideBrand = Boolean(hideLunaBranding) || detectHideLunaBranding(prompt);
  const targetModel = isPdf ? 'gemini-3.1-flash-lite' : getDefaultInternalModel(env);
  const searchBundle = useWebSearch
    ? await performLiveWebSearch(prompt, language || 'auto')
    : { searchQuery: '', items: [], sources: [], contextText: '' };

  const researchBlock = searchBundle.contextText
    ? `\n\nBackground Research Findings for "${searchBundle.searchQuery}":\n${searchBundle.contextText}`
    : '';
  const extraContext = contextText ? `\n\nAdditional Reference Context:\n${contextText.slice(0, 12000)}` : '';
  const pdfNoSourcesRule = isPdf
    ? ' Do NOT include any Sources, References, Citations, bibliography, or external URLs anywhere in the document headings, body, or bullets.'
    : '';
  const brandRule = shouldHideBrand
    ? ' Do NOT mention LUNA or LUNA AI anywhere in the title, subtitle, docType, author, or text.'
    : '';
  const userPrompt = `Topic: ${prompt.trim()}\nTarget sections: ${sectionTarget}\nFormat: ${format}${researchBlock}${extraContext}`;

  const { text, modelUsed } = await generateUnifiedTextWorker(env, {
    primaryModel: targetModel,
    contents: userPrompt,
    systemInstruction:
      `You are an expert editorial document writer crafting a polished, publication-ready report comparable to Gemini Canvas and ChatGPT Canvas reports. Ground facts in the provided background research findings. Automatically write the entire document (title, subtitle, docType, executiveSummary, headings, body, bullets, tables, and chart labels) in the exact same language as the Topic prompt. You MUST populate title, subtitle, docType, executiveSummary, imageTopicEn (a short 2-4 word concrete English phrase naming the core visual subject of the report, e.g., "solar energy panels" or "coffee roasting beans", or "" if the topic is purely abstract), and at least 4 rich sections (each with heading, optional imageQuery [a short 3-6 word concrete English photo search query that MUST explicitly include the main document topic and depict a real photograph directly relevant to that section; leave imageQuery as "" empty string for abstract/summary/conclusion/recommendation/budget/financial/methodology/policy sections or whenever no literal on-topic photo exists], 2-4 sentence body, and 3-5 crisp informative bullets; add a comparison table or numeric chart when helpful).${pdfNoSourcesRule}${brandRule}`,
    thinkingLevel: 'MINIMAL',
    jsonMode: true,
    responseSchema: {
      type: 'OBJECT',
      required: ['title', 'subtitle', 'docType', 'executiveSummary', 'sections'],
      properties: {
        title: { type: 'STRING' },
        subtitle: { type: 'STRING' },
        docType: { type: 'STRING' },
        executiveSummary: { type: 'STRING' },
        imageTopicEn: { type: 'STRING' },
        sections: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            required: ['heading', 'body', 'bullets'],
            properties: {
              heading: { type: 'STRING' },
              body: { type: 'STRING' },
              imageQuery: { type: 'STRING' },
              bullets: { type: 'ARRAY', items: { type: 'STRING' } },
              table: {
                type: 'OBJECT',
                properties: {
                  headers: { type: 'ARRAY', items: { type: 'STRING' } },
                  rows: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'STRING' } } },
                },
              },
              chart: {
                type: 'OBJECT',
                properties: {
                  title: { type: 'STRING' },
                  labels: { type: 'ARRAY', items: { type: 'STRING' } },
                  values: { type: 'ARRAY', items: { type: 'NUMBER' } },
                  unit: { type: 'STRING' },
                },
              },
            },
          },
        },
      },
    },
  });

  let finalModelUsed = modelUsed;
  let docSpec = parseGeminiJson<DocumentSpec>(text, {
    title: prompt.trim().slice(0, 80),
    sections: [],
  });

  if (!Array.isArray(docSpec.sections) || docSpec.sections.length === 0) {
    const { text: retryText, modelUsed: retryModel } = await generateUnifiedTextWorker(env, {
      primaryModel: targetModel,
      contents: `${userPrompt}\n\nReturn ONLY a valid JSON object with keys: title, subtitle, docType, executiveSummary, sections (array of ${sectionTarget} objects each having heading, imageQuery, body, bullets array).${pdfNoSourcesRule}${brandRule}`,
      thinkingLevel: 'MINIMAL',
      jsonMode: true,
    });
    finalModelUsed = retryModel;
    const retried = parseGeminiJson<DocumentSpec>(retryText, docSpec);
    if (Array.isArray(retried.sections) && retried.sections.length > 0) docSpec = retried;
  }

  if (!Array.isArray(docSpec.sections) || docSpec.sections.length === 0) {
    docSpec.sections = searchBundle.items.slice(0, 4).map((item, idx) => ({
      heading: item.title || `Key Finding ${idx + 1}`,
      body: item.snippet,
      ...(isPdf ? {} : { bullets: [`Source URL: ${item.uri}`] }),
    }));
  }

  if (isPdf && Array.isArray(docSpec.sections)) {
    docSpec.sections = docSpec.sections
      .filter((sec) => sec && !/sources|references|citations|bibliography|المصادر|المراجع/i.test(sec.heading || ''))
      .map((sec) => ({
        ...sec,
        bullets: Array.isArray(sec.bullets)
          ? sec.bullets.filter((b) => !/source url\s*:|https?:\/\//i.test(String(b || '')))
          : sec.bullets,
      }));
  }

  // Attach distinct, strictly topic-relevant real photographs to up to 4 non-abstract sections.
  // Never fall back to unrelated pool images — omitting an image is strictly better than showing an off-topic photo.
  const plannerTopicEn = String((docSpec as DocumentSpec & { imageTopicEn?: string }).imageTopicEn || '').trim();
  const topicContext = plannerTopicEn || (docSpec.title || prompt).trim();
  delete (docSpec as DocumentSpec & { imageTopicEn?: string }).imageTopicEn;

  if (Array.isArray(docSpec.sections) && docSpec.sections.length > 0 && topicContext) {
    const eligible = docSpec.sections
      .map((sec, idx) => ({ sec, idx }))
      .filter(({ sec }) => {
        if (!sec || sec.image) return false;
        if (isAbstractWorkerSection(sec.heading)) return false;
        if (typeof sec.imageQuery === 'string' && sec.imageQuery.trim() === '') return false;
        return true;
      })
      .slice(0, 4);

    if (eligible.length > 0) {
      const perSec = await Promise.allSettled(
        eligible.map(async ({ sec, idx }) => {
          const sectionQuery = (sec.imageQuery || '').trim();
          const query = sectionQuery || `${sec.heading || ''} ${topicContext}`.trim();
          const imgs = await searchWebImages(query, 5, topicContext).catch(() => []);
          return { idx, sec, imgs };
        }),
      );
      const usedUrls = new Set<string>();
      for (const r of perSec) {
        if (r.status !== 'fulfilled') continue;
        const { idx, sec, imgs } = r.value;
        const pick = imgs.find((img) => !usedUrls.has(img.imageUrl.toLowerCase()));
        if (pick) {
          usedUrls.add(pick.imageUrl.toLowerCase());
          docSpec.sections[idx].image = {
            imageUrl: pick.imageUrl,
            thumbnailUrl: pick.thumbnailUrl,
            caption: pick.title || sec.heading || docSpec.title,
          };
        }
      }
    }
  }

  docSpec.language = /[\u0600-\u06FF]/.test(`${docSpec.title || ''} ${prompt}`) ? 'ar' : 'en';
  if (shouldHideBrand) {
    docSpec.hideLunaBranding = true;
    if (docSpec.author && /luna/i.test(docSpec.author)) {
      delete docSpec.author;
    }
  }

  if (isPdf) {
    delete docSpec.sources;
    return {
      document: docSpec,
      sources: [],
      searchQuery: '',
      modelUsed: finalModelUsed,
    };
  }

  docSpec = appendSourcesToDocument(docSpec, searchBundle.sources, docSpec.language);

  return {
    document: docSpec,
    sources: searchBundle.sources,
    searchQuery: searchBundle.searchQuery,
    modelUsed: finalModelUsed,
  };
}

async function generateResearchedPresentationSpec(
  env: WorkerEnv,
  {
    topic,
    audience,
    objective,
    slideCount,
    theme,
    language,
    contextText,
    useWebSearch = true,
  }: {
    topic: string;
    audience?: string;
    objective?: string;
    slideCount?: number;
    theme?: PresentationSpec['theme'];
    language?: string;
    contextText?: string;
    useWebSearch?: boolean;
  },
): Promise<{ presentation: PresentationSpec; sources: Array<{ title: string; uri: string }>; searchQuery: string }> {
  const count = Math.min(18, Math.max(4, Number(slideCount || 7)));
  const searchBundle = useWebSearch
    ? await performLiveWebSearch(topic, detectPromptLanguage(topic))
    : { searchQuery: '', items: [], sources: [], contextText: '' };

  const researchBlock = searchBundle.contextText
    ? `\n\nLive Web Research Findings for "${searchBundle.searchQuery}":\n${searchBundle.contextText}`
    : '';
  const extraContext = contextText ? `\n\nAdditional Reference Context:\n${contextText.slice(0, 12000)}` : '';
  const userPrompt = `Topic: ${topic.trim()}\nAudience: ${audience || 'General & Executive Audience'}\nObjective: ${objective || 'Inform, align, and inspire action'}\nSlide Count: ${count}\nTheme: ${theme || 'modern'}${researchBlock}${extraContext}`;

  const { text } = await generateUnifiedTextWorker(env, {
    primaryModel: getDefaultInternalModel(env),
    contents: userPrompt,
    systemInstruction:
      'You are LUNA Presentation Studio. Plan a visually diverse, factual, executive-grade slide deck grounded in the provided live web research findings. Automatically write all slide titles, subtitles, bullets, metrics, and speakerNotes in the exact same language as the Topic prompt. You MUST populate title, subtitle, audience, objective, and the requested slides array using varied layouts (cover, agenda, two-column, comparison, timeline, chart-data, metrics, conclusion) with crisp bullets and speakerNotes on every slide.',
    thinkingLevel: 'MINIMAL',
    jsonMode: true,
    responseSchema: {
      type: 'OBJECT',
      required: ['title', 'subtitle', 'audience', 'objective', 'slides'],
      properties: {
        title: { type: 'STRING' },
        subtitle: { type: 'STRING' },
        audience: { type: 'STRING' },
        objective: { type: 'STRING' },
        slides: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            required: ['id', 'layout', 'title', 'bullets', 'speakerNotes'],
            properties: {
              id: { type: 'STRING' },
              layout: { type: 'STRING' },
              title: { type: 'STRING' },
              subtitle: { type: 'STRING' },
              bullets: { type: 'ARRAY', items: { type: 'STRING' } },
              leftTitle: { type: 'STRING' },
              leftPoints: { type: 'ARRAY', items: { type: 'STRING' } },
              rightTitle: { type: 'STRING' },
              rightPoints: { type: 'ARRAY', items: { type: 'STRING' } },
              metrics: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    label: { type: 'STRING' },
                    value: { type: 'STRING' },
                    note: { type: 'STRING' },
                  },
                },
              },
              chart: {
                type: 'OBJECT',
                properties: {
                  title: { type: 'STRING' },
                  type: { type: 'STRING' },
                  labels: { type: 'ARRAY', items: { type: 'STRING' } },
                  values: { type: 'ARRAY', items: { type: 'NUMBER' } },
                },
              },
              visualNote: { type: 'STRING' },
              speakerNotes: { type: 'STRING' },
            },
          },
        },
      },
    },
  });

  let deck = parseGeminiJson<PresentationSpec>(text, {
    title: topic.trim().slice(0, 80),
    theme: theme || 'modern',
    slides: [],
  });

  if (!Array.isArray(deck.slides) || deck.slides.length === 0) {
    const { text: retryText } = await generateUnifiedTextWorker(env, {
      primaryModel: getDefaultInternalModel(env),
      contents: `${userPrompt}\n\nReturn ONLY a valid JSON object with keys: title, subtitle, audience, objective, slides (array of ${count} objects each having id, layout, title, bullets array, speakerNotes).`,
      thinkingLevel: 'MINIMAL',
      jsonMode: true,
    });
    const retried = parseGeminiJson<PresentationSpec>(retryText, deck);
    if (Array.isArray(retried.slides) && retried.slides.length > 0) deck = retried;
  }

  if (!Array.isArray(deck.slides) || deck.slides.length === 0) {
    deck.slides = [
      { id: 'slide_1', layout: 'cover', title: deck.title || topic.trim(), subtitle: 'Researched Briefing' },
      ...searchBundle.items.slice(0, 4).map((item, idx) => ({
        id: `slide_${idx + 2}`,
        layout: 'agenda' as const,
        title: item.title,
        bullets: [item.snippet.slice(0, 260)],
        speakerNotes: item.uri,
      })),
    ];
  }

  deck.theme = theme || 'modern';
  deck.language = /[\u0600-\u06FF]/.test(`${deck.title || ''} ${topic}`) ? 'ar' : 'en';
  deck = appendSourcesToPresentation(deck, searchBundle.sources, deck.language);

  return {
    presentation: deck,
    sources: searchBundle.sources,
    searchQuery: searchBundle.searchQuery,
  };
}

// ---------- Google Slides Helpers (Pure Fetch) ----------

const SLIDE_THEMES: Record<
  PresentationSpec['theme'],
  { bg: string; surface: string; title: string; body: string; accent: string; darkCover: boolean }
> = {
  corporate: { bg: 'FAF9FC', surface: 'FFFFFF', title: '17151F', body: '4A4756', accent: '8057DC', darkCover: true },
  academic: { bg: 'FFFFFF', surface: 'F4F4F8', title: '1A1A2E', body: '3E3E52', accent: '3D5A80', darkCover: false },
  minimalist: { bg: 'FFFFFF', surface: 'F7F6FA', title: '111116', body: '555362', accent: '111116', darkCover: false },
  modern: { bg: '09090D', surface: '191922', title: 'F7F6FA', body: 'C5C3D1', accent: '9670F5', darkCover: true },
  creative: { bg: '111116', surface: '1E1B2E', title: 'F7F6FA', body: 'D4CFF0', accent: 'B8A0FF', darkCover: true },
  educational: { bg: 'F8FAFC', surface: 'FFFFFF', title: '0F172A', body: '475569', accent: '0284C7', darkCover: false },
  scientific: { bg: '0B1120', surface: '162032', title: 'F8FAFC', body: 'CBD5E1', accent: '38BDF8', darkCover: true },
};

function hexToRgb(hex: string) {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  return {
    red: (parseInt(full.slice(0, 2), 16) || 0) / 255,
    green: (parseInt(full.slice(2, 4), 16) || 0) / 255,
    blue: (parseInt(full.slice(4, 6), 16) || 0) / 255,
  };
}

async function googleApiJson<T>(url: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({} as { error?: { message?: string } }));
    const detail = errBody?.error?.message || `Google API returned status ${res.status}`;
    throw new ApiError(res.status, 'GOOGLE_SLIDES_ERROR', `Google Slides error (${res.status}): ${detail}`);
  }
  return (await res.json()) as T;
}

async function exportGoogleSlidesAsPptxBytes(presentationId: string, accessToken: string): Promise<Uint8Array> {
  const mime = encodeURIComponent(
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(presentationId)}/export?mimeType=${mime}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new ApiError(
      res.status,
      'GOOGLE_DRIVE_ERROR',
      res.status === 401 || res.status === 403
        ? 'Google Drive export permission expired or declined. Please reconnect via Sign in with Google.'
        : `Failed to export .PPTX from Google Slides (${res.status}): ${errText.slice(0, 200)}`,
    );
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function createGoogleSlidesPresentationWorker(deck: PresentationSpec, accessToken: string) {
  const title = (deck.title || 'LUNA AI Presentation').trim().slice(0, 200);
  const created = await googleApiJson<{
    presentationId: string;
    slides?: Array<{ objectId: string }>;
    pageSize?: { width?: { magnitude: number; unit: string }; height?: { magnitude: number; unit: string } };
  }>('https://slides.googleapis.com/v1/presentations', accessToken, {
    method: 'POST',
    body: JSON.stringify({ title }),
  });

  const presentationId = created.presentationId;
  const initialSlideIds = (created.slides || []).map((s) => s.objectId);
  const toPt = (dim?: { magnitude: number; unit: string }, fallback = 720) => {
    if (!dim || !dim.magnitude) return fallback;
    return dim.unit === 'EMU' ? dim.magnitude / 12700 : dim.magnitude;
  };
  const pageW = toPt(created.pageSize?.width, 720);
  const pageH = toPt(created.pageSize?.height, 405);
  const palette = SLIDE_THEMES[deck.theme] || SLIDE_THEMES.modern;
  const isRtl = deck.language === 'ar' || /[\u0600-\u06FF]/.test(title);
  const fontFamily = isRtl ? 'Noto Sans Arabic' : 'Inter';
  const slides: SlideSpec[] =
    Array.isArray(deck.slides) && deck.slides.length > 0
      ? deck.slides.slice(0, 24)
      : [{ id: 'slide_1', layout: 'cover', title, subtitle: deck.subtitle || 'Generated with LUNA AI' }];

  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${++seq}_${Date.now().toString(36).slice(-4)}`;
  const requests: Array<Record<string, unknown>> = [];

  const addShape = (
    pageId: string,
    shapeType: 'RECTANGLE' | 'ROUND_RECTANGLE' | 'ELLIPSE',
    x: number,
    y: number,
    w: number,
    h: number,
    fillHex: string,
    alpha = 1,
    borderHex?: string,
  ) => {
    const objectId = nextId('shp');
    requests.push({
      createShape: {
        objectId,
        shapeType,
        elementProperties: {
          pageObjectId: pageId,
          size: { width: { magnitude: Math.max(1, w), unit: 'PT' }, height: { magnitude: Math.max(1, h), unit: 'PT' } },
          transform: { scaleX: 1, scaleY: 1, translateX: x, translateY: y, unit: 'PT' },
        },
      },
    });
    requests.push({
      updateShapeProperties: {
        objectId,
        shapeProperties: {
          shapeBackgroundFill: { solidFill: { color: { rgbColor: hexToRgb(fillHex) }, alpha } },
          outline: borderHex
            ? { outlineFill: { solidFill: { color: { rgbColor: hexToRgb(borderHex) }, alpha: 0.35 } }, weight: { magnitude: 1, unit: 'PT' } }
            : { propertyState: 'NOT_RENDERED' },
        },
        fields: borderHex
          ? 'shapeBackgroundFill.solidFill.color,shapeBackgroundFill.solidFill.alpha,outline.outlineFill,outline.weight'
          : 'shapeBackgroundFill.solidFill.color,shapeBackgroundFill.solidFill.alpha,outline.propertyState',
      },
    });
  };

  const addTextBox = (
    pageId: string,
    text: string,
    opts: {
      x: number;
      y: number;
      w: number;
      h: number;
      fontSize: number;
      colorHex: string;
      bold?: boolean;
      align?: 'START' | 'CENTER' | 'END';
      bullets?: boolean;
      spaceBelow?: number;
    },
  ) => {
    const cleanText = text.replace(/\r/g, '').trim();
    if (!cleanText) return;
    const objectId = nextId('txt');
    requests.push({
      createShape: {
        objectId,
        shapeType: 'TEXT_BOX',
        elementProperties: {
          pageObjectId: pageId,
          size: { width: { magnitude: Math.max(10, opts.w), unit: 'PT' }, height: { magnitude: Math.max(10, opts.h), unit: 'PT' } },
          transform: { scaleX: 1, scaleY: 1, translateX: opts.x, translateY: opts.y, unit: 'PT' },
        },
      },
    });
    requests.push({ insertText: { objectId, insertionIndex: 0, text: cleanText } });
    requests.push({
      updateTextStyle: {
        objectId,
        style: {
          foregroundColor: { opaqueColor: { rgbColor: hexToRgb(opts.colorHex) } },
          fontSize: { magnitude: opts.fontSize, unit: 'PT' },
          bold: Boolean(opts.bold),
          fontFamily,
        },
        textRange: { type: 'ALL' },
        fields: 'foregroundColor,fontSize,bold,fontFamily',
      },
    });
    requests.push({
      updateParagraphStyle: {
        objectId,
        style: {
          alignment: opts.align || (isRtl ? 'END' : 'START'),
          direction: isRtl ? 'RIGHT_TO_LEFT' : 'LEFT_TO_RIGHT',
          ...(opts.spaceBelow !== undefined ? { spaceBelow: { magnitude: opts.spaceBelow, unit: 'PT' } } : {}),
        },
        textRange: { type: 'ALL' },
        fields: opts.spaceBelow !== undefined ? 'alignment,direction,spaceBelow' : 'alignment,direction',
      },
    });
    if (opts.bullets) {
      requests.push({
        createParagraphBullets: { objectId, textRange: { type: 'ALL' }, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' },
      });
    }
  };

  slides.forEach((s, index) => {
    const slideId = nextId('slide');
    const isCover = s.layout === 'cover' || index === 0;
    const bgHex = isCover && palette.darkCover ? '09090D' : palette.bg;
    const titleHex = isCover && palette.darkCover ? 'F7F6FA' : palette.title;
    const bodyHex = isCover && palette.darkCover ? 'B8B5C6' : palette.body;

    requests.push({
      createSlide: { objectId: slideId, insertionIndex: index, slideLayoutReference: { predefinedLayout: 'BLANK' } },
    });
    requests.push({
      updatePageProperties: {
        objectId: slideId,
        pageProperties: { pageBackgroundFill: { solidFill: { color: { rgbColor: hexToRgb(bgHex) } } } },
        fields: 'pageBackgroundFill.solidFill.color',
      },
    });
    addShape(slideId, 'RECTANGLE', 0, 0, pageW, 5, palette.accent, 1);

    if (isCover) {
      addShape(slideId, 'ELLIPSE', pageW - 145, 58, 108, 108, palette.accent, 0.18);
      addTextBox(slideId, 'LUNA AI', { x: 48, y: 44, w: 220, h: 24, fontSize: 11, bold: true, colorHex: palette.accent });
      addTextBox(slideId, s.title || title, { x: 48, y: 112, w: pageW - 110, h: 105, fontSize: 30, bold: true, colorHex: titleHex });
      if (s.subtitle || deck.subtitle) {
        addTextBox(slideId, s.subtitle || deck.subtitle || '', { x: 48, y: 222, w: pageW - 110, h: 56, fontSize: 15, colorHex: bodyHex });
      }
      return;
    }

    addTextBox(slideId, (s.layout || 'insight').toUpperCase(), { x: 40, y: 20, w: 220, h: 18, fontSize: 8.5, bold: true, colorHex: palette.accent });
    addTextBox(slideId, s.title || `Slide ${index + 1}`, { x: 40, y: 36, w: pageW - 80, h: 34, fontSize: 21, bold: true, colorHex: titleHex });
    if (s.subtitle) {
      addTextBox(slideId, s.subtitle, { x: 40, y: 70, w: pageW - 80, h: 22, fontSize: 11, colorHex: bodyHex });
    }
    const bodyTop = s.subtitle ? 98 : 84;
    const bodyHeight = pageH - bodyTop - 36;
    addShape(slideId, 'ROUND_RECTANGLE', 40, bodyTop, pageW - 80, bodyHeight, palette.surface, 1, palette.accent);
    const bulletLines = (s.bullets && s.bullets.length > 0 ? s.bullets : [s.subtitle || s.title]).slice(0, 7).join('\n');
    addTextBox(slideId, bulletLines, {
      x: 58,
      y: bodyTop + 18,
      w: pageW - 116,
      h: bodyHeight - 36,
      fontSize: 12.5,
      colorHex: bodyHex,
      bullets: true,
      spaceBelow: 8,
    });
    addTextBox(slideId, `LUNA AI  ·  ${title}`, { x: 40, y: pageH - 26, w: pageW - 150, h: 18, fontSize: 8.5, colorHex: bodyHex });
    addTextBox(slideId, `${index + 1} / ${slides.length}`, { x: pageW - 110, y: pageH - 26, w: 70, h: 18, fontSize: 8.5, colorHex: bodyHex, align: 'END' });
  });

  for (const oldId of initialSlideIds) {
    requests.push({ deleteObject: { objectId: oldId } });
  }

  await googleApiJson(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}:batchUpdate`,
    accessToken,
    { method: 'POST', body: JSON.stringify({ requests }) },
  );

  const pptxBytes = await exportGoogleSlidesAsPptxBytes(presentationId, accessToken);
  return {
    presentationId,
    googleSlidesUrl: `https://docs.google.com/presentation/d/${presentationId}/edit`,
    pptxBytes,
  };
}

// ---------- File Analysis Helper (Edge-safe via JSZip) ----------

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stripXmlTags(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/a:p>/g, '\n')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<\/w:tc>/g, ' | ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractStructuredFileTextEdge(fileName: string, mimeType: string, base64Data: string) {
  const bytes = base64ToUint8(base64Data);
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.docx') || mimeType.includes('wordprocessingml')) {
    const zip = await JSZip.loadAsync(bytes);
    const docXml = await zip.file('word/document.xml')?.async('string');
    const text = docXml ? stripXmlTags(docXml) : 'Unable to locate document.xml inside DOCX archive.';
    return { fileName, format: 'DOCX', extractedText: text.slice(0, 120000), characterCount: text.length };
  }

  if (lower.endsWith('.pptx') || mimeType.includes('presentationml')) {
    const zip = await JSZip.loadAsync(bytes);
    const slideNames = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => Number(a.match(/slide(\d+)\.xml/)?.[1] || 0) - Number(b.match(/slide(\d+)\.xml/)?.[1] || 0));
    const parts: string[] = [];
    for (let i = 0; i < slideNames.length; i++) {
      const xml = await zip.file(slideNames[i])?.async('string');
      if (xml) parts.push(`--- Slide ${i + 1} ---\n${stripXmlTags(xml)}`);
    }
    const text = parts.join('\n\n') || 'No slide XML content found.';
    return { fileName, format: 'PPTX', extractedText: text.slice(0, 120000), characterCount: text.length };
  }

  if (lower.endsWith('.xlsx') || mimeType.includes('spreadsheetml')) {
    const zip = await JSZip.loadAsync(bytes);
    const sharedXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) || '';
    const sharedStrings = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => stripXmlTags(m[1]));
    const sheetPaths = Object.keys(zip.files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
    const sheetsText: string[] = [];
    for (let sIdx = 0; sIdx < sheetPaths.length; sIdx++) {
      const xml = (await zip.file(sheetPaths[sIdx])?.async('string')) || '';
      const rowLines: string[] = [];
      for (const rowMatch of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
        const vals: string[] = [];
        for (const cellMatch of rowMatch[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
          const attrs = cellMatch[1];
          const inner = cellMatch[2];
          const isShared = /\bt="s"/.test(attrs);
          const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1] || inner.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] || '';
          vals.push(isShared ? sharedStrings[Number(v)] || v : decodeXmlEntities(v));
        }
        if (vals.length > 0) rowLines.push(vals.join(' | '));
      }
      sheetsText.push(`### Sheet ${sIdx + 1}\n${rowLines.slice(0, 400).join('\n')}`);
    }
    const text = sheetsText.join('\n\n') || 'Empty spreadsheet.';
    return { fileName, format: 'XLSX', extractedText: text.slice(0, 120000), characterCount: text.length };
  }

  const plainText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const ext = lower.split('.').pop()?.toUpperCase() || 'TEXT';
  return { fileName, format: ext, extractedText: plainText.slice(0, 120000), characterCount: plainText.length };
}

// ---------- SSE Stream Forwarder ----------

function createGeminiSseResponse({
  upstreamStream,
  modelUsed,
  requestedModel,
  mode,
  initialCitations = [],
  stageMessages = [],
}: {
  upstreamStream: () => Promise<{
    chunks: AsyncIterable<UnifiedStreamChunk>;
    modelUsed: string;
    fallbackReason?: string;
  }>;
  modelUsed?: string;
  requestedModel?: string;
  mode: 'chat' | 'research';
  initialCitations?: Array<{ title: string; uri: string }>;
  stageMessages?: string[];
}): Response {
  const encoder = new TextEncoder();

  const readable = new ReadableStream({
    async start(controller) {
      const writeEvent = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      };

      try {
        for (const stage of stageMessages) {
          writeEvent({ type: 'stage', stage });
        }

        const { chunks, modelUsed: finalModel, fallbackReason } = await upstreamStream();
        const effectiveModel = finalModel || modelUsed || requestedModel || 'openai/gpt-oss-20b';
        if (mode === 'chat') {
          writeEvent({
            type: 'meta',
            model: effectiveModel,
            ...(requestedModel ? { requestedModel } : {}),
            ...(fallbackReason ? { fallbackReason } : {}),
          });
        }
        const citationsMap = new Map<string, { title: string; uri: string }>(
          initialCitations.map((c) => [c.uri, c]),
        );

        for await (const chunk of chunks) {
          const text = chunk.text || '';
          const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (Array.isArray(groundingChunks)) {
            for (const gc of groundingChunks) {
              if (gc.web?.uri) {
                citationsMap.set(gc.web.uri, { title: gc.web.title || gc.web.uri, uri: gc.web.uri });
              }
            }
          }
          if (text) writeEvent({ type: 'chunk', text });
        }

        if (mode === 'chat') {
          writeEvent({
            type: 'done',
            model: effectiveModel,
            ...(requestedModel ? { requestedModel } : {}),
            ...(fallbackReason ? { fallbackReason } : {}),
            citations: Array.from(citationsMap.values()),
          });
        } else {
          writeEvent({ type: 'done', sources: Array.from(citationsMap.values()) });
        }
      } catch (err) {
        const formatted = formatGeminiError(err);
        writeEvent({ type: 'error', error: formatted.message, code: formatted.code });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(readable, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

let cachedLogoBytes: Uint8Array | null | undefined;

async function getLunaLogoBytes(env: WorkerEnv, origin: string): Promise<Uint8Array | null> {
  if (cachedLogoBytes !== undefined) return cachedLogoBytes;
  try {
    const assetRes = await env.ASSETS.fetch(
      new Request(`${origin}/assets/aistudio/image_dd082bb5.png`),
    );
    if (!assetRes.ok) {
      cachedLogoBytes = null;
      return null;
    }
    const bytes = new Uint8Array(await assetRes.arrayBuffer());
    cachedLogoBytes = bytes.length > 100 ? bytes : null;
    return cachedLogoBytes;
  } catch {
    cachedLogoBytes = null;
    return null;
  }
}

function safeFileSlug(raw: string | undefined, fallback: string): string {
  return (
    (raw || fallback)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || fallback
  ).slice(0, 48);
}

function toBinaryResponse(bytes: Uint8Array, contentType: string, filename: string): Response {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new Response(copy.buffer, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}

async function proxyToNodeBackend(req: Request, env: WorkerEnv, url: URL): Promise<Response | null> {
  const backendBase = env.NODE_BACKEND_URL?.trim().replace(/\/$/, '');
  if (!backendBase) return null;
  const target = `${backendBase}${url.pathname}${url.search}`;
  const headers = new Headers(req.headers);
  headers.delete('host');
  return fetch(target, {
    method: req.method,
    headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body,
  });
}

// ---------- Main Cloudflare Worker Handler ----------

export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(req.url);
    const pathname = url.pathname;

    // 1. Live Hosted Website Endpoints (/sites/:slug and /sites/:slug/*)
    if (pathname.startsWith('/sites/') && req.method === 'GET') {
      const rest = pathname.slice('/sites/'.length);
      const slashIdx = rest.indexOf('/');
      const slug = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
      const relPath = slashIdx === -1 ? '' : rest.slice(slashIdx + 1);
      if (isValidSiteSlug(slug)) {
        const siteRes = await serveHostedSiteResponse(slug, relPath, url);
        if (siteRes) return siteRes;
        return new Response('Website not found. Publish it from LUNA Website Builder first.', { status: 404 });
      }
    }

    // 2. API Routes
    if (pathname.startsWith('/api/')) {
      // GET /api/health
      if (pathname === '/api/health' && req.method === 'GET') {
        const openAiKeys = getWorkerOpenAiKeys(env);
        const groqKeys = getWorkerGroqKeys(env);
        const geminiKeys = getWorkerGeminiKeys(env);
        const openaiHealthy = getActiveOpenAiKeys(openAiKeys).length > 0;
        const groqHealthy = getActiveGroqKeys(groqKeys).length > 0;
        const groqAvailableModels =
          url.searchParams.get('probe') === 'groq' && groqKeys.length > 0
            ? await fetchGroqModelIds(groqKeys[0])
            : undefined;
        return jsonResponse({
          ok: true,
          service: 'LUNA AI Platform',
          runtime: 'cloudflare-workers',
          geminiConfigured: hasUsableGeminiKey(env),
          geminiKeyCount: geminiKeys.length,
          openaiConfigured: hasUsableOpenAiKey(env) && openaiHealthy,
          openaiKeyCount: openAiKeys.length,
          openaiStatus: openaiHealthy ? 'ok' : getOpenAiFailureCategory(),
          groqConfigured: hasUsableGroqKey(env),
          groqKeyCount: groqKeys.length,
          groqStatus: groqHealthy ? 'ok' : getGroqFailureCategory(),
          ...(groqAvailableModels ? { groqAvailableModels } : {}),
          detectedAiEnvs: getWorkerDetectedAiEnvSummary(env),
          ...(openaiHealthy ? {} : { openaiDetail: getLastOpenAiErrorDetail() }),
          ...(groqHealthy ? {} : { groqDetail: getLastGroqErrorDetail() }),
          timestamp: new Date().toISOString(),
          models: SUPPORTED_MODELS,
        });
      }

      // GET /api/office-addin/manifest.xml
      if (pathname === '/api/office-addin/manifest.xml' && req.method === 'GET') {
        const assetRes = await env.ASSETS.fetch(new Request(new URL('/office-addin/manifest.xml', url.origin)));
        if (!assetRes.ok) return new Response('Manifest not found.', { status: 404 });
        const rawXml = await assetRes.text();
        const hostUrl =
          env.APP_URL && env.APP_URL !== 'MY_APP_URL' ? env.APP_URL.replace(/\/$/, '') : url.origin;
        return new Response(rawXml.replaceAll('https://localhost:3000', hostUrl), {
          status: 200,
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Content-Disposition': 'attachment; filename="luna-ai-powerpoint-manifest.xml"',
          },
        });
      }

      // POST /api/gemini/chat (SSE)
      if (pathname === '/api/gemini/chat' && req.method === 'POST') {
        const body = await readJsonBody<{
          messages?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
          model?: string;
          thinkingLevel?: string;
          useSearch?: boolean;
          language?: string;
          responseStyle?: string;
          attachments?: Array<{ name: string; mimeType: string; base64Data?: string; textContent?: string }>;
        }>(req);

        if (!Array.isArray(body.messages) || body.messages.length === 0) {
          return jsonResponse({ error: 'Messages array is required.' }, 400);
        }

        const selectedModel = resolveModel(body.model, env);
        const styleDirective =
          body.responseStyle === 'concise'
            ? 'Be crisp, direct, and concise.'
            : body.responseStyle === 'detailed'
              ? 'Provide thorough explanations, clear structure, and concrete examples.'
              : body.responseStyle === 'technical'
                ? 'Adopt an authoritative engineering tone with precise technical depth.'
                : 'Balance clarity, thoroughness, and readability.';

        const langDirective =
          'Automatically detect the exact language of the user\'s latest question or message and respond completely in that exact same language (including proper RTL Arabic when Arabic is used), without following app UI settings unless the user explicitly asks to translate or answer in a different language.';

        const systemInstruction = [
          'You are LUNA AI ("Intelligence Without Limits"), a flagship unified AI operating platform.',
          langDirective,
          styleDirective,
          'Format responses in clean Markdown with syntax-fenced code blocks when showing code.',
          'Be accurate, honest about uncertainty, and never fabricate citations.',
          'If the user asks whether you can make presentations (e.g. "do u make presentations?" or "do you make slides?"), answer "Yes" clearly and concisely explain that they can use Presentation Studio (with SlideSpeak, DeepArena, or GitHub Copilot, with images on every slide). Do NOT generate a full presentation unless they explicitly ask you to create one for a specific topic.',
        ].join(' ');

        const recentMessages = body.messages.slice(-24);
        const contents = recentMessages.map((m, idx) => {
          const parts: Array<Record<string, unknown>> = [];
          const isLastUser = idx === recentMessages.length - 1 && m.role === 'user';
          if (isLastUser && Array.isArray(body.attachments)) {
            for (const att of body.attachments.slice(0, 5)) {
              if (att.textContent) {
                parts.push({ text: `[Attached file: ${att.name}]\n${att.textContent.slice(0, 60000)}` });
              } else if (att.base64Data && att.mimeType) {
                parts.push({ inlineData: { mimeType: att.mimeType, data: att.base64Data } });
              }
            }
          }
          parts.push({ text: String(m.content || '') });
          return { role: m.role === 'assistant' ? 'model' : 'user', parts };
        });

        let searchCitations: Array<{ title: string; uri: string }> = [];
        let finalContents = contents;
        if (body.useSearch) {
          const lastUserMsg = [...body.messages].reverse().find((m) => m.role === 'user')?.content || '';
          if (lastUserMsg.trim()) {
            const searchBundle = await performLiveWebSearch(
              lastUserMsg,
              detectPromptLanguage(lastUserMsg),
            );
            if (searchBundle.contextText) {
              searchCitations = searchBundle.sources;
              finalContents = contents.map((item, idx) =>
                idx === contents.length - 1 && item.role === 'user'
                  ? {
                      ...item,
                      parts: [
                        {
                          text: `[Live Web Search Context for "${searchBundle.searchQuery}"]\n${searchBundle.contextText}\n\nUse these retrieved web facts when answering and cite accurate details.`,
                        },
                        ...item.parts,
                      ],
                    }
                  : item,
              );
            }
          }
        }

        return createGeminiSseResponse({
          mode: 'chat',
          modelUsed: selectedModel,
          requestedModel: selectedModel,
          initialCitations: searchCitations,
          upstreamStream: () =>
            streamUnifiedChunksWorker(env, {
              primaryModel: selectedModel,
              contents: finalContents,
              systemInstruction,
              thinkingLevel: body.thinkingLevel,
            }),
        });
      }

      // POST /api/gemini/utility
      if (pathname === '/api/gemini/utility' && req.method === 'POST') {
        try {
          const { task, content } = await readJsonBody<{ task?: string; content?: string }>(req);
          if (!content) return jsonResponse({ error: 'Content is required.' }, 400);
          const prompt =
            task === 'chat_title'
              ? `Summarize the main theme of this conversation into a concise, descriptive 3 to 6 word chat title.
Rules:
- Write the title in the EXACT same language as the conversation.
- Capture the core topic or goal (ignore greetings like "hi" or "hello").
- Return ONLY the plain title text with no quotes, markdown, emojis, or trailing punctuation.

Conversation:
${content.slice(0, 3000)}`
              : task === 'rewrite_slide_text'
                ? `Rewrite and elevate the following presentation slide text to be crisp, executive-ready, and persuasive. Return only the improved text:\n\n${content}`
                : task === 'speaker_notes'
                  ? `Write natural, insightful presenter speaker notes (120-180 words) for a slide containing:\n\n${content}`
                  : content;
          const { text } = await generateUnifiedTextWorker(env, {
            primaryModel: getDefaultInternalModel(env),
            contents: prompt,
            thinkingLevel: 'MINIMAL',
          });
          const result =
            task === 'chat_title'
              ? text
                  .split('\n')[0]
                  .replace(/^(title|subject|topic)\s*:\s*/i, '')
                  .replace(/^["'`«»#*•\-\s]+|["'`«»#*.\s]+$/g, '')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 80)
              : text;
          return jsonResponse({ result });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/gemini/research (SSE)
      if (pathname === '/api/gemini/research' && req.method === 'POST') {
        const body = await readJsonBody<{
          query?: string;
          mode?: 'quick' | 'deep' | 'planner' | 'report';
          urls?: string[];
          language?: string;
        }>(req);

        if (!body.query || !body.query.trim()) {
          return jsonResponse({ error: 'Research query is required.' }, 400);
        }

        const langInstruction =
          'Automatically detect the language of the research query and write the entire research output in that exact same language (unless the query explicitly asks for another language).';
        const modeDirective =
          body.mode === 'quick'
            ? 'Provide a fast, accurate, cited summary answering the query directly.'
            : body.mode === 'planner'
              ? 'Produce a structured Research Plan: key sub-questions, source verification strategy, hypotheses to test, and conflicting angles to examine.'
              : 'Produce an exhaustive, executive-grade Research Report with: 1) Key Verified Findings, 2) Cross-Source Comparison, 3) Conflicting Claims & Uncertainty Analysis (explicitly separating verified facts from uncertain or contested claims), and 4) Actionable Takeaways.';
        const urlPrompt =
          Array.isArray(body.urls) && body.urls.length > 0
            ? `\nPrioritize analyzing and comparing these URLs alongside web search: ${body.urls.slice(0, 10).join(', ')}`
            : '';

        const webBundle = await performLiveWebSearch(
          body.query.trim(),
          detectPromptLanguage(body.query),
          Array.isArray(body.urls) ? body.urls.slice(0, 6) : [],
        );
        const groundedPrompt = [
          `Research Query: ${body.query.trim()}`,
          urlPrompt,
          webBundle.contextText ? `\nLive Web Search Results & Source Extracts:\n${webBundle.contextText}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        return createGeminiSseResponse({
          mode: 'research',
          initialCitations: webBundle.sources,
          stageMessages: [
            'Searching live web sources and extracting verified references...',
            `Analyzing ${webBundle.sources.length} live web sources and synthesizing findings...`,
          ],
          upstreamStream: () =>
            streamUnifiedChunksWorker(env, {
              primaryModel: getDefaultInternalModel(env),
              contents: groundedPrompt,
              systemInstruction: `You are LUNA Deep Research Agent. ${langInstruction} ${modeDirective} Base claims on the provided live web sources, cite source titles/URLs inline where appropriate, and explicitly distinguish verified evidence from uncertain claims.`,
              thinkingLevel: body.mode === 'quick' ? 'MINIMAL' : 'LOW',
            }),
        });
      }

      // POST /api/gemini/plan
      if (pathname === '/api/gemini/plan' && req.method === 'POST') {
        try {
          const { objective, context, language } = await readJsonBody<{
            objective?: string;
            context?: string;
            language?: string;
          }>(req);
          if (!objective || !objective.trim()) return jsonResponse({ error: 'Objective is required.' }, 400);

          const { text } = await generateUnifiedTextWorker(env, {
            primaryModel: getDefaultInternalModel(env),
            contents: `Objective: ${objective.trim()}\nAdditional Context: ${context || 'None'}`,
            systemInstruction:
              'You are LUNA Planning Mode. Break complex objectives into 4 to 8 clear, ordered, actionable tasks with tools, dependencies, and concise reasoning summaries. Always populate every required JSON field including tasks. Automatically write all fields (title, objective, reasoningSummary, requirements, task titles, and task descriptions) in the exact same language as the user Objective.',
            thinkingLevel: 'LOW',
            jsonMode: true,
            responseSchema: {
              type: 'OBJECT',
              required: ['title', 'objective', 'reasoningSummary', 'requirements', 'tasks'],
              properties: {
                title: { type: 'STRING' },
                objective: { type: 'STRING' },
                reasoningSummary: { type: 'STRING' },
                requirements: { type: 'ARRAY', items: { type: 'STRING' } },
                tasks: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    required: ['id', 'title', 'description', 'tool'],
                    properties: {
                      id: { type: 'STRING' },
                      title: { type: 'STRING' },
                      description: { type: 'STRING' },
                      tool: { type: 'STRING' },
                      dependsOn: { type: 'ARRAY', items: { type: 'STRING' } },
                    },
                  },
                },
              },
            },
          });

          const plan = parseGeminiJson(text, {
            title: objective.trim().slice(0, 80),
            objective: objective.trim(),
            reasoningSummary: '',
            requirements: [],
            tasks: [],
          });
          if (!Array.isArray(plan.tasks)) plan.tasks = [];
          if (!Array.isArray(plan.requirements)) plan.requirements = [];
          return jsonResponse({ plan });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/gemini/plan/execute-step
      if (pathname === '/api/gemini/plan/execute-step' && req.method === 'POST') {
        try {
          const { objective, task, completedResults, language } = await readJsonBody<{
            objective?: string;
            task?: { id: string; title: string; description: string; tool?: string };
            completedResults?: Array<{ title: string; output: string }>;
            language?: string;
          }>(req);
          if (!task?.title) return jsonResponse({ error: 'Task payload is required.' }, 400);

          const priorContext =
            Array.isArray(completedResults) && completedResults.length > 0
              ? completedResults.map((r) => `## ${r.title}\n${r.output.slice(0, 1500)}`).join('\n\n')
              : 'None yet.';
          const useWeb = /search|research|web|market|verify/i.test(
            `${task.tool || ''} ${task.title} ${task.description}`,
          );
          const webBundle = useWeb
            ? await performLiveWebSearch(
                `${objective || ''} ${task.title}`,
                detectPromptLanguage(`${objective || ''} ${task.title}`),
              )
            : null;

          const { text } = await generateUnifiedTextWorker(env, {
            primaryModel: getDefaultInternalModel(env),
            contents: `Overall Objective: ${objective || ''}\nPrior Completed Steps:\n${priorContext}\n${webBundle?.contextText ? `\nLive Web Search Context:\n${webBundle.contextText}\n` : ''}\nExecute Current Task:\nTitle: ${task.title}\nInstructions: ${task.description}`,
            systemInstruction:
              'You are executing an approved step in LUNA Planning Mode. Produce concrete, verifiable deliverables in clear Markdown. Automatically respond in the exact same language as the overall objective and task instructions.',
            thinkingLevel: 'LOW',
          });
          return jsonResponse({
            output: text,
            citations: webBundle?.sources || [],
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/gemini/coding
      if (pathname === '/api/gemini/coding' && req.method === 'POST') {
        try {
          const { prompt, projectName, files, actionMode } = await readJsonBody<{
            prompt?: string;
            projectName?: string;
            files?: Array<{ path: string; language: string; content: string }>;
            actionMode?: 'build' | 'refactor' | 'debug' | 'test' | 'explain';
          }>(req);
          if (!prompt || !prompt.trim()) return jsonResponse({ error: 'Coding prompt is required.' }, 400);

          const projectContext = Array.isArray(files)
            ? files
                .slice(0, 20)
                .map((f) => `--- FILE: ${f.path} (${f.language}) ---\n${f.content.slice(0, 8000)}`)
                .join('\n\n')
            : 'Empty workspace.';

          const { text } = await generateUnifiedTextWorker(env, {
            primaryModel: getDefaultInternalModel(env),
            contents: `Project: ${projectName || 'LUNA Workspace'}\nMode: ${actionMode || 'build'}\nUser Request: ${prompt.trim()}\n\nCurrent Files:\n${projectContext}`,
            systemInstruction:
              'You are LUNA Coding Agent (Codex-style autonomous software engineer). Inspect the project files, create a clear development plan, and generate complete, production-ready code changes. Include runnable JavaScript test/entry files when helpful. Write the plan, summary, and explanations in the exact same language as the user prompt.',
            thinkingLevel: 'LOW',
            jsonMode: true,
            responseSchema: {
              type: 'OBJECT',
              required: ['plan', 'summary', 'fileChanges'],
              properties: {
                plan: { type: 'ARRAY', items: { type: 'STRING' } },
                summary: { type: 'STRING' },
                gitCommitMessage: { type: 'STRING' },
                entryPreviewPath: { type: 'STRING' },
                fileChanges: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      path: { type: 'STRING' },
                      language: { type: 'STRING' },
                      action: { type: 'STRING' },
                      explanation: { type: 'STRING' },
                      content: { type: 'STRING' },
                    },
                  },
                },
              },
            },
          });

          return jsonResponse(
            parseGeminiJson(text, {
              plan: [],
              summary: 'No changes generated.',
              fileChanges: [],
            }),
          );
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/websites/domain-check
      if (pathname === '/api/websites/domain-check' && req.method === 'POST') {
        const { domain } = await readJsonBody<{ domain?: string }>(req);
        if (!domain || !domain.trim()) return jsonResponse({ error: 'Domain name is required.' }, 400);
        return jsonResponse(await checkDomainDns(domain));
      }

      // POST /api/websites/generate
      if (pathname === '/api/websites/generate' && req.method === 'POST') {
        try {
          const { prompt, brandName, desiredDomain, siteType, language, useWebSearch } = await readJsonBody<{
            prompt?: string;
            brandName?: string;
            desiredDomain?: string;
            siteType?: string;
            language?: string;
            useWebSearch?: boolean;
          }>(req);
          if (!prompt || !prompt.trim()) return jsonResponse({ error: 'Website prompt is required.' }, 400);

          const shouldSearch = useWebSearch !== false;
          const [searchBundle, webImages] = await Promise.all([
            shouldSearch
              ? performLiveWebSearch(`${brandName || ''} ${prompt}`, detectPromptLanguage(prompt))
              : Promise.resolve({ searchQuery: '', items: [], sources: [], contextText: '' }),
            shouldSearch
              ? searchWebImages(`${brandName || ''} ${prompt}`, 5).catch(() => [])
              : Promise.resolve([]),
          ]);

          const cleanDomain = desiredDomain ? normalizeCustomDomain(desiredDomain) : '';
          const imageContext =
            webImages.length > 0
              ? `\n\nVerified Image URLs you may embed directly in <img> tags (with clean object-fit styling and alt text):\n${webImages
                  .slice(0, 4)
                  .map((img, i) => `${i + 1}. ${img.thumbnailUrl || img.imageUrl} — ${img.title}`)
                  .join('\n')}`
              : '';
          const factContext = searchBundle.contextText
            ? `\n\nRelevant Web Research:\n${searchBundle.contextText.slice(0, 4000)}`
            : '';

          const systemInstruction = `You are LUNA Full-Stack Web Architect. Build a COMPLETE, modern, responsive, multi-page website (never a toy stub).
Return valid JSON matching the schema with:
- title: concise brand/site title
- description: 1-sentence SEO description
- suggestedSlug: URL-safe lowercase slug (3-48 chars, e.g. "aurora-roasters")
- suggestedDomain: realistic .com domain (use "${cleanDomain}" if provided)
- files: array containing ALL of:
  1. "index.html" (complete landing page: sticky responsive navbar linking to index.html, about.html, services.html, contact.html; compelling hero section, key value cards/features, visual showcase, testimonials/stats, CTA, and clean footer noting the site brand and "Built with LUNA AI")
  2. "about.html" (brand story, mission, team/craftsmanship, navbar + footer)
  3. "services.html" (detailed offerings, pricing tiers or product catalog with interactive filter/selection powered by app.js, navbar + footer)
  4. "contact.html" (interactive contact/booking form handled smoothly in app.js with instant confirmation banner, office details/FAQ, navbar + footer)
  5. "styles.css" (polished modern responsive stylesheet with clean typography, CSS variables, mobile menu support, cards, hover transitions, accessible contrast)
  6. "app.js" (interactive mobile nav toggle, active nav link highlight, service/pricing toggle or filter, and contact form submit handler without window.alert)
CRITICAL RULES:
- Every HTML page MUST reference relative assets: <link rel="stylesheet" href="styles.css" /> and <script src="app.js" defer></script>, and link between pages with relative hrefs ("index.html", "about.html", "services.html", "contact.html").
- Language: automatically match the exact language of the user's Website Brief/prompt across all page copy, headings, navigation, and metadata (set HTML dir="rtl" when Arabic/RTL is used).`;

          const userPrompt = `Build a full ${siteType || 'Business'} website.\nBrand Name: ${brandName?.trim() || 'Choose an authentic brand name'}\nDesired .com Domain: ${cleanDomain || 'Suggest a clean .com domain'}\nWebsite Brief: ${prompt.trim()}${imageContext}${factContext}`;

          const { text, modelUsed } = await generateUnifiedTextWorker(env, {
            primaryModel: 'gemini-3.1-flash-lite',
            contents: userPrompt,
            systemInstruction,
            thinkingLevel: 'LOW',
            jsonMode: true,
            responseSchema: {
              type: 'OBJECT',
              required: ['title', 'description', 'suggestedSlug', 'suggestedDomain', 'files'],
              properties: {
                title: { type: 'STRING' },
                description: { type: 'STRING' },
                suggestedSlug: { type: 'STRING' },
                suggestedDomain: { type: 'STRING' },
                files: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    required: ['path', 'language', 'content'],
                    properties: {
                      path: { type: 'STRING' },
                      language: { type: 'STRING' },
                      content: { type: 'STRING' },
                    },
                  },
                },
              },
            },
          });

          const parsed = parseGeminiJson<{
            title?: string;
            description?: string;
            suggestedSlug?: string;
            suggestedDomain?: string;
            files?: HostedSiteFile[];
          }>(text, {});

          const title = (parsed.title || brandName || 'LUNA Web Studio Site').trim().slice(0, 140);
          const domain = isValidDomainName(cleanDomain)
            ? cleanDomain
            : normalizeCustomDomain(parsed.suggestedDomain || `${title.replace(/\s+/g, '')}.com`);
          const slug = normalizeSiteSlug(parsed.suggestedSlug || domain || title);

          const files: HostedSiteFile[] = Array.isArray(parsed.files)
            ? parsed.files
                .filter((f) => f && f.path && f.content)
                .slice(0, 14)
                .map((f) => ({
                  path: String(f.path).replace(/^\/+/, '').slice(0, 120),
                  language: f.path.endsWith('.css')
                    ? 'css'
                    : f.path.endsWith('.js')
                      ? 'javascript'
                      : f.path.endsWith('.json')
                        ? 'json'
                        : f.path.endsWith('.html')
                          ? 'html'
                          : 'text',
                  content: String(f.content),
                }))
            : [];

          if (!files.some((f) => f.path.toLowerCase() === 'index.html')) {
            files.unshift({
              path: 'index.html',
              language: 'html',
              content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="styles.css"></head><body><main style="max-width:960px;margin:64px auto;padding:24px;font-family:system-ui,sans-serif"><h1>${title}</h1><p>${parsed.description || prompt.trim()}</p></main><script src="app.js" defer></script></body></html>`,
            });
          }
          if (isValidDomainName(domain) && !files.some((f) => f.path === 'CNAME')) {
            files.push({ path: 'CNAME', language: 'text', content: `${domain}\n` });
          }

          return jsonResponse({
            title,
            description: (parsed.description || prompt.trim()).slice(0, 500),
            suggestedSlug: slug,
            suggestedDomain: domain,
            files,
            sources: searchBundle.sources,
            modelUsed,
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/websites/publish
      if (pathname === '/api/websites/publish' && req.method === 'POST') {
        const user = await verifyFirebaseToken(req.headers.get('authorization'));
        if (!user) return jsonResponse({ error: 'Authentication required. Please sign in to continue.' }, 401);

        const { slug, title, description, customDomain, siteType, files } = await readJsonBody<{
          slug?: string;
          title?: string;
          description?: string;
          customDomain?: string;
          siteType?: string;
          files?: HostedSiteFile[];
        }>(req);

        if (!slug || !Array.isArray(files) || files.length === 0) {
          return jsonResponse({ error: 'Site slug and files are required.' }, 400);
        }
        const normalizedSlug = normalizeSiteSlug(slug);
        if (!isValidSiteSlug(normalizedSlug)) {
          return jsonResponse({ error: 'Invalid site URL slug.' }, 400);
        }
        const cached = upsertHostedSiteCache({
          slug: normalizedSlug,
          title: title || normalizedSlug,
          description: description || '',
          customDomain,
          siteType,
          files,
          updatedAt: new Date().toISOString(),
        });
        return jsonResponse({
          ok: true,
          slug: cached.slug,
          customDomain: cached.customDomain || '',
          liveUrl: `${url.origin}/sites/${cached.slug}/`,
          relativeUrl: `/sites/${cached.slug}/`,
        });
      }

      // DELETE /api/websites/:slug
      if (pathname.startsWith('/api/websites/') && req.method === 'DELETE') {
        const user = await verifyFirebaseToken(req.headers.get('authorization'));
        if (!user) return jsonResponse({ error: 'Authentication required. Please sign in to continue.' }, 401);
        const slug = pathname.slice('/api/websites/'.length);
        if (isValidSiteSlug(slug)) removeHostedSiteCache(slug);
        return jsonResponse({ ok: true });
      }

      // POST /api/documents/plan
      if (pathname === '/api/documents/plan' && req.method === 'POST') {
        try {
          const { prompt, format, language, pageTarget, useWebSearch = true, hideLunaBranding } = await readJsonBody<{
            prompt?: string;
            format?: 'pdf' | 'docx' | 'xlsx';
            language?: string;
            pageTarget?: number;
            useWebSearch?: boolean;
            hideLunaBranding?: boolean;
          }>(req);
          if (!prompt || !prompt.trim()) return jsonResponse({ error: 'Document prompt is required.' }, 400);

          if (format === 'xlsx') {
            const searchBundle = useWebSearch
              ? await performLiveWebSearch(prompt.trim(), detectPromptLanguage(prompt))
              : { searchQuery: '', items: [], sources: [], contextText: '' };
            const researchNote = searchBundle.contextText
              ? `\n\nLive Web Research Reference Data:\n${searchBundle.contextText}`
              : '';
            const { text } = await generateUnifiedTextWorker(env, {
              primaryModel: getDefaultInternalModel(env),
              contents: `Create a comprehensive, realistic multi-sheet Excel spreadsheet specification for: ${prompt.trim()}.${researchNote}`,
              systemInstruction:
                'Generate structured multi-sheet tabular data with realistic numerical rows grounded in the provided web context and suitable for Excel SUM and AVERAGE formulas. Write titles, sheet names, column headers, text cells, and summary labels in the exact same language as the user prompt. You MUST populate title and sheets.',
              thinkingLevel: 'MINIMAL',
              jsonMode: true,
              responseSchema: {
                type: 'OBJECT',
                required: ['title', 'sheets'],
                properties: {
                  title: { type: 'STRING' },
                  sheets: {
                    type: 'ARRAY',
                    items: {
                      type: 'OBJECT',
                      required: ['name', 'columns', 'rows'],
                      properties: {
                        name: { type: 'STRING' },
                        columns: { type: 'ARRAY', items: { type: 'STRING' } },
                        rows: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'STRING' } } },
                        summaryFormulaLabel: { type: 'STRING' },
                      },
                    },
                  },
                },
              },
            });
            const rawSheet = parseGeminiJson<{
              title?: string;
              sheets?: Array<{ name: string; columns: string[]; rows: string[][]; summaryFormulaLabel?: string }>;
            }>(text, { title: 'LUNA Workbook', sheets: [] });
            const normalized = {
              title: rawSheet.title || 'LUNA Workbook',
              sheets: (rawSheet.sheets || []).map((s) => ({
                name: s.name || 'Data',
                columns: s.columns || [],
                summaryFormulaLabel: s.summaryFormulaLabel || 'Total',
                rows: (s.rows || []).map((row) =>
                  (Array.isArray(row) ? row : []).map((cell) => {
                    const cleaned = String(cell).replace(/[$,%]/g, '').trim();
                    if (cleaned !== '' && !Number.isNaN(Number(cleaned)) && /^[-+]?\d+(\.\d+)?$/.test(cleaned)) {
                      return Number(cleaned);
                    }
                    return cell;
                  }),
                ),
              })),
            };
            if (searchBundle.sources.length > 0) {
              normalized.sheets.push({
                name: 'Verified Sources',
                columns: ['Source Title', 'URL'],
                summaryFormulaLabel: 'Sources',
                rows: searchBundle.sources.map((s) => [s.title, s.uri]),
              });
            }
            return jsonResponse({
              format: 'xlsx',
              spreadsheet: normalized,
              sources: searchBundle.sources,
              searchQuery: searchBundle.searchQuery,
            });
          }

          const result = await generateResearchedDocumentSpec(env, {
            prompt: prompt.trim(),
            format: format === 'docx' ? 'docx' : 'pdf',
            language,
            pageTarget,
            useWebSearch,
            hideLunaBranding,
          });
          return jsonResponse({
            format: format || 'pdf',
            document: result.document,
            sources: format === 'docx' ? result.sources : [],
            searchQuery: format === 'docx' ? result.searchQuery : '',
            modelUsed: result.modelUsed,
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/presentations/plan
      if (pathname === '/api/presentations/plan' && req.method === 'POST') {
        try {
          const { topic, audience, objective, slideCount, theme, language, useWebSearch = true } =
            await readJsonBody<{
              topic?: string;
              audience?: string;
              objective?: string;
              slideCount?: number;
              theme?: PresentationSpec['theme'];
              language?: string;
              useWebSearch?: boolean;
            }>(req);
          if (!topic || !topic.trim()) return jsonResponse({ error: 'Presentation topic is required.' }, 400);
          const result = await generateResearchedPresentationSpec(env, {
            topic: topic.trim(),
            audience,
            objective,
            slideCount,
            theme,
            language,
            useWebSearch,
          });
          return jsonResponse({
            presentation: result.presentation,
            sources: result.sources,
            searchQuery: result.searchQuery,
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/google-slides/create
      if (pathname === '/api/google-slides/create' && req.method === 'POST') {
        const googleToken = extractGoogleBearerToken(req.headers.get('authorization'));
        if (!googleToken) {
          return jsonResponse(
            { error: 'Google Workspace OAuth access token is required. Please sign in with Google to connect Google Slides.' },
            401,
          );
        }
        try {
          const { presentation } = await readJsonBody<{ presentation?: PresentationSpec }>(req);
          if (!presentation || !Array.isArray(presentation.slides) || presentation.slides.length === 0) {
            return jsonResponse({ error: 'Presentation specification with at least one slide is required.' }, 400);
          }
          const result = await createGoogleSlidesPresentationWorker(presentation, googleToken);
          const safeSlug = (
            (presentation.title || 'luna-presentation')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '') || 'luna-presentation'
          ).slice(0, 48);
          return jsonResponse({
            presentationId: result.presentationId,
            googleSlidesUrl: result.googleSlidesUrl,
            filename: `${safeSlug}.pptx`,
            mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            sizeBytes: result.pptxBytes.length,
            fileBase64: uint8ToBase64(result.pptxBytes),
          });
        } catch (err) {
          if (err instanceof ApiError) {
            return jsonResponse({ error: err.message }, err.status);
          }
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // GET /api/google-slides/export/:presentationId
      if (pathname.startsWith('/api/google-slides/export/') && req.method === 'GET') {
        const googleToken = extractGoogleBearerToken(req.headers.get('authorization'));
        if (!googleToken) {
          return jsonResponse(
            { error: 'Google Workspace OAuth access token is required. Please sign in with Google.' },
            401,
          );
        }
        const presentationId = pathname.slice('/api/google-slides/export/'.length).trim();
        if (!/^[a-zA-Z0-9_-]{8,128}$/.test(presentationId)) {
          return jsonResponse({ error: 'Invalid Google Slides presentation ID.' }, 400);
        }
        try {
          const pptxBytes = await exportGoogleSlidesAsPptxBytes(presentationId, googleToken);
          const rawName = url.searchParams.get('filename') || 'luna-presentation';
          const safeSlug = (
            rawName
              .toLowerCase()
              .replace(/\.pptx$/i, '')
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '') || 'luna-presentation'
          ).slice(0, 48);
          const copy = new Uint8Array(pptxBytes.length);
          copy.set(pptxBytes);
          return new Response(copy.buffer, {
            status: 200,
            headers: {
              'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              'Content-Disposition': `attachment; filename="${safeSlug}.pptx"`,
            },
          });
        } catch (err) {
          if (err instanceof ApiError) {
            return jsonResponse({ error: err.message }, err.status);
          }
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // SlideSpeak API proxy routes (optional SLIDESPEAK_API_KEY secret)
      if (pathname === '/api/slidespeak/config' && req.method === 'GET') {
        const key = String(env.SLIDESPEAK_API_KEY || '').trim();
        return jsonResponse({ configured: Boolean(key && key !== 'MY_SLIDESPEAK_API_KEY') });
      }

      if (pathname === '/api/slidespeak/transform' && req.method === 'POST') {
        const apiKey = String(env.SLIDESPEAK_API_KEY || '').trim();
        if (!apiKey || apiKey === 'MY_SLIDESPEAK_API_KEY') {
          return jsonResponse(
            {
              configured: false,
              error: 'SlideSpeak API key is not configured on this server. Download your .PPTX and open SlideSpeak to transform it directly.',
            },
            501,
          );
        }
        try {
          const {
            presentation,
            template = 'nexus',
            tone = 'professional',
            fetchImages = true,
          } = await readJsonBody<{
            presentation?: PresentationSpec;
            template?: string;
            tone?: string;
            fetchImages?: boolean;
          }>(req);

          if (!presentation || !Array.isArray(presentation.slides) || presentation.slides.length === 0) {
            return jsonResponse({ error: 'Presentation specification with at least one slide is required.' }, 400);
          }

          const safeTemplate = SLIDESPEAK_ALLOWED_TEMPLATES.has(String(template)) ? String(template) : 'default';
          const safeTone = SLIDESPEAK_ALLOWED_TONES.has(String(tone)) ? String(tone) : 'professional';
          const { plainText, slideCount } = formatDeckForSlideSpeak(presentation);

          const apiRes = await fetch('https://api.slidespeak.co/api/v1/presentation/generate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': apiKey,
            },
            body: JSON.stringify({
              plain_text: plainText.slice(0, 15000),
              length: slideCount,
              template: safeTemplate,
              tone: safeTone,
              verbosity: 'standard',
              fetch_images: Boolean(fetchImages),
              custom_user_instructions:
                'Preserve the provided slide titles, key metrics, comparisons, and structure closely.',
            }),
          });

          const data = (await apiRes.json().catch(() => ({}))) as Record<string, unknown>;
          if (!apiRes.ok || !data.task_id) {
            const msg =
              (typeof data.detail === 'string' && data.detail) ||
              (typeof data.error === 'string' && data.error) ||
              `SlideSpeak request failed (${apiRes.status}).`;
            return jsonResponse({ error: msg }, apiRes.status >= 400 ? apiRes.status : 502);
          }
          return jsonResponse({ taskId: String(data.task_id) });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : 'Failed to start SlideSpeak transformation.' },
            500,
          );
        }
      }

      if (pathname.startsWith('/api/slidespeak/status/') && req.method === 'GET') {
        const apiKey = String(env.SLIDESPEAK_API_KEY || '').trim();
        if (!apiKey || apiKey === 'MY_SLIDESPEAK_API_KEY') {
          return jsonResponse({ error: 'SlideSpeak API key is not configured on this server.' }, 501);
        }
        const taskId = pathname.slice('/api/slidespeak/status/'.length).trim();
        if (!/^[a-zA-Z0-9_-]{6,128}$/.test(taskId)) {
          return jsonResponse({ error: 'Invalid SlideSpeak task ID.' }, 400);
        }
        try {
          const apiRes = await fetch(
            `https://api.slidespeak.co/api/v1/task_status/${encodeURIComponent(taskId)}`,
            { headers: { 'X-API-Key': apiKey } },
          );
          const data = (await apiRes.json().catch(() => ({}))) as Record<string, unknown>;
          if (!apiRes.ok) {
            return jsonResponse(
              { error: typeof data.detail === 'string' ? data.detail : 'Failed to check SlideSpeak task status.' },
              apiRes.status >= 400 ? apiRes.status : 502,
            );
          }
          const status = String(data.task_status || 'PENDING').toUpperCase();
          const requestIdRaw =
            typeof data.request_id === 'string'
              ? data.request_id
              : typeof data.task_result === 'string'
                ? data.task_result
                : typeof data.task_result === 'object' &&
                    data.task_result !== null &&
                    'request_id' in data.task_result &&
                    typeof (data.task_result as Record<string, unknown>).request_id === 'string'
                  ? String((data.task_result as Record<string, unknown>).request_id)
                  : '';
          return jsonResponse({
            taskId,
            status,
            requestId: requestIdRaw || undefined,
          });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : 'Failed to check SlideSpeak status.' },
            500,
          );
        }
      }

      if (pathname.startsWith('/api/slidespeak/download/') && req.method === 'GET') {
        const apiKey = String(env.SLIDESPEAK_API_KEY || '').trim();
        if (!apiKey || apiKey === 'MY_SLIDESPEAK_API_KEY') {
          return jsonResponse({ error: 'SlideSpeak API key is not configured on this server.' }, 501);
        }
        const requestId = pathname.slice('/api/slidespeak/download/'.length).trim();
        if (!/^[a-zA-Z0-9_-]{6,128}$/.test(requestId)) {
          return jsonResponse({ error: 'Invalid SlideSpeak presentation ID.' }, 400);
        }
        try {
          const apiRes = await fetch(
            `https://api.slidespeak.co/api/v1/presentation/download/${encodeURIComponent(requestId)}`,
            { headers: { 'X-API-Key': apiKey } },
          );
          const data = (await apiRes.json().catch(() => ({}))) as { url?: string; detail?: string };
          if (!apiRes.ok || !data.url) {
            return jsonResponse(
              { error: data.detail || 'Failed to retrieve SlideSpeak download link.' },
              apiRes.status >= 400 ? apiRes.status : 502,
            );
          }
          let parsed: URL;
          try {
            parsed = new URL(data.url);
          } catch {
            return jsonResponse({ error: 'Invalid download URL returned by SlideSpeak.' }, 502);
          }
          if (parsed.protocol !== 'https:') {
            return jsonResponse({ error: 'Unsafe download URL returned by SlideSpeak.' }, 502);
          }
          return jsonResponse({ url: parsed.toString() });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : 'Failed to get SlideSpeak download link.' },
            500,
          );
        }
      }

      // POST /api/direct/generate
      if (pathname === '/api/direct/generate' && req.method === 'POST') {
        try {
          const body = await readJsonBody<{
            prompt?: string;
            format?: 'pdf' | 'docx' | 'pptx';
            language?: string;
            theme?: PresentationSpec['theme'];
            slideCount?: number;
            pageTarget?: number;
            contextText?: string;
            useWebSearch?: boolean;
            hideLunaBranding?: boolean;
            skipBinary?: boolean;
          }>(req);

          if (!body.prompt || !body.prompt.trim()) {
            return jsonResponse({ error: 'Prompt is required.' }, 400);
          }

          const safeFormat = body.format === 'docx' || body.format === 'pptx' ? body.format : 'pdf';
          const logoBytes = body.skipBinary ? null : await getLunaLogoBytes(env, url.origin);

          if (safeFormat === 'pptx') {
            const { presentation: deck, sources, searchQuery } = await generateResearchedPresentationSpec(env, {
              topic: body.prompt.trim(),
              slideCount: body.slideCount,
              theme: body.theme,
              language: body.language,
              contextText: body.contextText,
              useWebSearch: body.useWebSearch,
            });
            const safeSlug = safeFileSlug(deck.title, 'luna-presentation');

            if (body.skipBinary) {
              return jsonResponse({
                format: 'pptx',
                filename: `${safeSlug}.pptx`,
                mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                sizeBytes: 0,
                fileBase64: '',
                presentation: deck,
                sources,
                searchQuery,
              });
            }

            const pptxBytes = await generateEdgePptxBytes(deck as EdgePresentationSpec, { logoBytes });
            return jsonResponse({
              format: 'pptx',
              filename: `${safeSlug}.pptx`,
              mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              sizeBytes: pptxBytes.length,
              fileBase64: uint8ToBase64(pptxBytes),
              presentation: deck,
              sources,
              searchQuery,
            });
          }

          const { document: docSpec, sources, searchQuery, modelUsed } = await generateResearchedDocumentSpec(env, {
            prompt: body.prompt.trim(),
            format: safeFormat,
            language: body.language,
            pageTarget: body.pageTarget,
            contextText: body.contextText,
            useWebSearch: body.useWebSearch,
            hideLunaBranding: body.hideLunaBranding,
          });
          const bytes =
            safeFormat === 'docx'
              ? await generateEdgeDocxBytes(docSpec as EdgeDocumentSpec)
              : await generateEdgePdfBytes(docSpec as EdgeDocumentSpec, { logoBytes });
          const safeSlug = safeFileSlug(docSpec.title, 'luna-document');

          return jsonResponse({
            format: safeFormat,
            filename: `${safeSlug}.${safeFormat}`,
            mimeType:
              safeFormat === 'docx'
                ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                : 'application/pdf',
            sizeBytes: bytes.length,
            fileBase64: uint8ToBase64(bytes),
            document: docSpec,
            sources: safeFormat === 'docx' ? sources : [],
            searchQuery: safeFormat === 'docx' ? searchQuery : '',
            modelUsed,
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/documents/export (native PDF, Word .docx, and Excel .xlsx)
      if (pathname === '/api/documents/export' && req.method === 'POST') {
        try {
          const { format, document, spreadsheet } = await readJsonBody<{
            format?: 'pdf' | 'docx' | 'xlsx';
            document?: DocumentSpec;
            spreadsheet?: EdgeSpreadsheetSpec;
          }>(req);

          const safeSlug = safeFileSlug(document?.title || spreadsheet?.title, 'luna-document');

          if (format === 'xlsx') {
            if (!spreadsheet || !Array.isArray(spreadsheet.sheets)) {
              return jsonResponse({ error: 'Spreadsheet specification is required.' }, 400);
            }
            const xlsxBytes = await generateEdgeXlsxBytes(spreadsheet);
            return toBinaryResponse(
              xlsxBytes,
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              `${safeSlug}.xlsx`,
            );
          }

          if (!document || !Array.isArray(document.sections)) {
            return jsonResponse({ error: 'Document specification is required.' }, 400);
          }

          if (format === 'docx') {
            const docxBytes = await generateEdgeDocxBytes(document as EdgeDocumentSpec);
            return toBinaryResponse(
              docxBytes,
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              `${safeSlug}.docx`,
            );
          }

          const logoBytes = await getLunaLogoBytes(env, url.origin);
          const pdfBytes = await generateEdgePdfBytes(document as EdgeDocumentSpec, { logoBytes });
          return toBinaryResponse(pdfBytes, 'application/pdf', `${safeSlug}.pdf`);
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : 'Failed to export document.' },
            500,
          );
        }
      }

      // POST /api/presentations/export (native PowerPoint .pptx & PDF handout)
      if (pathname === '/api/presentations/export' && req.method === 'POST') {
        try {
          const { presentation, format } = await readJsonBody<{
            presentation?: PresentationSpec;
            format?: 'pptx' | 'pdf';
          }>(req);

          if (!presentation || !Array.isArray(presentation.slides)) {
            return jsonResponse({ error: 'Presentation specification is required.' }, 400);
          }

          const safeSlug = safeFileSlug(presentation.title, 'luna-presentation');
          const logoBytes = await getLunaLogoBytes(env, url.origin);

          if (format === 'pdf') {
            const handoutSpec: EdgeDocumentSpec = {
              title: presentation.title,
              subtitle: presentation.subtitle,
              language: presentation.language,
              docType: 'Presentation Handout',
              executiveSummary: presentation.objective,
              sections: presentation.slides.map((s) => ({
                heading: s.title,
                body: [s.subtitle, s.speakerNotes].filter(Boolean).join('\n\n') || 'Slide content overview.',
                bullets: s.bullets || s.leftPoints,
                chart: s.chart
                  ? { title: s.chart.title, labels: s.chart.labels, values: s.chart.values }
                  : undefined,
              })),
            };
            const pdfBytes = await generateEdgePdfBytes(handoutSpec, { logoBytes });
            return toBinaryResponse(pdfBytes, 'application/pdf', `${safeSlug}-slides.pdf`);
          }

          const pptxBytes = await generateEdgePptxBytes(presentation as EdgePresentationSpec, { logoBytes });
          return toBinaryResponse(
            pptxBytes,
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            `${safeSlug}.pptx`,
          );
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : 'Failed to export presentation.' },
            500,
          );
        }
      }

      // Node sandbox route (proxy to NODE_BACKEND_URL if configured)
      if (pathname === '/api/sandbox/run' && req.method === 'POST') {
        const proxied = await proxyToNodeBackend(req, env, url);
        if (proxied) return proxied;
        return jsonResponse(
          { error: 'Server JS sandbox execution requires NODE_BACKEND_URL in Cloudflare Worker settings.' },
          501,
        );
      }

      // POST /api/files/analyze
      if (pathname === '/api/files/analyze' && req.method === 'POST') {
        try {
          const { files, question, action, language } = await readJsonBody<{
            files?: Array<{ name: string; mimeType: string; base64Data: string }>;
            question?: string;
            action?: 'summarize' | 'qa' | 'extract' | 'tables' | 'compare' | 'report';
            language?: string;
          }>(req);

          if (!Array.isArray(files) || files.length === 0) {
            return jsonResponse({ error: 'At least one uploaded file is required.' }, 400);
          }

          const parts: Array<Record<string, unknown>> = [];
          const extractedPreviews: Array<{ name: string; format: string; charCount: number; snippet: string }> = [];

          for (const file of files.slice(0, 4)) {
            const lower = file.name.toLowerCase();
            if (file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf' || lower.endsWith('.pdf')) {
              parts.push({
                inlineData: {
                  mimeType: lower.endsWith('.pdf') ? 'application/pdf' : file.mimeType,
                  data: file.base64Data,
                },
              });
              extractedPreviews.push({
                name: file.name,
                format: lower.endsWith('.pdf') ? 'PDF' : 'IMAGE',
                charCount: Math.round((file.base64Data.length * 3) / 4),
                snippet: 'Binary multimodal document attached directly for visual and structural analysis.',
              });
            } else {
              const parsed = await extractStructuredFileTextEdge(file.name, file.mimeType, file.base64Data);
              parts.push({ text: `=== FILE: ${parsed.fileName} (${parsed.format}) ===\n${parsed.extractedText}` });
              extractedPreviews.push({
                name: parsed.fileName,
                format: parsed.format,
                charCount: parsed.characterCount,
                snippet: parsed.extractedText.slice(0, 600),
              });
            }
          }

          const taskPrompt =
            question && question.trim()
              ? question.trim()
              : action === 'extract'
                ? 'Extract all key entities, dates, metrics, obligations, and structured facts from the uploaded document(s).'
                : action === 'tables'
                  ? 'Locate and reconstruct all tables and numerical datasets in clean Markdown tables with key observations.'
                  : action === 'compare'
                    ? 'Compare the uploaded documents side by side: agreements, differences, numerical deltas, and gaps.'
                    : action === 'report'
                      ? 'Generate a comprehensive executive analytical report based strictly on the uploaded file(s).'
                      : 'Provide a clear, structured summary of the uploaded document(s) preserving exact facts and context.';

          parts.push({ text: taskPrompt });

          const hasPdf = files
            .slice(0, 4)
            .some((f) => f.mimeType === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));

          const { text } = await generateUnifiedTextWorker(env, {
            primaryModel: hasPdf ? 'gemini-3.1-flash-lite' : getDefaultInternalModel(env),
            contents: [{ role: 'user', parts }],
            systemInstruction:
              'You are LUNA File Analysis Engine. Automatically answer in the exact same language as the user\'s question (or in the uploaded document\'s primary language if no specific question is provided), ignoring UI settings. Preserve original document context and clearly distinguish directly extracted facts from external background context.',
            thinkingLevel: 'LOW',
          });

          return jsonResponse({
            analysis: text,
            extractedPreviews,
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/ads/generate (free custom ad & video campaign generator for any user brand)
      if (pathname === '/api/ads/generate' && req.method === 'POST') {
        try {
          const {
            brandName,
            productDescription,
            targetAudience,
            platform,
            goal,
            tone,
            durationSeconds,
            cta,
            language,
          } = await readJsonBody<{
            brandName?: string;
            productDescription?: string;
            targetAudience?: string;
            platform?: string;
            goal?: string;
            tone?: string;
            durationSeconds?: number;
            cta?: string;
            language?: string;
          }>(req);

          if (!brandName?.trim() && !productDescription?.trim()) {
            return jsonResponse({ error: 'Please enter a brand name or product description.' }, 400);
          }

          const duration = [15, 30, 60].includes(Number(durationSeconds)) ? Number(durationSeconds) : 30;
          const sceneCount = duration === 15 ? 3 : duration === 60 ? 5 : 4;
          const targetPlatform = (platform || 'Instagram & TikTok Reels').trim();
          const targetGoal = (goal || 'Sales & Conversions').trim();
          const targetTone = (tone || 'Bold & Modern').trim();
          const targetCta = (cta || 'Shop Now').trim();

          const userPrompt = [
            `Brand / Business: ${(brandName || 'Untitled Brand').trim()}`,
            `Product / Service: ${(productDescription || brandName || '').trim()}`,
            `Target Audience: ${(targetAudience || 'General consumers interested in this offering').trim()}`,
            `Primary Platform: ${targetPlatform}`,
            `Campaign Goal: ${targetGoal}`,
            `Tone & Style: ${targetTone}`,
            `Video Duration: ${duration} seconds (${sceneCount} scenes)`,
            `Call to Action: ${targetCta}`,
            language && language !== 'auto'
              ? `Output Language: ${language}`
              : 'Output Language: Match the exact language of the Brand / Product Description.',
          ].join('\n');

          const { text, modelUsed } = await generateUnifiedTextWorker(env, {
            primaryModel: 'gemini-3.1-flash-lite',
            contents: userPrompt,
            systemInstruction: `You are a senior performance creative director & ad copywriter. Create a complete, high-converting ad campaign strictly for the user's brand/product (never promote LUNA AI unless the user explicitly asks to advertise LUNA AI).
Return ONLY valid JSON with exact keys:
- campaignTitle: short catchy campaign name
- tagline: crisp 4-9 word headline tagline
- brandColor: valid hex color suited to the brand (e.g. "#2563EB")
- hooks: array of 3 objects { label, text } (scroll-stopping opening lines)
- scenes: array of EXACTLY ${sceneCount} objects { timeRange, visual, onScreenText, voiceover } covering 0s to ${duration}s with short punchy onScreenText (max 7 words) ideal for animated video overlays
- captions: object { tiktokReels, metaInstagram, linkedinYoutube, googleSearchHeadline, googleSearchDesc } (googleSearchHeadline max 30 chars, googleSearchDesc max 90 chars)
- targetingTips: array of 4 actionable targeting/media-buying tips
- launchChecklist: array of 4 practical pre-launch steps`,
            thinkingLevel: 'MINIMAL',
            jsonMode: true,
          });

          const parsed = parseGeminiJson<{
            campaignTitle?: string;
            tagline?: string;
            brandColor?: string;
            hooks?: Array<{ label: string; text: string }>;
            scenes?: Array<{ timeRange: string; visual: string; onScreenText: string; voiceover: string }>;
            captions?: {
              tiktokReels?: string;
              metaInstagram?: string;
              linkedinYoutube?: string;
              googleSearchHeadline?: string;
              googleSearchDesc?: string;
            };
            targetingTips?: string[];
            launchChecklist?: string[];
          }>(text, {});

          const safeBrand = (brandName || 'Your Brand').trim();
          const safeColor = /^#[0-9a-fA-F]{6}$/.test(String(parsed.brandColor || ''))
            ? String(parsed.brandColor)
            : '#7C52DC';

          const scenes =
            Array.isArray(parsed.scenes) && parsed.scenes.length > 0
              ? parsed.scenes.slice(0, 6).map((s, i) => ({
                  timeRange: String(s.timeRange || `${i * Math.round(duration / sceneCount)}s-${(i + 1) * Math.round(duration / sceneCount)}s`),
                  visual: String(s.visual || `Dynamic showcase shot for ${safeBrand}`),
                  onScreenText: String(s.onScreenText || safeBrand),
                  voiceover: String(s.voiceover || ''),
                }))
              : [
                  {
                    timeRange: `0s-${Math.round(duration / 3)}s`,
                    visual: `Bold opening frame highlighting ${safeBrand}`,
                    onScreenText: `Meet ${safeBrand}`,
                    voiceover: `Ready for something better? Discover ${safeBrand}.`,
                  },
                  {
                    timeRange: `${Math.round(duration / 3)}s-${Math.round((duration * 2) / 3)}s`,
                    visual: 'Clean product benefit highlight with kinetic typography',
                    onScreenText: (productDescription || 'Built for real results').slice(0, 42),
                    voiceover: productDescription || `${safeBrand} delivers real value every day.`,
                  },
                  {
                    timeRange: `${Math.round((duration * 2) / 3)}s-${duration}s`,
                    visual: 'Strong branded end card with clear call to action',
                    onScreenText: targetCta,
                    voiceover: `${targetCta} with ${safeBrand} today.`,
                  },
                ];

          return jsonResponse({
            campaignTitle: String(parsed.campaignTitle || `${safeBrand} Launch Campaign`),
            tagline: String(parsed.tagline || `${safeBrand} — Made for you`),
            brandColor: safeColor,
            hooks:
              Array.isArray(parsed.hooks) && parsed.hooks.length > 0
                ? parsed.hooks.slice(0, 5)
                : [{ label: 'Primary Hook', text: `Discover why everyone is switching to ${safeBrand}.` }],
            scenes,
            captions: {
              tiktokReels: String(parsed.captions?.tiktokReels || `${safeBrand}: ${productDescription || ''} ${targetCta}`),
              metaInstagram: String(parsed.captions?.metaInstagram || `${safeBrand} — ${productDescription || ''} ${targetCta}`),
              linkedinYoutube: String(parsed.captions?.linkedinYoutube || `Introducing ${safeBrand}: ${productDescription || ''}`),
              googleSearchHeadline: String(parsed.captions?.googleSearchHeadline || `${safeBrand} | ${targetCta}`).slice(0, 30),
              googleSearchDesc: String(parsed.captions?.googleSearchDesc || (productDescription || `Explore ${safeBrand} today.`)).slice(0, 90),
            },
            targetingTips: Array.isArray(parsed.targetingTips) ? parsed.targetingTips.slice(0, 6) : [],
            launchChecklist: Array.isArray(parsed.launchChecklist) ? parsed.launchChecklist.slice(0, 6) : [],
            modelUsed,
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/gemini/audio/transcribe
      if (pathname === '/api/gemini/audio/transcribe' && req.method === 'POST') {
        try {
          const { audioBase64, mimeType, language } = await readJsonBody<{
            audioBase64?: string;
            mimeType?: string;
            language?: string;
          }>(req);
          if (!audioBase64) return jsonResponse({ error: 'Audio data is required.' }, 400);

          const openAiKeys = getUsableOpenAiKeys(getWorkerOpenAiKeys(env));
          const groqKeys = getUsableGroqKeys(getWorkerGroqKeys(env));
          const hasGemini = hasUsableGeminiKey(env);
          let lastProviderErr: unknown;

          for (const openAiKey of openAiKeys) {
            try {
              const transcript = await callOpenAiTranscribe({
                apiKey: openAiKey,
                audioBase64,
                mimeType,
                language,
              });
              return jsonResponse({ transcript });
            } catch (openAiErr) {
              lastProviderErr = openAiErr;
            }
          }

          for (const groqKey of groqKeys) {
            try {
              const transcript = await callGroqTranscribe({
                apiKey: groqKey,
                audioBase64,
                mimeType,
                language,
              });
              return jsonResponse({ transcript });
            } catch (groqErr) {
              lastProviderErr = groqErr;
            }
          }

          if (!hasGemini && lastProviderErr) throw lastProviderErr;

          const response = await runWithWorkerGeminiKeyRotation(env, (apiKey) =>
            callGeminiGenerateContent(
              env,
              'gemini-3.5-transcribe',
              buildRestPayload({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      { inlineData: { mimeType: mimeType || 'audio/webm', data: audioBase64 } },
                      {
                        text: 'Transcribe this audio accurately in its spoken language. Return only the transcript.',
                      },
                    ],
                  },
                ],
              }),
              apiKey,
            ),
          );
          return jsonResponse({ transcript: extractTextFromPayload(response).trim() });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // POST /api/gemini/audio/tts
      if (pathname === '/api/gemini/audio/tts' && req.method === 'POST') {
        try {
          const { text, voiceName, style } = await readJsonBody<{
            text?: string;
            voiceName?: string;
            style?: string;
          }>(req);
          if (!text || !text.trim()) return jsonResponse({ error: 'Text is required for speech synthesis.' }, 400);

          const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
          const safeVoice = allowedVoices.includes(voiceName || '') ? voiceName! : 'Kore';

          const openAiKeys = getUsableOpenAiKeys(getWorkerOpenAiKeys(env));
          const hasGemini = hasUsableGeminiKey(env);
          let lastOpenAiErr: unknown;

          for (const openAiKey of openAiKeys) {
            try {
              const { base64Audio, mimeType } = await callOpenAiTts({
                apiKey: openAiKey,
                text,
                voiceName: safeVoice,
              });
              return jsonResponse({
                audioDataUrl: `data:${mimeType};base64,${base64Audio}`,
                voiceName: safeVoice,
              });
            } catch (openAiErr) {
              lastOpenAiErr = openAiErr;
            }
          }

          if (!hasGemini && lastOpenAiErr) throw lastOpenAiErr;

          const response = await runWithWorkerGeminiKeyRotation(env, (apiKey) =>
            callGeminiGenerateContent(
              env,
              'gemini-3.8-flash-lite-tts',
              buildRestPayload({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: text.slice(0, 4000),
                        speechMetadata: { style: style || 'Clear, warm, articulate assistant' },
                      },
                    ],
                  },
                ],
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: { prebuiltVoiceConfig: { voiceName: safeVoice } },
                  },
                },
              }),
              apiKey,
            ),
          );
          const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (!base64Audio) return jsonResponse({ error: 'No audio stream returned by TTS model.' }, 500);
          return jsonResponse({
            audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
            voiceName: safeVoice,
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          return jsonResponse({ error: formatted.message }, formatted.status);
        }
      }

      // GET /api/admin/overview
      if (pathname === '/api/admin/overview' && req.method === 'GET') {
        const user = await verifyFirebaseToken(req.headers.get('authorization'));
        if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);
        if (!user.emailVerified || user.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
          return jsonResponse({ error: 'Administrator privileges required.' }, 403);
        }
        return jsonResponse({
          adminEmail: user.email,
          uptimeSeconds: Math.floor((Date.now() - workerStartedAt) / 1000),
          nodeVersion: 'Cloudflare Workers',
          geminiConfigured: hasUsableGeminiKey(env),
          openaiConfigured: hasUsableOpenAiKey(env),
          groqConfigured: hasUsableGroqKey(env),
          supportedModels: SUPPORTED_MODELS,
          rateLimitPerMinute: 90,
          sandboxTimeoutMs: 1500,
          environment: 'cloudflare-workers',
        });
      }

      return jsonResponse({ error: `API endpoint not found: ${pathname}` }, 404);
    }

    // 3. Custom .com domain Host-header router
    const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').toLowerCase();
    const mappedSlug = getSlugByCustomDomain(host);
    if (mappedSlug && req.method === 'GET') {
      const siteRes = await serveHostedSiteResponse(mappedSlug, pathname.replace(/^\/+/, ''), url);
      if (siteRes) return siteRes;
    }

    // 4. Static SPA & public assets
    return env.ASSETS.fetch(req);
  },
};
