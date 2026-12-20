import { isIP } from 'node:net';

export interface WebSearchItem {
  title: string;
  uri: string;
  snippet: string;
  source: 'bing' | 'wikipedia' | 'news' | 'url';
  publishedAt?: string;
}

export interface TopicResearchBundle {
  searchQuery: string;
  items: WebSearchItem[];
  sources: Array<{ title: string; uri: string }>;
  contextText: string;
}

const ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

function decodeEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => ENTITY_MAP[m] || m)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractCleanSearchQuery(rawPrompt: string): string {
  let cleaned = rawPrompt
    .replace(/\b(please|can you|could you|help me|i want you to|i need)\b/gi, ' ')
    .replace(
      /\b(create|generate|make|build|export|write|produce|draft|prepare|download|give me|convert|save|turn)\b/gi,
      ' ',
    )
    .replace(
      /\b(a|an|the|detailed|comprehensive|professional|executive|full|short|brief|quick|direct|editable)\b/gi,
      ' ',
    )
    .replace(
      /\b(pdf|word|docx|doc|powerpoint|pptx|ppt|excel|xlsx|spreadsheet|presentation|slide deck|slides|document|report|overview|file)\b/gi,
      ' ',
    )
    .replace(/\b(about|on|regarding|for|covering|with|into)\b/gi, ' ')
    .replace(
      /(انشئ|أنشئ|اعمل|اكتب|اصنع|صمم|جهز|حول|صدر|ملف|تقرير|عرض تقديمي|شرائح|باوربوينت|بوربوينت|وورد|بي دي اف|عن|حول|بشأن)/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 3) {
    cleaned = rawPrompt.trim();
  }
  return cleaned.slice(0, 140);
}

async function fetchWithTimeout(url: string, timeoutMs = 2200, headers?: Record<string, string>): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'application/json, application/xml, text/xml, text/html;q=0.9, */*;q=0.8',
        ...headers,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function searchBingRss(query: string, limit = 6): Promise<WebSearchItem[]> {
  try {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&count=${limit}`;
    const res = await fetchWithTimeout(url, 2000);
    if (!res.ok) return [];
    const xml = await res.text();
    const items: WebSearchItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
      const block = match[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);

      const title = decodeEntities(titleMatch?.[1] || '');
      const uri = decodeEntities(linkMatch?.[1] || '');
      const snippet = decodeEntities(descMatch?.[1] || '');
      const publishedAt = decodeEntities(dateMatch?.[1] || '');

      if (title && uri.startsWith('http')) {
        items.push({
          title,
          uri,
          snippet: snippet || title,
          source: 'bing',
          publishedAt: publishedAt || undefined,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

async function searchGoogleNewsRss(query: string, lang = 'en', limit = 4): Promise<WebSearchItem[]> {
  try {
    const hl = lang === 'ar' ? 'ar' : 'en-US';
    const ceid = lang === 'ar' ? 'EG:ar' : 'US:en';
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${lang === 'ar' ? 'EG' : 'US'}&ceid=${ceid}`;
    const res = await fetchWithTimeout(url, 2000);
    if (!res.ok) return [];
    const xml = await res.text();
    const items: WebSearchItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
      const block = match[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

      const title = decodeEntities(titleMatch?.[1] || '');
      const uri = decodeEntities(linkMatch?.[1] || '');
      const publisher = decodeEntities(sourceMatch?.[1] || '');
      const publishedAt = decodeEntities(dateMatch?.[1] || '');

      if (title && uri.startsWith('http')) {
        items.push({
          title,
          uri,
          snippet: publisher ? `${title} (${publisher}${publishedAt ? `, ${publishedAt}` : ''})` : title,
          source: 'news',
          publishedAt: publishedAt || undefined,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

async function searchWikipedia(query: string, lang = 'en'): Promise<WebSearchItem[]> {
  const safeLang = /^[a-z]{2}$/.test(lang) ? lang : 'en';
  const tryWiki = async (wikiLang: string): Promise<WebSearchItem[]> => {
    try {
      const searchUrl = `https://${wikiLang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`;
      const res = await fetchWithTimeout(searchUrl, 1600);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        query?: { search?: Array<{ title: string; snippet?: string }> };
      };
      const hits = data.query?.search || [];
      if (hits.length === 0) return [];

      const titles = hits.map((h) => h.title).join('|');
      const extractUrl = `https://${wikiLang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles)}&prop=extracts&explaintext=true&exchars=1200&format=json`;
      const exRes = await fetchWithTimeout(extractUrl, 1600);
      const extractsMap = new Map<string, string>();
      if (exRes.ok) {
        const exData = (await exRes.json()) as {
          query?: { pages?: Record<string, { title?: string; extract?: string }> };
        };
        for (const page of Object.values(exData.query?.pages || {})) {
          if (page.title && page.extract) {
            extractsMap.set(page.title, page.extract.trim());
          }
        }
      }

      return hits.map((h) => ({
        title: `${h.title} - Wikipedia`,
        uri: `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/\s+/g, '_'))}`,
        snippet: extractsMap.get(h.title) || decodeEntities(h.snippet || h.title),
        source: 'wikipedia' as const,
      }));
    } catch {
      return [];
    }
  };

  const primary = await tryWiki(safeLang);
  if (primary.length > 0 || safeLang === 'en') return primary;
  return tryWiki('en');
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
      host.endsWith('.internal')
    ) {
      return false;
    }
    const ipType = isIP(host);
    if (ipType === 4) {
      const parts = host.split('.').map(Number);
      if (
        parts[0] === 10 ||
        parts[0] === 127 ||
        parts[0] === 0 ||
        (parts[0] === 169 && parts[1] === 254) ||
        (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
        (parts[0] === 192 && parts[1] === 168)
      ) {
        return false;
      }
    } else if (ipType === 6) {
      if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function fetchSpecificUrlsContext(urls: string[]): Promise<WebSearchItem[]> {
  const safeUrls = urls.filter(isSafePublicUrl).slice(0, 5);
  if (safeUrls.length === 0) return [];

  const settled = await Promise.allSettled(
    safeUrls.map(async (uri): Promise<WebSearchItem | null> => {
      const res = await fetchWithTimeout(uri, 2200);
      if (!res.ok) return null;
      const html = await res.text();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const cleaned = decodeEntities(
        html
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' '),
      ).slice(0, 1400);
      return {
        title: decodeEntities(titleMatch?.[1] || uri),
        uri,
        snippet: cleaned || uri,
        source: 'url',
      };
    }),
  );

  return settled
    .filter((r): r is PromiseFulfilledResult<WebSearchItem | null> => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((item): item is WebSearchItem => Boolean(item));
}

export async function performLiveWebSearch(
  rawTopic: string,
  language = 'en',
  extraUrls: string[] = [],
): Promise<TopicResearchBundle> {
  const searchQuery = extractCleanSearchQuery(rawTopic);
  const langCode = language && language !== 'auto' ? language : /[\u0600-\u06FF]/.test(rawTopic) ? 'ar' : 'en';

  const [bingRes, wikiRes, newsRes, urlRes] = await Promise.allSettled([
    searchBingRss(searchQuery, 6),
    searchWikipedia(searchQuery, langCode),
    searchGoogleNewsRss(searchQuery, langCode, 4),
    fetchSpecificUrlsContext(extraUrls),
  ]);

  const combined: WebSearchItem[] = [
    ...(urlRes.status === 'fulfilled' ? urlRes.value : []),
    ...(wikiRes.status === 'fulfilled' ? wikiRes.value : []),
    ...(bingRes.status === 'fulfilled' ? bingRes.value : []),
    ...(newsRes.status === 'fulfilled' ? newsRes.value : []),
  ];

  const dedupedMap = new Map<string, WebSearchItem>();
  for (const item of combined) {
    if (!item.uri) continue;
    const key = item.uri.replace(/\/$/, '').toLowerCase();
    if (!dedupedMap.has(key)) {
      dedupedMap.set(key, item);
    }
  }

  const items = Array.from(dedupedMap.values()).slice(0, 10);
  const sources = items.map((item) => ({ title: item.title, uri: item.uri }));

  const contextText = items
    .map(
      (item, idx) =>
        `[Source ${idx + 1}] ${item.title}\nURL: ${item.uri}${item.publishedAt ? `\nPublished: ${item.publishedAt}` : ''}\nKey Information: ${item.snippet.slice(0, 1100)}`,
    )
    .join('\n\n');

  return {
    searchQuery,
    items,
    sources,
    contextText,
  };
}

export interface WebImageResult {
  title: string;
  imageUrl: string;
  thumbnailUrl?: string;
  sourceUrl?: string;
}

export function detectHideLunaBranding(text: string): boolean {
  const normalized = (text || '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    /\b(without|no|remove|erase|delete|hide|strip|omit|drop|exclude|skip)\s+(the\s+)?(luna(?:\s*ai)?|luna\s+header|luna\s+part|luna\s+branding|luna\s+logo|luna\s+banner|branding|logo|watermark|header\s+logo)\b/i.test(
      normalized,
    ) ||
    /\b(erase|remove|delete|hide)\s+(the\s+)?(top|above|upper)\s+(luna|banner|header|logo)\b/i.test(
      normalized,
    ) ||
    /\b(unbranded|white[\s-]?label|no\s+brand(?:ing)?|clean\s+no\s+luna)\b/i.test(normalized) ||
    /(بدون|بلا|ازالة|إزالة|امسح|مسح|شيل|احذف|حذف|اخفي|إخفاء|شيل)\s+(شعار\s+|اسم\s+|كلمة\s+|جزء\s+|بانر\s+|رأس\s+|ترويسة\s+)?(لونا|luna|الشعار|العلامة التجارية)/i.test(
      normalized,
    )
  );
}

const IMAGE_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its', 'this', 'that', 'these', 'those', 'into', 'over', 'under', 'about', 'through', 'between', 'after', 'before', 'during', 'without', 'within', 'more', 'most', 'some', 'such', 'all', 'any', 'both', 'each', 'few', 'other', 'new', 'old', 'high', 'low', 'big', 'small', 'best', 'top', 'key', 'how', 'why', 'what', 'when', 'where', 'who', 'your', 'our', 'their', 'can', 'will', 'would', 'should', 'could', 'may', 'might', 'must', 'also', 'very', 'just', 'only', 'than', 'then', 'not', 'no', 'yes', 'using', 'used', 'based', 'towards', 'toward', 'across', 'per', 'vs', 'versus',
  // Generic document/report words that cause off-topic photo matches
  'pdf', 'docx', 'doc', 'word', 'document', 'report', 'reports', 'guide', 'handbook', 'manual', 'overview', 'analysis', 'introduction', 'intro', 'conclusion', 'conclusions', 'summary', 'executive', 'abstract', 'future', 'outlook', 'forecast', 'trend', 'trends', 'impact', 'impacts', 'strategy', 'strategies', 'strategic', 'global', 'world', 'modern', 'market', 'markets', 'system', 'systems', 'process', 'processes', 'management', 'development', 'review', 'study', 'studies', 'plan', 'plans', 'planning', 'proposal', 'whitepaper', 'brief', 'article', 'paper', 'essay', 'presentation', 'slide', 'slides', 'pptx', 'luna', 'ai', 'remove', 'erase', 'delete', 'hide', 'branding', 'header', 'logo', 'watermark', 'generate', 'create', 'make', 'write', 'build', 'prepare', 'draft', 'professional', 'comprehensive', 'detailed', 'complete', 'ultimate', 'edition', 'benefits', 'benefit', 'challenge', 'challenges', 'risk', 'risks', 'opportunity', 'opportunities', 'recommendation', 'recommendations', 'takeaway', 'takeaways', 'next', 'step', 'steps', 'methodology', 'method', 'framework', 'model', 'case', 'example', 'examples', 'feature', 'features', 'factor', 'factors', 'role', 'value', 'growth', 'cost', 'costs', 'pricing', 'budget', 'timeline', 'roadmap', 'phase', 'phases', 'implementation', 'section', 'chapter', 'part', 'page', 'data', 'metric', 'metrics', 'chart', 'table', 'figure', 'background', 'context', 'history', 'current', 'state', 'policy', 'policies', 'regulation', 'regulations', 'economics', 'economic', 'financial', 'finance', 'business', 'industry', 'sector', 'technology', 'technologies', 'tech', 'innovation', 'innovations', 'solution', 'solutions', 'application', 'applications', 'performance', 'quality', 'safety', 'security', 'efficiency', 'sustainability', 'sustainable', 'comparison', 'compare', 'vs', 'pros', 'cons', 'appendix', 'glossary', 'faq', 'sources', 'references', 'citations', 'bibliography', 'insight', 'insights', 'perspective', 'perspectives', 'adoption', 'transformation', 'digital',
  // Arabic stopwords & generic report words
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي', 'الذين', 'ما', 'لا', 'أن', 'ان', 'إن', 'أو', 'او', 'ثم', 'بين', 'كل', 'بعض', 'غير', 'حول', 'تقرير', 'ملف', 'مستند', 'وورد', 'مقدمة', 'خاتمة', 'ملخص', 'تنفيذي', 'نظرة', 'عامة', 'تحليل', 'دراسة', 'خطة', 'استراتيجية', 'توصيات', 'تحديات', 'مخاطر', 'فوائد', 'مستقبل', 'توقعات', 'المصادر', 'المراجع', 'بدون', 'لونا', 'ازالة', 'إزالة', 'امسح', 'انشئ', 'أنشئ', 'اعمل', 'اكتب', 'قسم', 'الفصل', 'بي', 'دي', 'اف',
]);

function normalizeKeyword(word: string): string {
  let w = word.toLowerCase().trim();
  // Strip Arabic definite article ال for matching
  if (/^[\u0600-\u06FF]{4,}$/.test(w) && w.startsWith('ال')) {
    w = w.slice(2);
  }
  // Simple English plural / suffix normalization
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

export function extractTopicKeywords(text: string): string[] {
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !IMAGE_STOPWORDS.has(t));

  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    const norm = normalizeKeyword(t);
    if (norm.length < 3 || IMAGE_STOPWORDS.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

export function isAbstractReportSection(heading?: string): boolean {
  const h = (heading || '').trim();
  if (!h) return true;
  return /^(sources|references|citations|bibliography|appendix|glossary|faq|legal|disclaimer|acknowledgements?|index|contents|table of contents|executive summary|summary|key takeaways|takeaways|conclusion|conclusions|next steps|recommendations?|implementation(?: plan| roadmap)?|roadmap|timeline|budget|pricing|cost breakdown|financial(?: model| projections?| summary)?|risks?(?: &| and)? mitigation|challenges?(?: &| and)? risks?|methodology|limitations?|disclaimer|policy recommendations?|action plan|key metrics|kpi|summary & outlook|final thoughts|المصادر|المراجع|الملخص|الملخص التنفيذي|الخاتمة|الخلاصة|التوصيات|الخطوات القادمة|الجدول الزمني|الميزانية|التكاليف|المخاطر|التحديات|المنهجية|الملحق)$/i.test(
    h.replace(/^\d+[\s.)\-:]*/, '').trim(),
  );
}

function cleanImageCaption(raw: string, fallback: string): string {
  const cleaned = decodeEntities(raw || '')
    .replace(/^File:/i, '')
    .replace(/\.(jpe?g|png|webp|gif|svg|tiff?)$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s*\([^)]*(?:Wikimedia|Commons|crop|cropped|px|dpi|scan)[^)]*\)/gi, '')
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 3) return fallback;
  return cleaned.slice(0, 76);
}

function stripHtmlTags(raw: string): string {
  return decodeEntities((raw || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function isBadImageTitleOrUrl(title: string, url: string, extraText = ''): boolean {
  const urlLower = (url || '').toLowerCase();
  if (/\.(svg|tif|tiff|pdf|gif|djvu|ogg|webm|mp4)(\?|$)/i.test(urlLower)) return true;
  const combined = `${title} ${url} ${extraText}`.toLowerCase();
  return /(^|[\s_\-/.,()])(logo|icon|favicon|flag[\s_]+of|coat[\s_]+of[\s_]+arms|blank[\s_]+map|locator[\s_]+map|map[\s_]+of|stub|symbol|pictogram|emblem|seal[\s_]+of|stamp|coin|banknote|wordmark|signature|diagram|flowchart|infographic|screenshot|screen[\s_]+shot|book[\s_]+cover|magazine[\s_]+cover|album[\s_]+cover|newspaper|manuscript|receipt|ticket|brochure|flyer|poster|certificate|diploma|plaque|gravestone|tombstone|cemetery|obituary|caricature|cartoon|comic|clipart|placeholder|question[\s_]+mark|commons-logo|wikimedia[\s_]+foundation|wiki)([\s_\-/.,()\d]|$)/i.test(
    combined,
  );
}

function countKeywordHits(keywords: string[], textNormalized: string): number {
  if (keywords.length === 0 || !textNormalized) return 0;
  const words = new Set(
    textNormalized
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .map(normalizeKeyword),
  );
  let hits = 0;
  for (const kw of keywords) {
    if (words.has(kw)) {
      hits++;
    } else if (kw.length >= 5) {
      // Allow prefix match for compound words (e.g., "solar" matching "solarpower" / "turbine" matching "turbines")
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

export function scoreImageRelevance({
  title,
  description = '',
  categories = '',
  topic,
  query,
  hasRichMetadata = false,
}: {
  title: string;
  description?: string;
  categories?: string;
  topic: string;
  query: string;
  hasRichMetadata?: boolean;
}): { ok: boolean; score: number } {
  const topicKeywords = extractTopicKeywords(topic);
  const queryKeywords = extractTopicKeywords(query);
  const topicHasArabic = /[\u0600-\u06FF]/.test(topic || '');
  const queryHasArabic = /[\u0600-\u06FF]/.test(query || '');
  const crossScript = topicHasArabic !== queryHasArabic && queryKeywords.length > 0;
  const activeTopicKeywords = crossScript ? queryKeywords : topicKeywords;
  const activeKeywords = activeTopicKeywords.length > 0 ? activeTopicKeywords : queryKeywords;
  if (activeKeywords.length === 0) return { ok: false, score: 0 };

  const titleClean = cleanImageCaption(title, '').toLowerCase();
  const fullText = `${titleClean} ${description} ${categories}`.toLowerCase();

  const topicTitleHits = countKeywordHits(activeTopicKeywords, titleClean);
  const topicAllHits = countKeywordHits(activeTopicKeywords, fullText);
  const queryTitleHits = countKeywordHits(queryKeywords, titleClean);
  const queryAllHits = countKeywordHits(queryKeywords, fullText);

  // Hard gate: image MUST relate to the main document topic (or the concrete English query when cross-script)!
  if (activeTopicKeywords.length > 0 && topicAllHits === 0) {
    return { ok: false, score: 0 };
  }

  // Compute confidence score (title matches carry much more weight than buried description text)
  const score =
    topicTitleHits * 3 +
    Math.max(0, topicAllHits - topicTitleHits) * 1.5 +
    queryTitleHits * 2 +
    Math.max(0, queryAllHits - queryTitleHits) * 1;

  // Strict acceptance rules: prefer skipping an image over adding an unrelated photo
  if (activeTopicKeywords.length >= 2) {
    if (hasRichMetadata) {
      const strongTopicMatch = topicTitleHits >= 1 && (topicAllHits >= 2 || queryAllHits >= 2);
      const strongMetaMatch = topicAllHits >= 2 && queryAllHits >= 1;
      if (!strongTopicMatch && !strongMetaMatch) {
        return { ok: false, score };
      }
    } else {
      // Title-only (e.g., Bing fallback): be extra strict
      if (topicTitleHits < 1 || (topicTitleHits < 2 && queryTitleHits < 2)) {
        return { ok: false, score };
      }
    }
  } else {
    // Single-keyword topic (e.g. "Espresso", "Mars", "Orchids")
    if (topicTitleHits < 1 && topicAllHits < 1) {
      return { ok: false, score };
    }
    if (!hasRichMetadata && topicTitleHits < 1) {
      return { ok: false, score };
    }
  }

  // If section query specifies distinct sub-topic keywords, require at least one match unless title strongly matches the document topic
  if (queryKeywords.length >= 2 && queryAllHits === 0 && topicTitleHits < 2) {
    return { ok: false, score };
  }

  return { ok: score >= 3, score };
}

export async function searchWikimediaImages(
  rawQuery: string,
  limit = 6,
  topicContext?: string,
): Promise<WebImageResult[]> {
  const query = extractCleanSearchQuery(rawQuery)
    .replace(/\b(pdf|docx|word|document|report|presentation|slides?|without|remove|erase|luna|ai|header|branding|generate|create|make|write|professional)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!query || query.length < 2) return [];

  const topicForRelevance = (topicContext || rawQuery).trim();
  const topicKeywords = extractTopicKeywords(topicForRelevance);
  const queryKeywords = extractTopicKeywords(query);
  // Build focused search query anchored with topic keyword(s) if missing from query
  const searchTerms = queryKeywords.length > 0 ? [...queryKeywords.slice(0, 4)] : [...topicKeywords.slice(0, 4)];
  for (const tk of topicKeywords.slice(0, 2)) {
    if (!searchTerms.includes(tk) && searchTerms.length < 5) {
      searchTerms.unshift(tk);
    }
  }
  const effectiveSearch = searchTerms.join(' ').trim() || query;

  try {
    const endpoint =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
      `&gsrnamespace=6&gsrlimit=${Math.min(18, Math.max(8, limit * 3))}` +
      `&gsrsearch=${encodeURIComponent(`${effectiveSearch} filetype:bitmap`)}` +
      `&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=960&format=json&origin=*`;

    const res = await fetchWithTimeout(endpoint, 3800, {
      'User-Agent': 'LunaDocumentStudio/1.0 (https://luna-ai.local; document-images)',
      Accept: 'application/json',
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

    const pages = Object.values(data.query?.pages || {}).sort(
      (a, b) => (a.index || 999) - (b.index || 999),
    );
    const scored: Array<{ item: WebImageResult; score: number }> = [];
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

      const objectName = stripHtmlTags(info.extmetadata?.ObjectName?.value || '');
      const description = stripHtmlTags(info.extmetadata?.ImageDescription?.value || '').slice(0, 400);
      const categories = stripHtmlTags(info.extmetadata?.Categories?.value || '').replace(/\|/g, ' ').slice(0, 400);
      const combinedTitle = `${p.title || ''} ${objectName}`.trim();

      if (isBadImageTitleOrUrl(combinedTitle, candidate, `${description.slice(0, 140)} ${categories.slice(0, 180)}`)) {
        continue;
      }

      const relevance = scoreImageRelevance({
        title: combinedTitle,
        description,
        categories,
        topic: topicForRelevance,
        query: effectiveSearch,
        hasRichMetadata: Boolean(description || categories),
      });
      if (!relevance.ok) continue;

      const key = candidate.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      scored.push({
        score: relevance.score,
        item: {
          title: cleanImageCaption(objectName || p.title || '', query),
          imageUrl: candidate,
          thumbnailUrl: isSafePublicUrl(info.thumburl || '') ? info.thumburl : undefined,
          sourceUrl:
            info.descriptionurl && isSafePublicUrl(info.descriptionurl)
              ? info.descriptionurl
              : undefined,
        },
      });
    }

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((s) => s.item);
  } catch {
    return [];
  }
}

export async function searchWebImages(
  rawQuery: string,
  limit = 6,
  topicContext?: string,
): Promise<WebImageResult[]> {
  const query = extractCleanSearchQuery(rawQuery);
  if (!query) return [];
  const topicForRelevance = (topicContext || rawQuery).trim();

  const results: WebImageResult[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: WebImageResult) => {
    if (results.length >= limit) return;
    const key = item.imageUrl.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };

  // Primary: Wikimedia Commons API with strict extmetadata topic relevance scoring
  const wikiResults = await searchWikimediaImages(rawQuery, limit, topicForRelevance).catch(() => []);
  for (const item of wikiResults) pushUnique(item);
  if (results.length >= limit) return results;

  // Fallback: Bing image search — ALSO strictly filtered by topic relevance in title
  try {
    const topicKws = extractTopicKeywords(topicForRelevance);
    const bingQuery = topicKws.length > 0 && extractTopicKeywords(query).every((k) => !topicKws.includes(k))
      ? `${topicKws.slice(0, 2).join(' ')} ${query}`
      : query;
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(bingQuery)}&form=HDRSC2&first=1`;
    const res = await fetchWithTimeout(url, 3800);
    if (!res.ok) return results;
    const html = await res.text();

    const blocks = [...html.matchAll(/m="(\{[^"]*?murl[^"]*?\})"/g)];

    for (const block of blocks) {
      if (results.length >= limit) break;
      const rawJson = block[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      try {
        const parsed = JSON.parse(rawJson) as {
          murl?: string;
          turl?: string;
          purl?: string;
          t?: string;
        };
        const murl = (parsed.murl || '').trim();
        const turl = (parsed.turl || '').trim();
        const candidate = isSafePublicUrl(murl) ? murl : isSafePublicUrl(turl) ? turl : '';
        if (!candidate) continue;
        const rawTitle = decodeEntities(parsed.t || '');
        if (!rawTitle || isBadImageTitleOrUrl(rawTitle, candidate)) continue;

        const relevance = scoreImageRelevance({
          title: rawTitle,
          topic: topicForRelevance,
          query: bingQuery,
          hasRichMetadata: false,
        });
        if (!relevance.ok) continue;

        pushUnique({
          title: cleanImageCaption(rawTitle, query),
          imageUrl: candidate,
          thumbnailUrl: isSafePublicUrl(turl) ? turl : undefined,
          sourceUrl: parsed.purl && isSafePublicUrl(parsed.purl) ? parsed.purl : undefined,
        });
      } catch {
        // Ignore malformed item block
      }
    }

    return results;
  } catch {
    return results;
  }
}

function isSupportedRasterBuffer(buf: Buffer): boolean {
  if (buf.length < 1500 || buf.length > 2_500_000) return false;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  return isJpeg || isPng;
}

async function tryDownloadRaster(url: string): Promise<Buffer | null> {
  if (!isSafePublicUrl(url)) return null;
  try {
    const isWikimedia = /wikimedia\.org|wikipedia\.org/i.test(url);
    const res = await fetchWithTimeout(url, 3600, {
      Accept: 'image/jpeg,image/png,image/*;q=0.8',
      ...(isWikimedia
        ? { 'User-Agent': 'LunaDocumentStudio/1.0 (https://luna-ai.local; document-images)' }
        : {}),
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('image/jpeg') &&
      !contentType.includes('image/jpg') &&
      !contentType.includes('image/png') &&
      !contentType.includes('application/octet-stream')
    ) {
      return null;
    }
    const contentLen = Number(res.headers.get('content-length') || '0');
    if (contentLen > 2_500_000) return null;

    const arr = await res.arrayBuffer();
    const buf = Buffer.from(arr);
    return isSupportedRasterBuffer(buf) ? buf : null;
  } catch {
    return null;
  }
}

export async function fetchSafeRasterImage(
  imageUrl: string,
  fallbackThumbnailUrl?: string,
): Promise<Buffer | null> {
  const primary = await tryDownloadRaster(imageUrl);
  if (primary) return primary;
  if (fallbackThumbnailUrl && fallbackThumbnailUrl !== imageUrl) {
    return tryDownloadRaster(fallbackThumbnailUrl);
  }
  return null;
}

