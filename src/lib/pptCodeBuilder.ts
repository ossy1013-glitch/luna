import type { PresentationSpec, SlideSpec } from '../types/luna';

export type PptProviderId = 'slidespeak' | 'deeparena';

export const DEEPARENA_APP_URL = 'https://deeparena.ai/';

export interface PptPromptBuilderOptions {
  provider: PptProviderId;
  topic: string;
  themeLabel: string;
  themeId: PresentationSpec['theme'];
  audience: string;
  objective: string;
  slideCount: number;
  imageNames: string[];
  deck: PresentationSpec | null;
}

export function getProviderLabel(provider: PptProviderId): string {
  return provider === 'slidespeak' ? 'SlideSpeak' : 'DeepArena';
}

function buildEffectiveSlides(opts: PptPromptBuilderOptions): Array<{
  title: string;
  subtitle: string;
  bullets: string[];
  visualNote: string;
  speakerNotes: string;
}> {
  const subject = opts.topic.trim() || opts.deck?.title || 'Presentation Overview';
  const rawSlides: SlideSpec[] = opts.deck?.slides || [];

  if (rawSlides.length > 0) {
    return rawSlides.map((s, idx) => ({
      title: s.title || `Slide ${idx + 1}`,
      subtitle: s.subtitle || '',
      bullets:
        s.bullets && s.bullets.length > 0
          ? s.bullets
          : ['Key takeaway or insight', 'Supporting evidence or metric'],
      visualNote:
        s.visualNote?.trim() ||
        s.imageCaption?.trim() ||
        `High-resolution relevant visual illustrating "${s.title || subject}".`,
      speakerNotes: s.speakerNotes || '',
    }));
  }

  const count = Math.max(2, Math.min(20, opts.slideCount || 7));
  const defaults = [
    {
      title: subject,
      subtitle: opts.audience.trim() || 'Executive & Professional Audience',
      bullets: [
        opts.objective.trim() || 'Align strategy and present actionable insights',
        `Designed for ${opts.audience.trim() || 'stakeholders'}`,
      ],
      visualNote: `Clean hero visual representing "${subject}".`,
      speakerNotes: 'Introduce the presentation goal and agenda.',
    },
    {
      title: 'Agenda & Objectives',
      subtitle: 'What we will cover',
      bullets: [
        'Context and current landscape',
        'Core opportunities and evidence',
        'Strategic plan and timeline',
        'Key metrics and next steps',
      ],
      visualNote: 'Minimalist structured visual timeline or roadmap graphic.',
      speakerNotes: 'Walk through the structure quickly.',
    },
    {
      title: 'Current Landscape',
      subtitle: 'Key drivers and context',
      bullets: [
        'Primary market or organizational challenge',
        'What is working well today',
        'Gap between current state and target state',
      ],
      visualNote: 'Clear visual comparison or editorial photograph showing context.',
      speakerNotes: 'Highlight the main pressure points.',
    },
    {
      title: 'Core Strategy & Solution',
      subtitle: 'Focused priorities',
      bullets: [
        'Priority pillar 1 with clear owner',
        'Priority pillar 2 with measurable impact',
        'Priority pillar 3 for long-term resilience',
      ],
      visualNote: 'Three-pillar conceptual diagram matching the slide theme.',
      speakerNotes: 'Explain how the pillars work together.',
    },
    {
      title: 'Data & Expected Impact',
      subtitle: 'Target outcomes',
      bullets: [
        'Target KPI improvements and timeline',
        'Resource requirements and efficiency gains',
        'Risk mitigation checkpoints',
      ],
      visualNote: 'Clean KPI chart or dashboard visual.',
      speakerNotes: 'Focus on the measurable outcomes.',
    },
    {
      title: 'Execution Roadmap',
      subtitle: 'Phased rollout',
      bullets: [
        'Phase 1: Discovery and quick wins',
        'Phase 2: Core rollout and feedback',
        'Phase 3: Scale and optimization',
      ],
      visualNote: 'Horizontal phased roadmap illustration.',
      speakerNotes: 'Confirm owners and dates.',
    },
    {
      title: 'Next Steps & Q&A',
      subtitle: 'Immediate actions',
      bullets: [
        'Confirm decisions and budget approval',
        'Assign owners for the first 30 days',
        'Schedule follow-up review milestone',
      ],
      visualNote: 'Inspiring closing photograph or minimalist geometric accent.',
      speakerNotes: 'Open the floor for questions.',
    },
  ];

  const slides: Array<{
    title: string;
    subtitle: string;
    bullets: string[];
    visualNote: string;
    speakerNotes: string;
  }> = [];

  for (let i = 0; i < count; i++) {
    slides.push(
      i < defaults.length
        ? defaults[i]
        : {
            title: `Key Topic ${i + 1}`,
            subtitle: subject,
            bullets: [
              'Core insight or finding',
              'Supporting data point or example',
              'Actionable takeaway for the audience',
            ],
            visualNote: `High-resolution relevant image for "${subject}" section ${i + 1}.`,
            speakerNotes: `Elaborate on topic ${i + 1} with concrete examples.`,
          },
    );
  }

  return slides;
}

export function buildPresentationPrompt(opts: PptPromptBuilderOptions): string {
  const subject = opts.topic.trim() || opts.deck?.title || '[Your Presentation Topic]';
  const imageSection =
    opts.imageNames.length > 0
      ? `Attached Images to include across the slides:\n${opts.imageNames
          .map((n, i) => `- Image ${i + 1}: ${n}`)
          .join('\n')}`
      : 'Visuals Requirement: Include a crisp, high-resolution, topic-relevant image or custom diagram on EVERY single slide (including the cover slide).';

  const slides = buildEffectiveSlides(opts);
  const outlineBlock = opts.deck
    ? `\nApproved Slide Outline:\n${slides
        .map(
          (s, i) =>
            `## Slide ${i + 1}: ${s.title}${s.subtitle ? `\nSubtitle: ${s.subtitle}` : ''}\n${s.bullets
              .map((b) => `- ${b}`)
              .join('\n')}\n- Image: ${s.visualNote}${s.speakerNotes ? `\n- Speaker Notes: ${s.speakerNotes}` : ''}`,
        )
        .join('\n\n')}`
    : '';

  if (opts.provider === 'slidespeak') {
    return [
      `Create a ${opts.slideCount}-slide private presentation in SlideSpeak.`,
      `Topic: ${subject}`,
      `Theme / Style: ${opts.themeLabel}`,
      `Audience: ${opts.audience.trim() || 'General professional audience'}`,
      `Objective: ${opts.objective.trim() || 'Inform and persuade clearly'}`,
      'Privacy: Keep this presentation private.',
      'Mandatory Visuals: Include a relevant, high-resolution image or custom diagram on EVERY slide (including the cover slide).',
      imageSection,
      '',
      'Return format (so I can paste it back to preview or export my .PPTX):',
      'Use Markdown headings "## Slide Title", 3–5 concise bullet points per slide, and an "Image: <visual description>" line on every slide.',
      outlineBlock,
    ]
      .filter((line) => line !== undefined)
      .join('\n')
      .trim();
  }

  return [
    `Create a polished, editable ${slides.length}-slide 16:9 widescreen presentation in DeepArena.`,
    `Topic: ${subject}`,
    `Theme / Visual Style: ${opts.themeLabel} (clean modern typography, cohesive palette, generous whitespace, strong visual hierarchy)`,
    `Audience: ${opts.audience.trim() || 'General professional audience'}`,
    `Objective: ${opts.objective.trim() || 'Inform and persuade clearly'}`,
    'Structure & Design:',
    '- Include a compelling cover slide, clear agenda, well-paced content slides, at least one chart or data metrics slide with realistic labeled figures, and a focused conclusion / next steps slide.',
    '- Keep bullets concise, scannable, and executive-ready (3–5 points per slide).',
    '- Add practical speaker notes on every slide.',
    'Mandatory Visuals: Include a crisp, high-resolution, topic-relevant image or custom diagram on EVERY single slide (including the cover slide).',
    imageSection,
    '',
    'Return format (so I can paste it back to preview or export my editable .PPTX):',
    'Use Markdown headings "## Slide Title", 3–5 concise bullet points per slide, an "Image: <visual description>" line on every slide, and brief speaker notes.',
    outlineBlock,
  ]
    .filter((line) => line !== undefined)
    .join('\n')
    .trim();
}
