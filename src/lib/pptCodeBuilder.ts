import type { PresentationSpec, SlideSpec } from '../types/luna';

export type PptProviderId = 'slidespeak' | 'deeparena' | 'copilot';
export type PptCodeFormat = 'python' | 'node';

export const GITHUB_COPILOT_URL = 'https://github.com/features/copilot';
export const DEEPARENA_APP_URL = 'https://deeparena.ai/';

export interface PptCodeBuilderOptions {
  provider: PptProviderId;
  codeFormat: PptCodeFormat;
  topic: string;
  themeLabel: string;
  themeId: PresentationSpec['theme'];
  audience: string;
  objective: string;
  slideCount: number;
  imageNames: string[];
  deck: PresentationSpec | null;
}

interface Palette {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  dark: boolean;
}

const THEME_PALETTES: Record<PresentationSpec['theme'], Palette> = {
  modern: {
    bg: '0D1016',
    surface: '1A1E27',
    text: 'EFF2F7',
    muted: '98A2B3',
    accent: '7BA0FF',
    dark: true,
  },
  corporate: {
    bg: 'FFFFFF',
    surface: 'F0F4F9',
    text: '1A1D26',
    muted: '5A6375',
    accent: '3B60E4',
    dark: false,
  },
  minimalist: {
    bg: 'FAFBFD',
    surface: 'EEF2F6',
    text: '111827',
    muted: '6B7280',
    accent: '2563EB',
    dark: false,
  },
  academic: {
    bg: 'FFFFFF',
    surface: 'F4F5F7',
    text: '1E293B',
    muted: '475569',
    accent: '1E40AF',
    dark: false,
  },
  creative: {
    bg: '111422',
    surface: '1C2238',
    text: 'F8FAFC',
    muted: 'A5B4FC',
    accent: '60A5FA',
    dark: true,
  },
  educational: {
    bg: 'FFFFFF',
    surface: 'EFF6FF',
    text: '1E293B',
    muted: '475569',
    accent: '2563EB',
    dark: false,
  },
  scientific: {
    bg: '0B1220',
    surface: '142038',
    text: 'F1F5F9',
    muted: '94A3B8',
    accent: '38BDF8',
    dark: true,
  },
};

export function getProviderLabel(provider: PptProviderId): string {
  switch (provider) {
    case 'slidespeak':
      return 'SlideSpeak';
    case 'deeparena':
      return 'DeepArena';
    case 'copilot':
      return 'GitHub Copilot';
  }
}

export function isCodingProvider(provider: PptProviderId): boolean {
  return provider === 'copilot' || provider === 'deeparena';
}

function buildEffectiveSlides(opts: PptCodeBuilderOptions): Array<{
  title: string;
  subtitle: string;
  bullets: string[];
  visualNote: string;
  speakerNotes: string;
  imageFile: string;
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
          : ['Add your key point here', 'Supporting evidence or metric'],
      visualNote:
        s.visualNote?.trim() ||
        s.imageCaption?.trim() ||
        `High-resolution relevant visual illustrating "${s.title || subject}".`,
      speakerNotes: s.speakerNotes || '',
      imageFile:
        opts.imageNames.length > 0
          ? opts.imageNames[idx % opts.imageNames.length]
          : s.imageCaption?.trim() || `slide_${idx + 1}_image.png`,
    }));
  }

  const count = Math.max(2, Math.min(20, opts.slideCount || 7));
  const defaults = [
    {
      title: subject,
      subtitle: opts.audience.trim() || 'Executive & Technical Stakeholders',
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
      visualNote: 'Minimalist structured visual timeline or roadmap icon graphic.',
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
      visualNote: 'Clear visual comparison or clean editorial photograph showing context.',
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
    imageFile: string;
  }> = [];

  for (let i = 0; i < count; i++) {
    const base =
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
          };
    slides.push({
      ...base,
      imageFile:
        opts.imageNames.length > 0
          ? opts.imageNames[i % opts.imageNames.length]
          : `slide_${i + 1}_image.png`,
    });
  }

  return slides;
}

export function buildCodingPptPrompt(opts: PptCodeBuilderOptions): string {
  const providerName = getProviderLabel(opts.provider);
  const subject = opts.topic.trim() || opts.deck?.title || '[Your Presentation Topic]';
  const libName = opts.codeFormat === 'python' ? 'python-pptx (Python)' : 'pptxgenjs (Node.js ESM)';
  const outFile = opts.codeFormat === 'python' ? 'build_presentation.py' : 'build_presentation.mjs';
  const runCmd =
    opts.codeFormat === 'python'
      ? 'pip install python-pptx pillow && python build_presentation.py'
      : 'npm install pptxgenjs && node build_presentation.mjs';

  const imageSection =
    opts.imageNames.length > 0
      ? `Attached/Local Images to embed across the slides:\n${opts.imageNames
          .map((n, i) => `- Image ${i + 1}: ${n}`)
          .join('\n')}`
      : 'Images Requirement: Include a crisp, high-resolution, relevant image on EVERY single slide (including the cover slide). If an image file is missing locally, draw a clean styled visual placeholder frame with the image description.';

  const slides = buildEffectiveSlides(opts);
  const outlineBlock = opts.deck
    ? `\nCurrent Slide Outline:\n${slides
        .map(
          (s, i) =>
            `## ${i + 1}. ${s.title}\n${s.bullets.map((b) => `- ${b}`).join('\n')}\n- Image: ${s.visualNote}`,
        )
        .join('\n\n')}`
    : '';

  if (opts.provider === 'slidespeak') {
    return [
      `Create a ${opts.slideCount}-slide private presentation for SlideSpeak.`,
      `Topic: ${subject}`,
      `Theme / Style: ${opts.themeLabel}`,
      `Audience: ${opts.audience.trim() || 'General professional audience'}`,
      `Objective: ${opts.objective.trim() || 'Inform and persuade clearly'}`,
      'Privacy: Do NOT search the public web or publish this presentation publicly.',
      'Mandatory Visuals: ALWAYS include a relevant, high-resolution image or custom diagram on EVERY slide (including the cover slide).',
      imageSection,
      '',
      'Return format (so I can paste it back to download my .PPTX):',
      'Use Markdown headings "## Slide Title", 3–5 concise bullet points per slide, and an "Image: <visual description>" line on every slide.',
      outlineBlock,
    ]
      .filter((line) => line !== undefined)
      .join('\n')
      .trim();
  }

  return [
    `You are acting inside ${providerName}. Write a complete, self-contained ${libName} script named \`${outFile}\` that builds a ${slides.length}-slide 16:9 widescreen PowerPoint (.pptx) file locally with NO web uploads.`,
    `Topic: ${subject}`,
    `Theme / Style: ${opts.themeLabel} (dark/light balanced palette, clean modern typography, generous whitespace)`,
    `Audience: ${opts.audience.trim() || 'General professional audience'}`,
    `Objective: ${opts.objective.trim() || 'Inform and persuade clearly'}`,
    'Privacy: Keep everything 100% local and private. Do NOT publish or upload slides to the public web.',
    'Mandatory Visuals: ALWAYS add an image slot and real image embedding (`add_picture` / `addImage`) on EVERY single slide (including the cover slide), safely checking if the image file exists first.',
    imageSection,
    '',
    `Run instructions to include at the top of the file: \`${runCmd}\``,
    'Also include a concise Markdown summary using "## Slide Title", 3–5 bullet points, and "Image: <description>" so I can paste it back into Presentation Studio to preview or export anytime.',
    outlineBlock,
  ]
    .join('\n')
    .trim();
}

function pyStr(value: string): string {
  return JSON.stringify(value ?? '');
}

function slugifyFileName(title: string): string {
  return (
    (title || 'presentation')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'presentation'
  );
}

function hexToRgbTuple(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `RGBColor(${r}, ${g}, ${b})`;
}

export function buildPythonPptxScript(opts: PptCodeBuilderOptions): string {
  const palette = THEME_PALETTES[opts.themeId] || THEME_PALETTES.modern;
  const subject = opts.topic.trim() || opts.deck?.title || 'Presentation';
  const outName = `${slugifyFileName(subject)}.pptx`;
  const slides = buildEffectiveSlides(opts);

  const pySlidesList = slides
    .map((s) => {
      const bulletsPy = s.bullets.map((b) => pyStr(b)).join(', ');
      return [
        '    {',
        `        "title": ${pyStr(s.title)},`,
        `        "subtitle": ${pyStr(s.subtitle)},`,
        `        "bullets": [${bulletsPy}],`,
        `        "visual_note": ${pyStr(s.visualNote)},`,
        `        "speaker_notes": ${pyStr(s.speakerNotes)},`,
        `        "image_file": ${pyStr(s.imageFile)},`,
        '    },',
      ].join('\n');
    })
    .join('\n');

  return `# Generated by Presentation Studio (${getProviderLabel(opts.provider)} Coding Mode)
# Builds a private 16:9 PowerPoint deck locally — nothing is uploaded to the web.
# Run:
#   pip install python-pptx
#   python build_presentation.py

import os
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches, Pt

OUTPUT_FILE = ${pyStr(outName)}
DECK_TITLE = ${pyStr(subject)}
IMAGES_DIR = "images"

BG_COLOR = ${hexToRgbTuple(palette.bg)}
SURFACE_COLOR = ${hexToRgbTuple(palette.surface)}
TEXT_COLOR = ${hexToRgbTuple(palette.text)}
MUTED_COLOR = ${hexToRgbTuple(palette.muted)}
ACCENT_COLOR = ${hexToRgbTuple(palette.accent)}

SLIDES = [
${pySlidesList}
]


def set_slide_background(slide, color):
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = color


def find_image(filename):
    if not filename:
        return None
    for candidate in (filename, os.path.join(IMAGES_DIR, filename)):
        if os.path.isfile(candidate):
            return candidate
    return None


def add_image_or_frame(slide, filename, caption, left, top, width, height):
    img_path = find_image(filename)
    if img_path:
        slide.shapes.add_picture(img_path, left, top, width=width, height=height)
        return
    frame = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    frame.fill.solid()
    frame.fill.fore_color.rgb = SURFACE_COLOR
    frame.line.color.rgb = ACCENT_COLOR
    frame.line.width = Pt(1.25)
    tf = frame.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = f"Image: {filename}"
    p.font.size = Pt(12)
    p.font.bold = True
    p.font.color.rgb = ACCENT_COLOR
    p2 = tf.add_paragraph()
    p2.text = caption
    p2.font.size = Pt(11)
    p2.font.color.rgb = MUTED_COLOR


def build_deck():
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    for idx, data in enumerate(SLIDES):
        slide = prs.slides.add_slide(blank)
        set_slide_background(slide, BG_COLOR)

        accent_bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.333), Inches(0.1))
        accent_bar.fill.solid()
        accent_bar.fill.fore_color.rgb = ACCENT_COLOR
        accent_bar.line.fill.background()

        header = slide.shapes.add_textbox(Inches(0.7), Inches(0.4), Inches(11.9), Inches(0.35))
        hp = header.text_frame.paragraphs[0]
        hp.text = f"SLIDE {idx + 1} OF {len(SLIDES)}"
        hp.font.size = Pt(10)
        hp.font.bold = True
        hp.font.color.rgb = ACCENT_COLOR

        title_box = slide.shapes.add_textbox(Inches(0.7), Inches(0.8), Inches(7.1), Inches(1.2))
        ttf = title_box.text_frame
        ttf.word_wrap = True
        tp = ttf.paragraphs[0]
        tp.text = data["title"]
        tp.font.size = Pt(34 if idx == 0 else 28)
        tp.font.bold = True
        tp.font.color.rgb = TEXT_COLOR

        if data["subtitle"]:
            sp = ttf.add_paragraph()
            sp.text = data["subtitle"]
            sp.font.size = Pt(14)
            sp.font.color.rgb = MUTED_COLOR

        body_box = slide.shapes.add_textbox(Inches(0.7), Inches(2.25), Inches(6.9), Inches(4.2))
        btf = body_box.text_frame
        btf.word_wrap = True
        for b_idx, bullet in enumerate(data["bullets"]):
            bp = btf.paragraphs[0] if b_idx == 0 else btf.add_paragraph()
            bp.text = f"•  {bullet}"
            bp.font.size = Pt(16)
            bp.font.color.rgb = TEXT_COLOR
            bp.space_after = Pt(12)

        add_image_or_frame(
            slide,
            data["image_file"],
            data["visual_note"],
            Inches(8.05),
            Inches(1.5),
            Inches(4.6),
            Inches(4.4),
        )

        footer = slide.shapes.add_textbox(Inches(0.7), Inches(6.9), Inches(11.9), Inches(0.35))
        fp = footer.text_frame.paragraphs[0]
        fp.text = f"{DECK_TITLE}  |  {idx + 1} / {len(SLIDES)}"
        fp.font.size = Pt(10)
        fp.font.color.rgb = MUTED_COLOR

        if data["speaker_notes"]:
            notes_slide = slide.notes_slide
            notes_slide.notes_text_frame.text = data["speaker_notes"]

    prs.save(OUTPUT_FILE)
    print(f"Saved {OUTPUT_FILE} ({len(SLIDES)} slides)")


if __name__ == "__main__":
    build_deck()
`;
}

export function buildNodePptxScript(opts: PptCodeBuilderOptions): string {
  const palette = THEME_PALETTES[opts.themeId] || THEME_PALETTES.modern;
  const subject = opts.topic.trim() || opts.deck?.title || 'Presentation';
  const outName = `${slugifyFileName(subject)}.pptx`;
  const slides = buildEffectiveSlides(opts);

  const slidesJson = JSON.stringify(slides, null, 2);

  return `// Generated by Presentation Studio (${getProviderLabel(opts.provider)} Coding Mode)
// Builds a private 16:9 PowerPoint deck locally — nothing is uploaded to the web.
// Run:
//   npm install pptxgenjs
//   node build_presentation.mjs

import fs from 'node:fs';
import path from 'node:path';
import PptxGenJS from 'pptxgenjs';

const OUTPUT_FILE = ${JSON.stringify(outName)};
const DECK_TITLE = ${JSON.stringify(subject)};
const IMAGES_DIR = 'images';

const THEME = ${JSON.stringify(
    {
      bg: palette.bg,
      surface: palette.surface,
      text: palette.text,
      muted: palette.muted,
      accent: palette.accent,
    },
    null,
    2,
  )};

const SLIDES = ${slidesJson};

function findImage(filename) {
  if (!filename) return null;
  for (const candidate of [filename, path.join(IMAGES_DIR, filename)]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_WIDE';
pptx.title = DECK_TITLE;

SLIDES.forEach((data, idx) => {
  const slide = pptx.addSlide();
  slide.background = { color: THEME.bg };

  // Top accent bar
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: 0.1,
    fill: { color: THEME.accent },
    line: { color: THEME.accent, width: 0 },
  });

  // Slide label
  slide.addText(\`SLIDE \${idx + 1} OF \${SLIDES.length}\`, {
    x: 0.7,
    y: 0.35,
    w: 11.9,
    h: 0.3,
    fontSize: 10,
    bold: true,
    color: THEME.accent,
  });

  // Title + Subtitle
  slide.addText(data.title, {
    x: 0.7,
    y: 0.75,
    w: 7.1,
    h: 0.9,
    fontSize: idx === 0 ? 32 : 26,
    bold: true,
    color: THEME.text,
    valign: 'top',
  });

  if (data.subtitle) {
    slide.addText(data.subtitle, {
      x: 0.7,
      y: 1.65,
      w: 7.1,
      h: 0.45,
      fontSize: 13,
      color: THEME.muted,
    });
  }

  // Bullets
  slide.addText(
    data.bullets.map((text) => ({
      text,
      options: { bullet: true, breakLine: true, paraSpaceAfter: 10 },
    })),
    {
      x: 0.7,
      y: 2.3,
      w: 6.9,
      h: 4.1,
      fontSize: 16,
      color: THEME.text,
      valign: 'top',
    },
  );

  // Image (embedded if present locally, otherwise styled placeholder frame)
  const imgPath = findImage(data.imageFile);
  if (imgPath) {
    slide.addImage({
      path: imgPath,
      x: 8.05,
      y: 1.5,
      w: 4.6,
      h: 4.4,
      sizing: { type: 'cover', w: 4.6, h: 4.4 },
    });
  } else {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 8.05,
      y: 1.5,
      w: 4.6,
      h: 4.4,
      rectRadius: 0.12,
      fill: { color: THEME.surface },
      line: { color: THEME.accent, width: 1.25 },
    });
    slide.addText(
      [
        { text: \`Image: \${data.imageFile}\\n\\n\`, options: { bold: true, color: THEME.accent, fontSize: 12 } },
        { text: data.visualNote, options: { color: THEME.muted, fontSize: 11 } },
      ],
      {
        x: 8.3,
        y: 1.85,
        w: 4.1,
        h: 3.7,
        valign: 'middle',
        align: 'center',
      },
    );
  }

  // Footer
  slide.addText(\`\${DECK_TITLE}  |  \${idx + 1} / \${SLIDES.length}\`, {
    x: 0.7,
    y: 6.9,
    w: 11.9,
    h: 0.3,
    fontSize: 10,
    color: THEME.muted,
  });

  if (data.speakerNotes) {
    slide.addNotes(data.speakerNotes);
  }
});

await pptx.writeFile({ fileName: OUTPUT_FILE });
console.log(\`Saved \${OUTPUT_FILE} (\${SLIDES.length} slides)\`);
`;
}

export function buildPptScript(opts: PptCodeBuilderOptions): {
  filename: string;
  mimeType: string;
  code: string;
  runCommand: string;
} {
  if (opts.codeFormat === 'python') {
    return {
      filename: 'build_presentation.py',
      mimeType: 'text/x-python;charset=utf-8',
      code: buildPythonPptxScript(opts),
      runCommand: 'pip install python-pptx && python build_presentation.py',
    };
  }
  return {
    filename: 'build_presentation.mjs',
    mimeType: 'text/javascript;charset=utf-8',
    code: buildNodePptxScript(opts),
    runCommand: 'npm install pptxgenjs && node build_presentation.mjs',
  };
}
