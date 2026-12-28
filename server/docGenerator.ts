import PDFDocument from 'pdfkit';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import PptxGenJS from 'pptxgenjs';
import fs from 'node:fs';
import path from 'node:path';
import { fetchSafeRasterImage, isAbstractReportSection, searchWebImages } from './webSearch.ts';

const LUNA_LOGO_PATH = path.resolve(process.cwd(), 'public/assets/aistudio/image_dd082bb5.png');

export interface DocumentSection {
  heading: string;
  body: string;
  bullets?: string[];
  imageQuery?: string;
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
    imageUrl?: string;
    thumbnailUrl?: string;
    dataUrl?: string;
    caption?: string;
    sourceUrl?: string;
  };
}

export interface DocumentSpec {
  title: string;
  subtitle?: string;
  author?: string;
  language?: string;
  docType?: string;
  executiveSummary?: string;
  hideLunaBranding?: boolean;
  template?: string;
  pageSize?: 'A4' | 'LETTER';
  fontFamily?: 'sans' | 'serif' | 'arabic';
  fontSize?: number;
  sections: DocumentSection[];
  sources?: Array<{ title: string; uri: string }>;
}

export interface SpreadsheetSheetSpec {
  name: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryFormulaLabel?: string;
  numericColumnIndices?: number[];
}

export interface SpreadsheetSpec {
  title: string;
  sheets: SpreadsheetSheetSpec[];
}

export interface SlideSpec {
  id: string;
  layout: 'cover' | 'agenda' | 'two-column' | 'comparison' | 'timeline' | 'chart-data' | 'metrics' | 'conclusion';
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
    type: 'bar' | 'line' | 'pie';
    labels: string[];
    values: number[];
  };
  visualNote?: string;
  imageDataUrl?: string;
  imageCaption?: string;
  speakerNotes?: string;
}

export interface PresentationSpec {
  title: string;
  subtitle?: string;
  audience?: string;
  objective?: string;
  theme: 'corporate' | 'academic' | 'minimalist' | 'modern' | 'creative' | 'educational' | 'scientific';
  language?: string;
  slides: SlideSpec[];
  sources?: Array<{ title: string; uri: string }>;
}

function hasArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

const FONT_REGULAR_LATIN = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FONT_BOLD_LATIN = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const FONT_ARABIC_REGULAR = '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf';
const FONT_ARABIC_BOLD = '/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf';

interface ResolvedSectionImage {
  buffer: Buffer;
  kind: 'jpg' | 'png';
  width: number;
  height: number;
  caption: string;
}

function detectBufferImageKind(buf: Buffer): 'jpg' | 'png' | null {
  if (buf.length < 100 || buf.length > 3_500_000) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  return null;
}

function getImageDimensions(buf: Buffer, kind: 'jpg' | 'png'): { width: number; height: number } {
  try {
    if (kind === 'png' && buf.length >= 24) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      if (width > 0 && height > 0) return { width, height };
    } else if (kind === 'jpg' && buf.length > 4) {
      let offset = 2;
      while (offset + 8 < buf.length) {
        if (buf[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buf[offset + 1];
        if (marker === 0xd8 || marker === 0xd9) {
          offset += 2;
          continue;
        }
        const segLen = buf.readUInt16BE(offset + 2);
        if (
          marker >= 0xc0 &&
          marker <= 0xcf &&
          marker !== 0xc4 &&
          marker !== 0xc8 &&
          marker !== 0xcc &&
          offset + 9 <= buf.length
        ) {
          const height = buf.readUInt16BE(offset + 5);
          const width = buf.readUInt16BE(offset + 7);
          if (width > 0 && height > 0) return { width, height };
        }
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
  } catch {
    // Fallback below
  }
  return { width: 800, height: 500 };
}

function parseImageDataUrl(dataUrl?: string): { buffer: Buffer; kind: 'jpg' | 'png' } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  try {
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    const kind = detectBufferImageKind(buffer);
    if (!kind) return null;
    return { buffer, kind };
  } catch {
    return null;
  }
}

function sanitizeCaption(raw: string, fallback: string): string {
  const cleaned = (raw || '')
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || fallback).slice(0, 88);
}

async function resolveSectionImages(spec: DocumentSpec): Promise<Map<number, ResolvedSectionImage>> {
  const imageMap = new Map<number, ResolvedSectionImage>();
  const sections = Array.isArray(spec.sections) ? spec.sections : [];
  if (sections.length === 0) return imageMap;

  const isSourceHeading = (h?: string) =>
    /sources|references|citations|bibliography|المصادر|المراجع/i.test(h || '');

  const remoteCandidates: Array<{
    sectionIndex: number;
    imageUrl: string;
    thumbnailUrl?: string;
    caption: string;
  }> = [];

  // First honor any user-uploaded dataUrl images immediately
  sections.forEach((sec, idx) => {
    if (!sec || isSourceHeading(sec.heading)) return;
    const uploaded = parseImageDataUrl(sec.image?.dataUrl);
    if (uploaded) {
      const dims = getImageDimensions(uploaded.buffer, uploaded.kind);
      imageMap.set(idx, {
        buffer: uploaded.buffer,
        kind: uploaded.kind,
        width: dims.width,
        height: dims.height,
        caption: sanitizeCaption(sec.image?.caption || '', sec.heading || spec.title),
      });
      return;
    }
    if (sec.image?.imageUrl) {
      remoteCandidates.push({
        sectionIndex: idx,
        imageUrl: sec.image.imageUrl,
        thumbnailUrl: sec.image.thumbnailUrl,
        caption: sanitizeCaption(sec.image.caption || '', sec.heading || spec.title),
      });
    }
  });

  // Auto-discover strictly topic-relevant photos only when no images were provided yet
  if (imageMap.size === 0 && remoteCandidates.length === 0 && spec.title) {
    const targetSections = sections
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => {
        if (!s || isSourceHeading(s.heading) || isAbstractReportSection(s.heading)) return false;
        if (typeof s.imageQuery === 'string' && s.imageQuery.trim() === '') return false;
        return true;
      })
      .slice(0, 4);

    const usedUrls = new Set<string>();
    const perSectionQueries = await Promise.allSettled(
      targetSections.map(async ({ s, idx }) => {
        const explicitQuery = (s.imageQuery || '').trim();
        const q = explicitQuery || `${spec.title} ${s.heading || ''}`.trim();
        const found = await searchWebImages(q, 5, spec.title).catch(() => []);
        return { idx, s, found };
      }),
    );

    for (const res of perSectionQueries) {
      if (res.status !== 'fulfilled') continue;
      const { idx, s, found } = res.value;
      // Strict mode: never fall back to unrelated pool images if no match passed topic relevance
      const pick = found.find((item) => !usedUrls.has(item.imageUrl.toLowerCase()));
      if (pick) {
        usedUrls.add(pick.imageUrl.toLowerCase());
        remoteCandidates.push({
          sectionIndex: idx,
          imageUrl: pick.imageUrl,
          thumbnailUrl: pick.thumbnailUrl,
          caption: sanitizeCaption(pick.title, s.heading || spec.title),
        });
      }
    }
  }

  const limitedRemote = remoteCandidates.slice(0, 4);
  if (limitedRemote.length === 0) return imageMap;

  const settled = await Promise.allSettled(
    limitedRemote.map(async (item) => {
      const buffer = await fetchSafeRasterImage(item.imageUrl, item.thumbnailUrl);
      if (!buffer) return null;
      const kind = detectBufferImageKind(buffer);
      if (!kind) return null;
      const dims = getImageDimensions(buffer, kind);
      return {
        sectionIndex: item.sectionIndex,
        buffer,
        kind,
        width: dims.width,
        height: dims.height,
        caption: item.caption,
      };
    }),
  );

  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value) {
      imageMap.set(res.value.sectionIndex, {
        buffer: res.value.buffer,
        kind: res.value.kind,
        width: res.value.width,
        height: res.value.height,
        caption: res.value.caption,
      });
    }
  }

  return imageMap;
}

function fitSize(
  srcW: number,
  srcH: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const scale = Math.min(maxW / safeW, maxH / safeH);
  return {
    width: Math.max(24, Math.round(safeW * scale)),
    height: Math.max(24, Math.round(safeH * scale)),
  };
}

export async function generatePdfBuffer(spec: DocumentSpec): Promise<Buffer> {
  const sectionImages = await resolveSectionImages(spec).catch(
    () => new Map<number, ResolvedSectionImage>(),
  );
  const hideBrand = Boolean(spec.hideLunaBranding);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 52,
      bufferPages: true,
      info: {
        Title: spec.title || 'Document',
        Author: hideBrand ? spec.author || '' : spec.author || 'LUNA AI',
        Creator: hideBrand ? spec.author || 'Document' : 'LUNA AI Document Studio',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const isArabicDoc = spec.language === 'ar' || hasArabic(spec.title + (spec.executiveSummary || ''));
    const regularFont =
      isArabicDoc && fs.existsSync(FONT_ARABIC_REGULAR)
        ? FONT_ARABIC_REGULAR
        : fs.existsSync(FONT_REGULAR_LATIN)
          ? FONT_REGULAR_LATIN
          : 'Helvetica';
    const boldFont =
      isArabicDoc && fs.existsSync(FONT_ARABIC_BOLD)
        ? FONT_ARABIC_BOLD
        : fs.existsSync(FONT_BOLD_LATIN)
          ? FONT_BOLD_LATIN
          : 'Helvetica-Bold';

    const align: 'right' | 'left' = isArabicDoc ? 'right' : 'left';
    const marginX = 52;
    const contentW = doc.page.width - marginX * 2;

    // Gemini / ChatGPT editorial slate-blue palette
    const primary = '#2563EB';
    const navy = '#1E3A8A';
    const ink = '#0F172A';
    const bodyText = '#334155';
    const muted = '#64748B';
    const border = '#E2E8F0';
    const softSurface = '#F8FAFC';
    const softBlue = '#EFF6FF';
    const chartPalette = ['#2563EB', '#3B82F6', '#60A5FA', '#1D4ED8', '#0EA5E9', '#6366F1'];

    // Crisp editorial top accent strip (no bulky dark banner)
    doc.rect(0, 0, doc.page.width, 5).fill(primary);

    // Optional clean LUNA wordmark row (completely omitted when hideLunaBranding === true)
    if (!hideBrand) {
      let drewLogo = false;
      if (fs.existsSync(LUNA_LOGO_PATH)) {
        try {
          doc.save();
          doc.roundedRect(marginX, 26, 20, 20, 5).clip();
          doc.image(LUNA_LOGO_PATH, marginX, 26, { width: 20, height: 20 });
          doc.restore();
          drewLogo = true;
        } catch {
          doc.restore();
        }
      }
      const brandX = drewLogo ? marginX + 26 : marginX;
      doc.font(boldFont).fontSize(9.5).fillColor(navy).text('LUNA AI', brandX, 31, {
        lineBreak: false,
      });
      doc.y = 66;
    } else {
      doc.y = 48;
    }

    // Category Eyebrow
    const eyebrow = (spec.docType || (isArabicDoc ? 'تقرير' : 'REPORT')).toUpperCase();
    doc.font(boldFont).fontSize(8.5).fillColor(primary).text(eyebrow, marginX, doc.y, {
      width: contentW,
      align,
      characterSpacing: isArabicDoc ? 0 : 1.1,
    });
    doc.moveDown(0.35);

    // Title
    doc.font(boldFont).fontSize(25).fillColor(ink).text(spec.title || 'Document', {
      align,
      width: contentW,
      lineGap: 3,
    });

    if (spec.subtitle) {
      doc.moveDown(0.35);
      doc.font(regularFont).fontSize(12.5).fillColor(bodyText).text(spec.subtitle, {
        align,
        width: contentW,
        lineGap: 3,
      });
    }

    // Meta line (author/date without LUNA branding if hidden)
    const todayStr = new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const metaParts = [spec.docType || (isArabicDoc ? 'تقرير احترافي' : 'Editorial Report')];
    if (spec.author && (!hideBrand || !/luna/i.test(spec.author))) {
      metaParts.push(spec.author);
    } else if (!hideBrand) {
      metaParts.push('Generated by LUNA AI');
    }
    metaParts.push(todayStr);

    doc.moveDown(0.5);
    doc.font(regularFont).fontSize(9).fillColor(muted).text(metaParts.join('  ·  '), {
      align,
      width: contentW,
    });

    doc.moveDown(0.8);
    doc
      .moveTo(marginX, doc.y)
      .lineTo(doc.page.width - marginX, doc.y)
      .strokeColor(border)
      .lineWidth(1)
      .stroke();
    doc.moveDown(1);

    // Executive Summary Callout Card
    if (spec.executiveSummary) {
      const summaryTitle = isArabicDoc ? 'الملخص التنفيذي' : 'Executive Summary';
      doc.font(regularFont).fontSize(10.2);
      const textH = doc.heightOfString(spec.executiveSummary, {
        width: contentW - 32,
        lineGap: 4,
      });
      const cardH = Math.max(66, textH + 42);
      const cardY = doc.y;
      doc.save();
      doc.roundedRect(marginX, cardY, contentW, cardH, 6).fillAndStroke(softBlue, '#DBEAFE');
      const barX = isArabicDoc ? marginX + contentW - 4 : marginX;
      doc.roundedRect(barX, cardY, 4, cardH, 2).fill(primary);
      doc.font(boldFont).fontSize(10.5).fillColor(navy).text(summaryTitle, marginX + 16, cardY + 12, {
        width: contentW - 32,
        align,
      });
      doc
        .font(regularFont)
        .fontSize(10.2)
        .fillColor(ink)
        .text(spec.executiveSummary, marginX + 16, cardY + 30, {
          width: contentW - 32,
          align,
          lineGap: 4,
        });
      doc.restore();
      doc.y = cardY + cardH + 20;
    }

    // Table of Contents
    if (spec.sections.length > 1) {
      if (doc.y > doc.page.height - 150) doc.addPage();
      doc
        .font(boldFont)
        .fontSize(11)
        .fillColor(ink)
        .text(isArabicDoc ? 'المحتويات' : 'Contents', marginX, doc.y, {
          width: contentW,
          align,
        });
      doc.moveDown(0.35);
      spec.sections.forEach((sec, idx) => {
        if (doc.y > doc.page.height - 64) doc.addPage();
        doc
          .font(regularFont)
          .fontSize(9.6)
          .fillColor(bodyText)
          .text(`${String(idx + 1).padStart(2, '0')}   ${sec.heading || 'Section'}`, marginX, doc.y, {
            width: contentW,
            align,
          });
        doc.moveDown(0.22);
      });
      doc.moveDown(0.6);
      doc
        .moveTo(marginX, doc.y)
        .lineTo(doc.page.width - marginX, doc.y)
        .strokeColor(border)
        .lineWidth(0.75)
        .stroke();
      doc.moveDown(1);
    }

    // Sections
    for (let i = 0; i < spec.sections.length; i++) {
      const sec = spec.sections[i];
      if (doc.y > doc.page.height - 150) doc.addPage();

      // Section eyebrow number + crisp heading
      const headingText = sec.heading || 'Section';
      doc.font(boldFont).fontSize(8).fillColor(primary).text(
        isArabicDoc ? `القسم ${String(i + 1).padStart(2, '0')}` : `SECTION ${String(i + 1).padStart(2, '0')}`,
        marginX,
        doc.y,
        { width: contentW, align, characterSpacing: isArabicDoc ? 0 : 0.9 },
      );
      doc.moveDown(0.15);
      doc.font(boldFont).fontSize(14.5).fillColor(ink).text(headingText, marginX, doc.y, {
        width: contentW,
        align,
      });
      doc.moveDown(0.2);
      doc
        .moveTo(isArabicDoc ? doc.page.width - marginX - 36 : marginX, doc.y)
        .lineTo(isArabicDoc ? doc.page.width - marginX : marginX + 36, doc.y)
        .strokeColor(primary)
        .lineWidth(1.5)
        .stroke();
      doc.moveDown(0.5);

      if (sec.body) {
        doc.font(regularFont).fontSize(10.3).fillColor(bodyText).text(sec.body, marginX, doc.y, {
          width: contentW,
          align,
          lineGap: 4.5,
        });
        doc.moveDown(0.55);
      }

      if (sec.bullets && sec.bullets.length > 0) {
        for (const bullet of sec.bullets) {
          if (doc.y > doc.page.height - 80) doc.addPage();
          doc
            .font(regularFont)
            .fontSize(9.9)
            .fillColor(ink)
            .text(`•  ${bullet}`, marginX + (isArabicDoc ? 0 : 8), doc.y, {
              width: contentW - 8,
              align,
              lineGap: 3.5,
            });
          doc.moveDown(0.25);
        }
        doc.moveDown(0.35);
      }

      // Editorial Real Image Frame (aspect-ratio-safe, clean caption, no source URLs)
      const secImg = sectionImages.get(i);
      if (secImg) {
        const fitted = fitSize(secImg.width, secImg.height, contentW - 12, 224);
        const frameH = fitted.height + 28;
        if (doc.y > doc.page.height - (frameH + 56)) {
          doc.addPage();
        }
        const frameY = doc.y + 4;
        try {
          doc.save();
          doc.roundedRect(marginX, frameY, contentW, frameH, 8).fillAndStroke(softSurface, border);
          const imgX = marginX + (contentW - fitted.width) / 2;
          const imgY = frameY + 6;
          doc.save();
          doc.roundedRect(imgX, imgY, fitted.width, fitted.height, 5).clip();
          doc.image(secImg.buffer, imgX, imgY, {
            width: fitted.width,
            height: fitted.height,
          });
          doc.restore();
          doc
            .font(regularFont)
            .fontSize(8.2)
            .fillColor(muted)
            .text(secImg.caption, marginX + 12, frameY + fitted.height + 11, {
              width: contentW - 24,
              align: 'center',
              ellipsis: true,
              lineBreak: false,
            });
          doc.restore();
          doc.y = frameY + frameH + 14;
        } catch {
          doc.restore();
        }
      }

      // Modern Zebra-Striped Table
      if (sec.table && sec.table.headers?.length > 0 && sec.table.rows?.length > 0) {
        if (doc.y > doc.page.height - 150) doc.addPage();
        const colCount = sec.table.headers.length;
        const colWidth = contentW / colCount;
        let currentY = doc.y + 4;

        // Header row
        doc.roundedRect(marginX, currentY, contentW, 25, 4).fill(softBlue);
        doc
          .moveTo(marginX, currentY + 25)
          .lineTo(marginX + contentW, currentY + 25)
          .strokeColor(primary)
          .lineWidth(1)
          .stroke();
        sec.table.headers.forEach((header, ci) => {
          doc
            .font(boldFont)
            .fontSize(8.8)
            .fillColor(navy)
            .text(String(header).slice(0, 40), marginX + ci * colWidth + 8, currentY + 7.5, {
              width: colWidth - 16,
              align,
              ellipsis: true,
              lineBreak: false,
            });
        });
        currentY += 25;

        const rows = sec.table.rows.slice(0, 24);
        rows.forEach((row, ri) => {
          if (currentY > doc.page.height - 72) {
            doc.addPage();
            currentY = 54;
          }
          if (ri % 2 === 1) {
            doc.rect(marginX, currentY, contentW, 23).fill(softSurface);
          }
          doc
            .moveTo(marginX, currentY + 23)
            .lineTo(marginX + contentW, currentY + 23)
            .strokeColor(border)
            .lineWidth(0.5)
            .stroke();
          row.slice(0, colCount).forEach((cell, ci) => {
            doc
              .font(regularFont)
              .fontSize(8.7)
              .fillColor(bodyText)
              .text(String(cell ?? '').slice(0, 62), marginX + ci * colWidth + 8, currentY + 7, {
                width: colWidth - 16,
                align,
                ellipsis: true,
                lineBreak: false,
              });
          });
          currentY += 23;
        });
        doc.y = currentY + 14;
      }

      // Clean Vector Bar Chart with Subtle Gridlines
      if (sec.chart && sec.chart.labels?.length > 0 && sec.chart.values?.length > 0) {
        const chartCardH = 148;
        if (doc.y > doc.page.height - (chartCardH + 40)) doc.addPage();
        const cardY = doc.y + 6;
        doc.roundedRect(marginX, cardY, contentW, chartCardH, 8).fillAndStroke(softSurface, border);

        doc
          .font(boldFont)
          .fontSize(10)
          .fillColor(ink)
          .text(
            sec.chart.unit ? `${sec.chart.title} (${sec.chart.unit})` : sec.chart.title,
            marginX + 14,
            cardY + 12,
            { width: contentW - 28, align },
          );

        const plotX = marginX + 18;
        const plotW = contentW - 36;
        const plotTop = cardY + 34;
        const plotH = 82;
        const maxVal = Math.max(...sec.chart.values.map((v) => Math.max(0, Number(v) || 0)), 1);

        // Subtle horizontal gridlines
        for (let g = 0; g <= 3; g++) {
          const gy = plotTop + (plotH * g) / 3;
          doc
            .moveTo(plotX, gy)
            .lineTo(plotX + plotW, gy)
            .strokeColor(border)
            .lineWidth(0.5)
            .stroke();
        }

        const count = Math.min(sec.chart.labels.length, sec.chart.values.length, 8);
        const slotW = plotW / count;
        const barW = Math.min(38, slotW * 0.56);

        for (let bi = 0; bi < count; bi++) {
          const val = Math.max(0, Number(sec.chart.values[bi]) || 0);
          const barH = Math.max(4, (val / maxVal) * plotH);
          const bx = plotX + bi * slotW + (slotW - barW) / 2;
          const by = plotTop + plotH - barH;
          doc.roundedRect(bx, by, barW, barH, 3).fill(chartPalette[bi % chartPalette.length]);
          doc.font(boldFont).fontSize(7.5).fillColor(ink).text(String(val), bx - 8, by - 11, {
            width: barW + 16,
            align: 'center',
            lineBreak: false,
          });
          doc
            .font(regularFont)
            .fontSize(7.5)
            .fillColor(muted)
            .text(String(sec.chart.labels[bi]).slice(0, 14), plotX + bi * slotW + 2, plotTop + plotH + 6, {
              width: slotW - 4,
              align: 'center',
              ellipsis: true,
              lineBreak: false,
            });
        }
        doc.y = cardY + chartCardH + 16;
      }

      doc.moveDown(0.75);
    }

    // Minimal Editorial Headers & Footers (no LUNA branding when hideLunaBranding === true)
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const savedBottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;

      if (i > 0) {
        doc.rect(0, 0, doc.page.width, 3).fill(primary);
        const runningHeader = hideBrand
          ? (spec.title || '').slice(0, 68)
          : `LUNA AI  ·  ${(spec.title || '').slice(0, 58)}`;
        doc
          .font(regularFont)
          .fontSize(8)
          .fillColor(muted)
          .text(runningHeader, marginX, 20, {
            width: contentW,
            align: isArabicDoc ? 'right' : 'left',
            lineBreak: false,
          });
        doc
          .moveTo(marginX, 34)
          .lineTo(doc.page.width - marginX, 34)
          .strokeColor(border)
          .lineWidth(0.5)
          .stroke();
      }

      const footerY = doc.page.height - 34;
      doc
        .moveTo(marginX, footerY - 6)
        .lineTo(doc.page.width - marginX, footerY - 6)
        .strokeColor(border)
        .lineWidth(0.5)
        .stroke();

      if (!hideBrand) {
        doc
          .font(regularFont)
          .fontSize(7.8)
          .fillColor(muted)
          .text('LUNA AI', marginX, footerY, {
            width: contentW / 2,
            align: 'left',
            lineBreak: false,
          });
      }

      doc
        .font(regularFont)
        .fontSize(8)
        .fillColor(muted)
        .text(`Page ${i + 1} of ${range.count}`, marginX, footerY, {
          width: contentW,
          align: 'right',
          lineBreak: false,
        });

      doc.page.margins.bottom = savedBottomMargin;
    }

    doc.end();
  });
}

export async function generateDocxBuffer(spec: DocumentSpec): Promise<Buffer> {
  const sectionImages = await resolveSectionImages(spec).catch(
    () => new Map<number, ResolvedSectionImage>(),
  );
  const hideBrand = Boolean(spec.hideLunaBranding);
  const isRtl = spec.language === 'ar' || hasArabic(spec.title + (spec.executiveSummary || ''));
  const align = isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT;

  const primary = '2563EB';
  const navy = '1E3A8A';
  const ink = '0F172A';
  const bodyColor = '334155';
  const muted = '64748B';
  const borderColor = 'CBD5E1';
  const lightBorder = 'E2E8F0';
  const softSurface = 'F8FAFC';
  const softBlue = 'EFF6FF';

  const children: Array<Paragraph | Table> = [];

  if (!hideBrand) {
    children.push(
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 80 },
        children: [
          new TextRun({ text: 'LUNA AI', bold: true, color: primary, size: 19 }),
          new TextRun({ text: `  ·  ${(spec.docType || 'REPORT').toUpperCase()}`, color: muted, size: 17 }),
        ],
      }),
    );
  } else {
    children.push(
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: (spec.docType || (isRtl ? 'تقرير' : 'REPORT')).toUpperCase(),
            bold: true,
            color: primary,
            size: 18,
          }),
        ],
      }),
    );
  }

  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: align,
      bidirectional: isRtl,
      spacing: { after: 100 },
      children: [new TextRun({ text: spec.title || 'Document', bold: true, size: 46, color: ink })],
    }),
  );

  if (spec.subtitle) {
    children.push(
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 100 },
        children: [new TextRun({ text: spec.subtitle, size: 23, color: bodyColor })],
      }),
    );
  }

  const todayStr = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const metaParts = [spec.docType || (isRtl ? 'تقرير' : 'Report')];
  if (spec.author && (!hideBrand || !/luna/i.test(spec.author))) {
    metaParts.push(spec.author);
  } else if (!hideBrand) {
    metaParts.push('Generated by LUNA AI');
  }
  metaParts.push(todayStr);

  children.push(
    new Paragraph({
      alignment: align,
      bidirectional: isRtl,
      spacing: { after: 240 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 6, color: lightBorder, space: 10 },
      },
      children: [new TextRun({ text: metaParts.join('  ·  '), size: 18, color: muted })],
    }),
  );

  // Executive Summary Callout Card
  if (spec.executiveSummary) {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: softBlue },
                margins: { top: 180, bottom: 180, left: 220, right: 220 },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: 'DBEAFE' },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'DBEAFE' },
                  left: {
                    style: BorderStyle.SINGLE,
                    size: isRtl ? 4 : 24,
                    color: isRtl ? 'DBEAFE' : primary,
                  },
                  right: {
                    style: BorderStyle.SINGLE,
                    size: isRtl ? 24 : 4,
                    color: isRtl ? primary : 'DBEAFE',
                  },
                },
                children: [
                  new Paragraph({
                    alignment: align,
                    bidirectional: isRtl,
                    spacing: { after: 80 },
                    children: [
                      new TextRun({
                        text: isRtl ? 'الملخص التنفيذي' : 'Executive Summary',
                        bold: true,
                        color: navy,
                        size: 22,
                      }),
                    ],
                  }),
                  new Paragraph({
                    alignment: align,
                    bidirectional: isRtl,
                    spacing: { line: 300 },
                    children: [new TextRun({ text: spec.executiveSummary, size: 21, color: ink })],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new Paragraph({ spacing: { after: 200 } }),
    );
  }

  // Sections
  (spec.sections || []).forEach((sec, idx) => {
    if (idx > 0 && idx % 3 === 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    children.push(
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { before: 240, after: 40 },
        children: [
          new TextRun({
            text: isRtl
              ? `القسم ${String(idx + 1).padStart(2, '0')}`
              : `SECTION ${String(idx + 1).padStart(2, '0')}`,
            bold: true,
            size: 16,
            color: primary,
          }),
        ],
      }),
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 120 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: lightBorder, space: 4 },
        },
        children: [new TextRun({ text: sec.heading || 'Section', bold: true, size: 28, color: ink })],
      }),
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 140, line: 310 },
        children: [new TextRun({ text: sec.body || '', size: 21, color: bodyColor })],
      }),
    );

    if (sec.bullets && sec.bullets.length > 0) {
      for (const bullet of sec.bullets) {
        children.push(
          new Paragraph({
            alignment: align,
            bidirectional: isRtl,
            bullet: { level: 0 },
            spacing: { after: 70, line: 280 },
            children: [new TextRun({ text: bullet, size: 20.5, color: ink })],
          }),
        );
      }
      children.push(new Paragraph({ spacing: { after: 80 } }));
    }

    // Real embedded image inside Word (.docx) preserving true aspect ratio
    const secImg = sectionImages.get(idx);
    if (secImg) {
      const dims = fitSize(secImg.width, secImg.height, 520, 300);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 60 },
          children: [
            new ImageRun({
              type: secImg.kind,
              data: secImg.buffer,
              transformation: {
                width: dims.width,
                height: dims.height,
              },
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 180 },
          children: [
            new TextRun({
              text: secImg.caption,
              italics: true,
              size: 17,
              color: muted,
            }),
          ],
        }),
      );
    }

    if (sec.table && sec.table.headers?.length > 0 && sec.table.rows?.length > 0) {
      const headerRow = new TableRow({
        tableHeader: true,
        children: sec.table.headers.map(
          (h) =>
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: softBlue },
              margins: { top: 100, bottom: 100, left: 130, right: 130 },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: borderColor },
                bottom: { style: BorderStyle.SINGLE, size: 12, color: primary },
                left: { style: BorderStyle.SINGLE, size: 4, color: lightBorder },
                right: { style: BorderStyle.SINGLE, size: 4, color: lightBorder },
              },
              children: [
                new Paragraph({
                  alignment: align,
                  bidirectional: isRtl,
                  children: [new TextRun({ text: String(h), bold: true, size: 19, color: navy })],
                }),
              ],
            }),
        ),
      });

      const bodyRows = sec.table.rows.map(
        (row, ri) =>
          new TableRow({
            children: sec.table!.headers.map(
              (_, ci) =>
                new TableCell({
                  shading:
                    ri % 2 === 1
                      ? { type: ShadingType.CLEAR, color: 'auto', fill: softSurface }
                      : undefined,
                  margins: { top: 85, bottom: 85, left: 130, right: 130 },
                  borders: {
                    top: { style: BorderStyle.SINGLE, size: 4, color: lightBorder },
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: lightBorder },
                    left: { style: BorderStyle.SINGLE, size: 4, color: lightBorder },
                    right: { style: BorderStyle.SINGLE, size: 4, color: lightBorder },
                  },
                  children: [
                    new Paragraph({
                      alignment: align,
                      bidirectional: isRtl,
                      children: [new TextRun({ text: String(row[ci] ?? ''), size: 19, color: bodyColor })],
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
        new Paragraph({ spacing: { after: 180 } }),
      );
    }
  });

  const headerText = hideBrand
    ? (spec.title || '').slice(0, 68)
    : `LUNA AI  ·  ${(spec.title || '').slice(0, 58)}`;

  const document = new Document({
    creator: hideBrand ? spec.author || '' : spec.author || 'LUNA AI',
    title: spec.title || 'Document',
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: isRtl ? AlignmentType.LEFT : AlignmentType.RIGHT,
                border: {
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: lightBorder, space: 4 },
                },
                children: [new TextRun({ text: headerText, size: 16, color: muted })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: lightBorder, space: 4 },
                },
                children: [
                  ...(!hideBrand
                    ? [new TextRun({ text: 'LUNA AI   ·   ', size: 15, color: muted })]
                    : []),
                  new TextRun({ text: 'Page ', size: 16, color: muted }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: muted }),
                  new TextRun({ text: ' of ', size: 16, color: muted }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: muted }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(document);
}

export async function generateXlsxBuffer(spec: SpreadsheetSpec): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'LUNA AI';
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet('Overview');
  summarySheet.columns = [
    { header: 'Workbook Title', key: 'metric', width: 32 },
    { header: spec.title, key: 'value', width: 42 },
  ];
  summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8057DC' } };
  summarySheet.addRow(['Generated By', 'LUNA AI Document Studio']);
  summarySheet.addRow(['Total Sheets', spec.sheets.length]);
  summarySheet.addRow(['Generated On', new Date().toISOString().slice(0, 10)]);

  for (const sheetSpec of spec.sheets) {
    const safeName = (sheetSpec.name || 'Data').replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'Sheet';
    const sheet = workbook.addWorksheet(safeName, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    sheet.columns = sheetSpec.columns.map((col) => ({
      header: col,
      key: col,
      width: Math.max(16, Math.min(36, col.length + 8)),
    }));

    const headerRow = sheet.getRow(1);
    headerRow.height = 24;
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF191922' } };
    headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

    for (const row of sheetSpec.rows) {
      sheet.addRow(row);
    }

    // Add real Excel SUM / AVERAGE formulas for numeric columns
    if (sheetSpec.rows.length > 0) {
      const startRow = 2;
      const endRow = sheetSpec.rows.length + 1;
      const totalRowValues: Array<string | { formula: string }> = sheetSpec.columns.map((_, colIdx) => {
        if (colIdx === 0) return sheetSpec.summaryFormulaLabel || 'Total';
        const isNumeric = sheetSpec.rows.every((r) => typeof r[colIdx] === 'number' || !Number.isNaN(Number(r[colIdx])));
        if (isNumeric) {
          const colLetter = sheet.getColumn(colIdx + 1).letter;
          return { formula: `SUM(${colLetter}${startRow}:${colLetter}${endRow})` };
        }
        return '';
      });

      const totalRow = sheet.addRow(totalRowValues);
      totalRow.font = { bold: true };
      totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1EFF6' } };

      const avgRowValues: Array<string | { formula: string }> = sheetSpec.columns.map((_, colIdx) => {
        if (colIdx === 0) return 'Average';
        const isNumeric = sheetSpec.rows.every((r) => typeof r[colIdx] === 'number' || !Number.isNaN(Number(r[colIdx])));
        if (isNumeric) {
          const colLetter = sheet.getColumn(colIdx + 1).letter;
          return { formula: `AVERAGE(${colLetter}${startRow}:${colLetter}${endRow})` };
        }
        return '';
      });
      const avgRow = sheet.addRow(avgRowValues);
      avgRow.font = { italic: true, color: { argb: 'FF777386' } };
    }

    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: Math.max(1, sheetSpec.columns.length) },
    };
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

const PPTX_THEMES: Record<
  PresentationSpec['theme'],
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

export async function generatePptxBuffer(deck: PresentationSpec): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'LUNA AI';
  pptx.title = deck.title;
  pptx.subject = deck.objective || deck.title;

  const palette = PPTX_THEMES[deck.theme] || PPTX_THEMES.modern;
  const isRtl = deck.language === 'ar' || hasArabic(deck.title);

  deck.slides.forEach((s, index) => {
    const slide = pptx.addSlide();
    const isCover = s.layout === 'cover' || index === 0;
    const bgColor = isCover && palette.darkCover ? '09090D' : palette.bg;
    const titleColor = isCover && palette.darkCover ? 'F7F6FA' : palette.title;
    const bodyColor = isCover && palette.darkCover ? 'B8B5C6' : palette.body;

    slide.background = { color: bgColor };

    // Geometric top accent bar
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.33,
      h: 0.08,
      fill: { color: palette.accent },
    });

    const pptxImageData =
      s.imageDataUrl && /^data:image\/(png|jpe?g|webp);base64,/i.test(s.imageDataUrl)
        ? s.imageDataUrl.replace(/^data:/i, '')
        : null;

    if (isCover) {
      if (pptxImageData) {
        slide.addImage({
          data: pptxImageData,
          x: 8.1,
          y: 1.4,
          w: 4.45,
          h: 4.45,
          sizing: { type: 'cover', w: 4.45, h: 4.45 },
        });
      } else if (fs.existsSync(LUNA_LOGO_PATH)) {
        slide.addImage({
          path: LUNA_LOGO_PATH,
          x: 11.2,
          y: 0.45,
          w: 1.5,
          h: 1.5,
        });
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
      slide.addText(s.title, {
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
      // Standard slide header
      slide.addText(s.title, {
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
          [
            {
              name: s.chart.title,
              labels: s.chart.labels,
              values: s.chart.values,
            },
          ],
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
        // Left card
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

        // Right card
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
          slide.addText(m.value, {
            x: cx + 0.2,
            y: 2.2,
            w: cardW - 0.4,
            h: 0.7,
            fontSize: 28,
            bold: true,
            color: palette.accent,
          });
          slide.addText(m.label, {
            x: cx + 0.2,
            y: 3.0,
            w: cardW - 0.4,
            h: 0.45,
            fontSize: 13,
            bold: true,
            color: titleColor,
          });
          if (m.note) {
            slide.addText(m.note, {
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
        // Default structured card + bullets (with right-side image frame when imageDataUrl is provided)
        const cardW = pptxImageData ? 6.85 : 11.8;
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.75,
          y: 1.75,
          w: cardW,
          h: 4.85,
          fill: { color: palette.surface },
          line: { color: palette.accent, width: 0.5, transparency: 80 },
        });
        slide.addText(
          (s.bullets || []).map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
          {
            x: 1.1,
            y: 2.1,
            w: cardW - 0.7,
            h: 4.2,
            fontSize: 16,
            color: bodyColor,
            valign: 'top',
            paraSpaceAfter: 10,
            rtlMode: isRtl,
          },
        );
        if (pptxImageData) {
          slide.addShape(pptx.ShapeType.roundRect, {
            x: 7.9,
            y: 1.75,
            w: 4.65,
            h: 4.85,
            fill: { color: palette.surface },
            line: { color: palette.accent, width: 0.75, transparency: 70 },
          });
          slide.addImage({
            data: pptxImageData,
            x: 8.05,
            y: 1.9,
            w: 4.35,
            h: 4.55,
            sizing: { type: 'cover', w: 4.35, h: 4.55 },
          });
        }
      }

      // Slide footer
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

  const result = await pptx.write({ outputType: 'nodebuffer' });
  return Buffer.isBuffer(result) ? result : Buffer.from(result as ArrayBuffer);
}
