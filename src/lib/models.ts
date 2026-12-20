export type LunaModelProvider = 'gemini' | 'openai' | 'groq' | 'ai';

export interface LunaModelInfo {
  id: string;
  label: string;
  shortLabel: string;
  engineName: string;
  provider: LunaModelProvider;
  tier: string;
  description: string;
}

export const LUNA_MODELS: LunaModelInfo[] = [
  {
    id: 'gemini-3.1-flash-lite',
    label: 'LUNA Swift',
    shortLabel: 'Swift',
    engineName: 'Gemini 3.1 Flash Lite',
    provider: 'gemini',
    tier: 'Fast',
    description: 'Low-latency Gemini intelligence for daily chat, coding, and writing',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'LUNA Hydrogen',
    shortLabel: 'Hydrogen',
    engineName: 'Gemini 4 Hydrogen',
    provider: 'gemini',
    tier: 'Deep',
    description: 'Advanced Gemini reasoning for complex synthesis, architecture, and analysis',
  },
  {
    id: 'gpt-4o-mini',
    label: 'Luna Mini',
    shortLabel: 'Luna Mini',
    engineName: 'GPT-4o mini',
    provider: 'openai',
    tier: 'Fast',
    description: 'Fast, reliable LUNA intelligence for daily chat, coding, and writing',
  },
  {
    id: 'gpt-4o',
    label: 'Luna Pro',
    shortLabel: 'Luna Pro',
    engineName: 'GPT-4o',
    provider: 'openai',
    tier: 'Pro',
    description: 'Flagship LUNA intelligence for complex reasoning, coding, and synthesis',
  },
  {
    id: 'openai/gpt-oss-20b',
    label: 'LUNA Groq Instant',
    shortLabel: 'Groq Instant',
    engineName: 'GPT-OSS 20B (Groq)',
    provider: 'groq',
    tier: 'Fast',
    description: 'Ultra-fast Groq inference (GPT-OSS 20B) for instant answers and rapid drafting',
  },
  {
    id: 'openai/gpt-oss-120b',
    label: 'LUNA Groq Pro',
    shortLabel: 'Groq Pro',
    engineName: 'GPT-OSS 120B (Groq)',
    provider: 'groq',
    tier: 'Pro',
    description: 'Flagship Groq reasoning intelligence (GPT-OSS 120B) for deep analysis and coding',
  },
];

export function isGroqModelId(modelId?: string): boolean {
  if (!modelId) return false;
  const id = modelId.toLowerCase();
  return (
    id === 'openai/gpt-oss-20b' ||
    id === 'openai/gpt-oss-120b' ||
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

export function getLunaModelInfo(modelId?: string): LunaModelInfo {
  if (modelId === 'llama-3.1-8b-instant') {
    return LUNA_MODELS.find((m) => m.id === 'openai/gpt-oss-20b') || LUNA_MODELS[0];
  }
  if (modelId === 'llama-3.3-70b-versatile' || modelId === 'qwen/qwen3.8-27b') {
    return LUNA_MODELS.find((m) => m.id === 'openai/gpt-oss-120b') || LUNA_MODELS[0];
  }
  const found = LUNA_MODELS.find((m) => m.id === modelId);
  if (found) return found;
  if (modelId && modelId.trim()) {
    const clean = modelId.trim();
    if (isGroqModelId(clean)) {
      return {
        id: clean,
        label: 'LUNA Groq',
        shortLabel: 'Groq',
        engineName: `${clean} (Groq)`,
        provider: 'groq',
        tier: 'Groq',
        description: 'Fast Groq inference',
      };
    }
    if (/^gemini/i.test(clean)) {
      return {
        id: clean,
        label: 'LUNA Gemini',
        shortLabel: 'Gemini',
        engineName: clean,
        provider: 'gemini',
        tier: 'AI',
        description: 'Gemini answering model',
      };
    }
    if (/^gpt-/i.test(clean)) {
      return {
        id: clean,
        label: 'LUNA OpenAI',
        shortLabel: clean,
        engineName: clean,
        provider: 'openai',
        tier: 'AI',
        description: 'OpenAI answering model',
      };
    }
    return {
      id: clean,
      label: clean,
      shortLabel: clean,
      engineName: clean,
      provider: 'ai',
      tier: 'AI',
      description: 'Active answering model',
    };
  }
  return {
    id: '',
    label: 'LUNA AI',
    shortLabel: 'LUNA',
    engineName: 'LUNA AI',
    provider: 'ai',
    tier: 'AI',
    description: 'Active answering model',
  };
}
