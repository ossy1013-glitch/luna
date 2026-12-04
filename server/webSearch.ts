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

export async function searchWebImages(rawTopic: string, limit = 6): Promise<WebImageResult[]> {
  const query = extractCleanSearchQuery(rawTopic);
  if (!query) return [];

  try {
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1`;
    const res = await fetchWithTimeout(url, 3800);
    if (!res.ok) return [];
    const html = await res.text();

    const blocks = [...html.matchAll(/m="(\{[^"]*?murl[^"]*?\})"/g)];
    const results: WebImageResult[] = [];
    const seen = new Set<string>();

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
        const key = candidate.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
          title: decodeEntities(parsed.t || query).slice(0, 90) || query,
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
    return [];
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
    const res = await fetchWithTimeout(url, 3200, {
      Accept: 'image/jpeg,image/png,image/*;q=0.8',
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

