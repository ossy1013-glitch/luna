import {
  AlignmentType,
  BorderStyle,
  Document as DocxDocument,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableOfContents,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { saveAs } from 'file-saver';
import type { DocumentSpec } from '../../types/luna';
import {
  containsArabic,
  dataUrlToUint8Array,
  fitImageSize,
  getSectionParagraphs,
  isDocumentRtl,
  resolveImageToDataUrl,
  safeHttpUrl,
  sanitizeFileSlug,
  splitLogicalRunsForWord,
} from './documentFormatter';
import {
  DOCUMENT_FONT_OPTIONS,
  getTemplateConfig,
  PAGE_DIMENSIONS_TWIPS,
} from './documentTemplates';
import { validateAndNormalizeDocument } from './documentValidator';

function makeWordTextRuns(
  text: string,
  options: {
    sizeHalfPt: number;
    color: string;
    bold?: boolean;
    italics?: boolean;
    latinFont: string;
    arabicFont: string;
    isRtlDoc: boolean;
  },
): TextRun[] {
  const segments = splitLogicalRunsForWord(text);
  if (segments.length === 0) return [new TextRun({ text: '' })];

  return segments.map(
    (seg) =>
      new TextRun({
        text: seg.text,
        bold: options.bold,
        italics: options.italics,
        color: options.color,
        size: options.sizeHalfPt,
        rightToLeft: seg.isArabic,
        font: {
          ascii: seg.isArabic ? options.arabicFont : options.latinFont,
          hAnsi: seg.isArabic ? options.arabicFont : options.latinFont,
          cs: options.arabicFont,
          eastAsia: options.latinFont,
        },
      }),
  );
}

export async function generateWordBlob(rawSpec: Partial<DocumentSpec>): Promise<{
  blob: Blob;
  fileName: string;
  warnings: string[];
}> {
  const validation = validateAndNormalizeDocument(rawSpec);
  if (!validation.valid) {
    throw new Error(validation.errors.join(' '));
  }
  const spec = validation.document;
  const tpl = getTemplateConfig(spec.template);
  const isRtl = isDocumentRtl(spec);
  const hideBrand = Boolean(spec.hideLunaBranding);
  const fontChoice =
    DOCUMENT_FONT_OPTIONS.find((f) => f.id === spec.fontFamily) || DOCUMENT_FONT_OPTIONS[0];
  const latinFont = spec.fontFamily ? fontChoice.wordLatin : tpl.wordLatinFont;
  const arabicFont = tpl.wordArabicFont || 'Arial';
  const basePt = spec.fontSize || tpl.defaultFontSize;
  const bodyHalfPt = Math.round(basePt * 2);
  const lineSpacing = Math.round(240 * tpl.lineHeight);
  const pageDims = PAGE_DIMENSIONS_TWIPS[spec.pageSize || 'A4'];
  const contentWidthTwips = pageDims.width - tpl.marginTwips.left - tpl.marginTwips.right;
  const maxImgWidthPx = Math.min(540, Math.round(contentWidthTwips / 15));

  const bodyAlign = isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT;
  const textOpts = {
    sizeHalfPt: bodyHalfPt,
    color: tpl.textColor,
    latinFont,
    arabicFont,
    isRtlDoc: isRtl,
  };

  const docChildren: Array<Paragraph | Table | TableOfContents> = [];
  const docLabel = hideBrand
    ? (spec.docType || tpl.badgeText).toUpperCase()
    : `LUNA AI  ·  ${(spec.docType || tpl.badgeText).toUpperCase()}`;

  // ---------- Cover Page OR Compact Inline Header ----------
  if (spec.includeCoverPage) {
    // Top accent bar as single-cell shaded banner
    docChildren.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        borders: {
          top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                shading: {
                  type: ShadingType.CLEAR,
                  color: 'auto',
                  fill: tpl.coverStyle === 'executive-split' ? tpl.primaryColor : tpl.accentColor,
                },
                margins: {
                  top: tpl.coverStyle === 'executive-split' ? 320 : 110,
                  bottom: tpl.coverStyle === 'executive-split' ? 320 : 110,
                  left: 260,
                  right: 260,
                },
                children: [
                  new Paragraph({
                    bidirectional: containsArabic(docLabel) || isRtl,
                    alignment:
                      tpl.coverStyle === 'academic-center'
                        ? AlignmentType.CENTER
                        : isRtl
                          ? AlignmentType.RIGHT
                          : AlignmentType.LEFT,
                    children: makeWordTextRuns(docLabel, {
                      sizeHalfPt: 18,
                      color: 'FFFFFF',
                      bold: true,
                      latinFont,
                      arabicFont,
                      isRtlDoc: isRtl,
                    }),
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    );

    const coverAlign =
      tpl.coverStyle === 'academic-center' || tpl.coverStyle === 'classic-frame'
        ? AlignmentType.CENTER
        : isRtl
          ? AlignmentType.RIGHT
          : AlignmentType.LEFT;

    docChildren.push(
      new Paragraph({
        spacing: { before: tpl.coverStyle === 'academic-center' ? 2200 : 1600, after: 280 },
        bidirectional: isRtl,
        alignment: coverAlign,
        children: makeWordTextRuns(spec.title, {
          sizeHalfPt: Math.round(tpl.titleSize * 2),
          color: tpl.primaryColor,
          bold: true,
          latinFont,
          arabicFont,
          isRtlDoc: isRtl,
        }),
      }),
    );

    if (spec.subtitle) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 0, after: 400, line: 340 },
          bidirectional: isRtl,
          alignment: coverAlign,
          children: makeWordTextRuns(spec.subtitle, {
            sizeHalfPt: Math.round(Math.min(16, basePt + 3.5) * 2),
            color: tpl.mutedColor,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    }

    // Accent divider line
    docChildren.push(
      new Paragraph({
        spacing: { before: 120, after: 600 },
        border: {
          bottom: {
            style: BorderStyle.SINGLE,
            size: 16,
            color: tpl.accentColor,
            space: 6,
          },
        },
        children: [new TextRun({ text: '' })],
      }),
    );

    const metaLines: string[] = [];
    if (spec.author) metaLines.push(`${isRtl ? 'المؤلف: ' : 'Prepared by: '}${spec.author}`);
    if (spec.organization) metaLines.push(`${isRtl ? 'الجهة: ' : 'Organization: '}${spec.organization}`);
    if (spec.date) metaLines.push(`${isRtl ? 'التاريخ: ' : 'Date: '}${spec.date}`);
    if (!hideBrand && metaLines.length === 0) {
      metaLines.push(`${isRtl ? 'أُعد بواسطة: ' : 'Prepared with: '}LUNA AI`);
    }

    for (const mLine of metaLines) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 120 },
          bidirectional: isRtl,
          alignment: coverAlign,
          children: makeWordTextRuns(mLine, {
            sizeHalfPt: 22,
            color: tpl.mutedColor,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    }

    // Executive Summary card on cover if concise
    if (spec.executiveSummary) {
      docChildren.push(
        new Paragraph({ spacing: { before: 600, after: 0 }, children: [new TextRun({ text: '' })] }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          visuallyRightToLeft: isRtl,
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
            left: isRtl
              ? { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor }
              : { style: BorderStyle.SINGLE, size: 24, color: tpl.accentColor },
            right: isRtl
              ? { style: BorderStyle.SINGLE, size: 24, color: tpl.accentColor }
              : { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
            insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  shading: { type: ShadingType.CLEAR, color: 'auto', fill: tpl.softBgColor },
                  margins: { top: 200, bottom: 200, left: 260, right: 260 },
                  children: [
                    new Paragraph({
                      bidirectional: isRtl,
                      alignment: bodyAlign,
                      spacing: { after: 100 },
                      children: makeWordTextRuns(isRtl ? 'الملخص التنفيذي' : 'Executive Summary', {
                        sizeHalfPt: 21,
                        color: tpl.primaryColor,
                        bold: true,
                        latinFont,
                        arabicFont,
                        isRtlDoc: isRtl,
                      }),
                    }),
                    new Paragraph({
                      bidirectional: isRtl,
                      alignment: bodyAlign,
                      spacing: { line: lineSpacing },
                      children: makeWordTextRuns(spec.executiveSummary, {
                        ...textOpts,
                        sizeHalfPt: Math.max(18, bodyHalfPt - 1),
                      }),
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      );
    }

    docChildren.push(new Paragraph({ children: [new PageBreak()] }));
  } else {
    // Compact Header (CV, Minimalist, Meeting Report, Presentation Notes)
    if (tpl.coverStyle === 'cv-header') {
      docChildren.push(
        new Paragraph({
          spacing: { after: 80 },
          bidirectional: isRtl,
          alignment: bodyAlign,
          border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: tpl.accentColor, space: 8 } },
          children: makeWordTextRuns(spec.title, {
            sizeHalfPt: Math.round(tpl.titleSize * 2),
            color: tpl.primaryColor,
            bold: true,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    } else {
      docChildren.push(
        new Paragraph({
          spacing: { after: 80 },
          bidirectional: isRtl,
          alignment: bodyAlign,
          children: makeWordTextRuns(docLabel, {
            sizeHalfPt: 17,
            color: tpl.accentColor,
            bold: true,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
        new Paragraph({
          heading: HeadingLevel.TITLE,
          spacing: { after: 120 },
          bidirectional: isRtl,
          alignment: bodyAlign,
          children: makeWordTextRuns(spec.title, {
            sizeHalfPt: Math.round(tpl.titleSize * 2),
            color: tpl.primaryColor,
            bold: true,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    }

    if (spec.subtitle) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 140 },
          bidirectional: isRtl,
          alignment: bodyAlign,
          children: makeWordTextRuns(spec.subtitle, {
            sizeHalfPt: 23,
            color: tpl.mutedColor,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    }

    const inlineMeta = [spec.author, spec.organization, spec.date].filter(Boolean).join('  ·  ');
    if (inlineMeta) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 220 },
          bidirectional: isRtl,
          alignment: bodyAlign,
          children: makeWordTextRuns(inlineMeta, {
            sizeHalfPt: 19,
            color: tpl.mutedColor,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    }

    if (spec.executiveSummary) {
      docChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          visuallyRightToLeft: isRtl,
          borders: {
            top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            left: isRtl
              ? { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
              : { style: BorderStyle.SINGLE, size: 18, color: tpl.accentColor },
            right: isRtl
              ? { style: BorderStyle.SINGLE, size: 18, color: tpl.accentColor }
              : { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  shading: { type: ShadingType.CLEAR, color: 'auto', fill: tpl.softBgColor },
                  margins: { top: 140, bottom: 140, left: 200, right: 200 },
                  children: [
                    new Paragraph({
                      bidirectional: isRtl,
                      alignment: bodyAlign,
                      spacing: { line: lineSpacing },
                      children: makeWordTextRuns(spec.executiveSummary, {
                        ...textOpts,
                        sizeHalfPt: Math.max(18, bodyHalfPt - 1),
                      }),
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
        new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: '' })] }),
      );
    }
  }

  // ---------- Table of Contents (for longer documents) ----------
  if (spec.includeTableOfContents && spec.sections.length >= 2) {
    docChildren.push(
      new Paragraph({
        spacing: { before: 120, after: 180 },
        bidirectional: isRtl,
        alignment: bodyAlign,
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: tpl.borderColor, space: 6 } },
        children: makeWordTextRuns(isRtl ? 'جدول المحتويات' : 'Table of Contents', {
          sizeHalfPt: Math.round(tpl.h1Size * 2),
          color: tpl.primaryColor,
          bold: true,
          latinFont,
          arabicFont,
          isRtlDoc: isRtl,
        }),
      }),
      new TableOfContents(isRtl ? 'المحتويات' : 'Contents', {
        hyperlink: true,
        headingStyleRange: '1-3',
      }),
    );
    // Readable static fallback outline right under Word TOC field (works in LibreOffice / Word Online / QuickLook)
    spec.sections.forEach((sec, idx) => {
      if (!sec.heading) return;
      docChildren.push(
        new Paragraph({
          spacing: { before: 60, after: 60 },
          bidirectional: isRtl,
          alignment: bodyAlign,
          indent: sec.level === 2 ? { start: 360 } : sec.level === 3 ? { start: 720 } : undefined,
          children: makeWordTextRuns(`${idx + 1}.  ${sec.heading}`, {
            sizeHalfPt: 20,
            color: tpl.mutedColor,
            bold: (sec.level || 1) === 1,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    });
    docChildren.push(new Paragraph({ children: [new PageBreak()] }));
  }

  // ---------- Pre-resolve section images in parallel ----------
  const resolvedImages = new Map<
    number,
    { bytes: Uint8Array; kind: 'png' | 'jpg'; width: number; height: number }
  >();
  await Promise.allSettled(
    spec.sections.map(async (sec, idx) => {
      if (!sec.image) return;
      const img = await resolveImageToDataUrl(sec.image);
      if (!img) return;
      const bytes = dataUrlToUint8Array(img.dataUrl);
      if (!bytes || bytes.length === 0) return;
      const fitted = fitImageSize(img.width, img.height, maxImgWidthPx, 360);
      resolvedImages.set(idx, {
        bytes,
        kind: img.kind,
        width: fitted.width,
        height: fitted.height,
      });
    }),
  );

  // ---------- Main Sections ----------
  for (let i = 0; i < spec.sections.length; i++) {
    const sec = spec.sections[i];
    if (sec.pageBreakBefore && i > 0) {
      docChildren.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const level = sec.level || 1;
    const headingEnum =
      level === 3 ? HeadingLevel.HEADING_3 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_1;
    const headingPt = level === 3 ? tpl.h3Size : level === 2 ? tpl.h2Size : tpl.h1Size;

    if (sec.heading) {
      docChildren.push(
        new Paragraph({
          heading: headingEnum,
          keepNext: true,
          bidirectional: isRtl,
          alignment: bodyAlign,
          spacing: {
            before: level === 1 ? 320 : 220,
            after: 120,
          },
          border:
            level === 1 && tpl.coverStyle !== 'minimal-rule'
              ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: tpl.borderColor, space: 4 } }
              : undefined,
          children: makeWordTextRuns(sec.heading, {
            sizeHalfPt: Math.round(headingPt * 2),
            color: level === 1 ? tpl.primaryColor : tpl.accentColor,
            bold: true,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    }

    if (sec.subheading) {
      docChildren.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          bidirectional: isRtl,
          alignment: bodyAlign,
          spacing: { before: 80, after: 100 },
          children: makeWordTextRuns(sec.subheading, {
            sizeHalfPt: Math.round(tpl.h2Size * 2),
            color: tpl.mutedColor,
            bold: true,
            latinFont,
            arabicFont,
            isRtlDoc: isRtl,
          }),
        }),
      );
    }

    // Body paragraphs
    for (const para of getSectionParagraphs(sec)) {
      docChildren.push(
        new Paragraph({
          bidirectional: isRtl,
          alignment: bodyAlign,
          spacing: { after: 140, line: lineSpacing },
          children: makeWordTextRuns(para, textOpts),
        }),
      );
    }

    // Blockquote
    if (sec.quote) {
      docChildren.push(
        new Paragraph({
          bidirectional: isRtl,
          alignment: bodyAlign,
          indent: { start: 420, end: 320 },
          spacing: { before: 140, after: 160, line: lineSpacing },
          border: {
            left: isRtl ? undefined : { style: BorderStyle.SINGLE, size: 18, color: tpl.accentColor, space: 12 },
            right: isRtl ? { style: BorderStyle.SINGLE, size: 18, color: tpl.accentColor, space: 12 } : undefined,
          },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: tpl.softBgColor },
          children: makeWordTextRuns(sec.quote, {
            ...textOpts,
            italics: true,
            color: tpl.mutedColor,
          }),
        }),
      );
    }

    // Callout Box
    if (sec.callout?.text) {
      docChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          visuallyRightToLeft: isRtl,
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
            left: isRtl
              ? { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor }
              : { style: BorderStyle.SINGLE, size: 18, color: tpl.accentColor },
            right: isRtl
              ? { style: BorderStyle.SINGLE, size: 18, color: tpl.accentColor }
              : { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
            insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  shading: { type: ShadingType.CLEAR, color: 'auto', fill: tpl.softBgColor },
                  margins: { top: 140, bottom: 140, left: 200, right: 200 },
                  children: [
                    ...(sec.callout.title
                      ? [
                          new Paragraph({
                            bidirectional: isRtl,
                            alignment: bodyAlign,
                            spacing: { after: 60 },
                            children: makeWordTextRuns(sec.callout.title, {
                              sizeHalfPt: bodyHalfPt,
                              color: tpl.primaryColor,
                              bold: true,
                              latinFont,
                              arabicFont,
                              isRtlDoc: isRtl,
                            }),
                          }),
                        ]
                      : []),
                    new Paragraph({
                      bidirectional: isRtl,
                      alignment: bodyAlign,
                      spacing: { line: lineSpacing },
                      children: makeWordTextRuns(sec.callout.text, textOpts),
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
        new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: '' })] }),
      );
    }

    // Bullet List
    if (Array.isArray(sec.bullets) && sec.bullets.length > 0) {
      for (const bullet of sec.bullets) {
        docChildren.push(
          new Paragraph({
            bidirectional: isRtl,
            alignment: bodyAlign,
            bullet: { level: 0 },
            spacing: { after: 80, line: lineSpacing },
            children: makeWordTextRuns(bullet, textOpts),
          }),
        );
      }
      docChildren.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: '' })] }));
    }

    // Numbered List
    if (Array.isArray(sec.orderedList) && sec.orderedList.length > 0) {
      for (const item of sec.orderedList) {
        docChildren.push(
          new Paragraph({
            bidirectional: isRtl,
            alignment: bodyAlign,
            numbering: { reference: 'luna-numbered-list', level: 0 },
            spacing: { after: 80, line: lineSpacing },
            children: makeWordTextRuns(item, textOpts),
          }),
        );
      }
      docChildren.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: '' })] }));
    }

    // Embedded Image + Caption
    const imgData = resolvedImages.get(i);
    if (imgData) {
      docChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: Boolean(sec.image?.caption),
          spacing: { before: 160, after: 80 },
          children: [
            new ImageRun({
              type: imgData.kind,
              data: imgData.bytes,
              transformation: {
                width: imgData.width,
                height: imgData.height,
              },
              altText: {
                title: sec.image?.caption || sec.heading || spec.title,
                description: sec.image?.caption || sec.heading || spec.title,
                name: `image-${i + 1}`,
              },
            }),
          ],
        }),
      );
      if (sec.image?.caption) {
        docChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            bidirectional: containsArabic(sec.image.caption),
            spacing: { after: 180 },
            children: makeWordTextRuns(sec.image.caption, {
              sizeHalfPt: 18,
              color: tpl.mutedColor,
              italics: true,
              latinFont,
              arabicFont,
              isRtlDoc: isRtl,
            }),
          }),
        );
      }
    }

    // Editable Table with repeating header row
    if (sec.table && sec.table.headers.length > 0 && sec.table.rows.length > 0) {
      if (sec.table.caption) {
        docChildren.push(
          new Paragraph({
            bidirectional: isRtl,
            alignment: bodyAlign,
            keepNext: true,
            spacing: { before: 140, after: 80 },
            children: makeWordTextRuns(sec.table.caption, {
              sizeHalfPt: 19,
              color: tpl.primaryColor,
              bold: true,
              latinFont,
              arabicFont,
              isRtlDoc: isRtl,
            }),
          }),
        );
      }

      const colCount = sec.table.headers.length;
      const colWidth = Math.floor(contentWidthTwips / colCount);
      const cellBorder = {
        top: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
        left: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
        right: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor },
      };

      const headerRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: sec.table.headers.map(
          (headerText) =>
            new TableCell({
              width: { size: colWidth, type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: tpl.primaryColor },
              borders: cellBorder,
              margins: { top: 110, bottom: 110, left: 130, right: 130 },
              children: [
                new Paragraph({
                  bidirectional: isRtl || containsArabic(headerText),
                  alignment: bodyAlign,
                  children: makeWordTextRuns(headerText, {
                    sizeHalfPt: Math.max(18, bodyHalfPt - 1),
                    color: 'FFFFFF',
                    bold: true,
                    latinFont,
                    arabicFont,
                    isRtlDoc: isRtl,
                  }),
                }),
              ],
            }),
        ),
      });

      const bodyRows = sec.table.rows.map(
        (row, ri) =>
          new TableRow({
            cantSplit: true,
            children: sec.table!.headers.map(
              (_, ci) =>
                new TableCell({
                  width: { size: colWidth, type: WidthType.DXA },
                  verticalAlign: VerticalAlign.CENTER,
                  shading:
                    ri % 2 === 1
                      ? { type: ShadingType.CLEAR, color: 'auto', fill: tpl.softBgColor }
                      : undefined,
                  borders: cellBorder,
                  margins: { top: 90, bottom: 90, left: 130, right: 130 },
                  children: [
                    new Paragraph({
                      bidirectional: isRtl || containsArabic(row[ci] || ''),
                      alignment: bodyAlign,
                      children: makeWordTextRuns(row[ci] || '', {
                        sizeHalfPt: Math.max(18, bodyHalfPt - 1),
                        color: tpl.textColor,
                        latinFont,
                        arabicFont,
                        isRtlDoc: isRtl,
                      }),
                    }),
                  ],
                }),
            ),
          }),
      );

      docChildren.push(
        new Table({
          width: { size: contentWidthTwips, type: WidthType.DXA },
          columnWidths: Array(colCount).fill(colWidth),
          layout: TableLayoutType.FIXED,
          visuallyRightToLeft: isRtl,
          rows: [headerRow, ...bodyRows],
        }),
        new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: '' })] }),
      );
    }

    // Clickable Hyperlinks
    if (Array.isArray(sec.hyperlinks) && sec.hyperlinks.length > 0) {
      for (const link of sec.hyperlinks) {
        const safeUrl = safeHttpUrl(link.url);
        if (!safeUrl) continue;
        docChildren.push(
          new Paragraph({
            bidirectional: isRtl || containsArabic(link.label),
            alignment: bodyAlign,
            spacing: { after: 70 },
            children: [
              new ExternalHyperlink({
                link: safeUrl,
                children: [
                  new TextRun({
                    text: link.label || safeUrl,
                    style: 'Hyperlink',
                    color: tpl.accentColor,
                    underline: { type: 'single' },
                    size: Math.max(18, bodyHalfPt - 1),
                    rightToLeft: containsArabic(link.label),
                    font: {
                      ascii: latinFont,
                      hAnsi: latinFont,
                      cs: arabicFont,
                    },
                  }),
                ],
              }),
            ],
          }),
        );
      }
    }

    // Inline Footnotes
    if (Array.isArray(sec.footnotes) && sec.footnotes.length > 0) {
      sec.footnotes.forEach((note, ni) => {
        docChildren.push(
          new Paragraph({
            bidirectional: isRtl || containsArabic(note),
            alignment: bodyAlign,
            spacing: { before: ni === 0 ? 100 : 30, after: 30 },
            border:
              ni === 0
                ? { top: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor, space: 4 } }
                : undefined,
            children: makeWordTextRuns(`[${ni + 1}] ${note}`, {
              sizeHalfPt: 17,
              color: tpl.mutedColor,
              italics: true,
              latinFont,
              arabicFont,
              isRtlDoc: isRtl,
            }),
          }),
        );
      });
    }
  }

  // ---------- Optional Sources (Word only; excluded when empty) ----------
  if (Array.isArray(spec.sources) && spec.sources.length > 0) {
    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        bidirectional: isRtl,
        alignment: bodyAlign,
        spacing: { before: 320, after: 120 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: tpl.borderColor, space: 4 } },
        children: makeWordTextRuns(isRtl ? 'المصادر والمراجع' : 'References & Sources', {
          sizeHalfPt: Math.round(tpl.h1Size * 2),
          color: tpl.primaryColor,
          bold: true,
          latinFont,
          arabicFont,
          isRtlDoc: isRtl,
        }),
      }),
    );
    spec.sources.forEach((src, si) => {
      const safeUrl = safeHttpUrl(src.uri);
      docChildren.push(
        new Paragraph({
          bidirectional: isRtl,
          alignment: bodyAlign,
          spacing: { after: 80 },
          children: [
            ...makeWordTextRuns(`${si + 1}.  ${src.title || src.uri} — `, {
              sizeHalfPt: 19,
              color: tpl.textColor,
              latinFont,
              arabicFont,
              isRtlDoc: isRtl,
            }),
            ...(safeUrl
              ? [
                  new ExternalHyperlink({
                    link: safeUrl,
                    children: [
                      new TextRun({
                        text: safeUrl,
                        color: tpl.accentColor,
                        underline: { type: 'single' },
                        size: 18,
                      }),
                    ],
                  }),
                ]
              : []),
          ],
        }),
      );
    });
  }

  const pageBorderDef = spec.showPageBorders
    ? {
        pageBorderTop: { style: BorderStyle.SINGLE, size: 8, color: tpl.borderColor, space: 20 },
        pageBorderBottom: { style: BorderStyle.SINGLE, size: 8, color: tpl.borderColor, space: 20 },
        pageBorderLeft: { style: BorderStyle.SINGLE, size: 8, color: tpl.borderColor, space: 20 },
        pageBorderRight: { style: BorderStyle.SINGLE, size: 8, color: tpl.borderColor, space: 20 },
      }
    : undefined;

  const headerText = hideBrand ? spec.title : `LUNA AI  |  ${spec.title}`;

  const doc = new DocxDocument({
    creator: hideBrand ? spec.author || '' : spec.author || 'LUNA AI',
    title: spec.title,
    subject: spec.subtitle || spec.docType || '',
    description: spec.executiveSummary || '',
    numbering: {
      config: [
        {
          reference: 'luna-numbered-list',
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: '%1.',
              alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
              style: {
                paragraph: {
                  indent: { left: isRtl ? undefined : 540, right: isRtl ? 540 : undefined, hanging: 260 },
                },
              },
            },
          ],
        },
      ],
    },
    styles: {
      default: {
        document: {
          run: {
            font: {
              ascii: latinFont,
              hAnsi: latinFont,
              cs: arabicFont,
            },
            size: bodyHalfPt,
            color: tpl.textColor,
          },
          paragraph: {
            spacing: { line: lineSpacing },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          titlePage: Boolean(spec.includeCoverPage),
          page: {
            size: {
              width: pageDims.width,
              height: pageDims.height,
            },
            margin: {
              top: tpl.marginTwips.top,
              bottom: tpl.marginTwips.bottom,
              left: tpl.marginTwips.left,
              right: tpl.marginTwips.right,
              header: 520,
              footer: 520,
            },
            borders: pageBorderDef,
          },
        },
        headers: {
          first: new Header({ children: [] }),
          default: new Header({
            children: [
              new Paragraph({
                bidirectional: isRtl,
                alignment: isRtl ? AlignmentType.LEFT : AlignmentType.RIGHT,
                border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor, space: 4 } },
                children: makeWordTextRuns(headerText.slice(0, 80), {
                  sizeHalfPt: 16,
                  color: tpl.mutedColor,
                  latinFont,
                  arabicFont,
                  isRtlDoc: isRtl,
                }),
              }),
            ],
          }),
        },
        footers: {
          first: new Footer({ children: [] }),
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                border: { top: { style: BorderStyle.SINGLE, size: 4, color: tpl.borderColor, space: 4 } },
                children: [
                  new TextRun({
                    text: isRtl ? 'صفحة ' : 'Page ',
                    size: 17,
                    color: tpl.mutedColor,
                    font: { ascii: latinFont, cs: arabicFont },
                    rightToLeft: isRtl,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 17,
                    color: tpl.primaryColor,
                    bold: true,
                    font: { ascii: latinFont, cs: arabicFont },
                  }),
                  new TextRun({
                    text: isRtl ? ' من ' : ' / ',
                    size: 17,
                    color: tpl.mutedColor,
                    font: { ascii: latinFont, cs: arabicFont },
                    rightToLeft: isRtl,
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 17,
                    color: tpl.mutedColor,
                    font: { ascii: latinFont, cs: arabicFont },
                  }),
                ],
              }),
            ],
          }),
        },
        children: docChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const fileName = `${sanitizeFileSlug(spec.title, 'LunaAI-Document')}.docx`;
  return { blob, fileName, warnings: validation.warnings };
}

export async function generateWord(
  rawSpec: Partial<DocumentSpec>,
  customFileName?: string,
): Promise<{ fileName: string; sizeBytes: number; warnings: string[] }> {
  const { blob, fileName, warnings } = await generateWordBlob(rawSpec);
  const finalName = customFileName
    ? customFileName.toLowerCase().endsWith('.docx')
      ? customFileName
      : `${customFileName}.docx`
    : fileName;
  saveAs(blob, finalName);
  return { fileName: finalName, sizeBytes: blob.size, warnings };
}
