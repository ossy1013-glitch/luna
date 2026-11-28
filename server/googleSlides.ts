import type { PresentationSpec, SlideSpec } from './docGenerator.ts';

interface RgbColor {
  red: number;
  green: number;
  blue: number;
}

interface ThemePalette {
  bg: string;
  surface: string;
  title: string;
  body: string;
  accent: string;
  darkCover: boolean;
}

const SLIDE_THEMES: Record<PresentationSpec['theme'], ThemePalette> = {
  corporate: { bg: 'FAF9FC', surface: 'FFFFFF', title: '17151F', body: '4A4756', accent: '8057DC', darkCover: true },
  academic: { bg: 'FFFFFF', surface: 'F4F4F8', title: '1A1A2E', body: '3E3E52', accent: '3D5A80', darkCover: false },
  minimalist: { bg: 'FFFFFF', surface: 'F7F6FA', title: '111116', body: '555362', accent: '111116', darkCover: false },
  modern: { bg: '09090D', surface: '191922', title: 'F7F6FA', body: 'C5C3D1', accent: '9670F5', darkCover: true },
  creative: { bg: '111116', surface: '1E1B2E', title: 'F7F6FA', body: 'D4CFF0', accent: 'B8A0FF', darkCover: true },
  educational: { bg: 'F8FAFC', surface: 'FFFFFF', title: '0F172A', body: '475569', accent: '0284C7', darkCover: false },
  scientific: { bg: '0B1120', surface: '162032', title: 'F8FAFC', body: 'CBD5E1', accent: '38BDF8', darkCover: true },
};

export class GoogleSlidesApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return { red: r / 255, green: g / 255, blue: b / 255 };
}

function hasArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

async function googleApiJson<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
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
    if (res.status === 401 || res.status === 403) {
      throw new GoogleSlidesApiError(
        res.status,
        `Google Slides authorization failed (${res.status}): ${detail}`,
      );
    }
    throw new GoogleSlidesApiError(res.status, `Google Slides request failed: ${detail}`);
  }

  return (await res.json()) as T;
}

export async function exportGoogleSlidesAsPptx(
  presentationId: string,
  accessToken: string,
): Promise<Buffer> {
  const mime = encodeURIComponent(
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(presentationId)}/export?mimeType=${mime}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      throw new GoogleSlidesApiError(
        res.status,
        'Google Drive export permission expired or declined. Please reconnect via Sign in with Google.',
      );
    }
    throw new GoogleSlidesApiError(
      res.status,
      `Failed to export .PPTX from Google Slides (${res.status}): ${errText.slice(0, 200)}`,
    );
  }

  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function createGoogleSlidesPresentation(
  deck: PresentationSpec,
  accessToken: string,
): Promise<{
  presentationId: string;
  googleSlidesUrl: string;
  pptxBuffer: Buffer;
}> {
  const title = (deck.title || 'LUNA AI Presentation').trim().slice(0, 200);
  const created = await googleApiJson<{
    presentationId: string;
    slides?: Array<{ objectId: string }>;
    pageSize?: {
      width?: { magnitude: number; unit: string };
      height?: { magnitude: number; unit: string };
    };
  }>('https://slides.googleapis.com/v1/presentations', accessToken, {
    method: 'POST',
    body: JSON.stringify({ title }),
  });

  const presentationId = created.presentationId;
  const initialSlideIds = (created.slides || []).map((s) => s.objectId);

  const toPt = (dim?: { magnitude: number; unit: string }, fallback = 720) => {
    if (!dim || !dim.magnitude) return fallback;
    if (dim.unit === 'EMU') return dim.magnitude / 12700;
    return dim.magnitude;
  };
  const pageW = toPt(created.pageSize?.width, 720); // 10 in * 72pt = 720pt
  const pageH = toPt(created.pageSize?.height, 405); // 5.625 in * 72pt = 405pt

  const palette = SLIDE_THEMES[deck.theme] || SLIDE_THEMES.modern;
  const isRtl = deck.language === 'ar' || hasArabic(title);
  const fontFamily = isRtl ? 'Noto Sans Arabic' : 'Inter';
  const slides = Array.isArray(deck.slides) && deck.slides.length > 0
    ? deck.slides.slice(0, 24)
    : ([
        {
          id: 'slide_1',
          layout: 'cover',
          title,
          subtitle: deck.subtitle || 'Generated with LUNA AI',
        },
      ] as SlideSpec[]);

  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${++seq}_${Date.now().toString(36).slice(-4)}`;

  const requests: Array<Record<string, unknown>> = [];
  const slideObjectIds: string[] = [];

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
          size: {
            width: { magnitude: Math.max(1, w), unit: 'PT' },
            height: { magnitude: Math.max(1, h), unit: 'PT' },
          },
          transform: {
            scaleX: 1,
            scaleY: 1,
            translateX: x,
            translateY: y,
            unit: 'PT',
          },
        },
      },
    });
    requests.push({
      updateShapeProperties: {
        objectId,
        shapeProperties: {
          shapeBackgroundFill: {
            solidFill: {
              color: { rgbColor: hexToRgb(fillHex) },
              alpha,
            },
          },
          outline: borderHex
            ? {
                outlineFill: {
                  solidFill: {
                    color: { rgbColor: hexToRgb(borderHex) },
                    alpha: 0.35,
                  },
                },
                weight: { magnitude: 1, unit: 'PT' },
              }
            : { propertyState: 'NOT_RENDERED' },
        },
        fields: borderHex
          ? 'shapeBackgroundFill.solidFill.color,shapeBackgroundFill.solidFill.alpha,outline.outlineFill,outline.weight'
          : 'shapeBackgroundFill.solidFill.color,shapeBackgroundFill.solidFill.alpha,outline.propertyState',
      },
    });
    return objectId;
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
          size: {
            width: { magnitude: Math.max(10, opts.w), unit: 'PT' },
            height: { magnitude: Math.max(10, opts.h), unit: 'PT' },
          },
          transform: {
            scaleX: 1,
            scaleY: 1,
            translateX: opts.x,
            translateY: opts.y,
            unit: 'PT',
          },
        },
      },
    });
    requests.push({
      insertText: {
        objectId,
        insertionIndex: 0,
        text: cleanText,
      },
    });
    requests.push({
      updateTextStyle: {
        objectId,
        style: {
          foregroundColor: {
            opaqueColor: { rgbColor: hexToRgb(opts.colorHex) },
          },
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
          ...(opts.spaceBelow !== undefined
            ? { spaceBelow: { magnitude: opts.spaceBelow, unit: 'PT' } }
            : {}),
        },
        textRange: { type: 'ALL' },
        fields:
          opts.spaceBelow !== undefined
            ? 'alignment,direction,spaceBelow'
            : 'alignment,direction',
      },
    });
    if (opts.bullets) {
      requests.push({
        createParagraphBullets: {
          objectId,
          textRange: { type: 'ALL' },
          bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE',
        },
      });
    }
  };

  slides.forEach((s, index) => {
    const slideId = nextId('slide');
    slideObjectIds.push(slideId);

    const isCover = s.layout === 'cover' || index === 0;
    const bgHex = isCover && palette.darkCover ? '09090D' : palette.bg;
    const titleHex = isCover && palette.darkCover ? 'F7F6FA' : palette.title;
    const bodyHex = isCover && palette.darkCover ? 'B8B5C6' : palette.body;

    requests.push({
      createSlide: {
        objectId: slideId,
        insertionIndex: index,
        slideLayoutReference: { predefinedLayout: 'BLANK' },
      },
    });

    requests.push({
      updatePageProperties: {
        objectId: slideId,
        pageProperties: {
          pageBackgroundFill: {
            solidFill: {
              color: { rgbColor: hexToRgb(bgHex) },
            },
          },
        },
        fields: 'pageBackgroundFill.solidFill.color',
      },
    });

    // Top geometric accent bar
    addShape(slideId, 'RECTANGLE', 0, 0, pageW, 5, palette.accent, 1);

    if (isCover) {
      // Decorative crescent/circle accent
      addShape(slideId, 'ELLIPSE', pageW - 145, 58, 108, 108, palette.accent, 0.18);
      addTextBox(slideId, 'LUNA AI', {
        x: 48,
        y: 44,
        w: 220,
        h: 24,
        fontSize: 11,
        bold: true,
        colorHex: palette.accent,
      });
      addTextBox(slideId, s.title || title, {
        x: 48,
        y: 112,
        w: pageW - 110,
        h: 105,
        fontSize: 30,
        bold: true,
        colorHex: titleHex,
      });
      if (s.subtitle || deck.subtitle) {
        addTextBox(slideId, s.subtitle || deck.subtitle || '', {
          x: 48,
          y: 222,
          w: pageW - 110,
          h: 56,
          fontSize: 15,
          colorHex: bodyHex,
        });
      }
      const metaLine = [
        deck.audience ? `Audience: ${deck.audience}` : '',
        deck.objective ? `Goal: ${deck.objective}` : '',
      ]
        .filter(Boolean)
        .join('  ·  ');
      if (metaLine) {
        addTextBox(slideId, metaLine, {
          x: 48,
          y: pageH - 54,
          w: pageW - 96,
          h: 24,
          fontSize: 10,
          colorHex: bodyHex,
        });
      }
      return;
    }

    // Content Slide Header
    addTextBox(slideId, (s.layout || 'insight').toUpperCase(), {
      x: 40,
      y: 20,
      w: 220,
      h: 18,
      fontSize: 8.5,
      bold: true,
      colorHex: palette.accent,
    });
    addTextBox(slideId, s.title || `Slide ${index + 1}`, {
      x: 40,
      y: 36,
      w: pageW - 80,
      h: 34,
      fontSize: 21,
      bold: true,
      colorHex: titleHex,
    });
    if (s.subtitle) {
      addTextBox(slideId, s.subtitle, {
        x: 40,
        y: 70,
        w: pageW - 80,
        h: 22,
        fontSize: 11,
        colorHex: bodyHex,
      });
    }

    const bodyTop = s.subtitle ? 98 : 84;
    const bodyHeight = pageH - bodyTop - 36;

    if (s.layout === 'chart-data' && s.chart && Array.isArray(s.chart.values) && s.chart.values.length > 0) {
      const hasSideBullets = Boolean(s.bullets && s.bullets.length > 0);
      const chartCardW = hasSideBullets ? 395 : pageW - 80;
      addShape(slideId, 'ROUND_RECTANGLE', 40, bodyTop, chartCardW, bodyHeight, palette.surface, 1, palette.accent);

      if (s.chart.title) {
        addTextBox(slideId, s.chart.title, {
          x: 54,
          y: bodyTop + 10,
          w: chartCardW - 28,
          h: 22,
          fontSize: 11,
          bold: true,
          colorHex: titleHex,
        });
      }

      const vals = s.chart.values.slice(0, 6);
      const maxVal = Math.max(...vals.map((v) => Number(v) || 0), 1);
      const plotX = 56;
      const plotW = chartCardW - 32;
      const plotBottom = bodyTop + bodyHeight - 36;
      const maxBarH = Math.max(40, bodyHeight - 88);
      const slotW = plotW / vals.length;
      const barW = Math.min(34, slotW * 0.55);

      vals.forEach((v, vi) => {
        const num = Math.max(0, Number(v) || 0);
        const h = Math.max(8, (num / maxVal) * maxBarH);
        const bx = plotX + vi * slotW + (slotW - barW) / 2;
        const by = plotBottom - h;
        addShape(slideId, 'RECTANGLE', bx, by, barW, h, palette.accent, 0.9);
        addTextBox(slideId, String(v), {
          x: plotX + vi * slotW,
          y: Math.max(bodyTop + 32, by - 16),
          w: slotW,
          h: 16,
          fontSize: 8.5,
          bold: true,
          colorHex: titleHex,
          align: 'CENTER',
        });
        const label = (s.chart!.labels || [])[vi] || `Item ${vi + 1}`;
        addTextBox(slideId, String(label).slice(0, 18), {
          x: plotX + vi * slotW,
          y: plotBottom + 4,
          w: slotW,
          h: 24,
          fontSize: 8,
          colorHex: bodyHex,
          align: 'CENTER',
        });
      });

      if (hasSideBullets) {
        const sideX = 40 + chartCardW + 14;
        const sideW = pageW - sideX - 40;
        addShape(slideId, 'ROUND_RECTANGLE', sideX, bodyTop, sideW, bodyHeight, palette.surface, 1, palette.accent);
        addTextBox(slideId, s.bullets!.slice(0, 5).join('\n'), {
          x: sideX + 14,
          y: bodyTop + 14,
          w: sideW - 28,
          h: bodyHeight - 28,
          fontSize: 10.5,
          colorHex: bodyHex,
          bullets: true,
          spaceBelow: 6,
        });
      }
    } else if ((s.layout === 'two-column' || s.layout === 'comparison') && (s.leftPoints || s.rightPoints)) {
      const colW = (pageW - 96) / 2;
      addShape(slideId, 'ROUND_RECTANGLE', 40, bodyTop, colW, bodyHeight, palette.surface, 1, palette.accent);
      addTextBox(slideId, s.leftTitle || 'Perspective A', {
        x: 54,
        y: bodyTop + 12,
        w: colW - 28,
        h: 24,
        fontSize: 13,
        bold: true,
        colorHex: palette.accent,
      });
      if (s.leftPoints && s.leftPoints.length > 0) {
        addTextBox(slideId, s.leftPoints.slice(0, 6).join('\n'), {
          x: 54,
          y: bodyTop + 42,
          w: colW - 28,
          h: bodyHeight - 54,
          fontSize: 11,
          colorHex: bodyHex,
          bullets: true,
          spaceBelow: 6,
        });
      }

      const rightX = 40 + colW + 16;
      addShape(slideId, 'ROUND_RECTANGLE', rightX, bodyTop, colW, bodyHeight, palette.surface, 1, palette.accent);
      addTextBox(slideId, s.rightTitle || 'Perspective B', {
        x: rightX + 14,
        y: bodyTop + 12,
        w: colW - 28,
        h: 24,
        fontSize: 13,
        bold: true,
        colorHex: palette.accent,
      });
      if (s.rightPoints && s.rightPoints.length > 0) {
        addTextBox(slideId, s.rightPoints.slice(0, 6).join('\n'), {
          x: rightX + 14,
          y: bodyTop + 42,
          w: colW - 28,
          h: bodyHeight - 54,
          fontSize: 11,
          colorHex: bodyHex,
          bullets: true,
          spaceBelow: 6,
        });
      }
    } else if (s.layout === 'metrics' && s.metrics && s.metrics.length > 0) {
      const items = s.metrics.slice(0, 4);
      const gap = 14;
      const cardW = (pageW - 80 - (items.length - 1) * gap) / items.length;
      const cardH = s.bullets && s.bullets.length > 0 ? 130 : bodyHeight - 10;

      items.forEach((m, mi) => {
        const cx = 40 + mi * (cardW + gap);
        addShape(slideId, 'ROUND_RECTANGLE', cx, bodyTop + 4, cardW, cardH, palette.surface, 1, palette.accent);
        addTextBox(slideId, String(m.value), {
          x: cx + 12,
          y: bodyTop + 18,
          w: cardW - 24,
          h: 38,
          fontSize: 22,
          bold: true,
          colorHex: palette.accent,
        });
        addTextBox(slideId, String(m.label), {
          x: cx + 12,
          y: bodyTop + 62,
          w: cardW - 24,
          h: 26,
          fontSize: 10.5,
          bold: true,
          colorHex: titleHex,
        });
        if (m.note) {
          addTextBox(slideId, String(m.note), {
            x: cx + 12,
            y: bodyTop + 92,
            w: cardW - 24,
            h: 32,
            fontSize: 9,
            colorHex: bodyHex,
          });
        }
      });

      if (s.bullets && s.bullets.length > 0) {
        addTextBox(slideId, s.bullets.slice(0, 4).join('\n'), {
          x: 44,
          y: bodyTop + 148,
          w: pageW - 88,
          h: bodyHeight - 150,
          fontSize: 11,
          colorHex: bodyHex,
          bullets: true,
          spaceBelow: 5,
        });
      }
    } else if (s.layout === 'timeline' && s.bullets && s.bullets.length > 0) {
      const items = s.bullets.slice(0, 5);
      const gap = 10;
      const stepW = (pageW - 80 - (items.length - 1) * gap) / items.length;
      addShape(slideId, 'RECTANGLE', 60, bodyTop + 26, pageW - 120, 2, palette.accent, 0.8);

      items.forEach((item, ti) => {
        const sx = 40 + ti * (stepW + gap);
        addShape(slideId, 'ELLIPSE', sx + stepW / 2 - 12, bodyTop + 14, 24, 24, palette.accent, 1);
        addTextBox(slideId, String(ti + 1), {
          x: sx + stepW / 2 - 12,
          y: bodyTop + 17,
          w: 24,
          h: 18,
          fontSize: 10,
          bold: true,
          colorHex: 'FFFFFF',
          align: 'CENTER',
        });
        addShape(
          slideId,
          'ROUND_RECTANGLE',
          sx,
          bodyTop + 50,
          stepW,
          bodyHeight - 54,
          palette.surface,
          1,
          palette.accent,
        );
        addTextBox(slideId, item, {
          x: sx + 8,
          y: bodyTop + 62,
          w: stepW - 16,
          h: bodyHeight - 76,
          fontSize: 10,
          colorHex: bodyHex,
        });
      });
    } else {
      addShape(slideId, 'ROUND_RECTANGLE', 40, bodyTop, pageW - 80, bodyHeight, palette.surface, 1, palette.accent);
      const bulletLines = (s.bullets && s.bullets.length > 0 ? s.bullets : [s.subtitle || s.title])
        .slice(0, 7)
        .join('\n');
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
    }

    // Slide footer
    addTextBox(slideId, `LUNA AI  ·  ${title}`, {
      x: 40,
      y: pageH - 26,
      w: pageW - 150,
      h: 18,
      fontSize: 8.5,
      colorHex: bodyHex,
    });
    addTextBox(slideId, `${index + 1} / ${slides.length}`, {
      x: pageW - 110,
      y: pageH - 26,
      w: 70,
      h: 18,
      fontSize: 8.5,
      colorHex: bodyHex,
      align: 'END',
    });
  });

  // Remove initial default slide(s) created by presentations.create
  for (const oldId of initialSlideIds) {
    requests.push({ deleteObject: { objectId: oldId } });
  }

  // Batch 1: Build slides, shapes, text, formatting
  await googleApiJson(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    },
  );

  // Batch 2: Populate speaker notes if any slide includes speakerNotes
  const hasAnyNotes = slides.some((s) => Boolean(s.speakerNotes && s.speakerNotes.trim()));
  if (hasAnyNotes) {
    const presMeta = await googleApiJson<{
      slides?: Array<{
        objectId: string;
        slideProperties?: {
          notesPage?: {
            notesProperties?: {
              speakerNotesObjectId?: string;
            };
          };
        };
      }>;
    }>(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
        presentationId,
      )}?fields=slides(objectId,slideProperties/notesPage/notesProperties/speakerNotesObjectId)`,
      accessToken,
    );

    const notesRequests: Array<Record<string, unknown>> = [];
    (presMeta.slides || []).forEach((metaSlide, idx) => {
      const noteText = slides[idx]?.speakerNotes?.trim();
      const notesObjId = metaSlide.slideProperties?.notesPage?.notesProperties?.speakerNotesObjectId;
      if (noteText && notesObjId) {
        notesRequests.push({
          insertText: {
            objectId: notesObjId,
            insertionIndex: 0,
            text: noteText.slice(0, 4000),
          },
        });
      }
    });

    if (notesRequests.length > 0) {
      await googleApiJson(
        `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({ requests: notesRequests }),
        },
      );
    }
  }

  // Export final presentation directly from Google Slides as .pptx
  const pptxBuffer = await exportGoogleSlidesAsPptx(presentationId, accessToken);

  return {
    presentationId,
    googleSlidesUrl: `https://docs.google.com/presentation/d/${presentationId}/edit`,
    pptxBuffer,
  };
}
