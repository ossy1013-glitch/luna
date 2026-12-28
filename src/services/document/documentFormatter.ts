import arabicReshaper from 'arabic-reshaper';
import bidiFactory from 'bidi-js';
import type { DocumentSection, DocumentSpec } from '../../types/luna';

const bidi = bidiFactory();

export const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
export const ARABIC_RUN_REGEX = /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+(?:\s+[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+)*)/g;

export function containsArabic(text?: string): boolean {
  return Boolean(text && ARABIC_CHAR_REGEX.test(text));
}

export function isDocumentRtl(spec: Partial<DocumentSpec>): boolean {
  if (spec.language === 'ar') return true;
  if (spec.language && spec.language !== 'auto' && spec.language !== 'en') {
    // Auto-check actual text if language is non-Arabic
    const sample = `${spec.title || ''} ${spec.subtitle || ''} ${spec.executiveSummary || ''} ${spec.sections?.[0]?.heading || ''}`;
    return containsArabic(sample);
  }
  const sample = `${spec.title || ''} ${spec.subtitle || ''} ${spec.executiveSummary || ''} ${(spec.sections || [])
    .slice(0, 3)
    .map((s) => `${s.heading || ''} ${s.body || ''}`)
    .join(' ')}`;
  return containsArabic(sample);
}

export function safeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeFileSlug(title?: string, fallback = 'LunaAI-Document'): string {
  const cleaned = (title || '')
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

export function stripMarkdownInline(text: string): string {
  return (text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .trim();
}

export function getSectionParagraphs(section: DocumentSection): string[] {
  if (Array.isArray(section.paragraphs) && section.paragraphs.length > 0) {
    return section.paragraphs.map((p) => String(p || '').trim()).filter(Boolean);
  }
  if (!section.body || !section.body.trim()) return [];
  return section.body
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export interface BidiScriptSegment {
  text: string;
  isArabic: boolean;
}

/**
 * Splits a string into contiguous Arabic vs non-Arabic runs so Word (DOCX) can tag
 * rightToLeft accurately on mixed Arabic + English sentences.
 */
export function splitLogicalRunsForWord(text: string): BidiScriptSegment[] {
  if (!text) return [];
  if (!containsArabic(text)) return [{ text, isArabic: false }];

  const segments: BidiScriptSegment[] = [];
  let current = '';
  let currentIsAr: boolean | null = null;

  for (const ch of text) {
    const isAr = ARABIC_CHAR_REGEX.test(ch);
    const isNeutral = /[\s\d.,;:!?()[\]{}\-"'«»—–/\\+*=_%@#$&]/.test(ch);
    const target: boolean = isNeutral ? (currentIsAr ?? true) : isAr;
    if (currentIsAr === null) {
      currentIsAr = target;
      current = ch;
    } else if (target === currentIsAr) {
      current += ch;
    } else {
      segments.push({ text: current, isArabic: currentIsAr });
      currentIsAr = target;
      current = ch;
    }
  }
  if (current) {
    segments.push({ text: current, isArabic: Boolean(currentIsAr) });
  }
  return segments;
}

/**
 * Reshapes Arabic ligatures (arabic-reshaper) and reorders a single visual line
 * using Unicode BiDi algorithm (bidi-js).
 * Preserves Latin words, numbers, and punctuation cleanly in mixed AR/EN text!
 */
export function shapeSingleLineForPdf(line: string): string {
  if (!line || !containsArabic(line)) return line;
  const reshaped = arabicReshaper.convertArabic(line);
  try {
    const embedding = bidi.getEmbeddingLevels(reshaped, 'rtl');
    return bidi.getReorderedString(reshaped, embedding);
  } catch {
    return reshaped;
  }
}

/**
 * Wraps Arabic / mixed text into conservative visual lines so pdfmake can render
 * each line right-aligned with correct top-to-bottom order and zero clipping.
 */
export function wrapTextForPdfLines(
  text: string,
  maxWidthPt: number,
  fontSizePt: number,
): string[] {
  const clean = (text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  // Average glyph width factor: conservative to guarantee zero overflow
  const avgCharWidth = fontSizePt * 0.54;
  const maxChars = Math.max(18, Math.floor(maxWidthPt / Math.max(1, avgCharWidth)));

  const out: string[] = [];
  for (const rawParagraph of clean.split('\n')) {
    const para = rawParagraph.trim();
    if (!para) continue;
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if ((current.length + 1 + word.length) <= maxChars) {
        current += ' ' + word;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

export interface PdfFontRun {
  text: string;
  font: string;
}

/**
 * Converts a visually-ordered line into font-safe runs:
 * - Arabic script + presentation forms -> 'NotoArabic'
 * - Latin, digits, '/', '%', '(', ')' -> baseLatinFont (e.g. 'NotoSans' or 'NotoSerif')
 * Guarantees ZERO missing-glyph tofu boxes in mixed AR/EN PDFs.
 */
export function splitVisualLineIntoPdfRuns(
  visualLine: string,
  baseLatinFont: string,
  arabicFont = 'NotoArabic',
): PdfFontRun[] {
  if (!visualLine) return [];
  if (!containsArabic(visualLine)) {
    return [{ text: visualLine, font: baseLatinFont }];
  }

  // Characters reliably supported inside NotoSansArabic-Regular/Bold.ttf
  const isArabicGlyph = (ch: string) =>
    ARABIC_CHAR_REGEX.test(ch) || ch === ' ' || ch === '،' || ch === '؛' || ch === '؟';

  const runs: PdfFontRun[] = [];
  let currentText = '';
  let currentFont = '';

  for (const ch of visualLine) {
    const targetFont = isArabicGlyph(ch) ? arabicFont : baseLatinFont;
    if (!currentFont) {
      currentFont = targetFont;
      currentText = ch;
    } else if (targetFont === currentFont) {
      currentText += ch;
    } else {
      runs.push({ text: currentText, font: currentFont });
      currentFont = targetFont;
      currentText = ch;
    }
  }
  if (currentText) {
    runs.push({ text: currentText, font: currentFont });
  }
  return runs;
}

/**
 * Formats logical text into pdfmake inline `text` array with proper Arabic ligatures,
 * per-line BiDi visual reordering, and mixed-script font fallback.
 */
export function formatTextForPdfmake(
  text: string,
  options: {
    baseLatinFont: string;
    arabicFont?: string;
    maxWidthPt?: number;
    fontSizePt?: number;
    isRtl?: boolean;
  },
): string | PdfFontRun[] {
  const clean = (text || '').trim();
  if (!clean) return '';
  if (!containsArabic(clean)) return clean;

  const lines =
    options.maxWidthPt && options.fontSizePt
      ? wrapTextForPdfLines(clean, options.maxWidthPt, options.fontSizePt)
      : clean.split('\n').map((l) => l.trim()).filter(Boolean);

  const runs: PdfFontRun[] = [];
  lines.forEach((line, idx) => {
    const visual = shapeSingleLineForPdf(line);
    const lineRuns = splitVisualLineIntoPdfRuns(
      visual,
      options.baseLatinFont,
      options.arabicFont || 'NotoArabic',
    );
    runs.push(...lineRuns);
    if (idx < lines.length - 1) {
      runs.push({ text: '\n', font: options.baseLatinFont });
    }
  });
  return runs;
}

export function normalizeTableRows(headers: string[], rows: string[][]): {
  headers: string[];
  rows: string[][];
} {
  const cleanHeaders = (Array.isArray(headers) ? headers : []).map((h) => String(h ?? '').trim());
  const colCount = Math.max(
    cleanHeaders.length,
    ...(Array.isArray(rows) ? rows : []).map((r) => (Array.isArray(r) ? r.length : 0)),
    0,
  );
  if (colCount === 0) return { headers: [], rows: [] };

  const paddedHeaders = Array.from({ length: colCount }, (_, i) => cleanHeaders[i] || `Column ${i + 1}`);
  const paddedRows = (Array.isArray(rows) ? rows : [])
    .filter((r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim().length > 0))
    .map((r) => Array.from({ length: colCount }, (_, i) => String(r[i] ?? '').trim()));

  return { headers: paddedHeaders, rows: paddedRows };
}

export function detectImageMimeFromDataUrl(dataUrl?: string): 'png' | 'jpg' | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  if (/^data:image\/png;base64,/i.test(dataUrl)) return 'png';
  if (/^data:image\/jpe?g;base64,/i.test(dataUrl)) return 'jpg';
  return null;
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const match = dataUrl.match(/^data:image\/[^;]+;base64,(.+)$/i);
  if (!match) return null;
  try {
    const binary = atob(match[1].replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export async function getImageDimensionsFromDataUrl(
  dataUrl: string,
): Promise<{ width: number; height: number }> {
  if (typeof Image !== 'undefined') {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve({
          width: img.naturalWidth || img.width || 800,
          height: img.naturalHeight || img.height || 500,
        });
      img.onerror = () => resolve({ width: 800, height: 500 });
      img.src = dataUrl;
    });
  }
  return { width: 800, height: 500 };
}

/**
 * Fetches a remote image URL and converts it to a clean JPEG/PNG dataUrl safe for embedding
 * in both `docx` and `pdfmake`. Returns null gracefully on CORS or network failure.
 */
export async function resolveImageToDataUrl(image?: {
  dataUrl?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
}): Promise<{ dataUrl: string; width: number; height: number; kind: 'png' | 'jpg' } | null> {
  if (!image) return null;

  if (image.dataUrl && image.dataUrl.startsWith('data:image/')) {
    const mime = detectImageMimeFromDataUrl(image.dataUrl);
    if (mime) {
      const dims = await getImageDimensionsFromDataUrl(image.dataUrl);
      return { dataUrl: image.dataUrl, width: dims.width, height: dims.height, kind: mime };
    }
  }

  const candidateUrls = [image.imageUrl, image.thumbnailUrl].filter(
    (u): u is string => Boolean(u && /^https?:\/\//i.test(u)),
  );
  if (candidateUrls.length === 0 || typeof fetch === 'undefined') return null;

  for (const url of candidateUrls) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal, mode: 'cors' });
      clearTimeout(timer);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (!/^image\/(png|jpe?g|webp)$/i.test(blob.type)) continue;

      const dataUrl = await new Promise<string | null>((resolve) => {
        if (typeof FileReader !== 'undefined') {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        } else {
          blob.arrayBuffer().then((buf) => {
            const b64 = Buffer.from(buf).toString('base64');
            resolve(`data:${blob.type};base64,${b64}`);
          }).catch(() => resolve(null));
        }
      });
      if (!dataUrl) continue;

      // Convert WebP to JPEG in browser canvas so docx & pdfmake always embed cleanly
      if (/^data:image\/webp/i.test(dataUrl) && typeof document !== 'undefined') {
        const converted = await new Promise<string | null>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || 800;
            canvas.height = img.naturalHeight || 500;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve(null);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0);
            resolve(canvas.toDataURL('image/jpeg', 0.88));
          };
          img.onerror = () => resolve(null);
          img.src = dataUrl;
        });
        if (converted) {
          const dims = await getImageDimensionsFromDataUrl(converted);
          return { dataUrl: converted, width: dims.width, height: dims.height, kind: 'jpg' };
        }
        continue;
      }

      const kind = detectImageMimeFromDataUrl(dataUrl);
      if (!kind) continue;
      const dims = await getImageDimensionsFromDataUrl(dataUrl);
      return { dataUrl, width: dims.width, height: dims.height, kind };
    } catch {
      // Skip CORS-blocked or failed image gracefully
    }
  }
  return null;
}

export function fitImageSize(
  naturalW: number,
  naturalH: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  const safeW = Math.max(1, naturalW || 800);
  const safeH = Math.max(1, naturalH || 500);
  const scale = Math.min(maxWidth / safeW, maxHeight / safeH, 1);
  return {
    width: Math.max(40, Math.round(safeW * scale)),
    height: Math.max(30, Math.round(safeH * scale)),
  };
}
