export interface LunaModelInfo {
  id: string;
  label: string;
  shortLabel: string;
  engineName: string;
  tier: string;
  description: string;
}

export const LUNA_MODELS: LunaModelInfo[] = [
  {
    id: 'gemini-3.1-flash-lite',
    label: 'LUNA Swift',
    shortLabel: 'Swift',
    engineName: 'Gemini 3.1 Flash Lite',
    tier: 'Fast',
    description: 'Low-latency Gemini intelligence for daily chat, coding, and writing',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'LUNA Hydrogen',
    shortLabel: 'Hydrogen',
    engineName: 'Gemini 4 Hydrogen',
    tier: 'Deep',
    description: 'Advanced Gemini reasoning for complex synthesis, architecture, and analysis',
  },
  {
    id: 'gpt-4o-mini',
    label: 'Luna Mini',
    shortLabel: 'Luna Mini',
    engineName: 'GPT-4o mini',
    tier: 'Fast',
    description: 'Fast, reliable LUNA intelligence for daily chat, coding, and writing',
  },
  {
    id: 'gpt-4o',
    label: 'Luna Pro',
    shortLabel: 'Luna Pro',
    engineName: 'GPT-4o',
    tier: 'Pro',
    description: 'Flagship LUNA intelligence for complex reasoning, coding, and synthesis',
  },
  {
    id: 'openai/gpt-oss-20b',
    label: 'LUNA Groq Instant',
    shortLabel: 'Groq Instant',
    engineName: 'GPT-OSS 20B (Groq)',
    tier: 'Fast',
    description: 'Ultra-fast Groq inference (GPT-OSS 20B) for instant answers and rapid drafting',
  },
  {
    id: 'openai/gpt-oss-120b',
    label: 'LUNA Groq Pro',
    shortLabel: 'Groq Pro',
    engineName: 'GPT-OSS 120B (Groq)',
    tier: 'Pro',
    description: 'Flagship Groq reasoning intelligence (GPT-OSS 120B) for deep analysis and coding',
  },
];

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
    return {
      id: modelId,
      label: modelId,
      shortLabel: modelId,
      engineName: modelId,
      tier: 'AI',
      description: 'Active answering model',
    };
  }
  return LUNA_MODELS[0];
}
