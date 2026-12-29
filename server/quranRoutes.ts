import { Router } from 'express';

const router = Router();

const ALQURAN_BASE = 'https://api.alquran.cloud/v1';
const TAFSIR_CDN_BASE = 'https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir';
const HADITH_CDN_BASE = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1';
const AHMAD_JSON_URL =
  'https://raw.githubusercontent.com/AhmedBaset/hadith-json/main/db/by_book/the_9_books/ahmed.json';

const ALLOWED_TRANSLATIONS = new Set([
  'en.sahih',
  'en.pickthall',
  'en.yusufali',
  'en.hilali',
  'fr.hamidullah',
  'es.cortes',
  'de.aburida',
  'ur.jalandhry',
  'tr.diyanet',
  'id.indonesian',
  'ms.basmeih',
  'ru.kuliev',
  'bn.bengali',
  'hi.hindi',
  'ar.muyassar',
]);

const ALLOWED_RECITERS = new Set([
  'ar.alafasy',
  'ar.abdulbasitmurattal',
  'ar.husary',
  'ar.minshawi',
  'ar.abdurrahmaansudais',
]);

export const TAFSIR_OPTIONS = [
  { id: 'ar-tafsir-muyassar', label: 'التفسير الميسر', englishLabel: 'Tafsir Al-Muyassar', language: 'ar' },
  { id: 'ar-tafsir-ibn-kathir', label: 'تفسير ابن كثير', englishLabel: 'Tafsir Ibn Kathir', language: 'ar' },
  { id: 'ar-tafsir-as-saadi', label: 'تفسير السعدي', englishLabel: 'Tafsir As-Saadi', language: 'ar' },
  { id: 'ar-tafseer-al-qurtubi', label: 'تفسير القرطبي', englishLabel: 'Tafsir Al-Qurtubi', language: 'ar' },
  { id: 'ar-tafsir-al-tabari', label: 'تفسير الطبري', englishLabel: 'Tafsir Al-Tabari', language: 'ar' },
  { id: 'ar-tafsir-al-baghawi', label: 'تفسير البغوي', englishLabel: 'Tafsir Al-Baghawi', language: 'ar' },
  { id: 'ar-tafsir-al-jalalayn', label: 'تفسير الجلالين', englishLabel: 'Tafsir Al-Jalalayn', language: 'ar' },
  { id: 'en-tafisr-ibn-kathir', label: 'Ibn Kathir (English)', englishLabel: 'Tafsir Ibn Kathir (EN)', language: 'en' },
  { id: 'en-tafsir-maarif-ul-quran', label: 'Maarif-ul-Quran (English)', englishLabel: 'Maarif-ul-Quran (EN)', language: 'en' },
  { id: 'en-al-jalalayn', label: 'Al-Jalalayn (English)', englishLabel: 'Tafsir Al-Jalalayn (EN)', language: 'en' },
] as const;

const ALLOWED_TAFSIRS = new Set<string>(TAFSIR_OPTIONS.map((t) => t.id));

export const TRANSLATION_OPTIONS = [
  { id: 'en.sahih', label: 'Saheeh International', language: 'English' },
  { id: 'en.pickthall', label: 'Pickthall', language: 'English' },
  { id: 'en.yusufali', label: 'Yusuf Ali', language: 'English' },
  { id: 'en.hilali', label: 'Hilali & Khan', language: 'English' },
  { id: 'ar.muyassar', label: 'Tafsir Al-Muyassar', language: 'Arabic' },
  { id: 'fr.hamidullah', label: 'Hamidullah', language: 'Français' },
  { id: 'es.cortes', label: 'Julio Cortés', language: 'Español' },
  { id: 'de.aburida', label: 'Abu Rida', language: 'Deutsch' },
  { id: 'ur.jalandhry', label: 'Jalandhry', language: 'اردو' },
  { id: 'tr.diyanet', label: 'Diyanet İşleri', language: 'Türkçe' },
  { id: 'id.indonesian', label: 'Kemenag RI', language: 'Bahasa Indonesia' },
  { id: 'ms.basmeih', label: 'Basmeih', language: 'Bahasa Melayu' },
  { id: 'ru.kuliev', label: 'Kuliev', language: 'Русский' },
  { id: 'bn.bengali', label: 'Muhiuddin Khan', language: 'বাংলা' },
  { id: 'hi.hindi', label: 'Farooq Khan & Nadwi', language: 'हिन्दी' },
];

export const RECITER_OPTIONS = [
  { id: 'ar.alafasy', label: 'Mishary Rashid Alafasy' },
  { id: 'ar.abdulbasitmurattal', label: 'Abdul Basit (Murattal)' },
  { id: 'ar.husary', label: 'Mahmoud Khalil Al-Husary' },
  { id: 'ar.minshawi', label: 'Muhammad Siddiq Al-Minshawi' },
  { id: 'ar.abdurrahmaansudais', label: 'Abdurrahman As-Sudais' },
];

export const HADITH_BOOKS = [
  {
    id: 'nawawi',
    arabicTitle: 'الأربعون النووية',
    englishTitle: 'Forty Hadith of an-Nawawi',
    authorArabic: 'الإمام يحيى بن شرف النووي',
    authorEnglish: 'Imam Yahya ibn Sharaf al-Nawawi',
    description: '42 foundational hadiths summarizing the core pillars of Islam.',
    hadithCount: 42,
  },
  {
    id: 'bukhari',
    arabicTitle: 'صحيح البخاري',
    englishTitle: 'Sahih al-Bukhari',
    authorArabic: 'الإمام محمد بن إسماعيل البخاري',
    authorEnglish: 'Imam Muhammad ibn Ismail al-Bukhari',
    description: 'Most authentic collection of Prophetic traditions organized across 97 books.',
    hadithCount: 7563,
  },
  {
    id: 'muslim',
    arabicTitle: 'صحيح مسلم',
    englishTitle: 'Sahih Muslim',
    authorArabic: 'الإمام مسلم بن الحجاج النيسابوري',
    authorEnglish: 'Imam Muslim ibn al-Hajjaj',
    description: 'Renowned authentic hadith compendium organized across 56 books.',
    hadithCount: 7563,
  },
  {
    id: 'ahmad',
    arabicTitle: 'مسند الإمام أحمد بن حنبل',
    englishTitle: 'Musnad Imam Ahmad ibn Hanbal',
    authorArabic: 'الإمام أحمد بن حنبل الشيباني',
    authorEnglish: 'Imam Ahmad ibn Hanbal',
    description: 'Major hadith compilation arranged by Companion (Musnad).',
    hadithCount: 1374,
  },
] as const;

type HadithBookId = (typeof HADITH_BOOKS)[number]['id'];

interface AhmadDataset {
  chapters: Array<{ id: number; arabic: string; english: string }>;
  hadiths: Array<{
    id?: number;
    idInBook?: number;
    chapterId?: number;
    arabic?: string;
    english?: { narrator?: string; text?: string } | string;
  }>;
}

const cache = new Map<string, { expiresAt: number; data: unknown }>();

function getCached<T>(key: string): T | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.data as T;
}

function setCached(key: string, data: unknown, ttlMs = 60 * 60 * 1000) {
  if (cache.size > 160) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { expiresAt: Date.now() + ttlMs, data });
}

function getQuranKeyHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const apiKey = process.env['QURAN_API_KEY']?.trim();
  if (apiKey) {
    headers['x-api-key'] = apiKey;
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  return headers;
}

function stripBom(str: string): string {
  return String(str || '').replace(/^\uFEFF/, '').trim();
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 15000, useCustomHeaders = false) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: useCustomHeaders ? getQuranKeyHeaders() : { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Upstream API HTTP ${res.status}`);
    }
    return (await res.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

async function loadTafsirForSurah(slug: string, surahNum: number): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  const cacheKey = `tafsir_${slug}_${surahNum}`;
  const cached = getCached<Array<[number, string]>>(cacheKey);
  if (cached) {
    for (const [k, v] of cached) map.set(k, v);
    return map;
  }
  try {
    const raw = await fetchJsonWithTimeout(`${TAFSIR_CDN_BASE}/${slug}/${surahNum}.json`, 15000);
    const items = Array.isArray(raw)
      ? (raw as Array<{ ayah?: number; text?: string }>)
      : Array.isArray((raw as { ayahs?: unknown[] })?.ayahs)
        ? ((raw as { ayahs: Array<{ ayah?: number; text?: string }> }).ayahs)
        : [];
    const pairs: Array<[number, string]> = [];
    for (const item of items) {
      const ayahNo = Number(item.ayah);
      const txt = stripBom(String(item.text || '')).replace(/<[^>]+>/g, '');
      if (Number.isInteger(ayahNo) && ayahNo > 0 && txt) {
        map.set(ayahNo, txt);
        pairs.push([ayahNo, txt]);
      }
    }
    if (pairs.length > 0) setCached(cacheKey, pairs, 6 * 60 * 60 * 1000);
  } catch (err) {
    console.warn(`[Quran:tafsir] Failed to fetch ${slug}/${surahNum}:`, err instanceof Error ? err.message : err);
  }
  return map;
}

async function loadAhmadDataset(): Promise<AhmadDataset> {
  const cached = getCached<AhmadDataset>('hadith_ahmad_full');
  if (cached) return cached;
  const raw = (await fetchJsonWithTimeout(AHMAD_JSON_URL, 25000)) as AhmadDataset;
  const clean: AhmadDataset = {
    chapters: Array.isArray(raw.chapters) ? raw.chapters : [],
    hadiths: Array.isArray(raw.hadiths) ? raw.hadiths : [],
  };
  setCached('hadith_ahmad_full', clean, 12 * 60 * 60 * 1000);
  return clean;
}

async function loadFawazInfo(): Promise<Record<string, { metadata?: { sections?: Record<string, string>; section_details?: Record<string, { hadithnumber_first?: number; hadithnumber_last?: number }> } }>> {
  const cached = getCached<Record<string, { metadata?: { sections?: Record<string, string>; section_details?: Record<string, { hadithnumber_first?: number; hadithnumber_last?: number }> } }>>('hadith_fawaz_info');
  if (cached) return cached;
  const data = (await fetchJsonWithTimeout(`${HADITH_CDN_BASE}/info.json`, 15000)) as Record<
    string,
    {
      metadata?: {
        sections?: Record<string, string>;
        section_details?: Record<string, { hadithnumber_first?: number; hadithnumber_last?: number }>;
      };
    }
  >;
  setCached('hadith_fawaz_info', data, 12 * 60 * 60 * 1000);
  return data;
}

// ── Status & options ──────────────────────────────────────────────────────────
router.get('/status', (_req, res) => {
  const hasCustomKey = Boolean(process.env['QURAN_API_KEY']?.trim());
  const hasClientId = Boolean(process.env['QURAN_CLIENT_ID']?.trim());
  const customBaseUrl = process.env['QURAN_API_BASE_URL']?.trim() || '';
  res.json({
    ok: true,
    customKeyConfigured: hasCustomKey || hasClientId,
    customBaseUrlConfigured: Boolean(customBaseUrl),
    provider: customBaseUrl ? 'custom+alquran-cloud' : 'alquran-cloud',
    translations: TRANSLATION_OPTIONS,
    reciters: RECITER_OPTIONS,
    tafsirs: TAFSIR_OPTIONS,
    hadithBooks: HADITH_BOOKS,
  });
});

// ── List all 114 Surahs ───────────────────────────────────────────────────────
router.get('/surahs', async (_req, res) => {
  try {
    const cached = getCached<{ surahs: unknown[] }>('surahs_all');
    if (cached) {
      res.json(cached);
      return;
    }

    const json = (await fetchJsonWithTimeout(
      `${ALQURAN_BASE}/surah`,
      12000,
      Boolean(process.env['QURAN_API_BASE_URL']),
    )) as { data?: Array<Record<string, unknown>> };
    const rawList = Array.isArray(json.data) ? json.data : [];
    const surahs = rawList.map((s) => ({
      number: Number(s.number),
      name: String(s.name || ''),
      englishName: String(s.englishName || ''),
      englishNameTranslation: String(s.englishNameTranslation || ''),
      revelationType: String(s.revelationType || 'Meccan'),
      numberOfAyahs: Number(s.numberOfAyahs || 0),
    }));

    const payload = { surahs };
    setCached('surahs_all', payload, 24 * 60 * 60 * 1000);
    res.json(payload);
  } catch (err) {
    console.error('[Quran:surahs]', err);
    res.status(502).json({ error: 'Could not load surah list from the Quran API.' });
  }
});

// ── Read single Surah (Arabic + Translation + Audio + Selectable Tafsir) ──────
router.get('/surah/:number', async (req, res) => {
  try {
    const num = Number(req.params.number);
    if (!Number.isInteger(num) || num < 1 || num > 114) {
      res.status(400).json({ error: 'Surah number must be between 1 and 114.' });
      return;
    }

    const rawTrans = typeof req.query.translation === 'string' ? req.query.translation.trim() : 'en.sahih';
    const translation = ALLOWED_TRANSLATIONS.has(rawTrans) ? rawTrans : 'en.sahih';
    const rawReciter = typeof req.query.reciter === 'string' ? req.query.reciter.trim() : 'ar.alafasy';
    const reciter = ALLOWED_RECITERS.has(rawReciter) ? rawReciter : 'ar.alafasy';
    const includeTafsir = req.query.tafsir === '1' || req.query.tafsir === 'true';
    const rawTafsirSlug =
      typeof req.query.tafsirSlug === 'string' ? req.query.tafsirSlug.trim() : 'ar-tafsir-muyassar';
    const tafsirSlug = ALLOWED_TAFSIRS.has(rawTafsirSlug) ? rawTafsirSlug : 'ar-tafsir-muyassar';

    const cacheKey = `surah_${num}_${translation}_${reciter}_${includeTafsir ? tafsirSlug : '0'}`;
    const cached = getCached<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const editions = ['quran-uthmani', translation, reciter];
    const needCloudMuyassar = includeTafsir && tafsirSlug === 'ar-tafsir-muyassar' && translation !== 'ar.muyassar';
    if (needCloudMuyassar) {
      editions.push('ar.muyassar');
    }

    const [jsonRaw, cdnTafsirMap] = await Promise.all([
      fetchJsonWithTimeout(`${ALQURAN_BASE}/surah/${num}/editions/${editions.join(',')}`, 15000),
      includeTafsir && tafsirSlug !== 'ar-tafsir-muyassar'
        ? loadTafsirForSurah(tafsirSlug, num)
        : Promise.resolve(new Map<number, string>()),
    ]);

    const json = jsonRaw as { data?: Array<Record<string, unknown>> };
    const dataArr = Array.isArray(json.data) ? json.data : [];
    if (dataArr.length < 3) {
      throw new Error('Incomplete surah response from Quran API.');
    }

    const arBlock = dataArr[0];
    const trBlock = dataArr[1];
    const auBlock = dataArr[2];
    const tfBlock = needCloudMuyassar
      ? dataArr[3]
      : includeTafsir && translation === 'ar.muyassar' && tafsirSlug === 'ar-tafsir-muyassar'
        ? trBlock
        : null;

    const arAyahs = Array.isArray(arBlock.ayahs) ? (arBlock.ayahs as Array<Record<string, unknown>>) : [];
    const trAyahs = Array.isArray(trBlock.ayahs) ? (trBlock.ayahs as Array<Record<string, unknown>>) : [];
    const auAyahs = Array.isArray(auBlock.ayahs) ? (auBlock.ayahs as Array<Record<string, unknown>>) : [];
    const tfAyahs = tfBlock && Array.isArray(tfBlock.ayahs) ? (tfBlock.ayahs as Array<Record<string, unknown>>) : [];

    const ayahs = arAyahs.map((a, idx) => {
      const tr = trAyahs[idx] || {};
      const au = auAyahs[idx] || {};
      const tf = tfAyahs[idx];
      const ayahInSurah = Number(a.numberInSurah);
      let arabicText = stripBom(String(a.text || ''));
      if (num !== 1 && num !== 9 && idx === 0) {
        arabicText = arabicText
          .replace(/^بِسْمِ\s+ٱللَّهِ\s+ٱلرَّحْمَٰنِ\s+ٱلرَّحِيمِ\s*/, '')
          .replace(/^بِسۡمِ\s+ٱللَّهِ\s+ٱلرَّحۡمَـٰنِ\s+ٱلرَّحِیمِ\s*/, '')
          .trim();
      }
      const tafsirText = includeTafsir
        ? cdnTafsirMap.get(ayahInSurah) || (tf ? stripBom(String(tf.text || '')) : undefined)
        : undefined;

      return {
        number: Number(a.number),
        numberInSurah: ayahInSurah,
        arabic: arabicText,
        translation: stripBom(String(tr.text || '')),
        tafsir: tafsirText,
        audio: typeof au.audio === 'string' ? au.audio : '',
        juz: Number(a.juz || 1),
        page: Number(a.page || 1),
        hizbQuarter: Number(a.hizbQuarter || 1),
        sajda: Boolean(a.sajda),
      };
    });

    const payload = {
      surah: {
        number: Number(arBlock.number),
        name: String(arBlock.name || ''),
        englishName: String(arBlock.englishName || ''),
        englishNameTranslation: String(arBlock.englishNameTranslation || ''),
        revelationType: String(arBlock.revelationType || 'Meccan'),
        numberOfAyahs: Number(arBlock.numberOfAyahs || ayahs.length),
      },
      translation,
      reciter,
      tafsirSlug: includeTafsir ? tafsirSlug : null,
      ayahs,
    };
    setCached(cacheKey, payload, 60 * 60 * 1000);
    res.json(payload);
  } catch (err) {
    console.error('[Quran:surah]', err);
    res.status(502).json({ error: 'Could not load surah verses from the Quran API.' });
  }
});

// ── Read Juz (1..30) ──────────────────────────────────────────────────────────
router.get('/juz/:number', async (req, res) => {
  try {
    const num = Number(req.params.number);
    if (!Number.isInteger(num) || num < 1 || num > 30) {
      res.status(400).json({ error: 'Juz number must be between 1 and 30.' });
      return;
    }
    const rawTrans = typeof req.query.translation === 'string' ? req.query.translation.trim() : 'en.sahih';
    const translation = ALLOWED_TRANSLATIONS.has(rawTrans) ? rawTrans : 'en.sahih';
    const cacheKey = `juz_${num}_${translation}`;
    const cached = getCached<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const [arJson, trJson] = (await Promise.all([
      fetchJsonWithTimeout(`${ALQURAN_BASE}/juz/${num}/quran-uthmani`, 15000),
      fetchJsonWithTimeout(`${ALQURAN_BASE}/juz/${num}/${translation}`, 15000),
    ])) as Array<{ data?: { ayahs?: Array<Record<string, unknown>> } }>;

    const arAyahs = Array.isArray(arJson.data?.ayahs) ? arJson.data!.ayahs : [];
    const trAyahs = Array.isArray(trJson.data?.ayahs) ? trJson.data!.ayahs : [];

    const ayahs = arAyahs.map((a, idx) => {
      const tr = trAyahs[idx] || {};
      const surahObj = (a.surah || {}) as Record<string, unknown>;
      return {
        number: Number(a.number),
        numberInSurah: Number(a.numberInSurah),
        surahNumber: Number(surahObj.number || 1),
        surahName: String(surahObj.name || ''),
        surahEnglishName: String(surahObj.englishName || ''),
        arabic: stripBom(String(a.text || '')),
        translation: stripBom(String(tr.text || '')),
        page: Number(a.page || 1),
      };
    });

    const payload = { juz: num, translation, ayahs };
    setCached(cacheKey, payload, 60 * 60 * 1000);
    res.json(payload);
  } catch (err) {
    console.error('[Quran:juz]', err);
    res.status(502).json({ error: 'Could not load Juz from the Quran API.' });
  }
});

// ── Search across the entire Quran ────────────────────────────────────────────
router.get('/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      res.status(400).json({ error: 'Please enter at least 2 characters to search.' });
      return;
    }
    const rawEdition = typeof req.query.edition === 'string' ? req.query.edition.trim() : 'en.sahih';
    const isArabicQuery = /[\u0600-\u06FF]/.test(q);
    const edition = isArabicQuery
      ? 'quran-simple-clean'
      : ALLOWED_TRANSLATIONS.has(rawEdition)
        ? rawEdition
        : 'en.sahih';

    const url = `${ALQURAN_BASE}/search/${encodeURIComponent(q)}/all/${edition}`;
    const json = (await fetchJsonWithTimeout(url, 12000)) as {
      data?: { count?: number; matches?: Array<Record<string, unknown>> };
    };
    const rawMatches = Array.isArray(json.data?.matches) ? json.data!.matches : [];
    const matches = rawMatches.slice(0, 40).map((m) => {
      const s = (m.surah || {}) as Record<string, unknown>;
      return {
        number: Number(m.number),
        numberInSurah: Number(m.numberInSurah),
        text: stripBom(String(m.text || '')),
        surahNumber: Number(s.number || 1),
        surahName: String(s.name || ''),
        surahEnglishName: String(s.englishName || ''),
        surahEnglishNameTranslation: String(s.englishNameTranslation || ''),
      };
    });

    res.json({
      query: q,
      edition,
      count: Number(json.data?.count || matches.length),
      matches,
    });
  } catch (err) {
    console.error('[Quran:search]', err);
    res.json({ query: String(req.query.q || ''), count: 0, matches: [] });
  }
});

// ── Ayah of the Day / Random Verse ────────────────────────────────────────────
router.get('/random', async (req, res) => {
  try {
    const rawTrans = typeof req.query.translation === 'string' ? req.query.translation.trim() : 'en.sahih';
    const translation = ALLOWED_TRANSLATIONS.has(rawTrans) ? rawTrans : 'en.sahih';
    const ayahNum = Math.floor(Math.random() * 6236) + 1;
    const url = `${ALQURAN_BASE}/ayah/${ayahNum}/editions/quran-uthmani,${translation},ar.alafasy`;
    const json = (await fetchJsonWithTimeout(url, 10000)) as {
      data?: Array<Record<string, unknown>>;
    };
    const arr = Array.isArray(json.data) ? json.data : [];
    if (arr.length < 2) throw new Error('Could not fetch random verse.');
    const ar = arr[0];
    const tr = arr[1];
    const au = arr[2] || {};
    const s = (ar.surah || {}) as Record<string, unknown>;
    res.json({
      verse: {
        number: Number(ar.number),
        numberInSurah: Number(ar.numberInSurah),
        arabic: stripBom(String(ar.text || '')),
        translation: stripBom(String(tr.text || '')),
        audio: typeof au.audio === 'string' ? au.audio : '',
        surahNumber: Number(s.number || 1),
        surahName: String(s.name || ''),
        surahEnglishName: String(s.englishName || ''),
        surahEnglishNameTranslation: String(s.englishNameTranslation || ''),
      },
    });
  } catch (err) {
    console.error('[Quran:random]', err);
    res.status(502).json({ error: 'Could not load verse right now.' });
  }
});

// ── HADITH COLLECTIONS (الأربعون النووية، البخاري، مسلم، مسند أحمد) ──────────
router.get('/hadith/books', (_req, res) => {
  res.json({ books: HADITH_BOOKS });
});

router.get('/hadith/random', async (_req, res) => {
  try {
    const picks: HadithBookId[] = ['nawawi', 'bukhari', 'muslim', 'ahmad'];
    const bookId = picks[Math.floor(Math.random() * picks.length)];
    const bookMeta = HADITH_BOOKS.find((b) => b.id === bookId)!;

    if (bookId === 'ahmad') {
      const ds = await loadAhmadDataset();
      const h = ds.hadiths[Math.floor(Math.random() * ds.hadiths.length)];
      const enObj = typeof h.english === 'object' && h.english ? h.english : { text: String(h.english || '') };
      res.json({
        hadith: {
          bookId,
          bookArabic: bookMeta.arabicTitle,
          bookEnglish: bookMeta.englishTitle,
          hadithNumber: h.idInBook || h.id || 1,
          arabic: stripBom(h.arabic || ''),
          english: stripBom(enObj.text || ''),
          narrator: stripBom(enObj.narrator || ''),
        },
      });
      return;
    }

    const arUrl =
      bookId === 'nawawi'
        ? `${HADITH_CDN_BASE}/editions/ara-nawawi.min.json`
        : `${HADITH_CDN_BASE}/editions/ara-${bookId}/sections/${Math.floor(Math.random() * 10) + 1}.min.json`;
    const enUrl =
      bookId === 'nawawi'
        ? `${HADITH_CDN_BASE}/editions/eng-nawawi.min.json`
        : arUrl.replace('/ara-', '/eng-');
    const [arRes, enRes] = (await Promise.all([
      fetchJsonWithTimeout(arUrl, 15000),
      fetchJsonWithTimeout(enUrl, 15000),
    ])) as Array<{ hadiths?: Array<{ hadithnumber?: number; text?: string }> }>;
    const arList = (arRes.hadiths || []).filter((h) => stripBom(h?.text || '').length > 0);
    const enList = enRes.hadiths || [];
    const idx = Math.floor(Math.random() * Math.max(1, arList.length));
    const ar = arList[idx];
    const en = enList.find((x) => x.hadithnumber === ar?.hadithnumber) || enList[idx];
    res.json({
      hadith: {
        bookId,
        bookArabic: bookMeta.arabicTitle,
        bookEnglish: bookMeta.englishTitle,
        hadithNumber: ar?.hadithnumber || idx + 1,
        arabic: stripBom(ar?.text || ''),
        english: stripBom(en?.text || ''),
      },
    });
  } catch (err) {
    console.error('[Hadith:random]', err);
    res.status(502).json({ error: 'Could not load random hadith.' });
  }
});

router.get('/hadith/:book/sections', async (req, res) => {
  try {
    const book = req.params.book as HadithBookId;
    if (!HADITH_BOOKS.some((b) => b.id === book)) {
      res.status(404).json({ error: 'Unknown hadith collection.' });
      return;
    }

    if (book === 'ahmad') {
      const ds = await loadAhmadDataset();
      const counts = new Map<number, number>();
      for (const h of ds.hadiths) {
        const cid = Number(h.chapterId || 0);
        counts.set(cid, (counts.get(cid) || 0) + 1);
      }
      const sections = ds.chapters.map((ch) => ({
        id: String(ch.id),
        arabicTitle: ch.arabic,
        englishTitle: ch.english,
        count: counts.get(ch.id) || 0,
      }));
      res.json({ book, sections });
      return;
    }

    if (book === 'nawawi') {
      res.json({
        book,
        sections: [
          {
            id: '1',
            arabicTitle: 'الأربعون النووية (كاملة)',
            englishTitle: 'All 42 Hadiths of Imam Nawawi',
            count: 42,
          },
        ],
      });
      return;
    }

    const info = await loadFawazInfo();
    const meta = info[book]?.metadata;
    const rawSections = meta?.sections || {};
    const details = meta?.section_details || {};
    const sections = Object.entries(rawSections)
      .filter(([id, name]) => Number(id) > 0 && String(name || '').trim().length > 0)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([id, name]) => {
        const det = details[id];
        const count =
          det && det.hadithnumber_last && det.hadithnumber_first
            ? Math.max(0, det.hadithnumber_last - det.hadithnumber_first + 1)
            : 0;
        return {
          id,
          arabicTitle: '',
          englishTitle: String(name),
          count,
        };
      });

    res.json({ book, sections });
  } catch (err) {
    console.error('[Hadith:sections]', err);
    res.status(502).json({ error: 'Could not load hadith chapters.' });
  }
});

router.get('/hadith/:book/section/:sectionId', async (req, res) => {
  try {
    const book = req.params.book as HadithBookId;
    const sectionId = String(req.params.sectionId || '1').trim();
    if (!HADITH_BOOKS.some((b) => b.id === book)) {
      res.status(404).json({ error: 'Unknown hadith collection.' });
      return;
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.max(5, Math.min(50, Number(req.query.limit) || 20));
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    let allItems: Array<{
      hadithNumber: number;
      arabic: string;
      english: string;
      narrator?: string;
      grades?: string[];
    }> = [];

    if (book === 'ahmad') {
      const ds = await loadAhmadDataset();
      const targetChapter = Number(sectionId);
      const list = ds.hadiths.filter((h) =>
        sectionId === 'all' ? true : Number(h.chapterId) === targetChapter,
      );
      allItems = list.map((h, idx) => {
        const enObj = typeof h.english === 'object' && h.english ? h.english : { text: String(h.english || '') };
        return {
          hadithNumber: Number(h.idInBook || h.id || idx + 1),
          arabic: stripBom(h.arabic || ''),
          english: stripBom(enObj.text || ''),
          narrator: stripBom(enObj.narrator || ''),
        };
      });
    } else {
      const secNum = Math.max(1, Number(sectionId) || 1);
      const cacheKey = `hadith_${book}_sec_${secNum}`;
      const cached = getCached<typeof allItems>(cacheKey);
      if (cached) {
        allItems = cached;
      } else {
        const arUrl =
          book === 'nawawi'
            ? `${HADITH_CDN_BASE}/editions/ara-nawawi.min.json`
            : `${HADITH_CDN_BASE}/editions/ara-${book}/sections/${secNum}.min.json`;
        const enUrl =
          book === 'nawawi'
            ? `${HADITH_CDN_BASE}/editions/eng-nawawi.min.json`
            : `${HADITH_CDN_BASE}/editions/eng-${book}/sections/${secNum}.min.json`;
        const [arRes, enRes] = (await Promise.all([
          fetchJsonWithTimeout(arUrl, 18000),
          fetchJsonWithTimeout(enUrl, 18000),
        ])) as Array<{
          hadiths?: Array<{ hadithnumber?: number; text?: string; grades?: Array<{ name?: string; grade?: string }> }>;
        }>;
        const arList = Array.isArray(arRes.hadiths) ? arRes.hadiths : [];
        const enList = Array.isArray(enRes.hadiths) ? enRes.hadiths : [];
        const enByNum = new Map<number, string>();
        for (const eh of enList) {
          if (eh.hadithnumber != null) enByNum.set(Number(eh.hadithnumber), stripBom(eh.text || ''));
        }
        allItems = arList
          .map((ah, idx) => ({
            hadithNumber: Number(ah.hadithnumber || idx + 1),
            arabic: stripBom(ah.text || ''),
            english: enByNum.get(Number(ah.hadithnumber)) || stripBom(enList[idx]?.text || ''),
            grades: Array.isArray(ah.grades)
              ? ah.grades.map((g) => `${g.name || ''}: ${g.grade || ''}`.trim()).filter(Boolean)
              : undefined,
          }))
          .filter((item) => item.arabic.length > 0 || item.english.length > 0);
        setCached(cacheKey, allItems, 6 * 60 * 60 * 1000);
      }
    }

    const filtered = q
      ? allItems.filter(
          (item) =>
            String(item.hadithNumber) === q ||
            item.arabic.toLowerCase().includes(q) ||
            item.english.toLowerCase().includes(q) ||
            (item.narrator || '').toLowerCase().includes(q),
        )
      : allItems;

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const hadiths = filtered.slice(start, start + limit);

    res.json({
      book,
      sectionId,
      page: safePage,
      limit,
      total,
      totalPages,
      hadiths,
    });
  } catch (err) {
    console.error('[Hadith:section]', err);
    res.status(502).json({ error: 'Could not load hadiths for this chapter.' });
  }
});

export default router;
