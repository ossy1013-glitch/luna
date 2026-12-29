import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  ScrollText,
  Search,
  Shuffle,
  X,
} from 'lucide-react';

export interface HadithBookMeta {
  id: 'nawawi' | 'bukhari' | 'muslim' | 'ahmad';
  arabicTitle: string;
  englishTitle: string;
  authorArabic: string;
  authorEnglish: string;
  description: string;
  hadithCount: number;
}

interface HadithSection {
  id: string;
  arabicTitle: string;
  englishTitle: string;
  count: number;
}

interface HadithItem {
  hadithNumber: number;
  arabic: string;
  english: string;
  narrator?: string;
  grades?: string[];
}

interface HadithBookmarkEntry {
  bookId: HadithBookMeta['id'];
  bookArabic: string;
  bookEnglish: string;
  sectionId: string;
  hadithNumber: number;
  arabic: string;
  english: string;
  narrator?: string;
}

interface RandomHadith {
  bookId: HadithBookMeta['id'];
  bookArabic: string;
  bookEnglish: string;
  hadithNumber: number;
  arabic: string;
  english: string;
  narrator?: string;
}

const BOOKMARKS_KEY = 'luna_hadith_bookmarks_v1';
const FONT_CLASSES = [
  'text-[20px] leading-[2.0]',
  'text-[23px] leading-[2.05]',
  'text-[26px] leading-[2.1]',
  'text-[30px] leading-[2.15]',
  'text-[34px] leading-[2.2]',
];

const FALLBACK_BOOKS: HadithBookMeta[] = [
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
];

function loadBookmarks(): HadithBookmarkEntry[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as HadithBookmarkEntry[]) : [];
  } catch {
    return [];
  }
}

export function HadithLibraryView() {
  const [books, setBooks] = useState<HadithBookMeta[]>(FALLBACK_BOOKS);
  const [selectedBook, setSelectedBook] = useState<HadithBookMeta['id']>('nawawi');
  const [sections, setSections] = useState<HadithSection[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState<string>('1');
  const [sectionQuery, setSectionQuery] = useState('');
  const [sidebarTab, setSidebarTab] = useState<'chapters' | 'saved'>('chapters');

  const [hadiths, setHadiths] = useState<HadithItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [showArabic, setShowArabic] = useState(true);
  const [showEnglish, setShowEnglish] = useState(true);
  const [fontIdx, setFontIdx] = useState(2);

  const [loadingSections, setLoadingSections] = useState(false);
  const [loadingHadiths, setLoadingHadiths] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<HadithBookmarkEntry[]>(loadBookmarks);

  const [randomHadith, setRandomHadith] = useState<RandomHadith | null>(null);
  const [loadingRandom, setLoadingRandom] = useState(false);
  const [mobileListOpen, setMobileListOpen] = useState(false);

  const readerScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks));
    } catch {
      // ignore storage errors
    }
  }, [bookmarks]);

  // Load book metadata
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/quran/hadith/books');
        const data = (await res.json().catch(() => ({}))) as { books?: HadithBookMeta[] };
        if (active && Array.isArray(data.books) && data.books.length > 0) {
          setBooks(data.books);
        }
      } catch {
        // fallback list already set
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load sections for selected collection
  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingSections(true);
      setError('');
      setSectionQuery('');
      setSearchInput('');
      setActiveSearch('');
      setPage(1);
      try {
        const res = await fetch(`/api/quran/hadith/${selectedBook}/sections`);
        const data = (await res.json().catch(() => ({}))) as {
          sections?: HadithSection[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'تعذر تحميل فهرس الكتب.');
        if (active) {
          const list = Array.isArray(data.sections) ? data.sections : [];
          setSections(list);
          setSelectedSectionId(list[0]?.id || '1');
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'تعذر تحميل فهرس الكتب.');
          setSections([]);
        }
      } finally {
        if (active) setLoadingSections(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedBook]);

  // Load hadiths for selected section / page / query
  useEffect(() => {
    if (!selectedSectionId) return;
    let active = true;
    (async () => {
      setLoadingHadiths(true);
      setError('');
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: selectedBook === 'nawawi' ? '25' : '20',
        });
        if (activeSearch.trim()) {
          params.set('q', activeSearch.trim());
        }
        const res = await fetch(
          `/api/quran/hadith/${selectedBook}/section/${encodeURIComponent(selectedSectionId)}?${params.toString()}`,
        );
        const data = (await res.json().catch(() => ({}))) as {
          hadiths?: HadithItem[];
          page?: number;
          totalPages?: number;
          total?: number;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'تعذر تحميل الأحاديث.');
        if (active) {
          setHadiths(Array.isArray(data.hadiths) ? data.hadiths : []);
          setTotalPages(Math.max(1, Number(data.totalPages) || 1));
          setTotalCount(Number(data.total) || 0);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'تعذر تحميل الأحاديث.');
          setHadiths([]);
        }
      } finally {
        if (active) setLoadingHadiths(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedBook, selectedSectionId, page, activeSearch]);

  const activeBookMeta = books.find((b) => b.id === selectedBook) || FALLBACK_BOOKS[0];
  const activeSection = sections.find((s) => s.id === selectedSectionId) || null;

  const filteredSections = useMemo(() => {
    const q = sectionQuery.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter(
      (s) =>
        s.id === q ||
        s.arabicTitle.toLowerCase().includes(q) ||
        s.englishTitle.toLowerCase().includes(q),
    );
  }, [sections, sectionQuery]);

  const selectBook = (bookId: HadithBookMeta['id']) => {
    if (bookId === selectedBook) return;
    setSelectedBook(bookId);
    setSidebarTab('chapters');
    readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectSection = (sectionId: string) => {
    setSelectedSectionId(sectionId);
    setPage(1);
    setSearchInput('');
    setActiveSearch('');
    setMobileListOpen(false);
    readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setPage(clamped);
    readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setActiveSearch(searchInput.trim());
  };

  const clearSearch = () => {
    setSearchInput('');
    setActiveSearch('');
    setPage(1);
  };

  const handleRandomHadith = async () => {
    setLoadingRandom(true);
    try {
      const res = await fetch('/api/quran/hadith/random');
      const data = (await res.json().catch(() => ({}))) as { hadith?: RandomHadith };
      if (data.hadith) {
        setRandomHadith(data.hadith);
        readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setLoadingRandom(false);
    }
  };

  const toggleBookmark = (h: HadithItem) => {
    setBookmarks((prev) => {
      const exists = prev.some(
        (b) => b.bookId === selectedBook && b.hadithNumber === h.hadithNumber,
      );
      if (exists) {
        return prev.filter(
          (b) => !(b.bookId === selectedBook && b.hadithNumber === h.hadithNumber),
        );
      }
      return [
        {
          bookId: selectedBook,
          bookArabic: activeBookMeta.arabicTitle,
          bookEnglish: activeBookMeta.englishTitle,
          sectionId: selectedSectionId,
          hadithNumber: h.hadithNumber,
          arabic: h.arabic,
          english: h.english,
          narrator: h.narrator,
        },
        ...prev.slice(0, 79),
      ];
    });
  };

  const isBookmarked = (hadithNumber: number) =>
    bookmarks.some((b) => b.bookId === selectedBook && b.hadithNumber === hadithNumber);

  const copyHadith = async (h: HadithItem) => {
    const parts = [
      h.arabic,
      h.english ? `${h.narrator ? `${h.narrator}\n` : ''}${h.english}` : '',
      `— ${activeBookMeta.arabicTitle} / ${activeBookMeta.englishTitle} (#${h.hadithNumber})`,
    ].filter(Boolean);
    await navigator.clipboard.writeText(parts.join('\n\n'));
    const key = `${selectedBook}:${h.hadithNumber}`;
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-[#E2E8F0] dark:border-[#1E2623] space-y-2.5">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#1A1E28]">
          <button
            type="button"
            onClick={() => setSidebarTab('chapters')}
            className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
              sidebarTab === 'chapters'
                ? 'bg-[#047857] text-white'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            الكتب والأبواب
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('saved')}
            className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
              sidebarTab === 'saved'
                ? 'bg-[#047857] text-white'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            المحفوظات ({bookmarks.length})
          </button>
        </div>

        {sidebarTab === 'chapters' && sections.length > 1 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#64748B]" />
            <input
              dir="auto"
              type="text"
              value={sectionQuery}
              onChange={(e) => setSectionQuery(e.target.value)}
              placeholder="ابحث في الكتب أو الأبواب..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#0E1016] text-xs focus:outline-none focus:border-[#047857]"
            />
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {sidebarTab === 'chapters' ? (
          loadingSections ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="w-4 h-4 animate-spin text-[#047857]" />
              <span>جاري تحميل الفهرس...</span>
            </div>
          ) : filteredSections.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-[#64748B]">
              لا توجد أبواب مطابقة.
            </div>
          ) : (
            filteredSections.map((sec) => {
              const active = sec.id === selectedSectionId;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => selectSection(sec.id)}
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
                      {sec.id}
                    </span>
                    <div className="min-w-0">
                      {sec.arabicTitle && (
                        <div
                          dir="rtl"
                          className="font-['Amiri',serif] text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate"
                        >
                          {sec.arabicTitle}
                        </div>
                      )}
                      <div
                        className={`truncate ${
                          sec.arabicTitle
                            ? 'text-[10px] text-[#64748B] dark:text-[#94A3B8]'
                            : 'text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]'
                        }`}
                      >
                        {sec.englishTitle}
                      </div>
                      {sec.count > 0 && (
                        <div className="text-[10px] text-[#64748B] tabular-nums">
                          {sec.count} hadiths
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )
        ) : bookmarks.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-[#64748B]">
            لا توجد أحاديث محفوظة بعد. اضغط على أيقونة الحفظ لإضافة حديث هنا.
          </div>
        ) : (
          bookmarks.map((b) => (
            <div
              key={`${b.bookId}:${b.hadithNumber}`}
              className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBook(b.bookId);
                    setSelectedSectionId(b.sectionId);
                    setMobileListOpen(false);
                  }}
                  className="text-[11px] font-semibold text-[#047857] dark:text-[#34D399] hover:underline truncate"
                >
                  {b.bookArabic} #{b.hadithNumber}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBookmarks((prev) =>
                      prev.filter(
                        (x) => !(x.bookId === b.bookId && x.hadithNumber === b.hadithNumber),
                      ),
                    )
                  }
                  className="text-[#94A3B8] hover:text-red-500 shrink-0"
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
              {b.english && (
                <p className="text-[11px] line-clamp-2 text-[#64748B]">{b.english}</p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#FAFBF9] dark:bg-[#0C0F0E] overflow-hidden">
      {/* Collection Switcher Bar */}
      <div className="shrink-0 px-4 sm:px-6 py-2.5 border-b border-[#E2E8F0] dark:border-[#1E2623] bg-white dark:bg-[#111514] overflow-x-auto">
        <div className="flex items-center gap-2 min-w-max">
          {books.map((book) => {
            const active = book.id === selectedBook;
            return (
              <button
                key={book.id}
                type="button"
                onClick={() => selectBook(book.id)}
                className={`px-3.5 py-2 rounded-xl border text-start transition-colors flex items-center gap-2.5 ${
                  active
                    ? 'border-[#047857] bg-[#ECFDF5] dark:bg-[#064E3B]/40 text-[#064E3B] dark:text-[#6EE7B7]'
                    : 'border-[#E2E8F0] dark:border-[#242938] bg-[#F8FAFC] dark:bg-[#0E1211] text-[#334155] dark:text-[#CBD5E1] hover:border-[#047857]/60'
                }`}
              >
                <ScrollText className={`w-4 h-4 shrink-0 ${active ? 'text-[#047857] dark:text-[#34D399]' : 'text-[#64748B]'}`} />
                <div className="leading-tight">
                  <div dir="rtl" className="font-['Amiri',serif] text-sm font-bold">
                    {book.arabicTitle}
                  </div>
                  <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                    {book.englishTitle} · {book.hadithCount.toLocaleString()}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Area */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Desktop Chapters Sidebar */}
        <aside className="hidden lg:flex w-72 shrink-0 flex-col border-r border-[#E2E8F0] dark:border-[#1E2623] bg-white dark:bg-[#111514]">
          {sidebarContent}
        </aside>

        {/* Mobile Chapters Drawer */}
        {mobileListOpen && (
          <div className="lg:hidden fixed inset-0 z-40 flex">
            <div className="w-80 max-w-[85vw] bg-white dark:bg-[#111514] h-full shadow-2xl flex flex-col">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] dark:border-[#242938]">
                <span className="text-sm font-semibold">{activeBookMeta.arabicTitle}</span>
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

        {/* Reader Column */}
        <div className="flex-1 min-w-0 flex flex-col h-full">
          {/* Controls Toolbar */}
          <div className="shrink-0 px-4 sm:px-6 py-2.5 border-b border-[#E2E8F0] dark:border-[#1E2623] bg-white/95 dark:bg-[#111514]/95 backdrop-blur flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <button
                type="button"
                onClick={() => setMobileListOpen(true)}
                className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] text-xs font-medium shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#047857]" />
                <span>الأبواب</span>
              </button>

              <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-md flex gap-1.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#64748B]" />
                  <input
                    dir="auto"
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="ابحث داخل الكتاب (عربي، إنجليزي أو رقم الحديث)..."
                    className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1211] text-xs focus:outline-none focus:border-[#047857]"
                  />
                  {(searchInput || activeSearch) && (
                    <button
                      type="button"
                      onClick={clearSearch}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-medium shrink-0"
                >
                  بحث
                </button>
              </form>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setFontIdx((i) => Math.max(0, i - 1))}
                  className="px-2 py-1 hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623]"
                  title="تصغير الخط"
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() => setFontIdx((i) => Math.min(FONT_CLASSES.length - 1, i + 1))}
                  className="px-2 py-1 border-l border-[#E2E8F0] dark:border-[#2A3042] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623]"
                  title="تكبير الخط"
                >
                  A+
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowArabic((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  showArabic
                    ? 'border-[#047857]/40 bg-[#047857]/10 text-[#047857] dark:text-[#34D399]'
                    : 'border-[#E2E8F0] dark:border-[#2A3042] text-[#64748B]'
                }`}
              >
                عربي
              </button>

              <button
                type="button"
                onClick={() => setShowEnglish((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  showEnglish
                    ? 'border-[#047857]/40 bg-[#047857]/10 text-[#047857] dark:text-[#34D399]'
                    : 'border-[#E2E8F0] dark:border-[#2A3042] text-[#64748B]'
                }`}
              >
                EN
              </button>

              <button
                type="button"
                onClick={() => void handleRandomHadith()}
                disabled={loadingRandom}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#B45309]/40 bg-[#FEF3C7]/60 dark:bg-[#78350F]/25 text-[#92400E] dark:text-[#FCD34D] text-xs font-medium hover:bg-[#FEF3C7] transition-colors"
              >
                {loadingRandom ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Shuffle className="w-3.5 h-3.5" />
                )}
                <span>حديث اليوم</span>
              </button>
            </div>
          </div>

          {/* Scrollable Hadith Feed */}
          <div ref={readerScrollRef} className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 pb-12">
            <div className="max-w-4xl mx-auto space-y-5">
              {/* Random / Daily Hadith Banner */}
              {randomHadith && (
                <div className="rounded-2xl border border-[#B45309]/30 bg-gradient-to-br from-[#FFFBEB] to-[#ECFDF5] dark:from-[#1E1A11] dark:to-[#0F1E1A] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#B45309] dark:text-[#FCD34D]">
                      حديث اليوم · {randomHadith.bookArabic} ({randomHadith.bookEnglish} #{randomHadith.hadithNumber})
                    </span>
                    <button
                      type="button"
                      onClick={() => setRandomHadith(null)}
                      className="text-[#64748B] hover:text-[#0F172A]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p
                    dir="rtl"
                    className="font-['Amiri',serif] text-xl sm:text-2xl leading-[2] text-[#0F172A] dark:text-[#F8FAFC]"
                  >
                    {randomHadith.arabic}
                  </p>
                  {randomHadith.english && (
                    <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                      {randomHadith.narrator && (
                        <span className="font-semibold text-[#047857] dark:text-[#34D399] mr-1">
                          {randomHadith.narrator}
                        </span>
                      )}
                      {randomHadith.english}
                    </p>
                  )}
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
                  {error}
                </div>
              )}

              {/* Book Header Banner */}
              <div className="rounded-3xl bg-gradient-to-br from-[#064E3B] via-[#047857] to-[#065F46] text-white p-6 sm:p-8 text-center space-y-2 shadow-sm">
                <div className="text-[11px] uppercase tracking-[0.18em] text-emerald-200">
                  الحديث والسنة · {activeBookMeta.englishTitle}
                </div>
                <h1 dir="rtl" className="font-['Amiri',serif] text-3xl sm:text-4xl font-bold">
                  {activeBookMeta.arabicTitle}
                </h1>
                <p dir="rtl" className="text-xs sm:text-sm text-emerald-100">
                  {activeBookMeta.authorArabic}
                </p>
                {activeSection && (
                  <div className="pt-2 inline-flex flex-wrap items-center justify-center gap-2 text-xs text-emerald-50 bg-white/10 rounded-full px-4 py-1.5">
                    {activeSection.arabicTitle && (
                      <span dir="rtl" className="font-['Amiri',serif] text-sm font-semibold">
                        {activeSection.arabicTitle}
                      </span>
                    )}
                    {activeSection.englishTitle && <span>{activeSection.englishTitle}</span>}
                    {totalCount > 0 && (
                      <span className="text-emerald-200 tabular-nums">({totalCount})</span>
                    )}
                  </div>
                )}
              </div>

              {activeSearch && (
                <div className="flex items-center justify-between text-xs px-1 text-[#64748B]">
                  <span>
                    نتائج البحث عن: <strong className="text-[#0F172A] dark:text-white">"{activeSearch}"</strong> ({totalCount})
                  </span>
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="text-[#047857] dark:text-[#34D399] hover:underline"
                  >
                    إلغاء البحث
                  </button>
                </div>
              )}

              {/* Hadith Cards */}
              {loadingHadiths ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-sm text-[#64748B]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#047857]" />
                  <span>جاري تحميل الأحاديث...</span>
                </div>
              ) : hadiths.length === 0 ? (
                <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2623] bg-white dark:bg-[#121716] py-14 px-6 text-center text-sm text-[#64748B]">
                  لا توجد أحاديث مطابقة لهذا البحث أو الباب.
                </div>
              ) : (
                <div className="space-y-4">
                  {hadiths.map((h) => {
                    const saved = isBookmarked(h.hadithNumber);
                    const copyId = `${selectedBook}:${h.hadithNumber}`;
                    return (
                      <article
                        key={`${selectedBook}-${selectedSectionId}-${h.hadithNumber}`}
                        className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2623] bg-white dark:bg-[#121716] p-5 sm:p-6 space-y-4 transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#ECFDF5] dark:bg-[#064E3B]/40 text-[#047857] dark:text-[#34D399] text-xs font-semibold tabular-nums">
                              حديث #{h.hadithNumber}
                            </span>
                            {h.grades && h.grades.length > 0 && (
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#FEF3C7] dark:bg-[#78350F]/30 text-[#92400E] dark:text-[#FCD34D]">
                                {h.grades[0]}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleBookmark(h)}
                              aria-label={saved ? 'Remove bookmark' : 'Bookmark hadith'}
                              className={`p-1.5 rounded-lg transition-colors ${
                                saved
                                  ? 'text-[#B45309] dark:text-[#FCD34D] bg-[#FEF3C7] dark:bg-[#78350F]/30'
                                  : 'text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2623]'
                              }`}
                            >
                              <Bookmark
                                className="w-3.5 h-3.5"
                                fill={saved ? 'currentColor' : 'none'}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => void copyHadith(h)}
                              aria-label="Copy hadith"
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

                        {showArabic && h.arabic && (
                          <p
                            dir="rtl"
                            className={`font-['Amiri',serif] text-right text-[#0F172A] dark:text-[#F8FAFC] ${FONT_CLASSES[fontIdx]}`}
                          >
                            {h.arabic}
                          </p>
                        )}

                        {showEnglish && (h.english || h.narrator) && (
                          <div className="pt-2 border-t border-[#F1F5F9] dark:border-[#1E2623] space-y-1.5">
                            {h.narrator && (
                              <div className="text-xs font-semibold text-[#047857] dark:text-[#34D399]">
                                {h.narrator}
                              </div>
                            )}
                            {h.english && (
                              <p className="text-sm sm:text-[15px] leading-relaxed text-[#334155] dark:text-[#CBD5E1]">
                                {h.english}
                              </p>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Pagination Controls */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between gap-3 pt-4">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => goToPage(page - 1)}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-medium hover:border-[#047857] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Previous</span>
                  </button>
                  <span className="text-xs text-[#64748B] tabular-nums">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => goToPage(page + 1)}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-medium hover:border-[#047857] disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
