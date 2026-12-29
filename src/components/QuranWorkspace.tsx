import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Check,
  Copy,
  Loader2,
  Pause,
  Play,
  ScrollText,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from 'lucide-react';
import { HadithLibraryView } from './HadithLibraryView';

interface SurahMeta {
  number: number;
  name: string;
  englishName: string;
  englishNameTranslation: string;
  revelationType: string;
  numberOfAyahs: number;
}

interface AyahItem {
  number: number;
  numberInSurah: number;
  arabic: string;
  translation: string;
  tafsir?: string;
  audio?: string;
  juz?: number;
  page?: number;
  sajda?: boolean;
  surahNumber?: number;
  surahName?: string;
  surahEnglishName?: string;
}

interface SearchMatch {
  number: number;
  numberInSurah: number;
  text: string;
  surahNumber: number;
  surahName: string;
  surahEnglishName: string;
  surahEnglishNameTranslation: string;
}

interface BookmarkEntry {
  surahNumber: number;
  surahEnglishName: string;
  numberInSurah: number;
  arabic: string;
  translation: string;
}

interface EditionOption {
  id: string;
  label: string;
  language?: string;
}

interface TafsirOption {
  id: string;
  label: string;
  englishLabel: string;
  language: 'ar' | 'en';
}

const DEFAULT_TAFSIR_OPTIONS: TafsirOption[] = [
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
];

const BOOKMARKS_KEY = 'luna_quran_bookmarks_v1';
const LAST_SURAH_KEY = 'luna_quran_last_surah_v1';
const FONT_CLASSES = [
  'text-[22px] leading-[2.1]',
  'text-[26px] leading-[2.15]',
  'text-[30px] leading-[2.2]',
  'text-[35px] leading-[2.25]',
  'text-[40px] leading-[2.25]',
];

function loadBookmarks(): BookmarkEntry[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as BookmarkEntry[]) : [];
  } catch {
    return [];
  }
}

export function QuranWorkspace() {
  const [sectionTab, setSectionTab] = useState<'quran' | 'hadith'>('quran');
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
  const [translations, setTranslations] = useState<EditionOption[]>([
    { id: 'en.sahih', label: 'Saheeh International', language: 'English' },
  ]);
  const [reciters, setReciters] = useState<EditionOption[]>([
    { id: 'ar.alafasy', label: 'Mishary Rashid Alafasy' },
  ]);
  const [tafsirOptions, setTafsirOptions] = useState<TafsirOption[]>(DEFAULT_TAFSIR_OPTIONS);

  const [activeTab, setActiveTab] = useState<'surahs' | 'juz' | 'bookmarks'>('surahs');
  const [revelationFilter, setRevelationFilter] = useState<'all' | 'Meccan' | 'Medinan'>('all');
  const [surahQuery, setSurahQuery] = useState('');
  const [selectedSurahNum, setSelectedSurahNum] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LAST_SURAH_KEY));
      return Number.isInteger(saved) && saved >= 1 && saved <= 114 ? saved : 1;
    } catch {
      return 1;
    }
  });
  const [selectedJuzNum, setSelectedJuzNum] = useState<number | null>(null);
  const [translation, setTranslation] = useState('en.sahih');
  const [reciter, setReciter] = useState('ar.alafasy');
  const [showTranslation, setShowTranslation] = useState(true);
  const [showTafsir, setShowTafsir] = useState(false);
  const [tafsirSlug, setTafsirSlug] = useState('ar-tafsir-muyassar');
  const [fontIdx, setFontIdx] = useState(2);

  const [currentSurah, setCurrentSurah] = useState<SurahMeta | null>(null);
  const [ayahs, setAyahs] = useState<AyahItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingVerses, setLoadingVerses] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>(loadBookmarks);
  const [highlightAyah, setHighlightAyah] = useState<number | null>(null);

  // Global search
  const [searchOpen, setSearchOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [randomVerse, setRandomVerse] = useState<{
    arabic: string;
    translation: string;
    surahNumber: number;
    surahEnglishName: string;
    numberInSurah: number;
    audio?: string;
  } | null>(null);
  const [loadingRandom, setLoadingRandom] = useState(false);

  // Mobile sidebar drawer
  const [mobileListOpen, setMobileListOpen] = useState(false);

  // Continuous audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const autoAdvanceRef = useRef(autoAdvance);
  const ayahsRef = useRef(ayahs);

  useEffect(() => {
    autoAdvanceRef.current = autoAdvance;
  }, [autoAdvance]);

  useEffect(() => {
    ayahsRef.current = ayahs;
  }, [ayahs]);

  useEffect(() => {
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks));
    } catch {
      // ignore storage errors
    }
  }, [bookmarks]);

  // Initial load: status options + 114 surahs
  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingList(true);
      try {
        const [statusRes, surahsRes] = await Promise.all([
          fetch('/api/quran/status'),
          fetch('/api/quran/surahs'),
        ]);
        const statusData = (await statusRes.json().catch(() => ({}))) as {
          translations?: EditionOption[];
          reciters?: EditionOption[];
          tafsirs?: TafsirOption[];
        };
        if (active && Array.isArray(statusData.translations) && statusData.translations.length > 0) {
          setTranslations(statusData.translations);
        }
        if (active && Array.isArray(statusData.reciters) && statusData.reciters.length > 0) {
          setReciters(statusData.reciters);
        }
        if (active && Array.isArray(statusData.tafsirs) && statusData.tafsirs.length > 0) {
          setTafsirOptions(statusData.tafsirs);
        }
        const surahData = (await surahsRes.json().catch(() => ({}))) as {
          surahs?: SurahMeta[];
          error?: string;
        };
        if (!surahsRes.ok) throw new Error(surahData.error || 'Could not load surah list.');
        if (active && Array.isArray(surahData.surahs)) {
          setSurahs(surahData.surahs);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Could not load Quran data.');
      } finally {
        if (active) setLoadingList(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load selected Surah
  useEffect(() => {
    if (selectedJuzNum !== null) return;
    let active = true;
    (async () => {
      setLoadingVerses(true);
      setError('');
      try {
        const params = new URLSearchParams({
          translation,
          reciter,
          tafsir: showTafsir ? '1' : '0',
          tafsirSlug,
        });
        const res = await fetch(`/api/quran/surah/${selectedSurahNum}?${params.toString()}`);
        const data = (await res.json().catch(() => ({}))) as {
          surah?: SurahMeta;
          ayahs?: AyahItem[];
          error?: string;
        };
        if (!res.ok || !data.surah) throw new Error(data.error || 'Failed to load surah.');
        if (active) {
          setCurrentSurah(data.surah);
          setAyahs(Array.isArray(data.ayahs) ? data.ayahs : []);
          try {
            localStorage.setItem(LAST_SURAH_KEY, String(selectedSurahNum));
          } catch {
            // ignore
          }
          // stop audio when switching surah
          if (playingIdx !== null) {
            audioRef.current?.pause();
            setPlayingIdx(null);
            setIsPlaying(false);
          }
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load surah.');
      } finally {
        if (active) setLoadingVerses(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSurahNum, translation, reciter, showTafsir, tafsirSlug, selectedJuzNum]);

  // Load selected Juz
  useEffect(() => {
    if (selectedJuzNum === null) return;
    let active = true;
    (async () => {
      setLoadingVerses(true);
      setError('');
      try {
        const res = await fetch(
          `/api/quran/juz/${selectedJuzNum}?translation=${encodeURIComponent(translation)}`,
        );
        const data = (await res.json().catch(() => ({}))) as {
          ayahs?: AyahItem[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Failed to load Juz.');
        if (active) {
          setCurrentSurah(null);
          setAyahs(Array.isArray(data.ayahs) ? data.ayahs : []);
          audioRef.current?.pause();
          setPlayingIdx(null);
          setIsPlaying(false);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load Juz.');
      } finally {
        if (active) setLoadingVerses(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedJuzNum, translation]);

  // Scroll highlighted or playing ayah into view
  useEffect(() => {
    const targetNum =
      playingIdx !== null && ayahs[playingIdx]
        ? ayahs[playingIdx].numberInSurah
        : highlightAyah;
    if (!targetNum) return;
    const el = document.getElementById(`quran-ayah-${targetNum}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [playingIdx, highlightAyah, ayahs]);

  // Setup HTML audio element listeners once
  useEffect(() => {
    const audio = new Audio();
    audioRef.current = audio;

    const onEnded = () => {
      setPlayingIdx((prev) => {
        if (prev === null) return null;
        if (autoAdvanceRef.current && prev + 1 < ayahsRef.current.length) {
          const next = ayahsRef.current[prev + 1];
          if (next?.audio) {
            audio.src = next.audio;
            void audio.play().catch(() => setIsPlaying(false));
            return prev + 1;
          }
        }
        setIsPlaying(false);
        return null;
      });
    };

    const onPause = () => setIsPlaying(false);
    const onPlay = () => setIsPlaying(true);

    audio.addEventListener('ended', onEnded);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('play', onPlay);

    return () => {
      audio.pause();
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('play', onPlay);
      audioRef.current = null;
    };
  }, []);

  const playAyahAtIndex = (idx: number) => {
    const audio = audioRef.current;
    const target = ayahs[idx];
    if (!audio || !target?.audio) return;

    if (playingIdx === idx) {
      if (isPlaying) {
        audio.pause();
      } else {
        void audio.play().catch(() => {});
      }
      return;
    }

    setPlayingIdx(idx);
    audio.src = target.audio;
    void audio.play().catch(() => setIsPlaying(false));
  };

  const stopAudio = () => {
    audioRef.current?.pause();
    setPlayingIdx(null);
    setIsPlaying(false);
  };

  const toggleBookmark = (ayah: AyahItem) => {
    const sNum = ayah.surahNumber || currentSurah?.number || selectedSurahNum;
    const sName = ayah.surahEnglishName || currentSurah?.englishName || `Surah ${sNum}`;
    setBookmarks((prev) => {
      const exists = prev.some(
        (b) => b.surahNumber === sNum && b.numberInSurah === ayah.numberInSurah,
      );
      if (exists) {
        return prev.filter(
          (b) => !(b.surahNumber === sNum && b.numberInSurah === ayah.numberInSurah),
        );
      }
      return [
        {
          surahNumber: sNum,
          surahEnglishName: sName,
          numberInSurah: ayah.numberInSurah,
          arabic: ayah.arabic,
          translation: ayah.translation,
        },
        ...prev.slice(0, 49),
      ];
    });
  };

  const isBookmarked = (ayah: AyahItem) => {
    const sNum = ayah.surahNumber || currentSurah?.number || selectedSurahNum;
    return bookmarks.some((b) => b.surahNumber === sNum && b.numberInSurah === ayah.numberInSurah);
  };

  const copyVerse = async (ayah: AyahItem) => {
    const sNum = ayah.surahNumber || currentSurah?.number || selectedSurahNum;
    const sName = ayah.surahEnglishName || currentSurah?.englishName || `Surah ${sNum}`;
    const text = `${ayah.arabic}\n\n${ayah.translation}\n— Surah ${sName} (${sNum}:${ayah.numberInSurah})`;
    await navigator.clipboard.writeText(text);
    const key = `${sNum}:${ayah.numberInSurah}`;
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const openSurahAndVerse = (surahNum: number, ayahNum?: number) => {
    setSelectedJuzNum(null);
    setSelectedSurahNum(surahNum);
    setSearchOpen(false);
    setMobileListOpen(false);
    if (ayahNum) {
      setHighlightAyah(ayahNum);
      window.setTimeout(() => setHighlightAyah(null), 5000);
    }
  };

  const handleGlobalSearch = async () => {
    const q = globalQuery.trim();
    if (q.length < 2 || searching) return;
    setSearching(true);
    try {
      const res = await fetch(
        `/api/quran/search?q=${encodeURIComponent(q)}&edition=${encodeURIComponent(translation)}`,
      );
      const data = (await res.json().catch(() => ({}))) as { matches?: SearchMatch[] };
      setSearchResults(Array.isArray(data.matches) ? data.matches : []);
    } finally {
      setSearching(false);
    }
  };

  const handleRandomVerse = async () => {
    setLoadingRandom(true);
    try {
      const res = await fetch(`/api/quran/random?translation=${encodeURIComponent(translation)}`);
      const data = (await res.json().catch(() => ({}))) as {
        verse?: {
          arabic: string;
          translation: string;
          surahNumber: number;
          surahEnglishName: string;
          numberInSurah: number;
          audio?: string;
        };
      };
      if (data.verse) setRandomVerse(data.verse);
    } finally {
      setLoadingRandom(false);
    }
  };

  const filteredSurahs = useMemo(() => {
    const q = surahQuery.trim().toLowerCase();
    return surahs.filter((s) => {
      if (revelationFilter !== 'all' && s.revelationType !== revelationFilter) return false;
      if (!q) return true;
      return (
        String(s.number) === q ||
        s.englishName.toLowerCase().includes(q) ||
        s.englishNameTranslation.toLowerCase().includes(q) ||
        s.name.includes(q)
      );
    });
  }, [surahs, surahQuery, revelationFilter]);

  const activeReciterLabel =
    reciters.find((r) => r.id === reciter)?.label || 'Mishary Rashid Alafasy';
  const activeTafsir =
    tafsirOptions.find((t) => t.id === tafsirSlug) || DEFAULT_TAFSIR_OPTIONS[0];
  const showBismillah =
    selectedJuzNum === null && currentSurah && currentSurah.number !== 1 && currentSurah.number !== 9;

  const switchSectionTab = (next: 'quran' | 'hadith') => {
    if (next === 'hadith') {
      stopAudio();
    }
    setSectionTab(next);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-[#E2E8F0] dark:border-[#242938] space-y-2.5">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#1A1E28]">
          {(
            [
              { id: 'surahs', label: 'Surahs' },
              { id: 'juz', label: 'Juz' },
              { id: 'bookmarks', label: `Saved (${bookmarks.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                activeTab === t.id
                  ? 'bg-[#047857] text-white'
                  : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTab === 'surahs' && (
          <>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                value={surahQuery}
                onChange={(e) => setSurahQuery(e.target.value)}
                placeholder="Search surah (name or 1–114)..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#0E1016] text-xs focus:outline-none focus:border-[#047857]"
              />
            </div>
            <div className="flex gap-1">
              {(['all', 'Meccan', 'Medinan'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRevelationFilter(r)}
                  className={`flex-1 py-1 rounded-md text-[10px] font-medium border transition-colors ${
                    revelationFilter === r
                      ? 'border-[#047857] bg-[#047857]/10 text-[#047857] dark:text-[#34D399]'
                      : 'border-[#E2E8F0] dark:border-[#2A3042] text-[#64748B]'
                  }`}
                >
                  {r === 'all' ? 'All' : r}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {activeTab === 'surahs' &&
          (loadingList ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="w-4 h-4 animate-spin text-[#047857]" />
              <span>Loading surahs...</span>
            </div>
          ) : (
            filteredSurahs.map((s) => {
              const active = selectedJuzNum === null && selectedSurahNum === s.number;
              return (
                <button
                  key={s.number}
                  type="button"
                  onClick={() => openSurahAndVerse(s.number)}
                  className={`w-full text-start px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors ${
                    active
                      ? 'bg-[#ECFDF5] dark:bg-[#064E3B]/35 border border-[#047857]/40'
                      : 'hover:bg-[#F1F5F9] dark:hover:bg-[#1A1E28] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums ${
                        active
                          ? 'bg-[#047857] text-white'
                          : 'bg-[#F1F5F9] dark:bg-[#1F2430] text-[#475569] dark:text-[#CBD5E1]'
                      }`}
                    >
                      {s.number}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                        {s.englishName}
                      </div>
                      <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate">
                        {s.englishNameTranslation} · {s.numberOfAyahs} ayahs
                      </div>
                    </div>
                  </div>
                  <span
                    dir="rtl"
                    className="font-['Amiri',serif] text-base text-[#047857] dark:text-[#34D399] shrink-0"
                  >
                    {s.name.replace(/^سُورَةُ\s*/, '')}
                  </span>
                </button>
              );
            })
          ))}

        {activeTab === 'juz' && (
          <div className="grid grid-cols-2 gap-1.5 p-1">
            {Array.from({ length: 30 }, (_, i) => i + 1).map((juz) => {
              const active = selectedJuzNum === juz;
              return (
                <button
                  key={juz}
                  type="button"
                  onClick={() => {
                    setSelectedJuzNum(juz);
                    setMobileListOpen(false);
                  }}
                  className={`py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#047857] border-[#047857] text-white'
                      : 'bg-white dark:bg-[#141720] border-[#E2E8F0] dark:border-[#242938] text-[#334155] dark:text-[#CBD5E1] hover:border-[#047857]'
                  }`}
                >
                  Juz {juz}
                </button>
              );
            })}
          </div>
        )}

        {activeTab === 'bookmarks' &&
          (bookmarks.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-[#64748B]">
              No saved verses yet. Tap the bookmark icon on any ayah to keep it here.
            </div>
          ) : (
            bookmarks.map((b) => (
              <div
                key={`${b.surahNumber}:${b.numberInSurah}`}
                className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openSurahAndVerse(b.surahNumber, b.numberInSurah)}
                    className="text-[11px] font-semibold text-[#047857] dark:text-[#34D399] hover:underline"
                  >
                    {b.surahEnglishName} ({b.surahNumber}:{b.numberInSurah})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBookmarks((prev) =>
                        prev.filter(
                          (x) =>
                            !(x.surahNumber === b.surahNumber && x.numberInSurah === b.numberInSurah),
                        ),
                      )
                    }
                    className="text-[#94A3B8] hover:text-red-500"
                    aria-label="Remove bookmark"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p
                  dir="rtl"
                  className="font-['Amiri',serif] text-sm line-clamp-2 text-[#0F172A] dark:text-[#F1F5F9]"
                >
                  {b.arabic}
                </p>
                <p className="text-[11px] line-clamp-2 text-[#64748B]">{b.translation}</p>
              </div>
            ))
          ))}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#FAFBF9] dark:bg-[#0C0F0E] overflow-hidden">
      {/* Top Section Switcher: Quran & Tafsir vs Hadith Library */}
      <div className="shrink-0 px-4 sm:px-6 py-2 border-b border-[#E2E8F0] dark:border-[#1E2623] bg-white dark:bg-[#0F1412] flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#1A201E]">
          <button
            type="button"
            onClick={() => switchSectionTab('quran')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              sectionTab === 'quran'
                ? 'bg-[#047857] text-white shadow-sm'
                : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>القرآن الكريم والتفسير</span>
          </button>
          <button
            type="button"
            onClick={() => switchSectionTab('hadith')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              sectionTab === 'hadith'
                ? 'bg-[#047857] text-white shadow-sm'
                : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            <span>الحديث والسنة (النووية · البخاري · مسلم · أحمد)</span>
          </button>
        </div>
        <div className="hidden md:block text-[11px] text-[#64748B] dark:text-[#94A3B8]">
          {sectionTab === 'quran'
            ? '114 Surahs · 10 Tafsir Editions · Audio Recitation'
            : '4 Authentic Hadith Collections'}
        </div>
      </div>

      {sectionTab === 'hadith' ? (
        <div className="flex-1 min-h-0">
          <HadithLibraryView />
        </div>
      ) : (
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
      {/* Desktop Surah List Sidebar */}
      <aside className="hidden lg:flex w-72 shrink-0 flex-col border-r border-[#E2E8F0] dark:border-[#1E2623] bg-white dark:bg-[#111514]">
        {sidebarContent}
      </aside>

      {/* Mobile Surah Drawer */}
      {mobileListOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div className="w-80 max-w-[85vw] bg-white dark:bg-[#111514] h-full shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] dark:border-[#242938]">
              <span className="text-sm font-semibold">Browse Quran</span>
              <button
                type="button"
                onClick={() => setMobileListOpen(false)}
                className="p-1 text-[#64748B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">{sidebarContent}</div>
          </div>
          <button
            type="button"
            aria-label="Close drawer"
            onClick={() => setMobileListOpen(false)}
            className="flex-1 bg-black/40"
          />
        </div>
      )}

      {/* Main Reader Pane */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        {/* Top Controls Toolbar */}
        <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-[#E2E8F0] dark:border-[#1E2623] bg-white/95 dark:bg-[#111514]/95 backdrop-blur flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileListOpen(true)}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] text-xs font-medium"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#047857]" />
              <span>Surahs</span>
            </button>

            <select
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              aria-label="Translation"
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1211] text-xs focus:outline-none focus:border-[#047857]"
            >
              {translations.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.language ? `${t.language} — ${t.label}` : t.label}
                </option>
              ))}
            </select>

            {selectedJuzNum === null && (
              <select
                value={reciter}
                onChange={(e) => setReciter(e.target.value)}
                aria-label="Reciter"
                className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1211] text-xs focus:outline-none focus:border-[#047857]"
              >
                {reciters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setFontIdx((i) => Math.max(0, i - 1))}
                className="px-2 py-1 hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623]"
                title="Decrease Arabic font size"
              >
                A-
              </button>
              <button
                type="button"
                onClick={() => setFontIdx((i) => Math.min(FONT_CLASSES.length - 1, i + 1))}
                className="px-2 py-1 border-l border-[#E2E8F0] dark:border-[#2A3042] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623]"
                title="Increase Arabic font size"
              >
                A+
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowTranslation((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                showTranslation
                  ? 'border-[#047857]/40 bg-[#047857]/10 text-[#047857] dark:text-[#34D399]'
                  : 'border-[#E2E8F0] dark:border-[#2A3042] text-[#64748B]'
              }`}
            >
              Translation
            </button>

            {selectedJuzNum === null && (
              <>
                <button
                  type="button"
                  onClick={() => setShowTafsir((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    showTafsir
                      ? 'border-[#B45309]/40 bg-[#FEF3C7] dark:bg-[#78350F]/30 text-[#92400E] dark:text-[#FCD34D]'
                      : 'border-[#E2E8F0] dark:border-[#2A3042] text-[#64748B]'
                  }`}
                >
                  التفسير / Tafsir
                </button>
                {showTafsir && (
                  <select
                    value={tafsirSlug}
                    onChange={(e) => setTafsirSlug(e.target.value)}
                    aria-label="Select Tafsir edition"
                    className="px-2.5 py-1.5 rounded-lg border border-[#B45309]/40 bg-[#FFFBEB] dark:bg-[#1D1A12] text-[#92400E] dark:text-[#FCD34D] text-xs font-medium focus:outline-none focus:border-[#B45309]"
                  >
                    {tafsirOptions.map((tf) => (
                      <option key={tf.id} value={tf.id}>
                        {tf.label}
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => void handleRandomVerse()}
              disabled={loadingRandom}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] text-xs font-medium hover:border-[#047857] transition-colors"
              title="Random Ayah"
            >
              {loadingRandom ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Shuffle className="w-3.5 h-3.5 text-[#047857]" />}
              <span className="hidden sm:inline">Daily Ayah</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-medium transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className={`flex-1 overflow-y-auto px-4 sm:px-8 py-6 ${playingIdx !== null ? 'pb-28' : 'pb-10'}`}>
          <div className="max-w-4xl mx-auto space-y-5">
            {/* Global Search Drawer */}
            {searchOpen && (
              <div className="rounded-2xl border border-[#047857]/30 bg-white dark:bg-[#141A18] p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    Search Across All 114 Surahs (English or Arabic)
                  </span>
                  <button
                    type="button"
                    onClick={() => setSearchOpen(false)}
                    className="p-1 text-[#64748B] hover:text-[#0F172A]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleGlobalSearch();
                  }}
                  className="flex gap-2"
                >
                  <input
                    dir="auto"
                    type="text"
                    value={globalQuery}
                    onChange={(e) => setGlobalQuery(e.target.value)}
                    placeholder="e.g. mercy, patience, light, or رحمة..."
                    className="flex-1 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1211] text-sm focus:outline-none focus:border-[#047857]"
                  />
                  <button
                    type="submit"
                    disabled={searching || globalQuery.trim().length < 2}
                    className="px-4 py-2 rounded-xl bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {searching ? 'Searching...' : 'Search'}
                  </button>
                </form>

                {searchResults.length > 0 && (
                  <div className="max-h-72 overflow-y-auto space-y-2 pt-1">
                    {searchResults.map((m) => (
                      <button
                        key={`${m.surahNumber}:${m.numberInSurah}`}
                        type="button"
                        onClick={() => openSurahAndVerse(m.surahNumber, m.numberInSurah)}
                        className="w-full text-start p-3 rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-[#F8FAFC] dark:bg-[#0E1211] hover:border-[#047857] transition-colors space-y-1"
                      >
                        <div className="text-[11px] font-semibold text-[#047857] dark:text-[#34D399]">
                          Surah {m.surahEnglishName} ({m.surahNumber}:{m.numberInSurah})
                        </div>
                        <p dir="auto" className="text-xs text-[#334155] dark:text-[#CBD5E1]">
                          {m.text}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Random / Daily Ayah Banner */}
            {randomVerse && (
              <div className="rounded-2xl border border-[#B45309]/30 bg-gradient-to-br from-[#FFFBEB] to-[#ECFDF5] dark:from-[#1E1A11] dark:to-[#0F1E1A] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#B45309] dark:text-[#FCD34D]">
                    Reflection · Surah {randomVerse.surahEnglishName} ({randomVerse.surahNumber}:{randomVerse.numberInSurah})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openSurahAndVerse(randomVerse.surahNumber, randomVerse.numberInSurah)
                      }
                      className="text-xs font-medium text-[#047857] dark:text-[#34D399] hover:underline"
                    >
                      Open Surah
                    </button>
                    <button
                      type="button"
                      onClick={() => setRandomVerse(null)}
                      className="text-[#64748B]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p dir="rtl" className="font-['Amiri',serif] text-2xl leading-[2] text-[#0F172A] dark:text-[#F8FAFC]">
                  {randomVerse.arabic}
                </p>
                <p className="text-sm text-[#334155] dark:text-[#CBD5E1]">{randomVerse.translation}</p>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
                {error}
              </div>
            )}

            {/* Surah / Juz Header Banner */}
            <div className="rounded-3xl bg-gradient-to-br from-[#064E3B] via-[#047857] to-[#065F46] text-white p-6 sm:p-8 text-center space-y-3 shadow-sm">
              {selectedJuzNum !== null ? (
                <>
                  <div className="text-xs uppercase tracking-[0.2em] text-emerald-200">
                    The Noble Quran
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                    Juz {selectedJuzNum}
                  </h1>
                  <p className="text-xs text-emerald-100/90">
                    {ayahs.length} verses loaded
                  </p>
                </>
              ) : currentSurah ? (
                <>
                  <div className="text-[11px] uppercase tracking-[0.2em] text-emerald-200">
                    Surah {currentSurah.number} · {currentSurah.revelationType} · {currentSurah.numberOfAyahs} Ayahs
                  </div>
                  <div dir="rtl" className="font-['Amiri',serif] text-3xl sm:text-4xl font-bold">
                    {currentSurah.name}
                  </div>
                  <div className="text-sm sm:text-base font-medium text-emerald-50">
                    {currentSurah.englishName} — <span className="text-emerald-200">{currentSurah.englishNameTranslation}</span>
                  </div>
                  <div className="pt-2 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={ayahs.length === 0}
                      onClick={() =>
                        playingIdx !== null ? (isPlaying ? audioRef.current?.pause() : void audioRef.current?.play()) : playAyahAtIndex(0)
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-[#064E3B] hover:bg-emerald-50 text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlaying ? 'Pause Recitation' : 'Play Surah'}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="py-4 text-sm text-emerald-100">Loading Surah...</div>
              )}
            </div>

            {showBismillah && (
              <div
                dir="rtl"
                className="text-center font-['Amiri',serif] text-2xl sm:text-3xl text-[#064E3B] dark:text-[#6EE7B7] py-2"
              >
                بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
              </div>
            )}

            {/* Verses Stream */}
            {loadingVerses ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2 text-sm text-[#64748B]">
                <Loader2 className="w-6 h-6 animate-spin text-[#047857]" />
                <span>Loading verses...</span>
              </div>
            ) : (
              <div className="space-y-4">
                {ayahs.map((ayah, idx) => {
                  const playingThis = playingIdx === idx;
                  const saved = isBookmarked(ayah);
                  const copyId = `${ayah.surahNumber || currentSurah?.number || selectedSurahNum}:${ayah.numberInSurah}`;
                  const highlighted = highlightAyah === ayah.numberInSurah;
                  return (
                    <article
                      key={ayah.number}
                      id={`quran-ayah-${ayah.numberInSurah}`}
                      className={`rounded-2xl border p-5 sm:p-6 transition-colors space-y-4 ${
                        playingThis
                          ? 'border-[#047857] bg-[#ECFDF5]/80 dark:bg-[#064E3B]/25 shadow-sm'
                          : highlighted
                            ? 'border-[#B45309] bg-[#FFFBEB] dark:bg-[#78350F]/20'
                            : 'border-[#E2E8F0] dark:border-[#1E2623] bg-white dark:bg-[#121716]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-[#ECFDF5] dark:bg-[#064E3B]/40 text-[#047857] dark:text-[#34D399] text-xs font-semibold tabular-nums">
                            {selectedJuzNum !== null && ayah.surahEnglishName
                              ? `${ayah.surahEnglishName} ${ayah.surahNumber}:${ayah.numberInSurah}`
                              : `${currentSurah?.number || selectedSurahNum}:${ayah.numberInSurah}`}
                          </span>
                          {ayah.juz && (
                            <span className="text-[10px] text-[#64748B] tabular-nums">
                              Juz {ayah.juz}{ayah.page ? ` · Page ${ayah.page}` : ''}
                            </span>
                          )}
                          {ayah.sajda && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#FEF3C7] dark:bg-[#78350F]/30 text-[#92400E] dark:text-[#FCD34D]">
                              Sajdah
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          {ayah.audio && (
                            <button
                              type="button"
                              onClick={() => playAyahAtIndex(idx)}
                              aria-label={playingThis && isPlaying ? 'Pause ayah' : 'Play ayah'}
                              className={`p-1.5 rounded-lg transition-colors ${
                                playingThis && isPlaying
                                  ? 'bg-[#047857] text-white'
                                  : 'text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623] hover:text-[#047857]'
                              }`}
                            >
                              {playingThis && isPlaying ? (
                                <Pause className="w-3.5 h-3.5" />
                              ) : (
                                <Play className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleBookmark(ayah)}
                            aria-label={saved ? 'Remove bookmark' : 'Bookmark ayah'}
                            className={`p-1.5 rounded-lg transition-colors ${
                              saved
                                ? 'text-[#B45309] dark:text-[#FCD34D] bg-[#FEF3C7] dark:bg-[#78350F]/30'
                                : 'text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623]'
                            }`}
                          >
                            <Bookmark className="w-3.5 h-3.5" fill={saved ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyVerse(ayah)}
                            aria-label="Copy verse"
                            className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623] transition-colors"
                          >
                            {copiedKey === copyId ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <p
                        dir="rtl"
                        className={`font-['Amiri',serif] text-right text-[#0F172A] dark:text-[#F8FAFC] ${FONT_CLASSES[fontIdx]}`}
                      >
                        {ayah.arabic}
                      </p>

                      {showTranslation && ayah.translation && (
                        <p
                          dir="auto"
                          className="text-sm sm:text-[15px] leading-relaxed text-[#334155] dark:text-[#CBD5E1] pt-1 border-t border-[#F1F5F9] dark:border-[#1E2623]"
                        >
                          {ayah.translation}
                        </p>
                      )}

                      {showTafsir &&
                        ayah.tafsir &&
                        !(translation === 'ar.muyassar' && tafsirSlug === 'ar-tafsir-muyassar') && (
                          <div className="rounded-xl bg-[#FFFBEB]/70 dark:bg-[#1D1A12] border border-[#B45309]/20 p-3.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-[#B45309] dark:text-[#FCD34D]">
                              <span>{activeTafsir.englishLabel}</span>
                              <span dir="rtl" className="font-['Amiri',serif] text-xs normal-case">
                                {activeTafsir.label}
                              </span>
                            </div>
                            <p
                              dir={activeTafsir.language === 'ar' ? 'rtl' : 'ltr'}
                              className={
                                activeTafsir.language === 'ar'
                                  ? "font-['Amiri',serif] text-base leading-relaxed text-[#3F3321] dark:text-[#FDE68A]/90 whitespace-pre-line"
                                  : 'text-xs sm:text-sm leading-relaxed text-[#3F3321] dark:text-[#FDE68A]/90 whitespace-pre-line'
                              }
                            >
                              {ayah.tafsir}
                            </p>
                          </div>
                        )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* Prev / Next Surah Footer */}
            {selectedJuzNum === null && currentSurah && (
              <div className="flex items-center justify-between gap-3 pt-4">
                <button
                  type="button"
                  disabled={currentSurah.number <= 1}
                  onClick={() => openSurahAndVerse(currentSurah.number - 1)}
                  className="px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-medium hover:border-[#047857] disabled:opacity-40"
                >
                  ← Previous Surah
                </button>
                <button
                  type="button"
                  disabled={currentSurah.number >= 114}
                  onClick={() => openSurahAndVerse(currentSurah.number + 1)}
                  className="px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-medium hover:border-[#047857] disabled:opacity-40"
                >
                  Next Surah →
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Docked Audio Recitation Player */}
      {playingIdx !== null && ayahs[playingIdx] && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 lg:left-[calc(50%+9rem)] w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-[#047857]/40 bg-white/95 dark:bg-[#111917]/95 backdrop-blur-md shadow-xl px-4 py-3 flex items-center justify-between gap-3 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#047857]/15 text-[#047857] dark:text-[#34D399] flex items-center justify-center shrink-0">
              <Volume2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                {currentSurah?.englishName || `Surah ${selectedSurahNum}`} · Ayah {ayahs[playingIdx].numberInSurah}
              </div>
              <div className="text-[11px] text-[#64748B] truncate">{activeReciterLabel}</div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={playingIdx <= 0}
              onClick={() => playAyahAtIndex(playingIdx - 1)}
              className="p-1.5 rounded-lg hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623] disabled:opacity-35"
              aria-label="Previous ayah"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => playAyahAtIndex(playingIdx)}
              className="p-2 rounded-full bg-[#047857] hover:bg-[#065F46] text-white"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              disabled={playingIdx >= ayahs.length - 1}
              onClick={() => playAyahAtIndex(playingIdx + 1)}
              className="p-1.5 rounded-lg hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623] disabled:opacity-35"
              aria-label="Next ayah"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setAutoAdvance((v) => !v)}
              className={`ml-1 px-2 py-1 rounded-md text-[10px] font-semibold border ${
                autoAdvance
                  ? 'border-[#047857] bg-[#047857]/10 text-[#047857] dark:text-[#34D399]'
                  : 'border-[#E2E8F0] dark:border-[#2A3042] text-[#64748B]'
              }`}
              title="Auto-play next ayah"
            >
              Auto
            </button>
            <button
              type="button"
              onClick={stopAudio}
              className="p-1.5 rounded-lg text-[#64748B] hover:text-red-500"
              aria-label="Close player"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
      </div>
      )}
    </div>
  );
}
