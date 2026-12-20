export interface SlideSpeakInputSlide {
  title?: string;
  subtitle?: string;
  bullets?: string[];
  leftTitle?: string;
  leftPoints?: string[];
  rightTitle?: string;
  rightPoints?: string[];
  metrics?: Array<{ label: string; value: string; note?: string }>;
  chart?: {
    title?: string;
    labels?: string[];
    values: number[];
  };
  visualNote?: string;
  imageCaption?: string;
  speakerNotes?: string;
}

export interface SlideSpeakInputDeck {
  title?: string;
  subtitle?: string;
  audience?: string;
  objective?: string;
  slides: SlideSpeakInputSlide[];
}

export const SLIDESPEAK_APP_URL = 'https://app.slidespeak.co';

export const SLIDESPEAK_TEMPLATES = [
  { id: 'default', label: 'Default Clean' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'nexus', label: 'Nexus Modern' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'nebula', label: 'Nebula Dark' },
  { id: 'lavender', label: 'Lavender' },
  { id: 'marina', label: 'Marina' },
  { id: 'monolith', label: 'Monolith' },
  { id: 'serene', label: 'Serene' },
  { id: 'monarch', label: 'Monarch' },
] as const;

export const SLIDESPEAK_TONES = [
  { id: 'professional', label: 'Professional' },
  { id: 'default', label: 'Balanced' },
  { id: 'casual', label: 'Casual' },
  { id: 'educational', label: 'Educational' },
  { id: 'sales_pitch', label: 'Sales Pitch' },
] as const;

export type SlideSpeakTemplateId = (typeof SLIDESPEAK_TEMPLATES)[number]['id'];
export type SlideSpeakToneId = (typeof SLIDESPEAK_TONES)[number]['id'];

export const SLIDESPEAK_ALLOWED_TEMPLATES = new Set<string>(SLIDESPEAK_TEMPLATES.map((t) => t.id));
export const SLIDESPEAK_ALLOWED_TONES = new Set<string>(SLIDESPEAK_TONES.map((t) => t.id));

function collectSlideLines(slide: SlideSpeakInputSlide, idx: number, deckTitle?: string): string[] {
  const lines: string[] = [];
  if (slide.subtitle?.trim()) {
    lines.push(slide.subtitle.trim());
  }
  if (Array.isArray(slide.bullets)) {
    for (const b of slide.bullets) {
      if (b?.trim()) lines.push(b.trim());
    }
  }
  if (Array.isArray(slide.metrics) && slide.metrics.length > 0) {
    for (const m of slide.metrics) {
      const note = m.note?.trim() ? ` (${m.note.trim()})` : '';
      lines.push(`${m.label}: ${m.value}${note}`);
    }
  }
  if (Array.isArray(slide.leftPoints) && slide.leftPoints.length > 0) {
    lines.push(`${slide.leftTitle?.trim() || 'Left'}: ${slide.leftPoints.join('; ')}`);
  }
  if (Array.isArray(slide.rightPoints) && slide.rightPoints.length > 0) {
    lines.push(`${slide.rightTitle?.trim() || 'Right'}: ${slide.rightPoints.join('; ')}`);
  }
  if (slide.chart && Array.isArray(slide.chart.values) && slide.chart.values.length > 0) {
    const pairs = slide.chart.values.map(
      (v, i) => `${slide.chart!.labels?.[i] || `Item ${i + 1}`}: ${v}`,
    );
    lines.push(`Data (${slide.chart.title || 'Chart'}): ${pairs.join(', ')}`);
  }
  const visualDesc =
    slide.visualNote?.trim() ||
    slide.imageCaption?.trim() ||
    `Include a crisp, relevant high-resolution visual illustrating "${slide.title?.trim() || deckTitle || `Slide ${idx + 1}`}".`;
  lines.push(`Image: ${visualDesc}`);
  if (slide.speakerNotes?.trim()) {
    lines.push(`Notes: ${slide.speakerNotes.trim()}`);
  }
  return lines;
}

export function formatDeckForSlideSpeak(deck: SlideSpeakInputDeck): {
  plainText: string;
  slideCount: number;
} {
  const headerParts: string[] = [];
  if (deck.title?.trim()) headerParts.push(`Presentation Title: ${deck.title.trim()}`);
  if (deck.subtitle?.trim()) headerParts.push(`Subtitle: ${deck.subtitle.trim()}`);
  if (deck.audience?.trim()) headerParts.push(`Audience: ${deck.audience.trim()}`);
  if (deck.objective?.trim()) headerParts.push(`Objective: ${deck.objective.trim()}`);
  headerParts.push('Images Requirement: Include a relevant high-resolution image or visual on every slide.');

  const slides = Array.isArray(deck.slides) ? deck.slides : [];
  const slideBlocks = slides.map((slide, idx) => {
    const lines = collectSlideLines(slide, idx, deck.title);
    const body = lines.map((l) => `- ${l}`).join('\n');
    return `Slide ${idx + 1}: ${slide.title?.trim() || `Slide ${idx + 1}`}${body ? `\n${body}` : ''}`;
  });

  const plainText = [...headerParts, '', ...slideBlocks].join('\n').trim();
  return {
    plainText,
    slideCount: Math.max(1, Math.min(20, slides.length || 5)),
  };
}
