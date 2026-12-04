export interface LunaModelInfo {
  id: string;
  label: string;
  shortLabel: string;
  tier: string;
  description: string;
}

export const LUNA_MODELS: LunaModelInfo[] = [
  {
    id: 'gemini-3.1-flash-lite',
    label: 'LUNA Swift',
    shortLabel: 'Swift',
    tier: 'Fast',
    description: 'Low-latency Gemini intelligence for daily chat, coding, and writing',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'LUNA Hydrogen',
    shortLabel: 'Hydrogen',
    tier: 'Deep',
    description: 'Advanced Gemini reasoning for complex synthesis, architecture, and analysis',
  },
  {
    id: 'gpt-4o-mini',
    label: 'Luna Mini',
    shortLabel: 'Luna Mini',
    tier: 'Fast',
    description: 'Fast, reliable LUNA intelligence for daily chat, coding, and writing',
  },
  {
    id: 'gpt-4o',
    label: 'Luna Pro',
    shortLabel: 'Luna Pro',
    tier: 'Pro',
    description: 'Flagship LUNA intelligence for complex reasoning, coding, and synthesis',
  },
];

export function getLunaModelInfo(modelId?: string): LunaModelInfo {
  const found = LUNA_MODELS.find((m) => m.id === modelId);
  return found || LUNA_MODELS[0];
}
