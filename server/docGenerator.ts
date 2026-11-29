import PDFDocument from 'pdfkit';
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
import ExcelJS from 'exceljs';
import PptxGenJS from 'pptxgenjs';
import fs from 'node:fs';
import path from 'node:path';
import { fetchSafeRasterImage, searchWebImages } from './webSearch.ts';

const LUNA_LOGO_PATH = path.resolve(process.cwd(), 'public/assets/aistudio/image_a7b9ab2_ec3b84c0.jpg');

export interface DocumentSection {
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

export interface DocumentSpec {
  title: string;
  subtitle?: string;
  author?: string;
  language?: string;
  docType?: string;
  executiveSummary?: string;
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
  caption: string;
}

async function resolvePdfSectionImages(spec: DocumentSpec): Promise<Map<number, ResolvedSectionImage>> {
  const imageMap = new Map<number, ResolvedSectionImage>();
  const sections = Array.isArray(spec.sections) ? spec.sections : [];
  if (sections.length === 0) return imageMap;

  const candidates: Array<{
    sectionIndex: number;
    imageUrl: string;
    thumbnailUrl?: string;
    caption: string;
  }> = [];

  sections.forEach((sec, idx) => {
    if (
      sec.image?.imageUrl &&
      !/sources|references|citations|المصادر|المراجع/i.test(sec.heading || '')
    ) {
      candidates.push({
        sectionIndex: idx,
        imageUrl: sec.image.imageUrl,
        thumbnailUrl: sec.image.thumbnailUrl,
        caption: sec.image.caption || sec.heading || spec.title,
      });
    }
  });

  // Auto-discover compact web images when sections don't already specify images
  if (candidates.length === 0 && spec.title) {
    const webImgs = await searchWebImages(spec.title, 6).catch(() => []);
    const targetIndices = sections
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => !/sources|references|citations|المصادر|المراجع/i.test(s.heading || ''))
      .map(({ idx }) => idx)
      .slice(0, 3);

    targetIndices.forEach((secIdx, pos) => {
      const img = webImgs[pos];
      if (img) {
        candidates.push({
          sectionIndex: secIdx,
          imageUrl: img.imageUrl,
          thumbnailUrl: img.thumbnailUrl,
          caption: img.title || sections[secIdx]?.heading || spec.title,
        });
      }
    });
  }

  const limited = candidates.slice(0, 3);
  if (limited.length === 0) return imageMap;

  const settled = await Promise.allSettled(
    limited.map(async (item) => {
      const buffer = await fetchSafeRasterImage(item.imageUrl, item.thumbnailUrl);
      return buffer ? { sectionIndex: item.sectionIndex, buffer, caption: item.caption } : null;
    }),
  );

  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value) {
      imageMap.set(res.value.sectionIndex, {
        buffer: res.value.buffer,
        caption: res.value.caption,
      });
    }
  }

  return imageMap;
}

export async function generatePdfBuffer(spec: DocumentSpec): Promise<Buffer> {
  const sectionImages = await resolvePdfSectionImages(spec).catch(
    () => new Map<number, ResolvedSectionImage>(),
  );

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 54,
      bufferPages: true,
      info: {
        Title: spec.title,
        Author: spec.author || 'LUNA AI',
        Creator: 'LUNA AI Document Studio',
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
    const accent = '#8057DC';
    const ink = '#17151F';
    const muted = '#777386';
    const border = '#E4E1EE';

    // Cover / Top Brand Banner
    doc.rect(0, 0, doc.page.width, 130).fill('#07111F');
    if (fs.existsSync(LUNA_LOGO_PATH)) {
      try {
        doc.save();
        doc.roundedRect(54, 30, 126, 70, 6).clip();
        doc.image(LUNA_LOGO_PATH, 54, 30, { width: 126, height: 70 });
        doc.restore();
        doc.font(boldFont).fontSize(12).fillColor('#F7F6FA').text('LUNA AI', 194, 46);
        doc.font(regularFont).fontSize(9).fillColor('#94A3B8').text('Intelligence Without Limits', 194, 62);
      } catch {
        doc.restore();
        doc.font(boldFont).fontSize(12).fillColor('#F7F6FA').text('LUNA AI', 54, 42);
        doc.font(regularFont).fontSize(9).fillColor('#94A3B8').text('Intelligence Without Limits', 54, 58);
      }
    } else {
      doc.save();
      doc.translate(54, 34);
      doc.circle(22, 22, 16).fill(accent);
      doc.circle(27, 19, 13).fill('#07111F');
      doc.lineWidth(3).strokeColor('#F7F6FA').moveTo(19, 14).lineTo(19, 28).lineTo(29, 28).stroke();
      doc.restore();
      doc.font(boldFont).fontSize(12).fillColor('#F7F6FA').text('LUNA AI', 102, 42);
      doc.font(regularFont).fontSize(9).fillColor('#92909F').text('Intelligence Without Limits', 102, 58);
    }

    doc.y = 160;
    doc.font(boldFont).fontSize(24).fillColor(ink).text(spec.title, { align });
    if (spec.subtitle) {
      doc.moveDown(0.4);
      doc.font(regularFont).fontSize(13).fillColor(muted).text(spec.subtitle, { align });
    }
    doc.moveDown(0.5);
    doc
      .font(regularFont)
      .fontSize(9.5)
      .fillColor(muted)
      .text(`${spec.docType || 'Report'} · Generated by LUNA AI · ${new Date().toISOString().slice(0, 10)}`, { align });

    doc.moveDown(1);
    doc.moveTo(54, doc.y).lineTo(doc.page.width - 54, doc.y).strokeColor(border).lineWidth(1).stroke();
    doc.moveDown(1);

    if (spec.executiveSummary) {
      doc.font(boldFont).fontSize(12).fillColor(accent).text(isArabicDoc ? 'الملخص التنفيذي' : 'Executive Summary', { align });
      doc.moveDown(0.35);
      doc.font(regularFont).fontSize(10.5).fillColor(ink).text(spec.executiveSummary, { align, lineGap: 4 });
      doc.moveDown(1);
    }

    // Table of Contents
    if (spec.sections.length > 1) {
      doc.font(boldFont).fontSize(12).fillColor(ink).text(isArabicDoc ? 'جدول المحتويات' : 'Table of Contents', { align });
      doc.moveDown(0.35);
      spec.sections.forEach((sec, idx) => {
        doc
          .font(regularFont)
          .fontSize(10)
          .fillColor(muted)
          .text(`${String(idx + 1).padStart(2, '0')}.  ${sec.heading}`, { align });
      });
      doc.moveDown(1.2);
    }

    // Sections
    for (let i = 0; i < spec.sections.length; i++) {
      const sec = spec.sections[i];
      if (doc.y > doc.page.height - 150) {
        doc.addPage();
      }

      doc.font(boldFont).fontSize(14).fillColor(ink).text(`${i + 1}. ${sec.heading || 'Section'}`, { align });
      doc.moveDown(0.4);
      doc.font(regularFont).fontSize(10.5).fillColor(ink).text(sec.body || '', { align, lineGap: 4 });
      doc.moveDown(0.5);

      if (sec.bullets && sec.bullets.length > 0) {
        for (const bullet of sec.bullets) {
          if (doc.y > doc.page.height - 85) doc.addPage();
          doc
            .font(regularFont)
            .fontSize(10)
            .fillColor(ink)
            .text(`•  ${bullet}`, { align, indent: 12, lineGap: 3 });
        }
        doc.moveDown(0.5);
      }

      const secImg = sectionImages.get(i);
      if (secImg) {
        const boxW = 216;
        const boxH = 128;
        if (doc.y > doc.page.height - (boxH + 72)) {
          doc.addPage();
        }
        const boxX = isArabicDoc ? doc.page.width - 54 - boxW : 54;
        const boxY = doc.y + 4;
        try {
          doc.save();
          doc.roundedRect(boxX, boxY, boxW, boxH, 6).fillAndStroke('#FAF9FC', border);
          doc.image(secImg.buffer, boxX + 6, boxY + 6, {
            fit: [boxW - 12, boxH - 26],
            align: 'center',
            valign: 'center',
          });
          doc
            .font(regularFont)
            .fontSize(7.5)
            .fillColor(muted)
            .text(secImg.caption.slice(0, 62), boxX + 8, boxY + boxH - 16, {
              width: boxW - 16,
              align: 'center',
              ellipsis: true,
              lineBreak: false,
            });
          doc.restore();
          doc.y = boxY + boxH + 10;
        } catch {
          doc.restore();
        }
      }

      if (sec.table && sec.table.headers?.length > 0 && sec.table.rows?.length > 0) {
        if (doc.y > doc.page.height - 160) doc.addPage();
        const colCount = sec.table.headers.length;
        const tableWidth = doc.page.width - 108;
        const colWidth = tableWidth / colCount;
        const startX = 54;
        let currentY = doc.y + 4;

        // Header row
        doc.rect(startX, currentY, tableWidth, 24).fill('#F1EFF6');
        sec.table.headers.forEach((header, ci) => {
          doc
            .font(boldFont)
            .fontSize(9)
            .fillColor(ink)
            .text(String(header).slice(0, 40), startX + ci * colWidth + 6, currentY + 7, {
              width: colWidth - 12,
              ellipsis: true,
            });
        });
        currentY += 24;

        for (const row of sec.table.rows.slice(0, 20)) {
          if (currentY > doc.page.height - 75) {
            doc.addPage();
            currentY = 54;
          }
          doc.rect(startX, currentY, tableWidth, 22).strokeColor(border).lineWidth(0.5).stroke();
          row.slice(0, colCount).forEach((cell, ci) => {
            doc
              .font(regularFont)
              .fontSize(8.8)
              .fillColor(ink)
              .text(String(cell ?? '').slice(0, 60), startX + ci * colWidth + 6, currentY + 6, {
                width: colWidth - 12,
                ellipsis: true,
              });
          });
          currentY += 22;
        }
        doc.y = currentY + 12;
      }

      if (sec.chart && sec.chart.labels?.length > 0 && sec.chart.values?.length > 0) {
        if (doc.y > doc.page.height - 180) doc.addPage();
        const chartX = 54;
        const chartY = doc.y + 6;
        const chartW = doc.page.width - 108;
        const chartH = 120;
        doc.font(boldFont).fontSize(10).fillColor(ink).text(sec.chart.title, chartX, chartY);
        const plotTop = chartY + 18;
        const plotH = chartH - 34;
        const maxVal = Math.max(...sec.chart.values, 1);
        const count = Math.min(sec.chart.labels.length, sec.chart.values.length, 8);
        const slotW = chartW / count;
        const barW = Math.min(36, slotW * 0.55);

        for (let bi = 0; bi < count; bi++) {
          const val = Number(sec.chart.values[bi]) || 0;
          const barH = Math.max(4, (val / maxVal) * plotH);
          const bx = chartX + bi * slotW + (slotW - barW) / 2;
          const by = plotTop + plotH - barH;
          doc.rect(bx, by, barW, barH).fill(bi % 2 === 0 ? accent : '#B8A0FF');
          doc.font(regularFont).fontSize(7.5).fillColor(ink).text(String(val), bx - 6, by - 11, {
            width: barW + 12,
            align: 'center',
          });
          doc
            .font(regularFont)
            .fontSize(7.5)
            .fillColor(muted)
            .text(String(sec.chart.labels[bi]).slice(0, 12), chartX + bi * slotW + 2, plotTop + plotH + 4, {
              width: slotW - 4,
              align: 'center',
            });
        }
        doc.y = plotTop + plotH + 26;
      }

      doc.moveDown(0.7);
    }

    // Headers & Footers with page numbering on every page + Page 1 "Made by LUNA" bottom bar
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const savedBottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;

      if (i === 0) {
        const barH = 34;
        const barY = doc.page.height - barH;
        doc.rect(0, barY, doc.page.width, barH).fill('#09090D');
        doc.rect(0, barY, doc.page.width, 2.5).fill(accent);
        doc
          .font(boldFont)
          .fontSize(8.5)
          .fillColor('#FFFFFF')
          .text('Made by LUNA', 54, barY + 13, {
            width: 240,
            align: 'left',
            lineBreak: false,
          });
        doc
          .font(regularFont)
          .fontSize(8)
          .fillColor('#B8A0FF')
          .text(`Page 1 of ${range.count}`, 54, barY + 13, {
            width: doc.page.width - 108,
            align: 'right',
            lineBreak: false,
          });
      } else {
        doc
          .font(regularFont)
          .fontSize(8)
          .fillColor(muted)
          .text(`LUNA AI  ·  ${spec.title.slice(0, 60)}`, 54, 24, {
            width: doc.page.width - 108,
            align: 'left',
            lineBreak: false,
          });
        doc
          .font(regularFont)
          .fontSize(8)
          .fillColor(muted)
          .text(`Page ${i + 1} of ${range.count}`, 54, doc.page.height - 34, {
            width: doc.page.width - 108,
            align: 'right',
            lineBreak: false,
          });
      }

      doc.page.margins.bottom = savedBottomMargin;
    }

    doc.end();
  });
}

export async function generateDocxBuffer(spec: DocumentSpec): Promise<Buffer> {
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
      children: [new TextRun({ text: spec.title, bold: true, size: 48, color: '17151F' })],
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
        children: [new TextRun({ text: isRtl ? 'الملخص التنفيذي' : 'Executive Summary', bold: true, color: '8057DC' })],
      }),
      new Paragraph({
        alignment: align,
        bidirectional: isRtl,
        spacing: { after: 200 },
        children: [new TextRun({ text: spec.executiveSummary, size: 22 })],
      }),
    );
  }

  spec.sections.forEach((sec, idx) => {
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
                  children: [new TextRun({ text: h, bold: true, size: 20, color: '17151F' })],
                }),
              ],
            }),
        ),
      });

      const bodyRows = sec.table.rows.map(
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
    title: spec.title,
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: `LUNA AI · ${spec.title}`, size: 16, color: '777386' })],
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

    if (isCover) {
      if (fs.existsSync(LUNA_LOGO_PATH)) {
        slide.addImage({
          path: LUNA_LOGO_PATH,
          x: 10.2,
          y: 0.45,
          w: 2.55,
          h: 1.39,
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
        // Default structured card + bullets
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
