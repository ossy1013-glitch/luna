import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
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
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';

export interface EdgeDocumentSection {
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

export interface EdgeDocumentSpec {
  title: string;
  subtitle?: string;
  author?: string;
  language?: string;
  docType?: string;
  executiveSummary?: string;
  hideLunaBranding?: boolean;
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
  imageDataUrl?: string;
  imageCaption?: string;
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
  if (bytes.length < 100 || bytes.length > 3_500_000) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] || 0) << 8) | (bytes[offset + 1] || 0);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] || 0) << 24) >>> 0) +
    ((bytes[offset + 1] || 0) << 16) +
    ((bytes[offset + 2] || 0) << 8) +
    (bytes[offset + 3] || 0)
  );
}

function getEdgeImageDimensions(bytes: Uint8Array, kind: 'jpg' | 'png'): { width: number; height: number } {
  try {
    if (kind === 'png' && bytes.length >= 24) {
      const width = readUint32BE(bytes, 16);
      const height = readUint32BE(bytes, 20);
      if (width > 0 && height > 0) return { width, height };
    } else if (kind === 'jpg' && bytes.length > 4) {
      let offset = 2;
      while (offset + 8 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = bytes[offset + 1];
        if (marker === 0xd8 || marker === 0xd9) {
          offset += 2;
          continue;
        }
        const segLen = readUint16BE(bytes, offset + 2);
        if (
          marker >= 0xc0 &&
          marker <= 0xcf &&
          marker !== 0xc4 &&
          marker !== 0xc8 &&
          marker !== 0xcc &&
          offset + 9 <= bytes.length
        ) {
          const height = readUint16BE(bytes, offset + 5);
          const width = readUint16BE(bytes, offset + 7);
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

function parseEdgeImageDataUrl(dataUrl?: string): { bytes: Uint8Array; kind: 'jpg' | 'png' } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  try {
    const clean = match[2].replace(/\s+/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const kind = detectImageKind(bytes);
    if (!kind) return null;
    return { bytes, kind };
  } catch {
    return null;
  }
}

function fitEdgeSize(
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

function sanitizeEdgeCaption(raw: string, fallback: string): string {
  const cleaned = (raw || '')
    .replace(/^File:/i, '')
    .replace(/\.(jpe?g|png|webp|gif|svg|tiff?)$/i, '')
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || fallback).slice(0, 88);
}

async function fetchRasterImageBytes(
  primaryUrl: string,
  fallbackUrl?: string,
): Promise<{ bytes: Uint8Array; kind: 'jpg' | 'png' } | null> {
  const urls = [primaryUrl, fallbackUrl].filter((u): u is string => Boolean(u && isSafePublicUrl(u)));
  for (const url of urls) {
    try {
      const isWikimedia = /wikimedia\.org|wikipedia\.org/i.test(url);
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3600),
        headers: {
          'User-Agent': isWikimedia
            ? 'LunaDocumentStudio/1.0 (https://luna-ai.local; document-images)'
            : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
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

const EDGE_IMAGE_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'this', 'that', 'these', 'those', 'into', 'over', 'under', 'about', 'through', 'between', 'after', 'before', 'during', 'without', 'within', 'more', 'most', 'some', 'such', 'all', 'any', 'both', 'each', 'other', 'new', 'old', 'high', 'low', 'best', 'top', 'key', 'how', 'why', 'what', 'when', 'where', 'who', 'your', 'our', 'their', 'can', 'will', 'would', 'should', 'could', 'may', 'might', 'must', 'also', 'very', 'just', 'only', 'than', 'then', 'not', 'no', 'yes', 'using', 'used', 'based', 'across', 'per', 'vs', 'versus',
  'pdf', 'docx', 'doc', 'word', 'document', 'report', 'reports', 'guide', 'handbook', 'manual', 'overview', 'analysis', 'introduction', 'intro', 'conclusion', 'conclusions', 'summary', 'executive', 'abstract', 'future', 'outlook', 'forecast', 'trend', 'trends', 'impact', 'strategy', 'strategies', 'strategic', 'global', 'world', 'modern', 'market', 'markets', 'system', 'systems', 'process', 'management', 'development', 'review', 'study', 'plan', 'planning', 'proposal', 'whitepaper', 'brief', 'article', 'paper', 'essay', 'presentation', 'slide', 'slides', 'pptx', 'luna', 'ai', 'remove', 'erase', 'delete', 'hide', 'branding', 'header', 'logo', 'watermark', 'generate', 'create', 'make', 'write', 'build', 'prepare', 'draft', 'professional', 'comprehensive', 'detailed', 'complete', 'benefits', 'challenge', 'challenges', 'risk', 'risks', 'opportunity', 'opportunities', 'recommendation', 'recommendations', 'takeaway', 'takeaways', 'next', 'step', 'steps', 'methodology', 'framework', 'model', 'case', 'example', 'feature', 'features', 'factor', 'factors', 'role', 'value', 'growth', 'cost', 'pricing', 'budget', 'timeline', 'roadmap', 'phase', 'implementation', 'section', 'chapter', 'part', 'page', 'data', 'metric', 'metrics', 'chart', 'table', 'figure', 'background', 'context', 'history', 'current', 'state', 'policy', 'regulation', 'economics', 'economic', 'financial', 'finance', 'business', 'industry', 'sector', 'technology', 'technologies', 'tech', 'innovation', 'solution', 'solutions', 'application', 'performance', 'quality', 'safety', 'security', 'efficiency', 'sustainability', 'sustainable', 'comparison', 'compare', 'appendix', 'glossary', 'faq', 'sources', 'references', 'citations', 'bibliography', 'insight', 'perspective', 'adoption', 'transformation', 'digital',
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي', 'ما', 'لا', 'أن', 'إن', 'أو', 'ثم', 'بين', 'كل', 'بعض', 'غير', 'حول', 'تقرير', 'ملف', 'مستند', 'وورد', 'مقدمة', 'خاتمة', 'ملخص', 'تنفيذي', 'نظرة', 'عامة', 'تحليل', 'دراسة', 'خطة', 'استراتيجية', 'توصيات', 'تحديات', 'مخاطر', 'فوائد', 'مستقبل', 'توقعات', 'المصادر', 'المراجع', 'بدون', 'لونا', 'ازالة', 'إزالة', 'امسح', 'انشئ', 'أنشئ', 'اعمل', 'اكتب', 'قسم', 'الفصل',
]);

function normalizeEdgeKeyword(word: string): string {
  let w = word.toLowerCase().trim();
  if (/^[\u0600-\u06FF]{4,}$/.test(w) && w.startsWith('ال')) w = w.slice(2);
  if (/^[a-z]{5,}$/.test(w)) {
    if (w.endsWith('ies')) w = w.slice(0, -3) + 'y';
    else if (w.endsWith('ses') || w.endsWith('xes') || w.endsWith('zes') || w.endsWith('ches') || w.endsWith('shes')) {
      w = w.slice(0, -2);
    } else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
      w = w.slice(0, -1);
    }
  }
  return w;
}

function extractEdgeTopicKeywords(text: string): string[] {
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !EDGE_IMAGE_STOPWORDS.has(t));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    const norm = normalizeEdgeKeyword(t);
    if (norm.length < 3 || EDGE_IMAGE_STOPWORDS.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

function isAbstractEdgeSection(heading?: string): boolean {
  const h = (heading || '').trim().replace(/^\d+[\s.)\-:]*/, '').trim();
  if (!h) return true;
  return /^(sources|references|citations|bibliography|appendix|glossary|faq|legal|disclaimer|acknowledgements?|index|contents|table of contents|executive summary|summary|key takeaways|takeaways|conclusion|conclusions|next steps|recommendations?|implementation(?: plan| roadmap)?|roadmap|timeline|budget|pricing|cost breakdown|financial(?: model| projections?| summary)?|risks?(?: &| and)? mitigation|challenges?(?: &| and)? risks?|methodology|limitations?|policy recommendations?|action plan|key metrics|kpi|summary & outlook|final thoughts|المصادر|المراجع|الملخص|الملخص التنفيذي|الخاتمة|الخلاصة|التوصيات|الخطوات القادمة|الجدول الزمني|الميزانية|التكاليف|المخاطر|التحديات|المنهجية|الملحق)$/i.test(
    h,
  );
}

function countEdgeKeywordHits(keywords: string[], textNormalized: string): number {
  if (keywords.length === 0 || !textNormalized) return 0;
  const words = new Set(
    textNormalized
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .map(normalizeEdgeKeyword),
  );
  let hits = 0;
  for (const kw of keywords) {
    if (words.has(kw)) {
      hits++;
    } else if (kw.length >= 5) {
      for (const w of words) {
        if (w.length >= 5 && (w.startsWith(kw) || kw.startsWith(w))) {
          hits++;
          break;
        }
      }
    }
  }
  return hits;
}

function stripEdgeHtml(raw: string): string {
  return (raw || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}

async function searchEdgeWikimediaImages(
  rawQuery: string,
  limit = 6,
  topicContext?: string,
): Promise<Array<{ title: string; imageUrl: string; thumbnailUrl?: string; sourceUrl?: string }>> {
  const topicForRelevance = (topicContext || rawQuery).trim();
  const topicKeywords = extractEdgeTopicKeywords(topicForRelevance);
  const queryKeywords = extractEdgeTopicKeywords(rawQuery);
  const searchTerms = queryKeywords.length > 0 ? [...queryKeywords.slice(0, 4)] : [...topicKeywords.slice(0, 4)];
  for (const tk of topicKeywords.slice(0, 2)) {
    if (!searchTerms.includes(tk) && searchTerms.length < 5) searchTerms.unshift(tk);
  }
  const effectiveSearch = searchTerms.join(' ').trim();
  if (!effectiveSearch || effectiveSearch.length < 2 || topicKeywords.length === 0) return [];

  try {
    const endpoint =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
      `&gsrnamespace=6&gsrlimit=${Math.min(18, Math.max(8, limit * 3))}` +
      `&gsrsearch=${encodeURIComponent(`${effectiveSearch} filetype:bitmap`)}` +
      `&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=960&format=json&origin=*`;
    const res = await fetch(endpoint, {
      signal: AbortSignal.timeout(3800),
      headers: {
        'User-Agent': 'LunaDocumentStudio/1.0 (https://luna-ai.local; document-images)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            index?: number;
            imageinfo?: Array<{
              url?: string;
              thumburl?: string;
              mime?: string;
              width?: number;
              height?: number;
              descriptionurl?: string;
              extmetadata?: {
                ImageDescription?: { value?: string };
                Categories?: { value?: string };
                ObjectName?: { value?: string };
              };
            }>;
          }
        >;
      };
    };
    const pages = Object.values(data.query?.pages || {}).sort((a, b) => (a.index || 999) - (b.index || 999));
    const scored: Array<{ score: number; item: { title: string; imageUrl: string; thumbnailUrl?: string; sourceUrl?: string } }> = [];
    const seen = new Set<string>();
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      if (!info) continue;
      const mime = (info.mime || '').toLowerCase();
      if (mime !== 'image/jpeg' && mime !== 'image/png') continue;
      const w = Number(info.width || 0);
      const h = Number(info.height || 0);
      if (w < 400 || h < 250) continue;
      const ratio = w / Math.max(1, h);
      if (ratio > 2.4 || ratio < 0.55) continue;
      const candidate = (info.thumburl || info.url || '').trim();
      if (!isSafePublicUrl(candidate)) continue;

      const objectName = stripEdgeHtml(info.extmetadata?.ObjectName?.value || '');
      const description = stripEdgeHtml(info.extmetadata?.ImageDescription?.value || '').slice(0, 400);
      const categories = stripEdgeHtml(info.extmetadata?.Categories?.value || '').replace(/\|/g, ' ').slice(0, 400);
      const combinedTitle = `${p.title || ''} ${objectName}`.trim();

      if (
        /(^|[\s_\-/.,()])(logo|icon|favicon|flag[\s_]+of|coat[\s_]+of[\s_]+arms|blank[\s_]+map|locator[\s_]+map|map[\s_]+of|stub|symbol|pictogram|emblem|seal[\s_]+of|stamp|coin|banknote|wordmark|signature|diagram|flowchart|infographic|screenshot|book[\s_]+cover|magazine[\s_]+cover|newspaper|manuscript|receipt|ticket|brochure|flyer|poster|certificate|diploma|plaque|gravestone|tombstone|cemetery|caricature|cartoon|comic|clipart|placeholder|commons-logo|wiki)([\s_\-/.,()\d]|$)/i.test(
          `${combinedTitle} ${candidate} ${description.slice(0, 140)} ${categories.slice(0, 180)}`,
        )
      ) {
        continue;
      }

      const titleClean = sanitizeEdgeCaption(combinedTitle, '').toLowerCase();
      const fullText = `${titleClean} ${description} ${categories}`.toLowerCase();
      const topicHasArabic = /[\u0600-\u06FF]/.test(topicForRelevance || '');
      const queryHasArabic = /[\u0600-\u06FF]/.test(effectiveSearch || '');
      const activeTopicKeywords =
        topicHasArabic !== queryHasArabic && queryKeywords.length > 0 ? queryKeywords : topicKeywords;
      const topicTitleHits = countEdgeKeywordHits(activeTopicKeywords, titleClean);
      const topicAllHits = countEdgeKeywordHits(activeTopicKeywords, fullText);
      const queryTitleHits = countEdgeKeywordHits(queryKeywords, titleClean);
      const queryAllHits = countEdgeKeywordHits(queryKeywords, fullText);
      if (topicAllHits === 0) continue;

      const hasMeta = Boolean(description || categories);
      const score =
        topicTitleHits * 3 +
        Math.max(0, topicAllHits - topicTitleHits) * 1.5 +
        queryTitleHits * 2 +
        Math.max(0, queryAllHits - queryTitleHits) * 1;
      if (activeTopicKeywords.length >= 2) {
        if (hasMeta) {
          if (!((topicTitleHits >= 1 && (topicAllHits >= 2 || queryAllHits >= 2)) || (topicAllHits >= 2 && queryAllHits >= 1))) {
            continue;
          }
        } else if (topicTitleHits < 1 || (topicTitleHits < 2 && queryTitleHits < 2)) {
          continue;
        }
      } else if (topicTitleHits < 1 && (!hasMeta || topicAllHits < 1)) {
        continue;
      }
      if (queryKeywords.length >= 2 && queryAllHits === 0 && topicTitleHits < 2) continue;
      if (score < 3) continue;

      const key = candidate.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      scored.push({
        score,
        item: {
          title: sanitizeEdgeCaption(objectName || p.title || '', effectiveSearch),
          imageUrl: candidate,
          thumbnailUrl: isSafePublicUrl(info.thumburl || '') ? info.thumburl : undefined,
          sourceUrl: info.descriptionurl && isSafePublicUrl(info.descriptionurl) ? info.descriptionurl : undefined,
        },
      });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.item);
  } catch {
    return [];
  }
}

interface ResolvedEdgeImage {
  bytes: Uint8Array;
  kind: 'jpg' | 'png';
  width: number;
  height: number;
  caption: string;
}

async function resolveEdgeSectionImages(spec: EdgeDocumentSpec): Promise<Map<number, ResolvedEdgeImage>> {
  const map = new Map<number, ResolvedEdgeImage>();
  const sections = Array.isArray(spec.sections) ? spec.sections : [];
  if (sections.length === 0) return map;
  const isSource = (h?: string) => /sources|references|citations|bibliography|المصادر|المراجع/i.test(h || '');

  const remote: Array<{ idx: number; imageUrl: string; thumbnailUrl?: string; caption: string }> = [];
  sections.forEach((sec, idx) => {
    if (!sec || isSource(sec.heading)) return;
    const uploaded = parseEdgeImageDataUrl(sec.image?.dataUrl);
    if (uploaded) {
      const dims = getEdgeImageDimensions(uploaded.bytes, uploaded.kind);
      map.set(idx, { ...uploaded, ...dims, caption: sanitizeEdgeCaption(sec.image?.caption || '', sec.heading || spec.title) });
      return;
    }
    if (sec.image?.imageUrl) {
      remote.push({
        idx,
        imageUrl: sec.image.imageUrl,
        thumbnailUrl: sec.image.thumbnailUrl,
        caption: sanitizeEdgeCaption(sec.image.caption || '', sec.heading || spec.title),
      });
    }
  });

  if (map.size === 0 && remote.length === 0 && spec.title) {
    const targets = sections
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => {
        if (!s || isSource(s.heading) || isAbstractEdgeSection(s.heading)) return false;
        if (typeof s.imageQuery === 'string' && s.imageQuery.trim() === '') return false;
        return true;
      })
      .slice(0, 4);
    const used = new Set<string>();
    const perSec = await Promise.allSettled(
      targets.map(async ({ s, idx }) => {
        const q = (s.imageQuery || `${spec.title} ${s.heading || ''}`).trim();
        const found = await searchEdgeWikimediaImages(q, 5, spec.title);
        return { idx, s, found };
      }),
    );
    for (const r of perSec) {
      if (r.status !== 'fulfilled') continue;
      // Strict mode: never fall back to unrelated pool images
      const pick = r.value.found.find((item) => !used.has(item.imageUrl.toLowerCase()));
      if (pick) {
        used.add(pick.imageUrl.toLowerCase());
        remote.push({
          idx: r.value.idx,
          imageUrl: pick.imageUrl,
          thumbnailUrl: pick.thumbnailUrl,
          caption: sanitizeEdgeCaption(pick.title, r.value.s.heading || spec.title),
        });
      }
    }
  }

  const settled = await Promise.allSettled(
    remote.slice(0, 4).map(async (item) => {
      const res = await fetchRasterImageBytes(item.imageUrl, item.thumbnailUrl);
      if (!res) return null;
      const dims = getEdgeImageDimensions(res.bytes, res.kind);
      return { idx: item.idx, ...res, ...dims, caption: item.caption };
    }),
  );
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) {
      map.set(s.value.idx, {
        bytes: s.value.bytes,
        kind: s.value.kind,
        width: s.value.width,
        height: s.value.height,
        caption: s.value.caption,
      });
    }
  }
  return map;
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
  const hideBrand = Boolean(spec.hideLunaBranding);
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(spec.title || 'Document');
  pdfDoc.setAuthor(hideBrand ? spec.author || '' : spec.author || 'LUNA AI');
  pdfDoc.setCreator(hideBrand ? spec.author || 'Document' : 'LUNA AI Document Studio');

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
  const MARGIN = 52;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const BOTTOM_LIMIT = 60;

  const primary = hexToRgbNorm('#2563EB');
  const navy = hexToRgbNorm('#1E3A8A');
  const ink = hexToRgbNorm('#0F172A');
  const bodyColor = hexToRgbNorm('#334155');
  const muted = hexToRgbNorm('#64748B');
  const border = hexToRgbNorm('#E2E8F0');
  const softSurface = hexToRgbNorm('#F8FAFC');
  const softBlue = hexToRgbNorm('#EFF6FF');
  const softBlueBorder = hexToRgbNorm('#DBEAFE');
  const chartPalette = ['#2563EB', '#3B82F6', '#60A5FA', '#1D4ED8', '#0EA5E9', '#6366F1'].map(hexToRgbNorm);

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

  // Crisp editorial top accent strip (no heavy dark banner)
  page.drawRectangle({ x: 0, y: PAGE_H - 5, width: PAGE_W, height: 5, color: primary });

  let cursorY = PAGE_H - 46;
  if (!hideBrand) {
    let logoEmbedded = false;
    if (options?.logoBytes && options.logoBytes.length > 100) {
      try {
        const logoKind = detectImageKind(options.logoBytes);
        if (logoKind) {
          const img =
            logoKind === 'png'
              ? await pdfDoc.embedPng(options.logoBytes)
              : await pdfDoc.embedJpg(options.logoBytes);
          page.drawImage(img, { x: MARGIN, y: PAGE_H - 48, width: 20, height: 20 });
          logoEmbedded = true;
        }
      } catch {
        logoEmbedded = false;
      }
    }
    drawTextLine(page, 'LUNA AI', {
      x: logoEmbedded ? MARGIN + 26 : MARGIN,
      y: PAGE_H - 42,
      size: 9.5,
      font: boldFont,
      color: navy,
    });
    cursorY = PAGE_H - 72;
  }

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < BOTTOM_LIMIT) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      cursorY = PAGE_H - 60;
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

  // Eyebrow + Title + Meta
  writeParagraph((spec.docType || (isArabicDoc ? 'تقرير' : 'REPORT')).toUpperCase(), {
    size: 8.5,
    font: boldFont,
    color: primary,
    lineGap: 3,
    spaceAfter: 5,
  });
  writeParagraph(spec.title || 'Document', { size: 23, font: boldFont, color: ink, lineGap: 5, spaceAfter: 6 });
  if (spec.subtitle) {
    writeParagraph(spec.subtitle, { size: 12, font: regularFont, color: bodyColor, lineGap: 4, spaceAfter: 6 });
  }
  const todayStr = new Date().toISOString().slice(0, 10);
  const metaParts = [spec.docType || (isArabicDoc ? 'تقرير احترافي' : 'Editorial Report')];
  if (spec.author && (!hideBrand || !/luna/i.test(spec.author))) {
    metaParts.push(spec.author);
  } else if (!hideBrand) {
    metaParts.push('Generated by LUNA AI');
  }
  metaParts.push(todayStr);
  writeParagraph(metaParts.join('  ·  '), { size: 9, font: regularFont, color: muted, spaceAfter: 8 });

  ensureSpace(16);
  page.drawLine({
    start: { x: MARGIN, y: cursorY + 4 },
    end: { x: PAGE_W - MARGIN, y: cursorY + 4 },
    thickness: 1,
    color: border,
  });
  cursorY -= 16;

  // Executive Summary Callout Card
  if (spec.executiveSummary) {
    const safeSum = sanitizePdfText(spec.executiveSummary, isCustomUnicode);
    const sumLines = wrapTextLines(safeSum, regularFont, 10, CONTENT_W - 32);
    const lineH = 14.5;
    const cardH = Math.max(60, sumLines.length * lineH + 34);
    ensureSpace(cardH + 12);
    const cardBottomY = cursorY - cardH;
    page.drawRectangle({
      x: MARGIN,
      y: cardBottomY,
      width: CONTENT_W,
      height: cardH,
      color: softBlue,
      borderColor: softBlueBorder,
      borderWidth: 0.75,
    });
    page.drawRectangle({
      x: isArabicDoc ? MARGIN + CONTENT_W - 4 : MARGIN,
      y: cardBottomY,
      width: 4,
      height: cardH,
      color: primary,
    });
    drawTextLine(page, isArabicDoc ? 'الملخص التنفيذي' : 'Executive Summary', {
      x: MARGIN + 16,
      y: cursorY - 19,
      size: 10.5,
      font: boldFont,
      color: navy,
      align: isArabicDoc ? 'right' : 'left',
      maxWidth: CONTENT_W - 32,
    });
    let sy = cursorY - 36;
    for (const ln of sumLines) {
      drawTextLine(page, ln, {
        x: MARGIN + 16,
        y: sy,
        size: 10,
        font: regularFont,
        color: ink,
        align: isArabicDoc ? 'right' : 'left',
        maxWidth: CONTENT_W - 32,
      });
      sy -= lineH;
    }
    cursorY = cardBottomY - 18;
  }

  // Contents
  const sections = Array.isArray(spec.sections) ? spec.sections : [];
  if (sections.length > 1) {
    writeParagraph(isArabicDoc ? 'المحتويات' : 'Contents', {
      size: 11,
      font: boldFont,
      color: ink,
      spaceAfter: 4,
    });
    sections.forEach((sec, idx) => {
      writeParagraph(`${String(idx + 1).padStart(2, '0')}   ${sec.heading || 'Section'}`, {
        size: 9.5,
        font: regularFont,
        color: bodyColor,
        lineGap: 3,
      });
    });
    cursorY -= 8;
    page.drawLine({
      start: { x: MARGIN, y: cursorY + 4 },
      end: { x: PAGE_W - MARGIN, y: cursorY + 4 },
      thickness: 0.75,
      color: border,
    });
    cursorY -= 16;
  }

  // Resolve real images (uploaded dataUrl, section imageUrl, or auto Wikimedia photos)
  const fetchedImages = await resolveEdgeSectionImages(spec).catch(() => new Map<number, ResolvedEdgeImage>());

  // Render Sections
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    ensureSpace(72);
    writeParagraph(
      isArabicDoc ? `القسم ${String(i + 1).padStart(2, '0')}` : `SECTION ${String(i + 1).padStart(2, '0')}`,
      { size: 8, font: boldFont, color: primary, lineGap: 2, spaceAfter: 2 },
    );
    writeParagraph(sec.heading || 'Section', {
      size: 14,
      font: boldFont,
      color: ink,
      lineGap: 4,
      spaceAfter: 4,
    });
    page.drawLine({
      start: { x: isArabicDoc ? PAGE_W - MARGIN - 36 : MARGIN, y: cursorY + 3 },
      end: { x: isArabicDoc ? PAGE_W - MARGIN : MARGIN + 36, y: cursorY + 3 },
      thickness: 1.5,
      color: primary,
    });
    cursorY -= 8;

    if (sec.body) {
      writeParagraph(sec.body, { size: 10.2, font: regularFont, color: bodyColor, lineGap: 4.5, spaceAfter: 6 });
    }
    if (Array.isArray(sec.bullets) && sec.bullets.length > 0) {
      for (const b of sec.bullets) {
        writeParagraph(`-  ${b}`, {
          size: 9.8,
          font: regularFont,
          color: ink,
          indent: 10,
          lineGap: 3.5,
          spaceAfter: 1.5,
        });
      }
      cursorY -= 6;
    }

    // Editorial full-width image frame with clean caption (no source URLs)
    const secImg = fetchedImages.get(i);
    if (secImg) {
      const fitted = fitEdgeSize(secImg.width, secImg.height, CONTENT_W - 16, 220);
      const boxH = fitted.height + 28;
      ensureSpace(boxH + 16);
      const boxBottomY = cursorY - boxH;
      try {
        const embedded =
          secImg.kind === 'png'
            ? await pdfDoc.embedPng(secImg.bytes)
            : await pdfDoc.embedJpg(secImg.bytes);
        page.drawRectangle({
          x: MARGIN,
          y: boxBottomY,
          width: CONTENT_W,
          height: boxH,
          color: softSurface,
          borderColor: border,
          borderWidth: 0.75,
        });
        page.drawImage(embedded, {
          x: MARGIN + (CONTENT_W - fitted.width) / 2,
          y: boxBottomY + 21,
          width: fitted.width,
          height: fitted.height,
        });
        const capLines = wrapTextLines(
          sanitizePdfText(secImg.caption.slice(0, 82), isCustomUnicode),
          regularFont,
          8,
          CONTENT_W - 24,
        );
        if (capLines[0]) {
          drawTextLine(page, capLines[0], {
            x: MARGIN + 12,
            y: boxBottomY + 7,
            size: 8,
            font: regularFont,
            color: muted,
            align: 'center',
            maxWidth: CONTENT_W - 24,
          });
        }
        cursorY = boxBottomY - 14;
      } catch {
        // Ignore corrupt/unsupported image encoding
      }
    }

    // Modern Zebra-Striped Table
    if (sec.table && sec.table.headers?.length > 0 && sec.table.rows?.length > 0) {
      const colCount = sec.table.headers.length;
      const colW = CONTENT_W / colCount;
      ensureSpace(54);
      const headerY = cursorY - 24;
      page.drawRectangle({ x: MARGIN, y: headerY, width: CONTENT_W, height: 24, color: softBlue });
      page.drawLine({
        start: { x: MARGIN, y: headerY },
        end: { x: MARGIN + CONTENT_W, y: headerY },
        thickness: 1,
        color: primary,
      });
      sec.table.headers.forEach((h, ci) => {
        drawTextLine(page, String(h).slice(0, 32), {
          x: MARGIN + ci * colW + 8,
          y: headerY + 8,
          size: 8.6,
          font: boldFont,
          color: navy,
        });
      });
      cursorY = headerY;

      sec.table.rows.slice(0, 22).forEach((row, ri) => {
        if (cursorY - 22 < BOTTOM_LIMIT) {
          page = pdfDoc.addPage([PAGE_W, PAGE_H]);
          pages.push(page);
          cursorY = PAGE_H - 60;
        }
        const rowY = cursorY - 22;
        if (ri % 2 === 1) {
          page.drawRectangle({ x: MARGIN, y: rowY, width: CONTENT_W, height: 22, color: softSurface });
        }
        page.drawLine({
          start: { x: MARGIN, y: rowY },
          end: { x: MARGIN + CONTENT_W, y: rowY },
          thickness: 0.5,
          color: border,
        });
        row.slice(0, colCount).forEach((cell, ci) => {
          drawTextLine(page, String(cell ?? '').slice(0, 46), {
            x: MARGIN + ci * colW + 8,
            y: rowY + 7,
            size: 8.3,
            font: regularFont,
            color: bodyColor,
          });
        });
        cursorY = rowY;
      });
      cursorY -= 14;
    }

    // Vector Bar Chart Card with Gridlines
    if (sec.chart && sec.chart.labels?.length > 0 && sec.chart.values?.length > 0) {
      const cardH = 144;
      ensureSpace(cardH + 20);
      const cardBottomY = cursorY - cardH;
      page.drawRectangle({
        x: MARGIN,
        y: cardBottomY,
        width: CONTENT_W,
        height: cardH,
        color: softSurface,
        borderColor: border,
        borderWidth: 0.75,
      });
      drawTextLine(page, sec.chart.unit ? `${sec.chart.title} (${sec.chart.unit})` : sec.chart.title || 'Chart', {
        x: MARGIN + 14,
        y: cursorY - 20,
        size: 9.8,
        font: boldFont,
        color: ink,
      });
      const plotX = MARGIN + 18;
      const plotW = CONTENT_W - 36;
      const plotBottomY = cardBottomY + 26;
      const plotH = 82;
      for (let g = 0; g <= 3; g++) {
        const gy = plotBottomY + (plotH * g) / 3;
        page.drawLine({
          start: { x: plotX, y: gy },
          end: { x: plotX + plotW, y: gy },
          thickness: 0.5,
          color: border,
        });
      }
      const count = Math.min(sec.chart.labels.length, sec.chart.values.length, 8);
      const maxVal = Math.max(...sec.chart.values.map((v) => Math.max(0, Number(v) || 0)), 1);
      const slotW = plotW / count;
      const barW = Math.min(38, slotW * 0.56);

      for (let bi = 0; bi < count; bi++) {
        const val = Math.max(0, Number(sec.chart.values[bi]) || 0);
        const barH = Math.max(4, (val / maxVal) * plotH);
        const bx = plotX + bi * slotW + (slotW - barW) / 2;
        page.drawRectangle({
          x: bx,
          y: plotBottomY,
          width: barW,
          height: barH,
          color: chartPalette[bi % chartPalette.length],
        });
        drawTextLine(page, String(val), {
          x: bx - 8,
          y: plotBottomY + barH + 3,
          size: 7.5,
          font: boldFont,
          color: ink,
          align: 'center',
          maxWidth: barW + 16,
        });
        drawTextLine(page, String(sec.chart.labels[bi]).slice(0, 14), {
          x: plotX + bi * slotW + 2,
          y: cardBottomY + 10,
          size: 7.5,
          font: regularFont,
          color: muted,
          align: 'center',
          maxWidth: slotW - 4,
        });
      }
      cursorY = cardBottomY - 16;
    }

    cursorY -= 8;
  }

  // Minimal Editorial Headers & Footers
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    if (idx > 0) {
      p.drawRectangle({ x: 0, y: PAGE_H - 3, width: PAGE_W, height: 3, color: primary });
      drawTextLine(p, hideBrand ? (spec.title || '').slice(0, 68) : `LUNA AI  ·  ${(spec.title || '').slice(0, 56)}`, {
        x: MARGIN,
        y: PAGE_H - 26,
        size: 8,
        font: regularFont,
        color: muted,
        align: isArabicDoc ? 'right' : 'left',
        maxWidth: CONTENT_W,
      });
      p.drawLine({
        start: { x: MARGIN, y: PAGE_H - 34 },
        end: { x: PAGE_W - MARGIN, y: PAGE_H - 34 },
        thickness: 0.5,
        color: border,
      });
    }
    p.drawLine({
      start: { x: MARGIN, y: 38 },
      end: { x: PAGE_W - MARGIN, y: 38 },
      thickness: 0.5,
      color: border,
    });
    if (!hideBrand) {
      drawTextLine(p, 'LUNA AI', {
        x: MARGIN,
        y: 24,
        size: 7.8,
        font: regularFont,
        color: muted,
      });
    }
    drawTextLine(p, `Page ${idx + 1} of ${totalPages}`, {
      x: MARGIN,
      y: 24,
      size: 8,
      font: regularFont,
      color: muted,
      align: 'right',
      maxWidth: CONTENT_W,
    });
  });

  return pdfDoc.save();
}

export async function generateEdgeDocxBytes(spec: EdgeDocumentSpec): Promise<Uint8Array> {
  const sectionImages = await resolveEdgeSectionImages(spec).catch(() => new Map<number, ResolvedEdgeImage>());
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

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: align,
      bidirectional: isRtl,
      spacing: { after: 80 },
      children: hideBrand
        ? [
            new TextRun({
              text: (spec.docType || (isRtl ? 'تقرير' : 'REPORT')).toUpperCase(),
              bold: true,
              color: primary,
              size: 18,
            }),
          ]
        : [
            new TextRun({ text: 'LUNA AI', bold: true, color: primary, size: 19 }),
            new TextRun({ text: `  ·  ${(spec.docType || 'REPORT').toUpperCase()}`, color: muted, size: 17 }),
          ],
    }),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: align,
      bidirectional: isRtl,
      spacing: { after: 100 },
      children: [new TextRun({ text: spec.title || 'Document', bold: true, size: 46, color: ink })],
    }),
  ];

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

  const todayStr = new Date().toISOString().slice(0, 10);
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
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: lightBorder, space: 10 } },
      children: [new TextRun({ text: metaParts.join('  ·  '), size: 18, color: muted })],
    }),
  );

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
                  left: { style: BorderStyle.SINGLE, size: isRtl ? 4 : 24, color: isRtl ? 'DBEAFE' : primary },
                  right: { style: BorderStyle.SINGLE, size: isRtl ? 24 : 4, color: isRtl ? primary : 'DBEAFE' },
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
            text: isRtl ? `القسم ${String(idx + 1).padStart(2, '0')}` : `SECTION ${String(idx + 1).padStart(2, '0')}`,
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
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: lightBorder, space: 4 } },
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

    const secImg = sectionImages.get(idx);
    if (secImg) {
      const dims = fitEdgeSize(secImg.width, secImg.height, 520, 300);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 60 },
          children: [
            new ImageRun({
              type: secImg.kind,
              data: secImg.bytes,
              transformation: { width: dims.width, height: dims.height },
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 180 },
          children: [new TextRun({ text: secImg.caption, italics: true, size: 17, color: muted })],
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
                  shading: ri % 2 === 1 ? { type: ShadingType.CLEAR, color: 'auto', fill: softSurface } : undefined,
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

  const headerText = hideBrand ? (spec.title || '').slice(0, 68) : `LUNA AI  ·  ${(spec.title || '').slice(0, 58)}`;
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
                border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: lightBorder, space: 4 } },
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
                border: { top: { style: BorderStyle.SINGLE, size: 4, color: lightBorder, space: 4 } },
                children: [
                  ...(!hideBrand ? [new TextRun({ text: 'LUNA AI   ·   ', size: 15, color: muted })] : []),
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
      } else if (logoDataUri) {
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
