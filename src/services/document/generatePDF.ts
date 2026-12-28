import pdfMake from 'pdfmake/build/pdfmake';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { saveAs } from 'file-saver';
import type { DocumentSpec } from '../../types/luna';
import {
  containsArabic,
  fitImageSize,
  formatTextForPdfmake,
  getSectionParagraphs,
  isDocumentRtl,
  resolveImageToDataUrl,
  safeHttpUrl,
  sanitizeFileSlug,
} from './documentFormatter';
import {
  DOCUMENT_FONT_OPTIONS,
  getTemplateConfig,
  PAGE_DIMENSIONS_PT,
} from './documentTemplates';
import { validateAndNormalizeDocument } from './documentValidator';

let fontsInitializedPromise: Promise<void> | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchFontBase64(fontPath: string): Promise<string> {
  if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
    const res = await fetch(fontPath);
    if (!res.ok) throw new Error(`Failed to load font: ${fontPath}`);
    return arrayBufferToBase64(await res.arrayBuffer());
  }
  // Node.js fallback (for CLI / automated tests)
  const fsModule = 'node:fs';
  const pathModule = 'node:path';
  const fs = await import(/* @vite-ignore */ fsModule);
  const path = await import(/* @vite-ignore */ pathModule);
  const localPath = path.resolve(process.cwd(), 'public', fontPath.replace(/^\//, ''));
  return fs.readFileSync(localPath).toString('base64');
}

const FONT_FILES = [
  'NotoSans-Regular.ttf',
  'NotoSans-Bold.ttf',
  'NotoSans-Italic.ttf',
  'NotoSerif-Regular.ttf',
  'NotoSerif-Bold.ttf',
  'NotoSerif-Italic.ttf',
  'NotoSansArabic-Regular.ttf',
  'NotoSansArabic-Bold.ttf',
] as const;

export async function ensurePdfFontsLoaded(): Promise<void> {
  if (fontsInitializedPromise) return fontsInitializedPromise;
  fontsInitializedPromise = (async () => {
    const vfs: Record<string, string> = {};
    const entries = await Promise.all(
      FONT_FILES.map(async (file) => {
        const b64 = await fetchFontBase64(`/fonts/${file}`);
        return [file, b64] as const;
      }),
    );
    for (const [file, b64] of entries) {
      vfs[file] = b64;
    }

    const pm = pdfMake as unknown as {
      addVirtualFileSystem: (v: Record<string, string>) => void;
      addFonts: (f: Record<string, Record<string, string>>) => void;
    };
    pm.addVirtualFileSystem(vfs);
    pm.addFonts({
      NotoSans: {
        normal: 'NotoSans-Regular.ttf',
        bold: 'NotoSans-Bold.ttf',
        italics: 'NotoSans-Italic.ttf',
        bolditalics: 'NotoSans-Bold.ttf',
      },
      NotoSerif: {
        normal: 'NotoSerif-Regular.ttf',
        bold: 'NotoSerif-Bold.ttf',
        italics: 'NotoSerif-Italic.ttf',
        bolditalics: 'NotoSerif-Bold.ttf',
      },
      NotoArabic: {
        normal: 'NotoSansArabic-Regular.ttf',
        bold: 'NotoSansArabic-Bold.ttf',
        italics: 'NotoSansArabic-Regular.ttf',
        bolditalics: 'NotoSansArabic-Bold.ttf',
      },
    });
  })().catch((err) => {
    fontsInitializedPromise = null;
    throw err;
  });
  return fontsInitializedPromise;
}

const hex = (c: string) => (c.startsWith('#') ? c : `#${c}`);

export async function buildPdfDefinition(rawSpec: Partial<DocumentSpec>): Promise<{
  definition: TDocumentDefinitions;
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
  const pageSize = spec.pageSize || 'A4';
  const dims = PAGE_DIMENSIONS_PT[pageSize];
  const fontChoice =
    DOCUMENT_FONT_OPTIONS.find((f) => f.id === spec.fontFamily) || DOCUMENT_FONT_OPTIONS[0];
  const baseLatinFont = spec.fontFamily ? fontChoice.pdfLatin : tpl.pdfLatinFont;
  const basePt = spec.fontSize || tpl.defaultFontSize;
  const contentWidth = dims.width - tpl.marginPt.left - tpl.marginPt.right;
  const align: 'left' | 'right' = isRtl ? 'right' : 'left';
  const primaryHex = hex(tpl.primaryColor);
  const accentHex = hex(tpl.accentColor);
  const textHex = hex(tpl.textColor);
  const mutedHex = hex(tpl.mutedColor);
  const softBgHex = hex(tpl.softBgColor);
  const borderHex = hex(tpl.borderColor);

  const fmt = (text: string, maxW = contentWidth, fontSz = basePt) =>
    formatTextForPdfmake(text, {
      baseLatinFont,
      arabicFont: 'NotoArabic',
      maxWidthPt: maxW,
      fontSizePt: fontSz,
      isRtl,
    });

  // Pre-resolve all images in parallel
  const resolvedImages = new Map<
    number,
    { dataUrl: string; width: number; height: number }
  >();
  await Promise.allSettled(
    spec.sections.map(async (sec, idx) => {
      if (!sec.image) return;
      const img = await resolveImageToDataUrl(sec.image);
      if (!img) return;
      const fitted = fitImageSize(img.width, img.height, contentWidth - 12, 260);
      resolvedImages.set(idx, {
        dataUrl: img.dataUrl,
        width: fitted.width,
        height: fitted.height,
      });
    }),
  );

  const content: Content[] = [];
  const docBadge = hideBrand
    ? (spec.docType || tpl.badgeText).toUpperCase()
    : `LUNA AI  ·  ${(spec.docType || tpl.badgeText).toUpperCase()}`;

  // ---------- Cover Page OR Compact Header ----------
  if (spec.includeCoverPage) {
    const coverAlign: 'left' | 'right' | 'center' =
      tpl.coverStyle === 'academic-center' || tpl.coverStyle === 'classic-frame'
        ? 'center'
        : align;

    content.push({
      table: {
        widths: ['*'],
        body: [
          [
            {
              text: fmt(docBadge, contentWidth - 28, 9),
              color: '#FFFFFF',
              bold: true,
              fontSize: 9,
              alignment: coverAlign,
              margin: [14, tpl.coverStyle === 'executive-split' ? 22 : 8, 14, tpl.coverStyle === 'executive-split' ? 22 : 8],
              fillColor: tpl.coverStyle === 'executive-split' ? primaryHex : accentHex,
              border: [false, false, false, false],
            },
          ],
        ],
      },
      layout: 'noBorders',
      margin: [0, 0, 0, tpl.coverStyle === 'academic-center' ? 115 : 85],
    });

    content.push({
      text: fmt(spec.title, contentWidth, tpl.titleSize),
      fontSize: tpl.titleSize,
      bold: true,
      color: primaryHex,
      alignment: coverAlign,
      lineHeight: 1.25,
      margin: [0, 0, 0, 14],
    });

    if (spec.subtitle) {
      content.push({
        text: fmt(spec.subtitle, contentWidth, basePt + 3),
        fontSize: basePt + 3,
        color: mutedHex,
        alignment: coverAlign,
        lineHeight: 1.4,
        margin: [0, 0, 0, 22],
      });
    }

    content.push({
      canvas: [
        {
          type: 'line',
          x1: coverAlign === 'center' ? contentWidth * 0.3 : isRtl ? contentWidth * 0.72 : 0,
          y1: 0,
          x2: coverAlign === 'center' ? contentWidth * 0.7 : isRtl ? contentWidth : contentWidth * 0.28,
          y2: 0,
          lineWidth: 3,
          lineColor: accentHex,
        },
      ],
      margin: [0, 0, 0, 26],
    });

    const coverMeta: string[] = [];
    if (spec.author) coverMeta.push(`${isRtl ? 'المؤلف: ' : 'Prepared by: '}${spec.author}`);
    if (spec.organization) coverMeta.push(`${isRtl ? 'الجهة: ' : 'Organization: '}${spec.organization}`);
    if (spec.date) coverMeta.push(`${isRtl ? 'التاريخ: ' : 'Date: '}${spec.date}`);
    if (!hideBrand && coverMeta.length === 0) {
      coverMeta.push(`${isRtl ? 'أُعد بواسطة: ' : 'Prepared with: '}LUNA AI`);
    }
    for (const line of coverMeta) {
      content.push({
        text: fmt(line, contentWidth, 10.5),
        fontSize: 10.5,
        color: mutedHex,
        alignment: coverAlign,
        margin: [0, 0, 0, 5],
      });
    }

    if (spec.executiveSummary) {
      content.push({
        table: {
          widths: ['*'],
          body: [
            [
              {
                stack: [
                  {
                    text: fmt(isRtl ? 'الملخص التنفيذي' : 'EXECUTIVE SUMMARY', contentWidth - 36, 9),
                    fontSize: 9,
                    bold: true,
                    color: primaryHex,
                    alignment: align,
                    margin: [0, 0, 0, 6],
                  },
                  {
                    text: fmt(spec.executiveSummary, contentWidth - 36, basePt),
                    fontSize: basePt,
                    color: textHex,
                    alignment: align,
                    lineHeight: tpl.lineHeight,
                  },
                ],
                fillColor: softBgHex,
                border: isRtl ? [true, true, true, true] : [true, true, true, true],
                margin: [14, 12, 14, 12],
              },
            ],
          ],
        },
        layout: {
          hLineWidth: () => 0.6,
          vLineWidth: (i: number) => (isRtl ? (i === 1 ? 3.5 : 0.6) : i === 0 ? 3.5 : 0.6),
          hLineColor: () => borderHex,
          vLineColor: (i: number) => (isRtl ? (i === 1 ? accentHex : borderHex) : i === 0 ? accentHex : borderHex),
        },
        margin: [0, 36, 0, 0],
      });
    }

    content.push({ text: '', pageBreak: 'after' });
  } else {
    // Compact single-flow header
    content.push({
      text: fmt(docBadge, contentWidth, 8.5),
      fontSize: 8.5,
      bold: true,
      color: accentHex,
      alignment: align,
      margin: [0, 0, 0, 4],
    });
    content.push({
      text: fmt(spec.title, contentWidth, tpl.titleSize),
      fontSize: tpl.titleSize,
      bold: true,
      color: primaryHex,
      alignment: align,
      lineHeight: 1.2,
      margin: [0, 0, 0, spec.subtitle ? 6 : 10],
    });
    if (spec.subtitle) {
      content.push({
        text: fmt(spec.subtitle, contentWidth, basePt + 1.5),
        fontSize: basePt + 1.5,
        color: mutedHex,
        alignment: align,
        margin: [0, 0, 0, 6],
      });
    }
    const inlineMeta = [spec.author, spec.organization, spec.date].filter(Boolean).join('  ·  ');
    if (inlineMeta) {
      content.push({
        text: fmt(inlineMeta, contentWidth, 9),
        fontSize: 9,
        color: mutedHex,
        alignment: align,
        margin: [0, 0, 0, 10],
      });
    }
    content.push({
      canvas: [
        { type: 'line', x1: 0, y1: 0, x2: contentWidth, y2: 0, lineWidth: tpl.coverStyle === 'cv-header' ? 2 : 1, lineColor: accentHex },
      ],
      margin: [0, 0, 0, 14],
    });

    if (spec.executiveSummary) {
      content.push({
        table: {
          widths: ['*'],
          body: [
            [
              {
                text: fmt(spec.executiveSummary, contentWidth - 28, basePt),
                fontSize: basePt,
                color: textHex,
                alignment: align,
                lineHeight: tpl.lineHeight,
                fillColor: softBgHex,
                margin: [12, 9, 12, 9],
              },
            ],
          ],
        },
        layout: {
          hLineWidth: () => 0,
          vLineWidth: (i: number) => (isRtl ? (i === 1 ? 3 : 0) : i === 0 ? 3 : 0),
          vLineColor: () => accentHex,
        },
        margin: [0, 0, 0, 14],
      });
    }
  }

  // ---------- Table of Contents with clickable internal links ----------
  if (spec.includeTableOfContents && spec.sections.length >= 2) {
    content.push({
      text: fmt(isRtl ? 'جدول المحتويات' : 'Table of Contents', contentWidth, tpl.h1Size),
      fontSize: tpl.h1Size,
      bold: true,
      color: primaryHex,
      alignment: align,
      margin: [0, 4, 0, 10],
    });
    content.push({
      canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentWidth, y2: 0, lineWidth: 1, lineColor: borderHex }],
      margin: [0, 0, 0, 12],
    });

    spec.sections.forEach((sec, idx) => {
      if (!sec.heading) return;
      const lvl = sec.level || 1;
      const indent = lvl === 3 ? 28 : lvl === 2 ? 14 : 0;
      content.push({
        text: fmt(`${idx + 1}.  ${sec.heading}`, contentWidth - indent, basePt),
        linkToDestination: `sec_${idx}`,
        fontSize: basePt,
        bold: lvl === 1,
        color: lvl === 1 ? primaryHex : mutedHex,
        alignment: align,
        margin: [isRtl ? 0 : indent, 3, isRtl ? indent : 0, 4],
      });
    });

    content.push({ text: '', pageBreak: 'after' });
  }

  // ---------- Sections ----------
  spec.sections.forEach((sec, idx) => {
    const level = sec.level || 1;
    const headingSize = level === 3 ? tpl.h3Size : level === 2 ? tpl.h2Size : tpl.h1Size;

    if (sec.heading) {
      content.push({
        id: `sec_${idx}`,
        text: fmt(sec.heading, contentWidth, headingSize),
        fontSize: headingSize,
        bold: true,
        color: level === 1 ? primaryHex : accentHex,
        alignment: align,
        lineHeight: 1.28,
        margin: [0, level === 1 ? 18 : 12, 0, level === 1 && tpl.coverStyle !== 'minimal-rule' ? 4 : 6],
        ...(sec.pageBreakBefore && idx > 0 ? { pageBreak: 'before' as const } : {}),
      });
      if (level === 1 && tpl.coverStyle !== 'minimal-rule') {
        content.push({
          canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentWidth, y2: 0, lineWidth: 0.75, lineColor: borderHex }],
          margin: [0, 0, 0, 8],
        });
      }
    } else if (sec.pageBreakBefore && idx > 0) {
      content.push({ text: '', pageBreak: 'before' });
    }

    if (sec.subheading) {
      content.push({
        text: fmt(sec.subheading, contentWidth, tpl.h2Size),
        fontSize: tpl.h2Size,
        bold: true,
        color: mutedHex,
        alignment: align,
        margin: [0, 4, 0, 6],
      });
    }

    // Body paragraphs
    for (const para of getSectionParagraphs(sec)) {
      content.push({
        text: fmt(para, contentWidth, basePt),
        fontSize: basePt,
        color: textHex,
        alignment: align,
        lineHeight: tpl.lineHeight,
        margin: [0, 0, 0, 8],
      });
    }

    // Blockquote
    if (sec.quote) {
      content.push({
        table: {
          widths: ['*'],
          body: [
            [
              {
                text: fmt(sec.quote, contentWidth - 34, basePt),
                fontSize: basePt,
                italics: !containsArabic(sec.quote),
                color: mutedHex,
                alignment: align,
                lineHeight: tpl.lineHeight,
                fillColor: softBgHex,
                margin: [12, 8, 12, 8],
              },
            ],
          ],
        },
        layout: {
          hLineWidth: () => 0,
          vLineWidth: (i: number) => (isRtl ? (i === 1 ? 3 : 0) : i === 0 ? 3 : 0),
          vLineColor: () => accentHex,
        },
        margin: [isRtl ? 6 : 12, 6, isRtl ? 12 : 6, 10],
      });
    }

    // Callout box
    if (sec.callout?.text) {
      const stack: Content[] = [];
      if (sec.callout.title) {
        stack.push({
          text: fmt(sec.callout.title, contentWidth - 32, basePt),
          fontSize: basePt,
          bold: true,
          color: primaryHex,
          alignment: align,
          margin: [0, 0, 0, 4],
        });
      }
      stack.push({
        text: fmt(sec.callout.text, contentWidth - 32, basePt - 0.3),
        fontSize: basePt - 0.3,
        color: textHex,
        alignment: align,
        lineHeight: tpl.lineHeight,
      });
      content.push({
        unbreakable: true,
        table: {
          widths: ['*'],
          body: [[{ stack, fillColor: softBgHex, margin: [12, 10, 12, 10] }]],
        },
        layout: {
          hLineWidth: () => 0.6,
          vLineWidth: (i: number) => (isRtl ? (i === 1 ? 3 : 0.6) : i === 0 ? 3 : 0.6),
          hLineColor: () => borderHex,
          vLineColor: (i: number) => (isRtl ? (i === 1 ? accentHex : borderHex) : i === 0 ? accentHex : borderHex),
        },
        margin: [0, 6, 0, 10],
      });
    }

    // Bullet List
    if (Array.isArray(sec.bullets) && sec.bullets.length > 0) {
      if (isRtl) {
        for (const b of sec.bullets) {
          content.push({
            text: fmt(`${b}  •`, contentWidth - 14, basePt),
            fontSize: basePt,
            color: textHex,
            alignment: 'right',
            lineHeight: tpl.lineHeight,
            margin: [0, 0, 10, 4],
          });
        }
      } else {
        content.push({
          ul: sec.bullets.map((b) => ({
            text: fmt(b, contentWidth - 18, basePt),
            fontSize: basePt,
            color: textHex,
            lineHeight: tpl.lineHeight,
            margin: [0, 0, 0, 3],
          })),
          margin: [6, 2, 0, 8],
        });
      }
    }

    // Ordered List
    if (Array.isArray(sec.orderedList) && sec.orderedList.length > 0) {
      if (isRtl) {
        sec.orderedList.forEach((item, oi) => {
          content.push({
            text: fmt(`${oi + 1}.  ${item}`, contentWidth - 14, basePt),
            fontSize: basePt,
            color: textHex,
            alignment: 'right',
            lineHeight: tpl.lineHeight,
            margin: [0, 0, 10, 4],
          });
        });
      } else {
        content.push({
          ol: sec.orderedList.map((item) => ({
            text: fmt(item, contentWidth - 20, basePt),
            fontSize: basePt,
            color: textHex,
            lineHeight: tpl.lineHeight,
            margin: [0, 0, 0, 3],
          })),
          margin: [6, 2, 0, 8],
        });
      }
    }

    // Image + Caption (kept unbreakable together)
    const img = resolvedImages.get(idx);
    if (img) {
      const figStack: Content[] = [
        {
          image: img.dataUrl,
          width: img.width,
          alignment: 'center',
        },
      ];
      if (sec.image?.caption) {
        figStack.push({
          text: fmt(sec.image.caption, contentWidth - 20, 8.8),
          fontSize: 8.8,
          italics: !containsArabic(sec.image.caption),
          color: mutedHex,
          alignment: 'center',
          margin: [0, 5, 0, 0],
        });
      }
      content.push({
        unbreakable: true,
        stack: figStack,
        margin: [0, 8, 0, 12],
      });
    }

    // Tables that cleanly repeat headers across page breaks
    if (sec.table && sec.table.headers.length > 0 && sec.table.rows.length > 0) {
      if (sec.table.caption) {
        content.push({
          text: fmt(sec.table.caption, contentWidth, basePt - 0.5),
          fontSize: basePt - 0.5,
          bold: true,
          color: primaryHex,
          alignment: align,
          margin: [0, 6, 0, 4],
        });
      }

      const headers = isRtl ? [...sec.table.headers].reverse() : sec.table.headers;
      const rows = isRtl ? sec.table.rows.map((r) => [...r].reverse()) : sec.table.rows;
      const colW = contentWidth / headers.length - 12;

      const body: TableCell[][] = [
        headers.map((h) => ({
          text: fmt(h, colW, basePt - 0.7),
          bold: true,
          fontSize: basePt - 0.7,
          color: '#FFFFFF',
          fillColor: primaryHex,
          alignment: align,
          margin: [6, 6, 6, 6] as [number, number, number, number],
        })),
        ...rows.map((r, ri) =>
          headers.map((_, ci) => ({
            text: fmt(r[ci] || '', colW, basePt - 0.8),
            fontSize: basePt - 0.8,
            color: textHex,
            fillColor: ri % 2 === 1 ? softBgHex : '#FFFFFF',
            alignment: align,
            margin: [6, 5, 6, 5] as [number, number, number, number],
          })),
        ),
      ];

      content.push({
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: headers.map(() => `${(100 / headers.length).toFixed(2)}%`),
          body,
        },
        layout: {
          hLineWidth: () => 0.5,
          vLineWidth: () => 0.5,
          hLineColor: () => borderHex,
          vLineColor: () => borderHex,
        },
        margin: [0, 4, 0, 12],
      });
    }

    // Clickable Hyperlinks
    if (Array.isArray(sec.hyperlinks) && sec.hyperlinks.length > 0) {
      for (const link of sec.hyperlinks) {
        const safeUrl = safeHttpUrl(link.url);
        if (!safeUrl) continue;
        content.push({
          text: fmt(link.label || safeUrl, contentWidth, basePt - 0.5),
          link: safeUrl,
          color: accentHex,
          decoration: 'underline',
          fontSize: basePt - 0.5,
          alignment: align,
          margin: [0, 1, 0, 3],
        });
      }
    }

    // Inline Footnotes
    if (Array.isArray(sec.footnotes) && sec.footnotes.length > 0) {
      content.push({
        canvas: [{ type: 'line', x1: isRtl ? contentWidth * 0.65 : 0, y1: 0, x2: isRtl ? contentWidth : contentWidth * 0.35, y2: 0, lineWidth: 0.5, lineColor: borderHex }],
        margin: [0, 6, 0, 3],
      });
      sec.footnotes.forEach((note, ni) => {
        content.push({
          text: fmt(`[${ni + 1}] ${note}`, contentWidth, 8.2),
          fontSize: 8.2,
          color: mutedHex,
          alignment: align,
          margin: [0, 0, 0, 2],
        });
      });
    }
  });

  // Optional references (only when provided)
  if (Array.isArray(spec.sources) && spec.sources.length > 0) {
    content.push({
      text: fmt(isRtl ? 'المصادر والمراجع' : 'References & Sources', contentWidth, tpl.h1Size),
      fontSize: tpl.h1Size,
      bold: true,
      color: primaryHex,
      alignment: align,
      margin: [0, 18, 0, 6],
    });
    content.push({
      canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentWidth, y2: 0, lineWidth: 0.75, lineColor: borderHex }],
      margin: [0, 0, 0, 8],
    });
    spec.sources.forEach((src, si) => {
      const safeUrl = safeHttpUrl(src.uri);
      content.push({
        text: fmt(`${si + 1}. ${src.title || src.uri}`, contentWidth, basePt - 0.8),
        link: safeUrl || undefined,
        color: safeUrl ? accentHex : textHex,
        fontSize: basePt - 0.8,
        alignment: align,
        margin: [0, 0, 0, 4],
      });
    });
  }

  const headerLabel = hideBrand ? spec.title : `LUNA AI  |  ${spec.title}`;

  const definition: TDocumentDefinitions = {
    pageSize,
    pageMargins: [tpl.marginPt.left, tpl.marginPt.top, tpl.marginPt.right, tpl.marginPt.bottom],
    info: {
      title: spec.title,
      author: hideBrand ? spec.author || '' : spec.author || 'LUNA AI',
      subject: spec.subtitle || spec.docType || '',
      creator: hideBrand ? '' : 'LUNA AI Document Engine',
      producer: hideBrand ? '' : 'LUNA AI',
    },
    background: spec.showPageBorders
      ? (_currentPage, pageSizeObj) => ({
          canvas: [
            {
              type: 'rect',
              x: 24,
              y: 24,
              w: pageSizeObj.width - 48,
              h: pageSizeObj.height - 48,
              lineWidth: 0.8,
              lineColor: borderHex,
            },
          ],
        })
      : undefined,
    header: (currentPage) => {
      if (spec.includeCoverPage && currentPage === 1) return { text: '' };
      return {
        columns: [
          {
            text: fmt(headerLabel.slice(0, 76), contentWidth, 8),
            fontSize: 8,
            color: mutedHex,
            alignment: isRtl ? 'left' : 'right',
          },
        ],
        margin: [tpl.marginPt.left, 24, tpl.marginPt.right, 0],
      };
    },
    footer: (currentPage, pageCount) => {
      if (spec.includeCoverPage && currentPage === 1) return { text: '' };
      return {
        stack: [
          {
            canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentWidth, y2: 0, lineWidth: 0.4, lineColor: borderHex }],
            margin: [0, 0, 0, 6],
          },
          {
            text: fmt(
              isRtl ? `صفحة ${currentPage} من ${pageCount}` : `Page ${currentPage} / ${pageCount}`,
              contentWidth,
              8.5,
            ),
            fontSize: 8.5,
            color: mutedHex,
            alignment: 'center',
          },
        ],
        margin: [tpl.marginPt.left, 8, tpl.marginPt.right, 0],
      };
    },
    content,
    defaultStyle: {
      font: baseLatinFont,
      fontSize: basePt,
      color: textHex,
      lineHeight: tpl.lineHeight,
    },
  };

  const fileName = `${sanitizeFileSlug(spec.title, 'LunaAI-Document')}.pdf`;
  return { definition, fileName, warnings: validation.warnings };
}

export async function generatePDFBlob(rawSpec: Partial<DocumentSpec>): Promise<{
  blob: Blob;
  fileName: string;
  warnings: string[];
}> {
  await ensurePdfFontsLoaded();
  const { definition, fileName, warnings } = await buildPdfDefinition(rawSpec);
  const pdfDoc = pdfMake.createPdf(definition) as unknown as {
    getBlob: () => Promise<Blob>;
    getBuffer?: () => Promise<Uint8Array>;
  };
  let blob: Blob;
  if (typeof pdfDoc.getBlob === 'function') {
    blob = await pdfDoc.getBlob();
  } else if (typeof pdfDoc.getBuffer === 'function') {
    const buf = await pdfDoc.getBuffer();
    blob = new Blob([new Uint8Array(buf)], { type: 'application/pdf' });
  } else {
    throw new Error('PDF engine did not return a downloadable Blob.');
  }
  return { blob, fileName, warnings };
}

export async function generatePDF(
  rawSpec: Partial<DocumentSpec>,
  customFileName?: string,
): Promise<{ fileName: string; sizeBytes: number; warnings: string[] }> {
  const { blob, fileName, warnings } = await generatePDFBlob(rawSpec);
  const finalName = customFileName
    ? customFileName.toLowerCase().endsWith('.pdf')
      ? customFileName
      : `${customFileName}.pdf`
    : fileName;
  saveAs(blob, finalName);
  return { fileName: finalName, sizeBytes: blob.size, warnings };
}
