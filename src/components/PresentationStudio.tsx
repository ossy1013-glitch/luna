import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  connectGoogleSlides,
  formatGoogleAuthError,
  getGoogleAccessToken,
  hasGoogleSlidesAccess,
  makeSafeId,
  saveArtifactRecord,
  subscribeGoogleTokenStatus,
} from '../lib/firebase';
import {
  createGoogleSlidesAndExportPptx,
  downloadGoogleSlidesPptx,
  triggerBase64Download,
  triggerBlobDownload,
} from '../lib/exportHelper';
import { GoogleSignInButton } from './GoogleSignInButton';
import type { GeneratedArtifact, LanguageCode, PresentationSpec, SlideSpec } from '../types/luna';

interface PresentationStudioProps {
  uid: string | null;
  userEmail?: string | null;
  emailVerified: boolean;
  language: LanguageCode;
  artifacts: GeneratedArtifact[];
  initialDeck?: { spec: PresentationSpec; key: number } | null;
}

const THEMES: Array<{ id: PresentationSpec['theme']; label: string }> = [
  { id: 'modern', label: 'Modern Dark' },
  { id: 'corporate', label: 'Corporate' },
  { id: 'minimalist', label: 'Minimalist' },
  { id: 'academic', label: 'Academic' },
  { id: 'creative', label: 'Creative' },
  { id: 'educational', label: 'Educational' },
  { id: 'scientific', label: 'Scientific' },
];

export function PresentationStudio({
  uid,
  userEmail,
  emailVerified,
  language,
  artifacts,
  initialDeck,
}: PresentationStudioProps) {
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('Executive & Technical Stakeholders');
  const [objective, setObjective] = useState('Align strategy and present actionable insights');
  const [slideCount, setSlideCount] = useState(7);
  const [theme, setTheme] = useState<PresentationSpec['theme']>('modern');
  const [autoDownload, setAutoDownload] = useState(true);
  const [useWebSearch, setUseWebSearch] = useState(true);
  const [deck, setDeck] = useState<PresentationSpec | null>(null);
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0);
  const [planning, setPlanning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [regeneratingIdx, setRegeneratingIdx] = useState<number | null>(null);
  const [showAddinModal, setShowAddinModal] = useState(false);
  const [confirmRepushOpen, setConfirmRepushOpen] = useState(false);
  const [googleConnected, setGoogleConnected] = useState(() => hasGoogleSlidesAccess());
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [pushingSlides, setPushingSlides] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setGoogleConnected(hasGoogleSlidesAccess());
    return subscribeGoogleTokenStatus((connected) => setGoogleConnected(connected));
  }, []);

  useEffect(() => {
    if (initialDeck) {
      setDeck(initialDeck.spec);
      setTheme(initialDeck.spec.theme || 'modern');
      setSelectedSlideIdx(0);
    }
  }, [initialDeck?.key]);

  const deckHistory = artifacts.filter((a) => a.type === 'pptx');

  const handleConnectGoogle = async () => {
    setError('');
    setConnectingGoogle(true);
    try {
      await connectGoogleSlides();
      setGoogleConnected(true);
      setStatusNote(
        userEmail
          ? `Google Slides connected using ${userEmail}. New presentations will generate directly in Google Slides.`
          : 'Google Slides connected. New presentations will generate directly in Google Slides.',
      );
    } catch (err) {
      setError(formatGoogleAuthError(err, 'Failed to connect Google Slides.'));
    } finally {
      setConnectingGoogle(false);
    }
  };

  const pushDeckToGoogleSlides = async (
    targetDeck: PresentationSpec,
    shouldDownload: boolean,
  ): Promise<PresentationSpec> => {
    let token = getGoogleAccessToken();
    if (!token) {
      token = await connectGoogleSlides();
      setGoogleConnected(true);
    }
    const slidesRes = await createGoogleSlidesAndExportPptx(targetDeck, token);
    const updated: PresentationSpec = {
      ...targetDeck,
      googlePresentationId: slidesRes.presentationId,
      googleSlidesUrl: slidesRes.googleSlidesUrl,
    };
    setDeck(updated);
    if (shouldDownload && slidesRes.fileBase64) {
      triggerBase64Download(slidesRes.fileBase64, slidesRes.mimeType, slidesRes.filename);
    }
    setStatusNote('Presentation created in Google Slides.');
    return updated;
  };

  const exportDeckBinary = async (targetDeck: PresentationSpec, format: 'pptx' | 'pdf') => {
    setExporting(true);
    setError('');
    try {
      const token = getGoogleAccessToken();
      if (format === 'pptx' && token) {
        if (targetDeck.googlePresentationId) {
          try {
            const slug =
              (targetDeck.title || 'luna-deck').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) ||
              'luna-deck';
            await downloadGoogleSlidesPptx(targetDeck.googlePresentationId, `${slug}.pptx`, token);
            return;
          } catch {
            // Fall through to creating fresh or local export if needed
          }
        }
        await pushDeckToGoogleSlides(targetDeck, true);
        return;
      }

      const res = await fetch('/api/presentations/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presentation: targetDeck, format }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(d.error || 'Export failed.');
      }
      const blob = await res.blob();
      const slug =
        (targetDeck.title || 'luna-deck').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) ||
        'luna-deck';
      triggerBlobDownload(blob, `${slug}.${format}`);
    } catch (err) {
      setError(formatGoogleAuthError(err, 'Export error.'));
    } finally {
      setExporting(false);
    }
  };

  const handlePlanDeck = async () => {
    if (!topic.trim() || planning) return;
    setError('');
    setStatusNote('');
    setPlanning(true);
    try {
      const res = await fetch('/api/presentations/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, audience, objective, slideCount, theme, language, useWebSearch }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) throw new Error((data.error as string) || 'Failed to plan presentation.');

      let generated = data.presentation as PresentationSpec;
      setDeck(generated);
      setSelectedSlideIdx(0);

      if (getGoogleAccessToken()) {
        try {
          generated = await pushDeckToGoogleSlides(generated, autoDownload);
        } catch (slidesErr) {
          setError(
            slidesErr instanceof Error
              ? `${slidesErr.message} Falling back to direct .PPTX download.`
              : 'Google Slides creation failed; using local .PPTX export.',
          );
          if (autoDownload) {
            await exportDeckBinary(generated, 'pptx');
          }
        }
      } else if (autoDownload) {
        await exportDeckBinary(generated, 'pptx');
      }

      if (uid && emailVerified) {
        await saveArtifactRecord(
          {
            id: makeSafeId('deck'),
            type: 'pptx',
            title: generated.title || topic.slice(0, 80),
            summary: `${(generated.slides || []).length} slides · ${theme}${generated.googleSlidesUrl ? ' · Google Slides' : ''}`,
            metadata: { presentation: generated },
          },
          uid,
        ).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to plan slides.');
    } finally {
      setPlanning(false);
    }
  };

  const handleExport = async (format: 'pptx' | 'pdf') => {
    if (!deck) return;
    await exportDeckBinary(deck, format);
  };

  const handleCreateInGoogleSlides = async () => {
    if (!deck) return;
    if (deck.googleSlidesUrl) {
      setConfirmRepushOpen(true);
      return;
    }
    setPushingSlides(true);
    setError('');
    try {
      await pushDeckToGoogleSlides(deck, false);
    } catch (err) {
      setError(formatGoogleAuthError(err, 'Failed to create presentation in Google Slides.'));
    } finally {
      setPushingSlides(false);
    }
  };

  const handleRegenerateSlide = async (idx: number) => {
    if (!deck) return;
    const current = deck.slides[idx];
    setRegeneratingIdx(idx);
    try {
      const res = await fetch('/api/presentations/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: `${deck.title} — focus specifically on slide "${current.title}" (${current.layout} layout)`,
          audience: deck.audience,
          objective: deck.objective,
          slideCount: 4,
          theme: deck.theme,
          language,
        }),
      });
      const data = await res.json();
      if (res.ok && data.presentation?.slides?.[1]) {
        const replacement = data.presentation.slides[1] as SlideSpec;
        const nextSlides = [...deck.slides];
        nextSlides[idx] = { ...replacement, id: current.id };
        setDeck({ ...deck, slides: nextSlides });
      }
    } finally {
      setRegeneratingIdx(null);
    }
  };

  const moveSlide = (idx: number, dir: -1 | 1) => {
    if (!deck) return;
    const target = idx + dir;
    if (target < 0 || target >= deck.slides.length) return;
    const next = [...deck.slides];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setDeck({ ...deck, slides: next });
    setSelectedSlideIdx(target);
  };

  const activeSlide = deck?.slides[selectedSlideIdx] || null;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 bg-[#FFFFFF] dark:bg-[#121215]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#14131A] dark:text-[#F2F2F6]">
              Presentation Studio
            </h1>
            <p className="mt-1 text-sm text-[#666474] dark:text-[#9492A2]">
              Build live Google Slides decks with verified web facts, edit layouts visually, and export .PPTX files.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {googleConnected ? (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {userEmail ? `Google Slides Connected (${userEmail})` : 'Google Slides Connected'}
                </span>
              </div>
            ) : (
              <GoogleSignInButton
                onClick={handleConnectGoogle}
                disabled={connectingGoogle}
                compact
                label={userEmail ? 'Continue with Google' : undefined}
              />
            )}
            <button
              type="button"
              onClick={() => setShowAddinModal(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#7C52DC] dark:border-[#9670F5] text-xs font-semibold text-[#7C52DC] dark:text-[#C4AEFF] hover:bg-[#7C52DC]/10 transition-colors duration-150"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>PowerPoint Add-in</span>
            </button>
          </div>
        </div>

        {!googleConnected && (
          <div className="rounded-2xl border border-[#7C52DC]/30 dark:border-[#9670F5]/35 bg-[#F7F7F9] dark:bg-[#18181D] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#666474] dark:text-[#C5C3D1]">
              <span className="font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                Google Slides Engine:
              </span>{' '}
              {userEmail
                ? `Continue with your signed-in account (${userEmail}) to generate presentations directly in Google Slides and export .PPTX from Google Drive.`
                : 'Sign in with Google to generate presentations directly in your Google Slides account and export .PPTX from Google Drive.'}
            </div>
            <GoogleSignInButton
              onClick={handleConnectGoogle}
              disabled={connectingGoogle}
              compact
              label={userEmail ? `Continue as ${userEmail}` : undefined}
            />
          </div>
        )}

        {/* Planning Form */}
        <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/70 dark:bg-[#18181D] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
                Presentation Subject
              </label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Enterprise Artificial Intelligence Strategy 2026"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-sm text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
                Design Theme
              </label>
              <select
                value={theme}
                onChange={(e) => {
                  const val = e.target.value as PresentationSpec['theme'];
                  setTheme(val);
                  if (deck) setDeck({ ...deck, theme: val });
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-sm text-[#14131A] dark:text-[#F2F2F6]"
              >
                {THEMES.map((th) => (
                  <option key={th.id} value={th.id}>
                    {th.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              placeholder="Target audience"
              className="px-3.5 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs"
            />
            <input
              type="text"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="Presentation objective"
              className="px-3.5 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={slideCount}
                onChange={(e) => setSlideCount(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs"
              >
                <option value={5}>5 Slides</option>
                <option value={7}>7 Slides</option>
                <option value={10}>10 Slides</option>
                <option value={14}>14 Slides</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#666474] dark:text-[#9492A2] cursor-pointer px-1">
                <input
                  type="checkbox"
                  checked={useWebSearch}
                  onChange={(e) => setUseWebSearch(e.target.checked)}
                  className="accent-[#7C52DC]"
                />
                <span>Web facts</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#666474] dark:text-[#9492A2] cursor-pointer px-1">
                <input
                  type="checkbox"
                  checked={autoDownload}
                  onChange={(e) => setAutoDownload(e.target.checked)}
                  className="accent-[#7C52DC]"
                />
                <span>Direct .PPTX</span>
              </label>
              <button
                type="button"
                onClick={handlePlanDeck}
                disabled={planning || !topic.trim()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#7C52DC] hover:bg-[#6B42CB] dark:bg-[#9670F5] dark:hover:bg-[#A483F8] text-white text-xs font-semibold transition-colors duration-150 disabled:opacity-45 whitespace-nowrap"
              >
                {planning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
                <span>
                  {planning
                    ? useWebSearch
                      ? 'Searching & Building...'
                      : 'Building Deck...'
                    : autoDownload
                      ? 'Generate & Download .PPTX'
                      : 'Plan & Build Slides'}
                </span>
              </button>
            </div>
          </div>
          {statusNote && (
            <p className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
              {statusNote}
            </p>
          )}
          {error && (
            <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              {error}
            </p>
          )}
        </div>

        {/* Skeleton Loading State */}
        {planning && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-4 space-y-2.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="h-12 rounded-xl bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
              ))}
            </div>
            <div className="lg:col-span-8 aspect-[16/9] rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#18181D] luna-skeleton" />
          </div>
        )}

        {/* Clear Empty State */}
        {!planning && !deck && deckHistory.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/40 dark:bg-[#18181D]/40 px-6 py-10 text-center space-y-1.5">
            <Layers className="w-6 h-6 mx-auto text-[#7C52DC] dark:text-[#9670F5] opacity-80" />
            <div className="text-sm font-medium text-[#14131A] dark:text-[#F2F2F6]">
              Ready to design your presentation
            </div>
            <p className="text-xs text-[#666474] dark:text-[#9492A2] max-w-md mx-auto">
              Enter a subject above to generate an editable slide deck with metrics, charts, speaker notes, and direct PowerPoint export.
            </p>
          </div>
        )}

        {/* Slide Outline + Visual Slide Editor */}
        {deck && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Slide Strip */}
            <div className="lg:col-span-4 rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-[#666474] dark:text-[#9492A2] tabular-nums">
                  Slide Outline ({deck.slides.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const newSlide: SlideSpec = {
                      id: makeSafeId('slide'),
                      layout: 'agenda',
                      title: 'New Custom Slide',
                      bullets: ['Key insight one', 'Supporting evidence two'],
                      speakerNotes: 'Add presenter talking points here.',
                    };
                    setDeck({ ...deck, slides: [...deck.slides, newSlide] });
                    setSelectedSlideIdx(deck.slides.length);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#7C52DC] dark:text-[#B69BFF]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Slide</span>
                </button>
              </div>

              <div className="space-y-1.5 max-h-[520px] overflow-y-auto">
                {deck.slides.map((s, idx) => (
                  <div
                    key={s.id || idx}
                    className={`p-2.5 rounded-xl border transition-colors duration-150 ${
                      idx === selectedSlideIdx
                        ? 'border-[#7C52DC] dark:border-[#9670F5] bg-[#F1F0F6] dark:bg-[#202027]'
                        : 'border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedSlideIdx(idx)}
                        className="flex-1 text-start min-w-0"
                      >
                        <div className="text-[11px] text-[#666474] dark:text-[#9492A2] tabular-nums">
                          {String(idx + 1).padStart(2, '0')} · {s.layout}
                        </div>
                        <div className="text-xs font-medium truncate text-[#14131A] dark:text-[#F2F2F6]">
                          {s.title}
                        </div>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveSlide(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 text-[#666474] hover:text-[#14131A] dark:hover:text-[#F2F2F6] disabled:opacity-30"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSlide(idx, 1)}
                          disabled={idx === deck.slides.length - 1}
                          className="p-1 text-[#666474] hover:text-[#14131A] dark:hover:text-[#F2F2F6] disabled:opacity-30"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        {deck.slides.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = deck.slides.filter((_, si) => si !== idx);
                              setDeck({ ...deck, slides: next });
                              setSelectedSlideIdx(Math.max(0, Math.min(selectedSlideIdx, next.length - 1)));
                            }}
                            className="p-1 text-[#666474] hover:text-red-500"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Active Slide Canvas + Editor */}
            {activeSlide && (
              <div className="lg:col-span-8 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRegenerateSlide(selectedSlideIdx)}
                      disabled={regeneratingIdx !== null}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors duration-150"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${regeneratingIdx === selectedSlideIdx ? 'animate-spin' : ''}`}
                      />
                      <span>Regenerate Slide</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {deck.googleSlidesUrl && (
                      <a
                        href={deck.googleSlidesUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold hover:bg-emerald-500/15 transition-colors duration-150"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open in Google Slides</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleCreateInGoogleSlides}
                      disabled={pushingSlides || exporting}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#7C52DC] dark:border-[#9670F5] text-xs font-semibold text-[#7C52DC] dark:text-[#B69BFF] hover:bg-[#7C52DC]/10 disabled:opacity-50 transition-colors duration-150"
                    >
                      {pushingSlides ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Layers className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {deck.googleSlidesUrl ? 'Update in Google Slides' : 'Generate in Google Slides'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport('pdf')}
                      disabled={exporting}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors duration-150"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport('pptx')}
                      disabled={exporting || pushingSlides}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90 transition-opacity duration-150"
                    >
                      {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                      <span>{googleConnected ? 'Download .PPTX (Google Slides)' : 'Export .PPTX'}</span>
                    </button>
                  </div>
                </div>

                {/* 16:9 Slide Visual Preview */}
                <div
                  className={`aspect-[16/9] rounded-2xl border p-8 flex flex-col justify-between transition-colors ${
                    deck.theme === 'modern' || deck.theme === 'creative' || deck.theme === 'scientific'
                      ? 'bg-[#121215] border-[#2A2A34] text-[#F2F2F6]'
                      : 'bg-white border-[#E6E5EE] text-[#14131A]'
                  }`}
                >
                  <div>
                    <div className="text-[11px] font-semibold text-[#9670F5] mb-2">
                      {(activeSlide.layout || 'slide').toUpperCase()} · SLIDE {selectedSlideIdx + 1}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
                      {activeSlide.title}
                    </h2>
                    {activeSlide.subtitle && (
                      <p className="mt-1.5 text-sm opacity-75">{activeSlide.subtitle}</p>
                    )}
                  </div>

                  <div className="my-auto py-4">
                    {activeSlide.metrics && activeSlide.metrics.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {activeSlide.metrics.slice(0, 3).map((m, mi) => (
                          <div
                            key={mi}
                            className="p-3.5 rounded-xl border border-[#2A2A34]/30 bg-[#9670F5]/10"
                          >
                            <div className="font-display text-2xl font-bold text-[#9670F5] tabular-nums">
                              {m.value}
                            </div>
                            <div className="text-xs font-medium mt-1">{m.label}</div>
                          </div>
                        ))}
                      </div>
                    ) : activeSlide.leftPoints || activeSlide.rightPoints ? (
                      <div className="grid grid-cols-2 gap-4 text-xs sm:text-sm">
                        <div className="p-3.5 rounded-xl border border-current/15">
                          <div className="font-semibold text-[#9670F5] mb-1.5">
                            {activeSlide.leftTitle || 'Left Column'}
                          </div>
                          <ul className="space-y-1 list-disc ps-4 opacity-85">
                            {(activeSlide.leftPoints || []).map((pt, i) => (
                              <li key={i}>{pt}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="p-3.5 rounded-xl border border-current/15">
                          <div className="font-semibold text-[#9670F5] mb-1.5">
                            {activeSlide.rightTitle || 'Right Column'}
                          </div>
                          <ul className="space-y-1 list-disc ps-4 opacity-85">
                            {(activeSlide.rightPoints || []).map((pt, i) => (
                              <li key={i}>{pt}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    ) : activeSlide.chart && activeSlide.chart.values?.length > 0 ? (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold opacity-80">{activeSlide.chart.title}</div>
                        <div className="flex items-end gap-3 h-28 pt-3">
                          {activeSlide.chart.values.slice(0, 6).map((v, vi) => {
                            const max = Math.max(...activeSlide.chart!.values, 1);
                            const pct = Math.max(12, Math.round((v / max) * 100));
                            return (
                              <div key={vi} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                                <div className="text-[10px] tabular-nums opacity-80">{v}</div>
                                <div
                                  className="w-full max-w-[44px] rounded-t-md bg-[#9670F5]"
                                  style={{ height: `${pct}%` }}
                                />
                                <div className="text-[10px] truncate max-w-full opacity-70">
                                  {(activeSlide.chart!.labels || [])[vi] || ''}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <ul className="space-y-2 text-sm list-disc ps-5 opacity-90">
                        {(activeSlide.bullets || []).map((b, bi) => (
                          <li key={bi}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] opacity-60 tabular-nums">
                    <span>LUNA AI · {deck.title}</span>
                    <span>
                      {selectedSlideIdx + 1} / {deck.slides.length}
                    </span>
                  </div>
                </div>

                {/* Inline Slide Editor */}
                <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#666474] dark:text-[#9492A2] mb-1">
                        Slide Title
                      </label>
                      <input
                        type="text"
                        value={activeSlide.title}
                        onChange={(e) => {
                          const next = [...deck.slides];
                          next[selectedSlideIdx] = { ...activeSlide, title: e.target.value };
                          setDeck({ ...deck, slides: next });
                        }}
                        className="w-full px-3 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-xs text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#666474] dark:text-[#9492A2] mb-1">
                        Speaker Notes
                      </label>
                      <input
                        type="text"
                        value={activeSlide.speakerNotes || ''}
                        onChange={(e) => {
                          const next = [...deck.slides];
                          next[selectedSlideIdx] = { ...activeSlide, speakerNotes: e.target.value };
                          setDeck({ ...deck, slides: next });
                        }}
                        className="w-full px-3 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-xs text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-[#666474] dark:text-[#9492A2] mb-1">
                      Bullet Points (one per line)
                    </label>
                    <textarea
                      value={(activeSlide.bullets || []).join('\n')}
                      onChange={(e) => {
                        const next = [...deck.slides];
                        next[selectedSlideIdx] = {
                          ...activeSlide,
                          bullets: e.target.value.split('\n').filter((l) => l.trim() !== ''),
                        };
                        setDeck({ ...deck, slides: next });
                      }}
                      rows={3}
                      className="w-full px-3 py-2 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-xs text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {deckHistory.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#666474] dark:text-[#9492A2]">
              Saved Presentations
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {deckHistory.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.metadata.presentation) {
                      setDeck(item.metadata.presentation as PresentationSpec);
                      setSelectedSlideIdx(0);
                    }
                  }}
                  className="text-start p-3.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors duration-150"
                >
                  <div className="text-sm font-medium text-[#14131A] dark:text-[#F2F2F6] truncate">
                    {item.title}
                  </div>
                  <div className="mt-1 text-xs text-[#666474] dark:text-[#9492A2]">{item.summary}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Office.js PowerPoint Add-in Modal */}
      {showAddinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                Microsoft PowerPoint Direct Integration (Office.js)
              </h2>
              <button
                type="button"
                onClick={() => setShowAddinModal(false)}
                className="text-xs text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]"
              >
                Close
              </button>
            </div>
            <p className="text-sm text-[#666474] dark:text-[#9492A2]">
              LUNA AI includes a live Office.js Taskpane Add-in that connects directly inside Microsoft PowerPoint (Desktop & Web) to create slides, rewrite selected slide text, and generate speaker notes inside your open presentation.
            </p>
            <div className="p-4 rounded-xl bg-[#F7F7F9] dark:bg-[#202027] border border-[#E6E5EE] dark:border-[#2A2A34] text-xs space-y-2">
              <div className="font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                Deployment & Sideload Instructions:
              </div>
              <ol className="list-decimal ps-5 space-y-1 text-[#666474] dark:text-[#C5C3D1]">
                <li>Download the live Office Add-in XML manifest preconfigured for this server URL.</li>
                <li>Open PowerPoint on the Web or PowerPoint Desktop.</li>
                <li>Go to Home &gt; Add-ins &gt; More Add-ins &gt; Upload My Add-in (or sideload via Trusted Catalog).</li>
                <li>Upload <code>luna-ai-powerpoint-manifest.xml</code> and click <strong>Open LUNA AI</strong> on the Home ribbon.</li>
              </ol>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <a
                href="/office-addin/taskpane.html"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6]"
              >
                Preview Add-in Sidebar
              </a>
              <a
                href="/api/office-addin/manifest.xml"
                download="luna-ai-powerpoint-manifest.xml"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download manifest.xml</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog before creating an updated Google Slides copy */}
      {confirmRepushOpen && deck && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-6 space-y-4 shadow-2xl">
            <h2 className="font-display text-lg font-semibold text-[#14131A] dark:text-[#F2F2F6]">
              Create Updated Google Slides Deck?
            </h2>
            <p className="text-sm text-[#666474] dark:text-[#9492A2]">
              This presentation already has a linked Google Slides deck. Confirm to generate a new Google Slides presentation containing your latest slide edits (your earlier file will stay untouched).
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmRepushOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  setConfirmRepushOpen(false);
                  setPushingSlides(true);
                  setError('');
                  try {
                    await pushDeckToGoogleSlides(deck, false);
                  } catch (err) {
                    setError(
                      formatGoogleAuthError(err, 'Failed to create presentation in Google Slides.'),
                    );
                  } finally {
                    setPushingSlides(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90"
              >
                Create in Google Slides
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
