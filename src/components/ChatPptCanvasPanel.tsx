import { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Layers,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { exportExistingChatFile } from '../lib/exportHelper';
import type {
  GeneratedChatFile,
  PptWorkflowProvider,
  PptWorkflowState,
  PresentationSpec,
  SlideSpec,
} from '../types/luna';

interface ChatPptCanvasPanelProps {
  messageId: string;
  workflow: PptWorkflowState;
  generatedFile?: GeneratedChatFile;
  onClose: () => void;
  onChooseProvider: (messageId: string, provider: PptWorkflowProvider) => void;
  onApproveScript: (messageId: string, editedScript: string) => void;
  onRegenerateScript: (messageId: string, provider: PptWorkflowProvider) => void;
  onUpdateScriptDraft?: (messageId: string, scriptText: string) => void;
  onOpenInStudio?: (file: GeneratedChatFile) => void;
}

const THEME_STYLES: Record<
  PresentationSpec['theme'],
  { bg: string; card: string; text: string; muted: string; accent: string; border: string }
> = {
  modern: {
    bg: 'from-[#0D1324] via-[#131D3A] to-[#0B1020]',
    card: 'bg-white/[0.06]',
    text: 'text-white',
    muted: 'text-slate-300',
    accent: 'bg-[#3B82F6]',
    border: 'border-white/15',
  },
  corporate: {
    bg: 'from-[#0F172A] via-[#1E293B] to-[#0F172A]',
    card: 'bg-white/[0.06]',
    text: 'text-white',
    muted: 'text-slate-300',
    accent: 'bg-[#0EA5E9]',
    border: 'border-white/15',
  },
  minimalist: {
    bg: 'from-[#F8FAFC] via-[#FFFFFF] to-[#F1F5F9]',
    card: 'bg-black/[0.03]',
    text: 'text-[#0F172A]',
    muted: 'text-[#475569]',
    accent: 'bg-[#0F172A]',
    border: 'border-[#CBD5E1]',
  },
  academic: {
    bg: 'from-[#FBF9F5] via-[#FFFFFF] to-[#F3EFE6]',
    card: 'bg-[#1E293B]/[0.04]',
    text: 'text-[#1E293B]',
    muted: 'text-[#475569]',
    accent: 'bg-[#7C2D12]',
    border: 'border-[#D6CFC2]',
  },
  creative: {
    bg: 'from-[#1B0E33] via-[#2D1454] to-[#130C24]',
    card: 'bg-white/[0.08]',
    text: 'text-white',
    muted: 'text-purple-100/80',
    accent: 'bg-[#EC4899]',
    border: 'border-white/20',
  },
  educational: {
    bg: 'from-[#ECFDF5] via-[#FFFFFF] to-[#F0FDF4]',
    card: 'bg-[#047857]/[0.06]',
    text: 'text-[#064E3B]',
    muted: 'text-[#334155]',
    accent: 'bg-[#059669]',
    border: 'border-[#A7F3D0]',
  },
  scientific: {
    bg: 'from-[#08121E] via-[#0F2438] to-[#08121E]',
    card: 'bg-cyan-500/[0.08]',
    text: 'text-white',
    muted: 'text-cyan-100/80',
    accent: 'bg-[#06B6D4]',
    border: 'border-cyan-400/20',
  },
};

export function ChatPptCanvasPanel({
  messageId,
  workflow,
  generatedFile,
  onClose,
  onChooseProvider,
  onApproveScript,
  onRegenerateScript,
  onUpdateScriptDraft,
  onOpenInStudio,
}: ChatPptCanvasPanelProps) {
  const [draft, setDraft] = useState(workflow.scriptText || '');
  const [copied, setCopied] = useState(false);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [buildStep, setBuildStep] = useState(0);

  useEffect(() => {
    setDraft(workflow.scriptText || '');
  }, [workflow.scriptText]);

  const slides: SlideSpec[] =
    generatedFile?.presentationSpec?.slides || workflow.presentationSpec?.slides || [];

  useEffect(() => {
    setActiveSlideIdx(0);
  }, [messageId, workflow.stage]);

  // Animate live slide progress steps while building
  useEffect(() => {
    if (workflow.stage !== 'building') {
      setBuildStep(0);
      return;
    }
    setBuildStep(1);
    const total = Math.max(4, slides.length + 1);
    const timer = window.setInterval(() => {
      setBuildStep((prev) => (prev < total ? prev + 1 : prev));
    }, 850);
    return () => window.clearInterval(timer);
  }, [workflow.stage, slides.length]);

  const providerLabel =
    workflow.provider === 'slidespeak' ? 'SlideSpeak' : 'DeepArena';
  const otherProvider: PptWorkflowProvider =
    workflow.provider === 'slidespeak' ? 'deeparena' : 'slidespeak';
  const otherLabel = otherProvider === 'slidespeak' ? 'SlideSpeak' : 'DeepArena';
  const activeTheme =
    THEME_STYLES[
      generatedFile?.presentationSpec?.theme || workflow.presentationSpec?.theme || workflow.theme
    ] || THEME_STYLES.modern;
  const currentSlide = slides[Math.min(activeSlideIdx, Math.max(0, slides.length - 1))];

  const handleCopy = async () => {
    if (!draft.trim()) return;
    await navigator.clipboard.writeText(draft);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const statusLabel =
    workflow.stage === 'generating-script'
      ? 'Drafting script'
      : workflow.stage === 'awaiting-approval'
        ? 'Review script'
        : workflow.stage === 'building'
          ? 'Building slides'
          : workflow.stage === 'completed'
            ? 'Ready'
            : workflow.stage === 'error'
              ? 'Error'
              : 'Choose engine';

  return (
    <aside className="fixed inset-0 z-40 lg:static lg:z-auto w-full lg:w-[46%] xl:w-[48%] lg:max-w-[680px] shrink-0 flex flex-col bg-[#F8FAFC] dark:bg-[#0D1017] lg:border-s border-[#DDE3EE] dark:border-white/[0.08] h-full">
      {/* Window Chrome Header (Google Slides / Gemini Canvas style) */}
      <div className="h-14 shrink-0 px-4 border-b border-[#DDE3EE] dark:border-white/[0.08] bg-white dark:bg-[#11151F] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#3B5CE6]/12 dark:bg-[#7BA0FF]/15 text-[#3B5CE6] dark:text-[#8FB0FF] flex items-center justify-center shrink-0">
            {workflow.provider === 'slidespeak' ? (
              <Sparkles className="w-4 h-4" />
            ) : (
              <Layers className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold truncate text-[#1A1D26] dark:text-[#F1F5F9]">
                {workflow.provider ? `${providerLabel} Workspace` : 'Presentation Workspace'}
              </span>
              <span
                className={`text-[10px] font-medium px-2 py-0.5 rounded-md shrink-0 ${
                  workflow.stage === 'completed'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : workflow.stage === 'error'
                      ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                      : 'bg-[#3B5CE6]/12 text-[#3B5CE6] dark:text-[#8FB0FF]'
                }`}
              >
                {statusLabel}
              </span>
            </div>
            <div className="text-[11px] text-[#5A6375] dark:text-[#94A3B8] truncate">
              {workflow.topic} · {slides.length || workflow.slideCount} slides · {workflow.theme}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close presentation window"
          className="p-1.5 rounded-lg text-[#5A6375] dark:text-[#94A3B8] hover:bg-black/5 dark:hover:bg-white/[0.08] hover:text-[#1A1D26] dark:hover:text-white transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main Window Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {workflow.stage === 'generating-script' && (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center gap-3 px-6">
            <div className="w-12 h-12 rounded-2xl bg-[#3B5CE6]/12 dark:bg-[#7BA0FF]/15 text-[#3B5CE6] dark:text-[#8FB0FF] flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#1A1D26] dark:text-[#F1F5F9]">
                {providerLabel} is preparing your slide script...
              </h3>
              <p className="text-xs text-[#5A6375] dark:text-[#94A3B8]">
                Structuring {workflow.slideCount} slides with clear points, visuals, charts, and speaker notes.
              </p>
            </div>
            <div className="w-full max-w-sm space-y-2 pt-2">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-12 rounded-xl border border-[#DDE3EE] dark:border-white/[0.08] bg-white dark:bg-[#141925] animate-pulse"
                />
              ))}
            </div>
          </div>
        )}

        {workflow.stage === 'awaiting-approval' && (
          <div className="space-y-3 h-full flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[#5A6375] dark:text-[#94A3B8]">
                Edit the script below if needed, then approve to build your presentation right inside this window.
              </p>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3EE] dark:border-white/[0.1] bg-white dark:bg-[#141925] text-[11px] font-medium hover:border-[#3B5CE6]"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <textarea
              dir="auto"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                onUpdateScriptDraft?.(messageId, e.target.value);
              }}
              className="flex-1 min-h-[280px] w-full rounded-xl border border-[#DDE3EE] dark:border-white/[0.1] bg-white dark:bg-[#0B0E14] p-3.5 text-xs leading-relaxed text-[#1A1D26] dark:text-[#E2E8F0] focus:outline-none focus:border-[#3B5CE6] resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRegenerateScript(messageId, workflow.provider || 'deeparena')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-white/[0.1] bg-white dark:bg-[#141925] text-[11px] font-medium hover:border-[#3B5CE6]"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Regenerate</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChooseProvider(messageId, otherProvider)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-white/[0.1] bg-white dark:bg-[#141925] text-[11px] font-medium hover:border-[#3B5CE6]"
                >
                  Switch to {otherLabel}
                </button>
              </div>
              <button
                type="button"
                disabled={!draft.trim()}
                onClick={() => onApproveScript(messageId, draft)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3B5CE6] hover:bg-[#2F4ED1] dark:bg-[#7BA0FF] dark:hover:bg-[#91B0FF] text-white dark:text-[#0D1016] text-xs font-semibold transition-colors disabled:opacity-45"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Approve &amp; Build PPTX</span>
              </button>
            </div>
          </div>
        )}

        {workflow.stage === 'building' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#3B5CE6]/30 dark:border-[#7BA0FF]/30 bg-white dark:bg-[#141925] p-4 space-y-3">
              <div className="flex items-center gap-2.5">
                <Loader2 className="w-4 h-4 animate-spin text-[#3B5CE6] dark:text-[#8FB0FF] shrink-0" />
                <div className="text-xs font-semibold text-[#1A1D26] dark:text-[#F1F5F9]">
                  {workflow.statusNote || `${providerLabel} is designing your slides live...`}
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#3B5CE6] to-[#8B5CF6] transition-all duration-700"
                  style={{
                    width: `${Math.min(
                      94,
                      Math.round((buildStep / Math.max(4, slides.length + 1)) * 100),
                    )}%`,
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-[#5A6375] dark:text-[#94A3B8]">
                <span className={buildStep >= 1 ? 'text-[#3B5CE6] dark:text-[#8FB0FF] font-medium' : ''}>
                  {buildStep >= 1 ? '✓' : '○'} Designing layouts
                </span>
                <span className={buildStep >= 2 ? 'text-[#3B5CE6] dark:text-[#8FB0FF] font-medium' : ''}>
                  {buildStep >= 2 ? '✓' : '○'} Placing topic visuals
                </span>
                <span className={buildStep >= 3 ? 'text-[#3B5CE6] dark:text-[#8FB0FF] font-medium' : ''}>
                  {buildStep >= 3 ? '✓' : '○'} Adding charts &amp; notes
                </span>
                <span>○ Exporting .PPTX</span>
              </div>
            </div>

            {slides.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {slides.map((s, idx) => {
                  const done = idx < buildStep;
                  const active = idx === buildStep;
                  return (
                    <div
                      key={s.id || idx}
                      className={`rounded-xl border p-3 transition-all ${
                        done
                          ? 'border-emerald-500/40 bg-emerald-500/5'
                          : active
                            ? 'border-[#3B5CE6] bg-[#3B5CE6]/5 animate-pulse'
                            : 'border-[#DDE3EE] dark:border-white/[0.08] bg-white dark:bg-[#141925] opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-[#5A6375] dark:text-[#94A3B8]">
                        <span>SLIDE {idx + 1}</span>
                        <span>
                          {done ? '✓ Built' : active ? 'Designing...' : 'Queued'}
                        </span>
                      </div>
                      <div dir="auto" className="text-xs font-semibold truncate mt-1 text-[#1A1D26] dark:text-[#F1F5F9]">
                        {s.title}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {workflow.stage === 'error' && (
          <div className="rounded-2xl border border-red-400/50 bg-red-500/10 p-4 space-y-3">
            <p className="text-xs text-red-600 dark:text-red-300">
              {workflow.error || 'Could not complete the presentation.'}
            </p>
            <button
              type="button"
              onClick={() => onChooseProvider(messageId, workflow.provider || 'deeparena')}
              className="px-3.5 py-1.5 rounded-lg bg-white dark:bg-[#141925] border border-red-400/40 text-xs font-medium hover:border-[#3B5CE6]"
            >
              Try Again
            </button>
          </div>
        )}

        {workflow.stage === 'completed' && currentSlide && (
          <div className="space-y-3.5">
            {/* Live 16:9 Slide Preview Stage */}
            <div
              dir="auto"
              className={`relative aspect-[16/9] w-full rounded-2xl border overflow-hidden shadow-lg bg-gradient-to-br ${activeTheme.bg} ${activeTheme.border} p-5 sm:p-6 flex flex-col justify-between`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className={`h-1.5 w-12 rounded-full ${activeTheme.accent}`} />
                <span className={`text-[10px] font-mono ${activeTheme.muted}`}>
                  {activeSlideIdx + 1} / {slides.length}
                </span>
              </div>

              <div className="grid grid-cols-12 gap-4 items-center my-auto py-2 min-h-0">
                <div className={currentSlide.imageDataUrl ? 'col-span-7 space-y-2' : 'col-span-12 space-y-2'}>
                  <h3 className={`text-base sm:text-lg font-bold leading-snug line-clamp-2 ${activeTheme.text}`}>
                    {currentSlide.title}
                  </h3>
                  {currentSlide.subtitle && (
                    <p className={`text-xs line-clamp-2 ${activeTheme.muted}`}>
                      {currentSlide.subtitle}
                    </p>
                  )}
                  {currentSlide.bullets && currentSlide.bullets.length > 0 && (
                    <ul className={`space-y-1 text-[11px] sm:text-xs list-disc ps-4 ${activeTheme.muted}`}>
                      {currentSlide.bullets.slice(0, 4).map((b, bi) => (
                        <li key={bi} className="line-clamp-2">
                          {b}
                        </li>
                      ))}
                    </ul>
                  )}
                  {currentSlide.chart && currentSlide.chart.labels?.length > 0 && (
                    <div className={`mt-2 rounded-lg p-2 ${activeTheme.card} flex items-end gap-1.5 h-14`}>
                      {currentSlide.chart.values.slice(0, 5).map((val, ci) => {
                        const maxV = Math.max(1, ...currentSlide.chart!.values.slice(0, 5));
                        return (
                          <div key={ci} className="flex-1 flex flex-col items-center gap-0.5 h-full justify-end">
                            <div
                              className={`w-full rounded-t ${activeTheme.accent}`}
                              style={{ height: `${Math.max(18, Math.round((val / maxV) * 100))}%` }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {currentSlide.imageDataUrl && (
                  <div className="col-span-5 h-full flex items-center justify-center">
                    <img
                      src={currentSlide.imageDataUrl}
                      alt={currentSlide.imageCaption || currentSlide.title}
                      className="w-full max-h-[160px] object-cover rounded-xl border border-white/15"
                    />
                  </div>
                )}
              </div>

              <div className={`flex items-center justify-between text-[10px] ${activeTheme.muted}`}>
                <span className="truncate">{generatedFile?.title || workflow.topic}</span>
                <span>{providerLabel}</span>
              </div>
            </div>

            {/* Slide Navigation & Speaker Notes */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={activeSlideIdx <= 0}
                  onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                  className="p-1.5 rounded-lg border border-[#DDE3EE] dark:border-white/[0.1] bg-white dark:bg-[#141925] disabled:opacity-35 hover:border-[#3B5CE6]"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-medium px-2 tabular-nums text-[#5A6375] dark:text-[#94A3B8]">
                  Slide {activeSlideIdx + 1} of {slides.length}
                </span>
                <button
                  type="button"
                  disabled={activeSlideIdx >= slides.length - 1}
                  onClick={() => setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                  className="p-1.5 rounded-lg border border-[#DDE3EE] dark:border-white/[0.1] bg-white dark:bg-[#141925] disabled:opacity-35 hover:border-[#3B5CE6]"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {currentSlide.speakerNotes && (
                <button
                  type="button"
                  onClick={() => setShowNotes((v) => !v)}
                  className="text-[11px] font-medium text-[#3B5CE6] dark:text-[#8FB0FF] hover:underline"
                >
                  {showNotes ? 'Hide speaker notes' : 'Show speaker notes'}
                </button>
              )}
            </div>

            {showNotes && currentSlide.speakerNotes && (
              <div dir="auto" className="rounded-xl border border-[#DDE3EE] dark:border-white/[0.08] bg-white dark:bg-[#141925] p-3 text-xs text-[#475569] dark:text-[#CBD5E1]">
                {currentSlide.speakerNotes}
              </div>
            )}

            {/* Thumbnail Strip */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              {slides.map((s, idx) => (
                <button
                  key={s.id || idx}
                  type="button"
                  onClick={() => setActiveSlideIdx(idx)}
                  className={`shrink-0 w-28 rounded-xl border p-2 text-start transition-colors ${
                    idx === activeSlideIdx
                      ? 'border-[#3B5CE6] bg-[#3B5CE6]/10 dark:border-[#8FB0FF]'
                      : 'border-[#DDE3EE] dark:border-white/[0.08] bg-white dark:bg-[#141925] hover:border-[#3B5CE6]/50'
                  }`}
                >
                  <div className="text-[9px] font-mono text-[#5A6375] dark:text-[#94A3B8]">
                    {idx + 1}
                  </div>
                  <div dir="auto" className="text-[11px] font-medium truncate text-[#1A1D26] dark:text-[#F1F5F9]">
                    {s.title}
                  </div>
                </button>
              ))}
            </div>

            {workflow.statusNote && (
              <p className="text-[11px] text-[#5A6375] dark:text-[#94A3B8] leading-relaxed">
                {workflow.statusNote}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Footer Export Bar when completed */}
      {workflow.stage === 'completed' && generatedFile && (
        <div className="shrink-0 px-4 py-3 border-t border-[#DDE3EE] dark:border-white/[0.08] bg-white dark:bg-[#11151F] flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-[#5A6375] dark:text-[#94A3B8] truncate min-w-0">
            {generatedFile.filename} · {Math.max(1, Math.round(generatedFile.sizeBytes / 1024))} KB
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenInStudio && (
              <button
                type="button"
                onClick={() => onOpenInStudio(generatedFile)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#DDE3EE] dark:border-white/[0.12] bg-white dark:bg-[#141925] text-xs font-medium hover:border-[#3B5CE6]"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Edit in Studio</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void exportExistingChatFile(generatedFile)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#3B5CE6] hover:bg-[#2F4ED1] dark:bg-[#7BA0FF] dark:hover:bg-[#91B0FF] text-white dark:text-[#0D1016] text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .PPTX</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
