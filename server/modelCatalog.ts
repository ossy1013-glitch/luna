import {
  generateUnifiedText,
  getGeminiApiKeys,
  getGroqApiKeys,
  hasUsableGeminiKey,
  hasUsableGroqKey,
  streamUnifiedText,
  type UnifiedContent,
  type UnifiedStreamChunk,
} from './gemini.ts';

export type ProviderId = 'google' | 'groq';

export interface ProviderStatus {
  id: ProviderId;
  name: string;
  configured: boolean;
  keyCount: number;
  envHint: string;
  capabilities: string[];
  description: string;
}

export interface CatalogModel {
  id: string;
  name: string;
  provider: ProviderId;
  description: string;
  tier: 'standard' | 'pro' | 'image';
  contextWindow: number;
  capabilities: Array<'chat' | 'stream' | 'vision' | 'thinking' | 'search' | 'coding' | 'image_gen' | 'image_edit'>;
  configured: boolean;
  requiresCredentials: string | null;
}

export function getProviderStatuses(): ProviderStatus[] {
  const geminiReady = hasUsableGeminiKey();
  const groqReady = hasUsableGroqKey();

  return [
    {
      id: 'google',
      name: 'Google Gemini',
      configured: geminiReady,
      keyCount: getGeminiApiKeys().length,
      envHint: 'GEMINI_API_KEY',
      capabilities: ['chat', 'stream', 'vision', 'thinking', 'search', 'image_gen', 'image_edit'],
      description: 'Powers fast chat, deep reasoning, multimodal vision, and image generation/editing.',
    },
    {
      id: 'groq',
      name: 'Groq',
      configured: groqReady,
      keyCount: getGroqApiKeys().length,
      envHint: 'GROQ_API_KEY',
      capabilities: ['chat', 'stream', 'coding', 'audio'],
      description: 'Ultra-low-latency open-weight inference for instant responses and comparisons.',
    },
  ];
}

export function getModelCatalog(): CatalogModel[] {
  const statuses = new Map(getProviderStatuses().map((p) => [p.id, p]));
  const gReady = Boolean(statuses.get('google')?.configured);
  const qReady = Boolean(statuses.get('groq')?.configured);

  return [
    {
      id: 'gemini-3.1-flash-lite',
      name: 'Gemini 3.1 Flash Lite',
      provider: 'google',
      description: 'Ultra-low-latency multimodal model for chat, coding, web synthesis, and structured output.',
      tier: 'standard',
      contextWindow: 1000000,
      capabilities: ['chat', 'stream', 'vision', 'thinking', 'search', 'coding'],
      configured: gReady,
      requiresCredentials: gReady ? null : 'GEMINI_API_KEY',
    },
    {
      id: 'gemini-4-hydrogen',
      name: 'Gemini 4 Hydrogen',
      provider: 'google',
      description: 'Deep reasoning and extended synthesis for complex analysis and multi-step planning.',
      tier: 'pro',
      contextWindow: 1000000,
      capabilities: ['chat', 'stream', 'vision', 'thinking', 'search', 'coding'],
      configured: gReady,
      requiresCredentials: gReady ? null : 'GEMINI_API_KEY',
    },
    {
      id: 'openai/gpt-oss-20b',
      name: 'GPT-OSS 20B (Groq)',
      provider: 'groq',
      description: 'Near-instant Groq inference for quick answers, summaries, and side-by-side comparisons.',
      tier: 'standard',
      contextWindow: 131072,
      capabilities: ['chat', 'stream', 'coding', 'search'],
      configured: qReady,
      requiresCredentials: qReady ? null : 'GROQ_API_KEY',
    },
    {
      id: 'openai/gpt-oss-120b',
      name: 'GPT-OSS 120B (Groq)',
      provider: 'groq',
      description: 'High-capability open-weight reasoning and coding running on Groq high-speed hardware.',
      tier: 'pro',
      contextWindow: 131072,
      capabilities: ['chat', 'stream', 'coding', 'search'],
      configured: qReady,
      requiresCredentials: qReady ? null : 'GROQ_API_KEY',
    },
  ];
}

export function getModelMetaMap(): Record<string, { provider: string; displayName: string }> {
  const map: Record<string, { provider: string; displayName: string }> = {};
  for (const model of getModelCatalog()) {
    map[model.id] = { provider: model.provider, displayName: model.name };
  }
  return map;
}

export async function runModelCompletion(opts: {
  model?: string;
  contents: UnifiedContent;
  systemInstruction?: string;
  thinkingLevel?: string;
  jsonMode?: boolean;
  responseSchema?: unknown;
  strictProvider?: boolean;
  signal?: AbortSignal;
}): Promise<{ text: string; modelUsed: string; provider: ProviderId }> {
  const res = await generateUnifiedText({
    primaryModel: opts.model,
    contents: opts.contents,
    systemInstruction: opts.systemInstruction,
    thinkingLevel: opts.thinkingLevel,
    jsonMode: opts.jsonMode,
    responseSchema: opts.responseSchema,
    signal: opts.signal,
  });
  const provider: ProviderId = res.modelUsed.includes('/') ? 'groq' : 'google';
  return { ...res, provider };
}

export async function streamModelCompletion(opts: {
  model?: string;
  contents: UnifiedContent;
  systemInstruction?: string;
  thinkingLevel?: string;
  signal?: AbortSignal;
}): Promise<{
  chunks: AsyncIterable<UnifiedStreamChunk>;
  modelUsed: string;
  provider: ProviderId;
  fallbackReason?: string;
}> {
  const res = await streamUnifiedText({
    primaryModel: opts.model,
    contents: opts.contents,
    systemInstruction: opts.systemInstruction,
    thinkingLevel: opts.thinkingLevel,
    signal: opts.signal,
  });
  const provider: ProviderId = res.modelUsed.includes('/') ? 'groq' : 'google';
  return { ...res, provider };
}
