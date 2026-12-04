import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  AlignmentType,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';

export interface EdgeDocumentSection {
  heading: string;
  body: string;
  bullets?: string[];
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
    imageUrl: string;
    thumbnailUrl?: string;
    caption?: string;
    sourceUrl?: string;
  };
}

export interface EdgeDocumentSpec {
  title: string;
  subtitle?: string;
  author?: string;
  language?: string;
  docType?: string;
  executiveSummary?: string;
  sections: EdgeDocumentSection[];
  sources?: Array<{ title: string; uri: string }>;
}

export interface EdgeSpreadsheetSheetSpec {
  name: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryFormulaLabel?: string;
}

export interface EdgeSpreadsheetSpec {
  title: string;
  sheets: EdgeSpreadsheetSheetSpec[];
}

export interface EdgeSlideSpec {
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

export interface EdgePresentationSpec {
  title: string;
  subtitle?: string;
  audience?: string;
  objective?: string;
  theme: 'corporate' | 'academic' | 'minimalist' | 'modern' | 'creative' | 'educational' | 'scientific';
  language?: string;
  slides: EdgeSlideSpec[];
  sources?: Array<{ title: string; uri: string }>;
}

function hasArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function hasNonWinAnsi(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 255 && code !== 0x2022 && code !== 0x2013 && code !== 0x2014 && code !== 0x2018 && code !== 0x2019 && code !== 0x201c && code !== 0x201d && code !== 0x2026) {
      return true;
    }
  }
  return false;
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
      const p = host.split('.').map(Number);
      if (
        p[0] === 10 ||
        p[0] === 127 ||
        p[0] === 0 ||
        (p[0] === 169 && p[1] === 254) ||
        (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
        (p[0] === 192 && p[1] === 168)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function detectImageKind(bytes: Uint8Array): 'jpg' | 'png' | null {
  if (bytes.length < 100 || bytes.length > 2_500_000) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}

async function fetchRasterImageBytes(
  primaryUrl: string,
  fallbackUrl?: string,
): Promise<{ bytes: Uint8Array; kind: 'jpg' | 'png' } | null> {
  const urls = [primaryUrl, fallbackUrl].filter((u): u is string => Boolean(u && isSafePublicUrl(u)));
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3500),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'image/jpeg,image/png,image/*;q=0.8',
        },
      });
      if (!res.ok) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      const kind = detectImageKind(bytes);
      if (kind) return { bytes, kind };
    } catch {
      // Try fallback URL
    }
  }
  return null;
}

const fontCache = new Map<string, Uint8Array>();

async function fetchFontBytes(url: string): Promise<Uint8Array | null> {
  const cached = fontCache.get(url);
  if (cached) return cached;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length < 10_000) return null;
    fontCache.set(url, bytes);
    return bytes;
  } catch {
    return null;
  }
}

function hexToRgbNorm(hex: string) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function sanitizePdfText(raw: string, allowUnicode: boolean): string {
  const normalized = (raw || '')
    .replace(/\r/g, '')
    .replace(/\t/g, '  ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');

  if (allowUnicode) return normalized;

  return normalized
    .replace(/→|➜|➔/g, '->')
    .replace(/←/g, '<-')
    .replace(/✓|✔/g, '[ok]')
    .replace(/•|●|▪/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF\n\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, ' ');
}

function safeWidth(font: PDFFont, text: string, size: number): number {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return text.length * size * 0.52;
  }
}

function wrapTextLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  const paragraphs = text.split('\n');
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (safeWidth(font, candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) out.push(current);
        if (safeWidth(font, word, size) <= maxWidth) {
          current = word;
        } else {
          // Break very long URL/token
          let chunk = '';
          for (const ch of word) {
            if (safeWidth(font, chunk + ch, size) > maxWidth && chunk) {
              out.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) out.push(current);
  }
  return out;
}

export async function generateEdgePdfBytes(
  spec: EdgeDocumentSpec,
  options?: { logoBytes?: Uint8Array | null },
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(spec.title || 'LUNA AI Document');
  pdfDoc.setAuthor(spec.author || 'LUNA AI');
  pdfDoc.setCreator('LUNA AI Document Studio');

  const fullTextSample = [
    spec.title,
    spec.subtitle,
    spec.executiveSummary,
    ...(spec.sections || []).map((s) => `${s.heading} ${s.body} ${(s.bullets || []).join(' ')}`),
  ]
    .filter(Boolean)
    .join(' ');

  const isArabicDoc = spec.language === 'ar' || hasArabic(fullTextSample);
  const needsUnicodeFont = isArabicDoc || hasNonWinAnsi(fullTextSample);

  let regularFont: PDFFont;
  let boldFont: PDFFont;
  let isCustomUnicode = false;

  if (needsUnicodeFont) {
    pdfDoc.registerFontkit(fontkit);
    const regUrl = isArabicDoc
      ? 'https://cdn.jsdelivr.net/gh/googlefonts/noto-fonts@main/hinted/ttf/NotoSansArabic/NotoSansArabic-Regular.ttf'
      : 'https://cdn.jsdelivr.net/gh/dejavu-fonts/dejavu-fonts@master/ttf/DejaVuSans.ttf';
    const boldUrl = isArabicDoc
      ? 'https://cdn.jsdelivr.net/gh/googlefonts/noto-fonts@main/hinted/ttf/NotoSansArabic/NotoSansArabic-Bold.ttf'
      : 'https://cdn.jsdelivr.net/gh/dejavu-fonts/dejavu-fonts@master/ttf/DejaVuSans-Bold.ttf';

    const [regBytes, boldBytes] = await Promise.all([fetchFontBytes(regUrl), fetchFontBytes(boldUrl)]);
    if (regBytes) {
      regularFont = await pdfDoc.embedFont(regBytes, { subset: true });
      boldFont = boldBytes ? await pdfDoc.embedFont(boldBytes, { subset: true }) : regularFont;
      isCustomUnicode = true;
    } else {
      regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
      boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    }
  } else {
    regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  }

  const PAGE_W = 595.28; // A4
  const PAGE_H = 841.89;
  const MARGIN = 54;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const BOTTOM_LIMIT = 64;

  const accent = hexToRgbNorm('#8057DC');
  const ink = hexToRgbNorm('#17151F');
  const muted = hexToRgbNorm('#777386');
  const border = hexToRgbNorm('#E4E1EE');
  const softCard = hexToRgbNorm('#FAF9FC');

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);

  const drawTextLine = (
    targetPage: PDFPage,
    raw: string,
    opts: {
      x: number;
      y: number;
      size: number;
      font: PDFFont;
      color: ReturnType<typeof rgb>;
      align?: 'left' | 'right' | 'center';
      maxWidth?: number;
    },
  ) => {
    const safe = sanitizePdfText(raw, isCustomUnicode);
    if (!safe) return;
    let drawX = opts.x;
    const width = safeWidth(opts.font, safe, opts.size);
    if (opts.align === 'right' && opts.maxWidth) {
      drawX = opts.x + Math.max(0, opts.maxWidth - width);
    } else if (opts.align === 'center' && opts.maxWidth) {
      drawX = opts.x + Math.max(0, (opts.maxWidth - width) / 2);
    }
    targetPage.drawText(safe, {
      x: drawX,
      y: opts.y,
      size: opts.size,
      font: opts.font,
      color: opts.color,
    });
  };

  // Top Header Banner on Page 1
  page.drawRectangle({ x: 0, y: PAGE_H - 130, width: PAGE_W, height: 130, color: hexToRgbNorm('#07111F') });
  let logoEmbedded = false;
  if (options?.logoBytes && options.logoBytes.length > 100) {
    try {
      const logoKind = detectImageKind(options.logoBytes);
      const img =
        logoKind === 'png'
          ? await pdfDoc.embedPng(options.logoBytes)
          : await pdfDoc.embedJpg(options.logoBytes);
      page.drawImage(img, { x: MARGIN, y: PAGE_H - 100, width: 70, height: 70 });
      logoEmbedded = true;
    } catch {
      logoEmbedded = false;
    }
  }
  const brandTextX = logoEmbedded ? 138 : MARGIN;
  drawTextLine(page, 'LUNA AI', {
    x: brandTextX,
    y: PAGE_H - 58,
    size: 12,
    font: boldFont,
    color: hexToRgbNorm('#F7F6FA'),
  });
  drawTextLine(page, 'Intelligence Without Limits', {
    x: brandTextX,
    y: PAGE_H - 74,
    size: 9,
    font: regularFont,
    color: hexToRgbNorm('#94A3B8'),
  });

  let cursorY = PAGE_H - 165;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < BOTTOM_LIMIT) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      cursorY = PAGE_H - 64;
    }
  };

  const writeParagraph = (
    text: string,
    opts: { size: number; font: PDFFont; color: ReturnType<typeof rgb>; lineGap?: number; indent?: number; spaceAfter?: number },
  ) => {
    const safe = sanitizePdfText(text, isCustomUnicode);
    const indent = opts.indent || 0;
    const lineHeight = opts.size + (opts.lineGap ?? 4.5);
    const lines = wrapTextLines(safe, opts.font, opts.size, CONTENT_W - indent);
    for (const line of lines) {
      ensureSpace(lineHeight + 2);
      if (line) {
        drawTextLine(page, line, {
          x: isArabicDoc ? MARGIN : MARGIN + indent,
          y: cursorY,
          size: opts.size,
          font: opts.font,
          color: opts.color,
          align: isArabicDoc ? 'right' : 'left',
          maxWidth: CONTENT_W - indent,
        });
      }
      cursorY -= lineHeight;
    }
    if (opts.spaceAfter) cursorY -= opts.spaceAfter;
  };

  // Document Title & Meta
  writeParagraph(spec.title || 'LUNA AI Document', { size: 22, font: boldFont, color: ink, lineGap: 6, spaceAfter: 6 });
  if (spec.subtitle) {
    writeParagraph(spec.subtitle, { size: 12.5, font: regularFont, color: muted, lineGap: 4, spaceAfter: 6 });
  }
  writeParagraph(
    `${spec.docType || 'Report'} · Generated by LUNA AI · ${new Date().toISOString().slice(0, 10)}`,
    { size: 9.5, font: regularFont, color: muted, spaceAfter: 8 },
  );

  // Divider
  ensureSpace(16);
  page.drawLine({
    start: { x: MARGIN, y: cursorY + 4 },
    end: { x: PAGE_W - MARGIN, y: cursorY + 4 },
    thickness: 1,
    color: border,
  });
  cursorY -= 14;

  // Executive Summary
  if (spec.executiveSummary) {
    writeParagraph(isArabicDoc ? 'الملخص التنفيذي' : 'Executive Summary', {
      size: 12,
      font: boldFont,
      color: accent,
      spaceAfter: 4,
    });
    writeParagraph(spec.executiveSummary, { size: 10.5, font: regularFont, color: ink, lineGap: 4.5, spaceAfter: 10 });
  }

  // Table of Contents
  const sections = Array.isArray(spec.sections) ? spec.sections : [];
  if (sections.length > 1) {
    writeParagraph(isArabicDoc ? 'جدول المحتويات' : 'Table of Contents', {
      size: 12,
      font: boldFont,
      color: ink,
      spaceAfter: 4,
    });
    sections.forEach((sec, idx) => {
      writeParagraph(`${String(idx + 1).padStart(2, '0')}.  ${sec.heading || 'Section'}`, {
        size: 10,
        font: regularFont,
        color: muted,
        lineGap: 3.5,
      });
    });
    cursorY -= 10;
  }

  // Pre-fetch up to 3 compact web images in parallel
  const imageCandidates = sections
    .map((sec, idx) => ({ sec, idx }))
    .filter(
      ({ sec }) =>
        sec.image?.imageUrl && !/sources|references|citations|المصادر|المراجع/i.test(sec.heading || ''),
    )
    .slice(0, 3);

  const fetchedImages = new Map<number, { bytes: Uint8Array; kind: 'jpg' | 'png'; caption: string }>();
  if (imageCandidates.length > 0) {
    const settled = await Promise.allSettled(
      imageCandidates.map(async ({ sec, idx }) => {
        const res = await fetchRasterImageBytes(sec.image!.imageUrl, sec.image!.thumbnailUrl);
        return res
          ? { idx, ...res, caption: sec.image!.caption || sec.heading || spec.title }
          : null;
      }),
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        fetchedImages.set(s.value.idx, {
          bytes: s.value.bytes,
          kind: s.value.kind,
          caption: s.value.caption,
        });
      }
    }
  }

  // Render Sections
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    ensureSpace(64);
    writeParagraph(`${i + 1}. ${sec.heading || 'Section'}`, {
      size: 13.5,
      font: boldFont,
      color: ink,
      lineGap: 5,
      spaceAfter: 4,
    });
    if (sec.body) {
      writeParagraph(sec.body, { size: 10.5, font: regularFont, color: ink, lineGap: 4.5, spaceAfter: 5 });
    }
    if (Array.isArray(sec.bullets) && sec.bullets.length > 0) {
      for (const b of sec.bullets) {
        writeParagraph(`-  ${b}`, {
          size: 10,
          font: regularFont,
          color: ink,
          indent: 12,
          lineGap: 3.5,
          spaceAfter: 1,
        });
      }
      cursorY -= 6;
    }

    // Compact web image card (216 x 128 pt)
    const secImg = fetchedImages.get(i);
    if (secImg) {
      const boxW = 216;
      const boxH = 128;
      ensureSpace(boxH + 18);
      const boxX = isArabicDoc ? PAGE_W - MARGIN - boxW : MARGIN;
      const boxBottomY = cursorY - boxH;
      try {
        const embedded =
          secImg.kind === 'png'
            ? await pdfDoc.embedPng(secImg.bytes)
            : await pdfDoc.embedJpg(secImg.bytes);
        page.drawRectangle({
          x: boxX,
          y: boxBottomY,
          width: boxW,
          height: boxH,
          color: softCard,
          borderColor: border,
          borderWidth: 0.75,
        });
        const maxImgW = boxW - 12;
        const maxImgH = boxH - 26;
        const scale = Math.min(maxImgW / embedded.width, maxImgH / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        page.drawImage(embedded, {
          x: boxX + (boxW - drawW) / 2,
          y: boxBottomY + 20 + (maxImgH - drawH) / 2,
          width: drawW,
          height: drawH,
        });
        const capLines = wrapTextLines(
          sanitizePdfText(secImg.caption.slice(0, 56), isCustomUnicode),
          regularFont,
          7.5,
          boxW - 16,
        );
        if (capLines[0]) {
          drawTextLine(page, capLines[0], {
            x: boxX + 8,
            y: boxBottomY + 7,
            size: 7.5,
            font: regularFont,
            color: muted,
            align: 'center',
            maxWidth: boxW - 16,
          });
        }
        cursorY = boxBottomY - 12;
      } catch {
        // Ignore corrupt/unsupported image encoding
      }
    }

    // Table
    if (sec.table && sec.table.headers?.length > 0 && sec.table.rows?.length > 0) {
      const colCount = sec.table.headers.length;
      const colW = CONTENT_W / colCount;
      ensureSpace(54);
      const headerY = cursorY - 22;
      page.drawRectangle({ x: MARGIN, y: headerY, width: CONTENT_W, height: 22, color: hexToRgbNorm('#F1EFF6') });
      sec.table.headers.forEach((h, ci) => {
        drawTextLine(page, String(h).slice(0, 32), {
          x: MARGIN + ci * colW + 6,
          y: headerY + 7,
          size: 8.5,
          font: boldFont,
          color: ink,
        });
      });
      cursorY = headerY;

      for (const row of sec.table.rows.slice(0, 20)) {
        if (cursorY - 22 < BOTTOM_LIMIT) {
          page = pdfDoc.addPage([PAGE_W, PAGE_H]);
          pages.push(page);
          cursorY = PAGE_H - 64;
        }
        const rowY = cursorY - 20;
        page.drawRectangle({
          x: MARGIN,
          y: rowY,
          width: CONTENT_W,
          height: 20,
          borderColor: border,
          borderWidth: 0.5,
        });
        row.slice(0, colCount).forEach((cell, ci) => {
          drawTextLine(page, String(cell ?? '').slice(0, 42), {
            x: MARGIN + ci * colW + 6,
            y: rowY + 6,
            size: 8,
            font: regularFont,
            color: ink,
          });
        });
        cursorY = rowY;
      }
      cursorY -= 12;
    }

    // Bar Chart
    if (sec.chart && sec.chart.labels?.length > 0 && sec.chart.values?.length > 0) {
      const chartH = 120;
      ensureSpace(chartH + 24);
      drawTextLine(page, sec.chart.title || 'Chart', {
        x: MARGIN,
        y: cursorY - 12,
        size: 10,
        font: boldFont,
        color: ink,
      });
      const plotBottomY = cursorY - chartH;
      const plotH = chartH - 36;
      const count = Math.min(sec.chart.labels.length, sec.chart.values.length, 8);
      const maxVal = Math.max(...sec.chart.values.map((v) => Number(v) || 0), 1);
      const slotW = CONTENT_W / count;
      const barW = Math.min(36, slotW * 0.55);

      for (let bi = 0; bi < count; bi++) {
        const val = Number(sec.chart.values[bi]) || 0;
        const barH = Math.max(4, (val / maxVal) * plotH);
        const bx = MARGIN + bi * slotW + (slotW - barW) / 2;
        const by = plotBottomY + 18;
        page.drawRectangle({
          x: bx,
          y: by,
          width: barW,
          height: barH,
          color: bi % 2 === 0 ? accent : hexToRgbNorm('#B8A0FF'),
        });
        drawTextLine(page, String(val), {
          x: bx - 6,
          y: by + barH + 3,
          size: 7.5,
          font: regularFont,
          color: ink,
          align: 'center',
          maxWidth: barW + 12,
        });
        drawTextLine(page, String(sec.chart.labels[bi]).slice(0, 12), {
          x: MARGIN + bi * slotW + 2,
          y: plotBottomY + 5,
          size: 7.5,
          font: regularFont,
          color: muted,
          align: 'center',
          maxWidth: slotW - 4,
        });
      }
      cursorY = plotBottomY - 14;
    }

    cursorY -= 8;
  }

  // Page Footers & Page 1 "Made by LUNA" Bottom Bar
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    if (idx === 0) {
      const barH = 34;
      p.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: barH, color: hexToRgbNorm('#09090D') });
      p.drawRectangle({ x: 0, y: barH - 2.5, width: PAGE_W, height: 2.5, color: accent });
      drawTextLine(p, 'Made by LUNA', {
        x: MARGIN,
        y: 12,
        size: 8.5,
        font: boldFont,
        color: hexToRgbNorm('#FFFFFF'),
      });
      drawTextLine(p, `Page 1 of ${totalPages}`, {
        x: MARGIN,
        y: 12,
        size: 8,
        font: regularFont,
        color: hexToRgbNorm('#B8A0FF'),
        align: 'right',
        maxWidth: CONTENT_W,
      });
    } else {
      drawTextLine(p, `LUNA AI  ·  ${(spec.title || '').slice(0, 56)}`, {
        x: MARGIN,
        y: PAGE_H - 28,
        size: 8,
        font: regularFont,
        color: muted,
      });
      drawTextLine(p, `Page ${idx + 1} of ${totalPages}`, {
        x: MARGIN,
        y: 24,
        size: 8,
        font: regularFont,
        color: muted,
        align: 'right',
        maxWidth: CONTENT_W,
      });
    }
  });

  return pdfDoc.save();
}

export async function generateEdgeDocxBytes(spec: EdgeDocumentSpec): Promise<Uint8Array> {
  const isRtl = spec.language === 'ar' || hasArabic(spec.title + (spec.executiveSummary || ''));
  const align = isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT;

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: align,
      bidirectional: isRtl,
      spacing: { after: 160 },
      children: [
        new TextRun({ text: 'LUNA AI', bold: true, color: '8057DC', size: 22 }),
        new TextRun({ text: '  ·  Intelligence Without Limits', color: '777386', size: 20 }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: align,
      bidirectional: isRtl,
      spacing: { after: 140 },
      children: [new TextRun({ text: spec.title || 'LUNA AI Document', bold: true, size: 48, color: '17151F' })],
    }),
  ];

  if (spec.subtitle) {
    children.push(
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 220 },
        children: [new TextRun({ text: spec.subtitle, size: 24, color: '777386' })],
      }),
    );
  }

  if (spec.executiveSummary) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: align,
        bidirectional: isRtl,
        spacing: { before: 240, after: 120 },
        children: [
          new TextRun({
            text: isRtl ? 'الملخص التنفيذي' : 'Executive Summary',
            bold: true,
            color: '8057DC',
          }),
        ],
      }),
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 200 },
        children: [new TextRun({ text: spec.executiveSummary, size: 22 })],
      }),
    );
  }

  (spec.sections || []).forEach((sec, idx) => {
    if (idx > 0 && idx % 3 === 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: align,
        bidirectional: isRtl,
        spacing: { before: 280, after: 120 },
        children: [new TextRun({ text: `${idx + 1}. ${sec.heading || 'Section'}`, bold: true, color: '17151F' })],
      }),
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 140 },
        children: [new TextRun({ text: sec.body || '', size: 22 })],
      }),
    );

    if (sec.bullets) {
      for (const bullet of sec.bullets) {
        children.push(
          new Paragraph({
            alignment: align,
            bidirectional: isRtl,
            bullet: { level: 0 },
            spacing: { after: 80 },
            children: [new TextRun({ text: bullet, size: 21 })],
          }),
        );
      }
    }

    if (sec.table && sec.table.headers?.length > 0) {
      const headerRow = new TableRow({
        tableHeader: true,
        children: sec.table.headers.map(
          (h) =>
            new TableCell({
              shading: { fill: 'F1EFF6' },
              children: [
                new Paragraph({
                  alignment: align,
                  bidirectional: isRtl,
                  children: [new TextRun({ text: String(h), bold: true, size: 20, color: '17151F' })],
                }),
              ],
            }),
        ),
      });

      const bodyRows = (sec.table.rows || []).map(
        (row) =>
          new TableRow({
            children: sec.table!.headers.map(
              (_, ci) =>
                new TableCell({
                  children: [
                    new Paragraph({
                      alignment: align,
                      bidirectional: isRtl,
                      children: [new TextRun({ text: String(row[ci] ?? ''), size: 20 })],
                    }),
                  ],
                }),
            ),
          }),
      );

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [headerRow, ...bodyRows],
        }),
      );
      children.push(new Paragraph({ spacing: { after: 160 } }));
    }
  });

  const document = new Document({
    creator: spec.author || 'LUNA AI',
    title: spec.title || 'LUNA AI Document',
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: `LUNA AI · ${spec.title || ''}`, size: 16, color: '777386' })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: 'Page ', size: 16, color: '777386' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '777386' }),
                  new TextRun({ text: ' of ', size: 16, color: '777386' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '777386' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return new Uint8Array(await Packer.toArrayBuffer(document));
}

const PPTX_THEMES: Record<
  EdgePresentationSpec['theme'],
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

export async function generateEdgePptxBytes(
  deck: EdgePresentationSpec,
  options?: { logoBytes?: Uint8Array | null },
): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'LUNA AI';
  pptx.title = deck.title || 'LUNA AI Presentation';
  pptx.subject = deck.objective || deck.title || 'Presentation';

  const palette = PPTX_THEMES[deck.theme] || PPTX_THEMES.modern;
  const isRtl = deck.language === 'ar' || hasArabic(deck.title || '');
  const logoKind =
    options?.logoBytes && options.logoBytes.length > 100
      ? detectImageKind(options.logoBytes)
      : null;
  const logoDataUri =
    options?.logoBytes && logoKind
      ? `image/${logoKind === 'png' ? 'png' : 'jpeg'};base64,${uint8ToBase64(options.logoBytes)}`
      : null;

  (deck.slides || []).forEach((s, index) => {
    const slide = pptx.addSlide();
    const isCover = s.layout === 'cover' || index === 0;
    const bgColor = isCover && palette.darkCover ? '09090D' : palette.bg;
    const titleColor = isCover && palette.darkCover ? 'F7F6FA' : palette.title;
    const bodyColor = isCover && palette.darkCover ? 'B8B5C6' : palette.body;

    slide.background = { color: bgColor };
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.33,
      h: 0.08,
      fill: { color: palette.accent },
    });

    if (isCover) {
      if (logoDataUri) {
        slide.addImage({ data: logoDataUri, x: 11.2, y: 0.45, w: 1.5, h: 1.5 });
      } else {
        slide.addShape(pptx.ShapeType.ellipse, {
          x: 10.6,
          y: 1.2,
          w: 2.1,
          h: 2.1,
          fill: { color: palette.accent, transparency: 82 },
        });
      }
      slide.addText('LUNA AI', {
        x: 0.9,
        y: 0.85,
        w: 4,
        h: 0.4,
        fontSize: 13,
        bold: true,
        color: palette.accent,
      });
      slide.addText(s.title || deck.title, {
        x: 0.9,
        y: 2.1,
        w: 10.8,
        h: 1.8,
        fontSize: 38,
        bold: true,
        color: titleColor,
        rtlMode: isRtl,
      });
      if (s.subtitle || deck.subtitle) {
        slide.addText(s.subtitle || deck.subtitle || '', {
          x: 0.9,
          y: 4.1,
          w: 10.5,
          h: 1.0,
          fontSize: 18,
          color: bodyColor,
          rtlMode: isRtl,
        });
      }
      if (deck.audience) {
        slide.addText(`Audience: ${deck.audience}`, {
          x: 0.9,
          y: 6.4,
          w: 8,
          h: 0.35,
          fontSize: 11,
          color: bodyColor,
        });
      }
    } else {
      slide.addText(s.title || `Slide ${index + 1}`, {
        x: 0.75,
        y: 0.45,
        w: 11.8,
        h: 0.65,
        fontSize: 25,
        bold: true,
        color: titleColor,
        rtlMode: isRtl,
      });
      if (s.subtitle) {
        slide.addText(s.subtitle, {
          x: 0.75,
          y: 1.1,
          w: 11.8,
          h: 0.38,
          fontSize: 13,
          color: bodyColor,
          rtlMode: isRtl,
        });
      }

      if (s.layout === 'chart-data' && s.chart && s.chart.labels?.length > 0 && s.chart.values?.length > 0) {
        const chartType =
          s.chart.type === 'pie'
            ? pptx.ChartType.pie
            : s.chart.type === 'line'
              ? pptx.ChartType.line
              : pptx.ChartType.bar;
        slide.addChart(
          chartType,
          [{ name: s.chart.title, labels: s.chart.labels, values: s.chart.values }],
          {
            x: 0.8,
            y: 1.75,
            w: 7.4,
            h: 4.7,
            chartColors: [palette.accent, 'B8A0FF', '6366F1', '0EA5E9'],
            showLegend: true,
            showTitle: true,
            title: s.chart.title,
            titleColor,
          },
        );
        if (s.bullets && s.bullets.length > 0) {
          slide.addShape(pptx.ShapeType.roundRect, {
            x: 8.5,
            y: 1.75,
            w: 4.1,
            h: 4.7,
            fill: { color: palette.surface },
            line: { color: palette.accent, width: 0.75, transparency: 70 },
          });
          slide.addText(
            s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
            {
              x: 8.75,
              y: 2.0,
              w: 3.6,
              h: 4.2,
              fontSize: 13.5,
              color: bodyColor,
              valign: 'top',
              rtlMode: isRtl,
            },
          );
        }
      } else if ((s.layout === 'two-column' || s.layout === 'comparison') && (s.leftPoints || s.rightPoints)) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.75,
          y: 1.75,
          w: 5.75,
          h: 4.85,
          fill: { color: palette.surface },
          line: { color: palette.accent, width: 0.75, transparency: 75 },
        });
        slide.addText(s.leftTitle || 'Perspective A', {
          x: 1.0,
          y: 1.95,
          w: 5.2,
          h: 0.45,
          fontSize: 16,
          bold: true,
          color: palette.accent,
          rtlMode: isRtl,
        });
        slide.addText(
          (s.leftPoints || []).map((p) => ({ text: p, options: { bullet: true, breakLine: true } })),
          {
            x: 1.0,
            y: 2.5,
            w: 5.2,
            h: 3.85,
            fontSize: 14,
            color: bodyColor,
            valign: 'top',
            rtlMode: isRtl,
          },
        );

        slide.addShape(pptx.ShapeType.roundRect, {
          x: 6.85,
          y: 1.75,
          w: 5.75,
          h: 4.85,
          fill: { color: palette.surface },
          line: { color: palette.accent, width: 0.75, transparency: 75 },
        });
        slide.addText(s.rightTitle || 'Perspective B', {
          x: 7.1,
          y: 1.95,
          w: 5.2,
          h: 0.45,
          fontSize: 16,
          bold: true,
          color: palette.accent,
          rtlMode: isRtl,
        });
        slide.addText(
          (s.rightPoints || []).map((p) => ({ text: p, options: { bullet: true, breakLine: true } })),
          {
            x: 7.1,
            y: 2.5,
            w: 5.2,
            h: 3.85,
            fontSize: 14,
            color: bodyColor,
            valign: 'top',
            rtlMode: isRtl,
          },
        );
      } else if (s.layout === 'metrics' && s.metrics && s.metrics.length > 0) {
        const count = Math.min(s.metrics.length, 4);
        const cardW = (11.8 - (count - 1) * 0.3) / count;
        s.metrics.slice(0, 4).forEach((m, mi) => {
          const cx = 0.75 + mi * (cardW + 0.3);
          slide.addShape(pptx.ShapeType.roundRect, {
            x: cx,
            y: 1.9,
            w: cardW,
            h: 2.3,
            fill: { color: palette.surface },
            line: { color: palette.accent, width: 0.75, transparency: 70 },
          });
          slide.addText(String(m.value), {
            x: cx + 0.2,
            y: 2.2,
            w: cardW - 0.4,
            h: 0.7,
            fontSize: 28,
            bold: true,
            color: palette.accent,
          });
          slide.addText(String(m.label), {
            x: cx + 0.2,
            y: 3.0,
            w: cardW - 0.4,
            h: 0.45,
            fontSize: 13,
            bold: true,
            color: titleColor,
          });
          if (m.note) {
            slide.addText(String(m.note), {
              x: cx + 0.2,
              y: 3.5,
              w: cardW - 0.4,
              h: 0.5,
              fontSize: 11,
              color: bodyColor,
            });
          }
        });
        if (s.bullets && s.bullets.length > 0) {
          slide.addText(
            s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
            {
              x: 0.85,
              y: 4.6,
              w: 11.6,
              h: 2.0,
              fontSize: 14,
              color: bodyColor,
              valign: 'top',
              rtlMode: isRtl,
            },
          );
        }
      } else if (s.layout === 'timeline' && s.bullets && s.bullets.length > 0) {
        const items = s.bullets.slice(0, 5);
        const stepW = 11.8 / items.length;
        slide.addShape(pptx.ShapeType.line, {
          x: 1.2,
          y: 2.65,
          w: 10.9,
          h: 0,
          line: { color: palette.accent, width: 2 },
        });
        items.forEach((item, ti) => {
          const sx = 0.75 + ti * stepW;
          slide.addShape(pptx.ShapeType.ellipse, {
            x: sx + stepW / 2 - 0.22,
            y: 2.43,
            w: 0.44,
            h: 0.44,
            fill: { color: palette.accent },
          });
          slide.addText(`${ti + 1}`, {
            x: sx + stepW / 2 - 0.22,
            y: 2.48,
            w: 0.44,
            h: 0.35,
            fontSize: 12,
            bold: true,
            color: 'FFFFFF',
            align: 'center',
          });
          slide.addShape(pptx.ShapeType.roundRect, {
            x: sx + 0.1,
            y: 3.15,
            w: stepW - 0.2,
            h: 3.2,
            fill: { color: palette.surface },
            line: { color: palette.accent, width: 0.5, transparency: 75 },
          });
          slide.addText(item, {
            x: sx + 0.22,
            y: 3.35,
            w: stepW - 0.44,
            h: 2.8,
            fontSize: 12.5,
            color: bodyColor,
            valign: 'top',
            rtlMode: isRtl,
          });
        });
      } else {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.75,
          y: 1.75,
          w: 11.8,
          h: 4.85,
          fill: { color: palette.surface },
          line: { color: palette.accent, width: 0.5, transparency: 80 },
        });
        slide.addText(
          (s.bullets || []).map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
          {
            x: 1.1,
            y: 2.1,
            w: 11.1,
            h: 4.2,
            fontSize: 16,
            color: bodyColor,
            valign: 'top',
            paraSpaceAfter: 10,
            rtlMode: isRtl,
          },
        );
      }

      slide.addText(`LUNA AI  ·  ${deck.title}`, {
        x: 0.75,
        y: 7.02,
        w: 9,
        h: 0.3,
        fontSize: 9.5,
        color: bodyColor,
      });
      slide.addText(`${index + 1} / ${deck.slides.length}`, {
        x: 11.2,
        y: 7.02,
        w: 1.4,
        h: 0.3,
        fontSize: 9.5,
        color: bodyColor,
        align: 'right',
      });
    }

    if (s.speakerNotes) {
      slide.addNotes(s.speakerNotes);
    }
  });

  const result = await pptx.write({ outputType: 'uint8array' });
  return result instanceof Uint8Array ? result : new Uint8Array(result as ArrayBuffer);
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(index0: number): string {
  let n = index0 + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(
  columns: string[],
  rows: Array<Array<string | number>>,
  summaryLabel?: string,
): string {
  const safeCols = columns.length > 0 ? columns : ['Item', 'Value'];
  const xmlRows: string[] = [];

  const pushRow = (rowNum: number, cells: Array<{ val: string | number; formula?: string; style?: number }>) => {
    const cellXml = cells
      .map((cell, ci) => {
        const ref = `${colIndexToLetter(ci)}${rowNum}`;
        const styleAttr = cell.style ? ` s="${cell.style}"` : '';
        if (cell.formula) {
          return `<c r="${ref}"${styleAttr}><f>${escapeXml(cell.formula)}</f></c>`;
        }
        if (typeof cell.val === 'number' && Number.isFinite(cell.val)) {
          return `<c r="${ref}"${styleAttr}><v>${cell.val}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${escapeXml(String(cell.val ?? ''))}</t></is></c>`;
      })
      .join('');
    xmlRows.push(`<row r="${rowNum}">${cellXml}</row>`);
  };

  pushRow(
    1,
    safeCols.map((c) => ({ val: c, style: 1 })),
  );

  rows.forEach((r, idx) => {
    pushRow(
      idx + 2,
      safeCols.map((_, ci) => ({ val: r[ci] ?? '' })),
    );
  });

  if (rows.length > 0) {
    const startRow = 2;
    const endRow = rows.length + 1;
    pushRow(
      endRow + 1,
      safeCols.map((_, ci) => {
        if (ci === 0) return { val: summaryLabel || 'Total', style: 2 };
        const isNum = rows.every((r) => typeof r[ci] === 'number' || (String(r[ci] ?? '').trim() !== '' && !Number.isNaN(Number(r[ci]))));
        if (isNum) {
          const col = colIndexToLetter(ci);
          return { val: 0, formula: `SUM(${col}${startRow}:${col}${endRow})`, style: 2 };
        }
        return { val: '', style: 2 };
      }),
    );
    pushRow(
      endRow + 2,
      safeCols.map((_, ci) => {
        if (ci === 0) return { val: 'Average' };
        const isNum = rows.every((r) => typeof r[ci] === 'number' || (String(r[ci] ?? '').trim() !== '' && !Number.isNaN(Number(r[ci]))));
        if (isNum) {
          const col = colIndexToLetter(ci);
          return { val: 0, formula: `AVERAGE(${col}${startRow}:${col}${endRow})` };
        }
        return { val: '' };
      }),
    );
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <sheetData>${xmlRows.join('')}</sheetData>
</worksheet>`;
}

export async function generateEdgeXlsxBytes(spec: EdgeSpreadsheetSpec): Promise<Uint8Array> {
  const zip = new JSZip();
  const sheets: Array<{ name: string; xml: string }> = [
    {
      name: 'Overview',
      xml: buildWorksheetXml(
        ['Workbook Title', spec.title || 'LUNA Workbook'],
        [
          ['Generated By', 'LUNA AI Document Studio'],
          ['Total Sheets', (spec.sheets || []).length],
          ['Generated On', new Date().toISOString().slice(0, 10)],
        ],
      ),
    },
  ];

  (spec.sheets || []).forEach((s, idx) => {
    const cleanName = (s.name || `Sheet ${idx + 1}`).replace(/[\\/*?:[\]]/g, '').slice(0, 31) || `Sheet ${idx + 1}`;
    sheets.push({
      name: cleanName,
      xml: buildWorksheetXml(s.columns || [], s.rows || [], s.summaryFormulaLabel),
    });
  });

  const sheetOverrides = sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  );

  const sheetTags = sheets
    .map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetTags}</sheets>
</workbook>`,
  );

  const sheetRels = sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('');
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRels}
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  );

  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF191922"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1EFF6"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>
  </cellXfs>
</styleSheet>`,
  );

  sheets.forEach((s, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, s.xml);
  });

  return zip.generateAsync({ type: 'uint8array' });
}
