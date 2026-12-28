export type SupportedAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3';

export const DEEPARENA_IMAGE_URL = 'https://deeparena.ai/';

const ALLOWED_RATIOS = new Set<SupportedAspectRatio>([
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
]);

export function normalizeAspectRatio(raw?: string): SupportedAspectRatio {
  if (raw && ALLOWED_RATIOS.has(raw as SupportedAspectRatio)) {
    return raw as SupportedAspectRatio;
  }
  return '1:1';
}

export function buildDeepArenaImagePrompt(opts: {
  prompt: string;
  style?: string;
  lighting?: string;
  aspectRatio?: string;
  negativePrompt?: string;
}): {
  preparedPrompt: string;
  aspectRatio: SupportedAspectRatio;
  provider: 'deeparena';
  deeparenaUrl: string;
} {
  const cleanPrompt = (opts.prompt || '').trim();
  if (!cleanPrompt) {
    throw new Error('A non-empty prompt is required.');
  }
  const aspectRatio = normalizeAspectRatio(opts.aspectRatio);
  const parts = [cleanPrompt];
  if (opts.style && opts.style !== 'auto') {
    parts.push(`Style: ${opts.style}.`);
  }
  if (opts.lighting && opts.lighting !== 'auto') {
    parts.push(`Lighting & mood: ${opts.lighting}.`);
  }
  parts.push(`Aspect ratio: ${aspectRatio}.`);
  parts.push('High detail, crisp composition, cohesive color grading, no artifacts or watermarks.');
  if (opts.negativePrompt?.trim()) {
    parts.push(`Avoid: ${opts.negativePrompt.trim()}.`);
  }
  return {
    preparedPrompt: parts.join(' '),
    aspectRatio,
    provider: 'deeparena',
    deeparenaUrl: DEEPARENA_IMAGE_URL,
  };
}

export function buildDeepArenaEditPrompt(opts: {
  instruction: string;
  style?: string;
  aspectRatio?: string;
  negativePrompt?: string;
}): {
  preparedPrompt: string;
  aspectRatio: SupportedAspectRatio;
  provider: 'deeparena';
  deeparenaUrl: string;
} {
  const cleanInstruction = (opts.instruction || '').trim();
  if (!cleanInstruction) {
    throw new Error('An edit instruction is required.');
  }
  const aspectRatio = normalizeAspectRatio(opts.aspectRatio);
  const parts = [
    `Edit the uploaded reference image as follows: ${cleanInstruction}`,
    'Preserve the core subject identity, natural proportions, and lighting consistency unless explicitly changed.',
  ];
  if (opts.style && opts.style !== 'auto') {
    parts.push(`Target style: ${opts.style}.`);
  }
  parts.push(`Aspect ratio: ${aspectRatio}.`);
  if (opts.negativePrompt?.trim()) {
    parts.push(`Avoid: ${opts.negativePrompt.trim()}.`);
  }
  return {
    preparedPrompt: parts.join(' '),
    aspectRatio,
    provider: 'deeparena',
    deeparenaUrl: DEEPARENA_IMAGE_URL,
  };
}
