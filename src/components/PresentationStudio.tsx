import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { deleteArtifactRecord, makeSafeId, saveArtifactRecord } from '../lib/firebase';
import { markdownToPresentationSpec, triggerBlobDownload } from '../lib/exportHelper';
import {
  formatDeckForSlideSpeak,
  SLIDESPEAK_APP_URL,
  SLIDESPEAK_TEMPLATES,
  SLIDESPEAK_TONES,
  type SlideSpeakTemplateId,
  type SlideSpeakToneId,
} from '../lib/slidespeak';
import {
  buildCodingPptPrompt,
  buildPptScript,
  DEEPARENA_APP_URL,
  getProviderLabel,
  GITHUB_COPILOT_URL,
  isCodingProvider,
  type PptCodeFormat,
  type PptProviderId,
} from '../lib/pptCodeBuilder';
import type { GeneratedArtifact, LanguageCode, PresentationSpec, SlideSpec } from '../types/luna';

const LOCAL_DECKS_STORAGE_KEY = 'luna_local_saved_decks_v1';

const PROVIDER_URLS: Record<PptProviderId, string> = {
  slidespeak: SLIDESPEAK_APP_URL,
  deeparena: DEEPARENA_APP_URL,
  copilot: GITHUB_COPILOT_URL,
};

interface PresentationStudioProps {
  uid: string | null;
  userEmail?: string | null;
  emailVerified: boolean;
  language: LanguageCode;
  artifacts: GeneratedArtifact[];
  initialDeck?: { spec: PresentationSpec; key: number } | null;
}

interface UploadedDeckImage {
  id: string;
  name: string;
  dataUrl: string;
}

interface LocalSavedDeck {
  id: string;
  title: string;
  summary: string;
  presentation: PresentationSpec;
  isLocal: true;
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

function fileToResizedDataUrl(file: File, maxDim = 960): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(src);
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const cw = Math.max(1, Math.round(img.width * scale));
        const ch = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, cw, ch);
        const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        resolve(canvas.toDataURL(outType, 0.82));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

function loadLocalSavedDecks(): LocalSavedDeck[] {
  try {
    const raw = localStorage.getItem(LOCAL_DECKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((d) => d && d.id && d.presentation);
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

function stripImagesForFirestore(deck: PresentationSpec): PresentationSpec {
  // Keep Firestore documents well below the 1 MB limit by stripping large inline base64 data URLs
  // while keeping visualNote and imageCaption prompts intact.
  return {
    ...deck,
    slides: (deck.slides || []).map((s) => ({
      ...s,
      imageDataUrl: s.imageDataUrl && s.imageDataUrl.length < 18000 ? s.imageDataUrl : undefined,
    })),
  };
}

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
  const [exportProvider, setExportProvider] = useState<PptProviderId>('slidespeak');
  const [codeFormat, setCodeFormat] = useState<PptCodeFormat>('python');
  const [providerEmail, setProviderEmail] = useState(userEmail || '');
  const [emailCopied, setEmailCopied] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);
  const [scriptCopied, setScriptCopied] = useState(false);

  // Always add images to the PPT
  const [deckImages, setDeckImages] = useState<UploadedDeckImage[]>([]);
  const mainImageInputRef = useRef<HTMLInputElement | null>(null);
  const slideImageInputRef = useRef<HTMLInputElement | null>(null);

  // Paste-back builder from SlideSpeak / DeepArena output
  const [returnText, setReturnText] = useState('');
  const [deck, setDeck] = useState<PresentationSpec | null>(null);
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0);
  const [exporting, setExporting] = useState(false);

  // Saved presentations & safe delete confirmation
  const [localSavedDecks, setLocalSavedDecks] = useState<LocalSavedDeck[]>(() => loadLocalSavedDecks());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [hiddenArtifactIds, setHiddenArtifactIds] = useState<Set<string>>(() => new Set());

  // Modals & SlideSpeak API integration
  const [showAddinModal, setShowAddinModal] = useState(false);
  const [showSlideSpeakModal, setShowSlideSpeakModal] = useState(false);
  const [slideSpeakConfigured, setSlideSpeakConfigured] = useState(false);
  const [ssTemplate, setSsTemplate] = useState<SlideSpeakTemplateId>('nexus');
  const [ssTone, setSsTone] = useState<SlideSpeakToneId>('professional');
  const [ssRunning, setSsRunning] = useState(false);
  const [ssStatus, setSsStatus] = useState('');
  const [ssDownloadUrl, setSsDownloadUrl] = useState('');
  const [ssError, setSsError] = useState('');
  const [ssCopied, setSsCopied] = useState(false);

  const [statusNote, setStatusNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (userEmail) setProviderEmail(userEmail);
  }, [userEmail]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_DECKS_STORAGE_KEY, JSON.stringify(localSavedDecks.slice(0, 20)));
    } catch {
      // Ignore quota errors
    }
  }, [localSavedDecks]);

  useEffect(() => {
    let active = true;
    fetch('/api/slidespeak/config')
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => {
        if (active) setSlideSpeakConfigured(Boolean(d.configured));
      })
      .catch(() => {
        if (active) setSlideSpeakConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialDeck) {
      setDeck(initialDeck.spec);
      setTheme(initialDeck.spec.theme || 'modern');
      setSelectedSlideIdx(0);
    }
  }, [initialDeck?.key]);

  const savedPresentations = useMemo(() => {
    const cloud = artifacts
      .filter((a) => a.type === 'pptx' && !hiddenArtifactIds.has(a.id))
      .map((a) => ({
        id: a.id,
        title: a.title,
        summary: a.summary,
        presentation: a.metadata?.presentation as PresentationSpec | undefined,
        isLocal: false as const,
      }));
    const cloudIds = new Set(cloud.map((c) => c.id));
    const localOnly = localSavedDecks.filter((d) => !cloudIds.has(d.id));
    return [...localOnly, ...cloud];
  }, [artifacts, hiddenArtifactIds, localSavedDecks]);

  const providerLabel = getProviderLabel(exportProvider);
  const codingMode = isCodingProvider(exportProvider);
  const activeProviderUrl = PROVIDER_URLS[exportProvider];
  const themeLabel = THEMES.find((t) => t.id === theme)?.label || theme;

  const codeBuilderOptions = useMemo(
    () => ({
      provider: exportProvider,
      codeFormat,
      topic,
      themeLabel,
      themeId: theme,
      audience,
      objective,
      slideCount,
      imageNames: deckImages.map((img) => img.name),
      deck,
    }),
    [audience, codeFormat, deck, deckImages, exportProvider, objective, slideCount, theme, themeLabel, topic],
  );

  // Ready-to-copy prompt tailored for SlideSpeak, DeepArena, or GitHub Copilot
  const providerPrompt = useMemo(() => buildCodingPptPrompt(codeBuilderOptions), [codeBuilderOptions]);

  // Runnable local script (python-pptx or pptxgenjs) for coding-based PPTX creation
  const generatedScript = useMemo(() => buildPptScript(codeBuilderOptions), [codeBuilderOptions]);

  const attachImagesToDeck = (target: PresentationSpec): PresentationSpec => {
    const nextSlides = (target.slides || []).map((s, idx) => {
      const assigned =
        s.imageDataUrl ||
        (deckImages.length > 0 ? deckImages[idx % deckImages.length].dataUrl : undefined);
      const caption =
        s.imageCaption ||
        (deckImages.length > 0 ? deckImages[idx % deckImages.length].name : undefined);
      const visualNote =
        s.visualNote?.trim() ||
        caption ||
        `High-resolution relevant visual illustrating "${s.title || target.title}".`;
      return {
        ...s,
        imageDataUrl: assigned,
        imageCaption: caption,
        visualNote,
      };
    });
    return { ...target, slides: nextSlides };
  };

  const handleUploadDeckImages = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError('');
    const added: UploadedDeckImage[] = [];
    for (const file of Array.from(fileList).slice(0, 10)) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const dataUrl = await fileToResizedDataUrl(file);
        added.push({
          id: makeSafeId('slideimg'),
          name: file.name,
          dataUrl,
        });
      } catch {
        // Ignore unreadable image
      }
    }
    if (added.length > 0) {
      setDeckImages((prev) => {
        const merged = [...prev, ...added].slice(0, 10);
        // If a deck is currently open, attach new images immediately to slides missing one
        setDeck((curr) => {
          if (!curr) return curr;
          return {
            ...curr,
            slides: curr.slides.map((s, idx) =>
              s.imageDataUrl
                ? s
                : {
                    ...s,
                    imageDataUrl: merged[idx % merged.length].dataUrl,
                    imageCaption: merged[idx % merged.length].name,
                  },
            ),
          };
        });
        return merged;
      });
      setStatusNote(`Added ${added.length} image${added.length === 1 ? '' : 's'} to your presentation.`);
    }
  };

  const handleUploadSingleSlideImage = async (fileList: FileList | null) => {
    if (!fileList || !fileList[0] || !deck) return;
    const file = fileList[0];
    if (!file.type.startsWith('image/')) return;
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      const nextSlides = [...deck.slides];
      nextSlides[selectedSlideIdx] = {
        ...nextSlides[selectedSlideIdx],
        imageDataUrl: dataUrl,
        imageCaption: file.name,
        visualNote: nextSlides[selectedSlideIdx].visualNote || file.name,
      };
      setDeck({ ...deck, slides: nextSlides });
    } catch {
      setError('Could not load that image file.');
    }
  };

  const handleRemoveDeckImage = (id: string) => {
    setDeckImages((prev) => prev.filter((img) => img.id !== id));
  };

  const exportDeckBinary = async (targetDeck: PresentationSpec, format: 'pptx' | 'pdf') => {
    setExporting(true);
    setError('');
    try {
      const withImages = attachImagesToDeck(targetDeck);
      const res = await fetch('/api/presentations/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presentation: withImages, format }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(d.error || 'Export failed.');
      }
      const blob = await res.blob();
      const slug =
        (withImages.title || 'luna-deck').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) ||
        'luna-deck';
      triggerBlobDownload(blob, `${slug}.${format}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export error.');
    } finally {
      setExporting(false);
    }
  };

  const persistSavedDeck = async (savedDeck: PresentationSpec) => {
    const id = makeSafeId('deck');
    const title = (savedDeck.title || topic || 'Presentation').slice(0, 120);
    const summary = `${savedDeck.slides.length} slides · ${savedDeck.theme} · ${
      savedDeck.slides.filter((s) => Boolean(s.imageDataUrl)).length
    } with images`;

    const storageSafeDeck = stripImagesForFirestore(savedDeck);
    if (uid && emailVerified) {
      try {
        await saveArtifactRecord(
          {
            id,
            type: 'pptx',
            title,
            summary,
            metadata: { presentation: storageSafeDeck },
          },
          uid,
        );
        return;
      } catch {
        // Fallback to local saved decks if Firestore write fails
      }
    }
    setLocalSavedDecks((prev) => [
      { id, title, summary, presentation: storageSafeDeck, isLocal: true },
      ...prev,
    ]);
  };

  const handleBuildFromProviderOutput = async () => {
    if (!returnText.trim()) {
      setError(`Paste the slides returned by ${providerLabel} first.`);
      return;
    }
    setError('');
    setStatusNote('');
    try {
      const trimmed = returnText.trim();
      let parsed: PresentationSpec | null = null;
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          const jsonCandidate = JSON.parse(trimmed) as
            | { slides?: Array<Partial<SlideSpec>>; title?: string }
            | Array<Partial<SlideSpec>>;
          const rawSlides = Array.isArray(jsonCandidate)
            ? jsonCandidate
            : Array.isArray(jsonCandidate.slides)
              ? jsonCandidate.slides
              : null;
          if (rawSlides && rawSlides.length > 0) {
            parsed = {
              title:
                (!Array.isArray(jsonCandidate) && jsonCandidate.title) ||
                topic.trim() ||
                `${providerLabel} Presentation`,
              language,
              theme,
              audience: audience.trim() || undefined,
              objective: objective.trim() || undefined,
              slides: rawSlides.map((s, idx) => ({
                id: s.id || makeSafeId('slide'),
                layout: s.layout || (idx === 0 ? 'cover' : 'agenda'),
                title: String(s.title || `Slide ${idx + 1}`),
                subtitle: s.subtitle ? String(s.subtitle) : undefined,
                bullets: Array.isArray(s.bullets)
                  ? s.bullets.map((b) => String(b)).filter(Boolean)
                  : [],
                visualNote: s.visualNote
                  ? String(s.visualNote)
                  : `High-resolution relevant visual illustrating "${String(s.title || `Slide ${idx + 1}`)}".`,
                speakerNotes: s.speakerNotes ? String(s.speakerNotes) : undefined,
              })),
            };
          }
        } catch {
          // Fall back to Markdown parser below
        }
      }
      if (!parsed) {
        parsed = markdownToPresentationSpec(
          topic.trim() || `${providerLabel} Presentation`,
          trimmed,
          language,
        );
      }
      parsed.theme = theme;
      parsed.audience = audience.trim() || undefined;
      parsed.objective = objective.trim() || undefined;
      const withImages = attachImagesToDeck(parsed);
      setDeck(withImages);
      setSelectedSlideIdx(0);
      await persistSavedDeck(withImages);
      await exportDeckBinary(withImages, 'pptx');
      setStatusNote(
        deckImages.length > 0
          ? `Built ${withImages.slides.length} slides with your images embedded and downloaded your .PPTX.`
          : `Built ${withImages.slides.length} slides with image prompts and downloaded your .PPTX. Upload slide images above to embed photos directly.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build .PPTX from the pasted slides.');
    }
  };

  const handleEraseSavedDeck = async (item: { id: string; isLocal: boolean }) => {
    setDeletingId(item.id);
    setError('');
    try {
      if (item.isLocal) {
        setLocalSavedDecks((prev) => prev.filter((d) => d.id !== item.id));
      } else {
        setHiddenArtifactIds((prev) => {
          const next = new Set(prev);
          next.add(item.id);
          return next;
        });
        await deleteArtifactRecord(item.id);
      }
      setConfirmDeleteId(null);
      setStatusNote('Saved presentation erased.');
    } catch (err) {
      setHiddenArtifactIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      setError(err instanceof Error ? err.message : 'Could not erase saved presentation.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(providerPrompt);
      setPromptCopied(true);
      window.setTimeout(() => setPromptCopied(false), 2200);
    } catch {
      setError('Could not copy automatically. Select the prompt text and copy it manually.');
    }
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(generatedScript.code);
      setScriptCopied(true);
      window.setTimeout(() => setScriptCopied(false), 2200);
    } catch {
      setError('Could not copy script automatically. Select the code and copy it manually.');
    }
  };

  const handleDownloadScript = () => {
    const blob = new Blob([generatedScript.code], { type: generatedScript.mimeType });
    triggerBlobDownload(blob, generatedScript.filename);
    setStatusNote(`Downloaded ${generatedScript.filename}. Run: ${generatedScript.runCommand}`);
  };

  const handleCopyEmail = async () => {
    if (!providerEmail.trim()) return;
    try {
      await navigator.clipboard.writeText(providerEmail.trim());
      setEmailCopied(true);
      window.setTimeout(() => setEmailCopied(false), 2000);
    } catch {
      setError('Could not copy email automatically.');
    }
  };

  const handleCopyOutline = async (targetDeck: PresentationSpec) => {
    const { plainText } = formatDeckForSlideSpeak(targetDeck);
    try {
      await navigator.clipboard.writeText(plainText);
      setSsCopied(true);
      window.setTimeout(() => setSsCopied(false), 2200);
    } catch {
      setSsError('Could not copy automatically. Select the outline text below and copy it manually.');
    }
  };

  const handleRunSlideSpeakTransform = async () => {
    if (!deck || ssRunning) return;
    setSsError('');
    setSsDownloadUrl('');
    setSsRunning(true);
    setSsStatus('Sending presentation to SlideSpeak with images enabled...');
    try {
      const startRes = await fetch('/api/slidespeak/transform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presentation: deck,
          template: ssTemplate,
          tone: ssTone,
          fetchImages: true, // Always include images in presentations
        }),
      });
      const startData = (await startRes.json().catch(() => ({}))) as {
        taskId?: string;
        error?: string;
        configured?: boolean;
      };
      if (startRes.status === 501 || startData.configured === false) {
        setSlideSpeakConfigured(false);
        throw new Error(startData.error || 'Direct SlideSpeak API transform is not configured on this server.');
      }
      if (!startRes.ok || !startData.taskId) {
        throw new Error(startData.error || 'Failed to start SlideSpeak transformation.');
      }

      const taskId = startData.taskId;
      let requestId = '';
      for (let attempt = 0; attempt < 36; attempt++) {
        setSsStatus(`SlideSpeak is designing your slides with images (${attempt * 2}s)...`);
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        const pollRes = await fetch(`/api/slidespeak/status/${encodeURIComponent(taskId)}`);
        const pollData = (await pollRes.json().catch(() => ({}))) as {
          status?: string;
          requestId?: string;
          error?: string;
        };
        if (!pollRes.ok) {
          throw new Error(pollData.error || 'Failed to check SlideSpeak status.');
        }
        const status = (pollData.status || '').toUpperCase();
        if (status === 'SUCCESS') {
          requestId = pollData.requestId || '';
          break;
        }
        if (status === 'FAILURE' || status === 'FAILED' || status === 'ERROR') {
          throw new Error('SlideSpeak could not transform this presentation.');
        }
      }

      if (!requestId) {
        throw new Error('SlideSpeak took too long to respond. Please try again.');
      }

      setSsStatus('Preparing your download link...');
      const dlRes = await fetch(`/api/slidespeak/download/${encodeURIComponent(requestId)}`);
      const dlData = (await dlRes.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!dlRes.ok || !dlData.url) {
        throw new Error(dlData.error || 'Could not retrieve the SlideSpeak download URL.');
      }

      setSsDownloadUrl(dlData.url);
      setSsStatus('Transformation complete!');
      setStatusNote('Your SlideSpeak presentation with images is ready to download.');
    } catch (err) {
      setSsError(err instanceof Error ? err.message : 'SlideSpeak transformation failed.');
      setSsStatus('');
    } finally {
      setSsRunning(false);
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
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 bg-[#FFFFFF] dark:bg-[#13161C]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#1A1D26] dark:text-[#EFF2F7]">
              Presentation Studio
            </h1>
            <p className="mt-1 text-sm text-[#5A6375] dark:text-[#98A2B3]">
              Create image-rich prompts or runnable Python/Node.js PPTX code for SlideSpeak, DeepArena, or GitHub Copilot — then download or paste back to build your .PPTX.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={SLIDESPEAK_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4] dark:hover:border-[#7BA0FF] transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#3B60E4] dark:text-[#7BA0FF]" />
              <span>SlideSpeak</span>
            </a>
            <a
              href={DEEPARENA_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4] dark:hover:border-[#7BA0FF] transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#3B60E4] dark:text-[#7BA0FF]" />
              <span>DeepArena</span>
            </a>
            <a
              href={GITHUB_COPILOT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4] dark:hover:border-[#7BA0FF] transition-colors"
            >
              <Code2 className="w-3.5 h-3.5 text-[#3B60E4] dark:text-[#7BA0FF]" />
              <span>Copilot</span>
            </a>
            <button
              type="button"
              onClick={() => setShowAddinModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#3B60E4] dark:border-[#7BA0FF] text-xs font-semibold text-[#3B60E4] dark:text-[#9FB8FF] hover:bg-[#3B60E4]/10 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>PowerPoint Add-in</span>
            </button>
          </div>
        </div>

        {/* Prompt & Code-to-PPTX Builder (No in-web PPT generation by LUNA) */}
        <div className="rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#1A1E27] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F0F4F9] dark:bg-[#0D1016] border border-[#DDE3EE] dark:border-[#2C3342]">
              {(
                [
                  { id: 'slidespeak', label: 'SlideSpeak' },
                  { id: 'deeparena', label: 'DeepArena' },
                  { id: 'copilot', label: 'Copilot' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setExportProvider(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    exportProvider === item.id
                      ? 'bg-white dark:bg-[#1A1E27] text-[#3B60E4] dark:text-[#9FB8FF] shadow-sm'
                      : 'text-[#5A6375] dark:text-[#98A2B3] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-md">
              <input
                type="email"
                value={providerEmail}
                onChange={(e) => setProviderEmail(e.target.value)}
                placeholder="Your signed-in email"
                className="flex-1 px-3 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs text-[#1A1D26] dark:text-[#EFF2F7] focus:outline-none focus:border-[#3B60E4]"
              />
              <button
                type="button"
                onClick={handleCopyEmail}
                disabled={!providerEmail.trim()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4] disabled:opacity-45"
              >
                {emailCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{emailCopied ? 'Copied' : 'Copy Email'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#5A6375] dark:text-[#98A2B3] mb-1.5">
                Presentation Subject
              </label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Enterprise Artificial Intelligence Strategy 2026"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-sm text-[#1A1D26] dark:text-[#EFF2F7] focus:outline-none focus:border-[#3B60E4]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A6375] dark:text-[#98A2B3] mb-1.5">
                Design Theme
              </label>
              <select
                value={theme}
                onChange={(e) => {
                  const val = e.target.value as PresentationSpec['theme'];
                  setTheme(val);
                  if (deck) setDeck({ ...deck, theme: val });
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-sm text-[#1A1D26] dark:text-[#EFF2F7]"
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
              className="px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs"
            />
            <input
              type="text"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="Presentation objective"
              className="px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs"
            />
            <select
              value={slideCount}
              onChange={(e) => setSlideCount(Number(e.target.value))}
              className="px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs"
            >
              <option value={5}>5 Slides (with images)</option>
              <option value={7}>7 Slides (with images)</option>
              <option value={10}>10 Slides (with images)</option>
              <option value={14}>14 Slides (with images)</option>
            </select>
          </div>

          {/* Slide Images Uploader (Always Included in PPT) */}
          <div className="rounded-xl border border-dashed border-[#3B60E4]/50 dark:border-[#7BA0FF]/50 bg-[#E8EEFD]/35 dark:bg-[#1E2947]/35 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                <ImagePlus className="w-4 h-4 text-[#3B60E4] dark:text-[#7BA0FF]" />
                <span>Slide Images (Always added to your PPT &amp; prompt)</span>
              </div>
              <button
                type="button"
                onClick={() => mainImageInputRef.current?.click()}
                className="px-3 py-1 rounded-lg bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-[11px] font-semibold hover:opacity-90"
              >
                {deckImages.length > 0 ? 'Add More Images' : 'Upload Images'}
              </button>
              <input
                ref={mainImageInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleUploadDeckImages(e.target.files);
                  e.currentTarget.value = '';
                }}
              />
            </div>
            {deckImages.length === 0 ? (
              <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
                Upload images here to embed them directly onto your slides and exported .PPTX. Your prompt and generated script always include images on every slide.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {deckImages.map((img) => (
                  <div
                    key={img.id}
                    className="relative w-16 h-16 rounded-lg overflow-hidden border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C]"
                  >
                    <img src={img.dataUrl} alt={img.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => handleRemoveDeckImage(img.id)}
                      aria-label={`Remove ${img.name}`}
                      className="absolute top-0.5 right-0.5 p-1 rounded-full bg-black/70 text-white"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Code Format Selector for GitHub Copilot and DeepArena */}
          {codingMode && (
            <div className="rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                  <Code2 className="w-3.5 h-3.5 text-[#3B60E4] dark:text-[#7BA0FF]" />
                  <span>Code-to-PPTX Builder ({providerLabel})</span>
                </div>
                <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
                  Runs privately on your device with no web upload. This app cannot auto-sign into {providerLabel}, so copy the prompt or download the ready-to-run script below.
                </p>
              </div>
              <div className="inline-grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F0F4F9] dark:bg-[#0D1016] border border-[#DDE3EE] dark:border-[#2C3342] shrink-0">
                <button
                  type="button"
                  onClick={() => setCodeFormat('python')}
                  className={`px-3 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    codeFormat === 'python'
                      ? 'bg-white dark:bg-[#1A1E27] text-[#3B60E4] dark:text-[#9FB8FF] shadow-sm'
                      : 'text-[#5A6375] dark:text-[#98A2B3]'
                  }`}
                >
                  Python (python-pptx)
                </button>
                <button
                  type="button"
                  onClick={() => setCodeFormat('node')}
                  className={`px-3 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    codeFormat === 'node'
                      ? 'bg-white dark:bg-[#1A1E27] text-[#3B60E4] dark:text-[#9FB8FF] shadow-sm'
                      : 'text-[#5A6375] dark:text-[#98A2B3]'
                  }`}
                >
                  Node.js (pptxgenjs)
                </button>
              </div>
            </div>
          )}

          {/* Step 1: Copy-Paste Prompt */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                Step 1 · Copy this prompt and paste it into {providerLabel}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-xs font-semibold hover:opacity-90"
                >
                  {promptCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{promptCopied ? 'Prompt Copied' : 'Copy Prompt'}</span>
                </button>
                <a
                  href={activeProviderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#3B60E4] dark:border-[#7BA0FF] text-xs font-semibold text-[#3B60E4] dark:text-[#9FB8FF] hover:bg-[#3B60E4]/10"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open {providerLabel}</span>
                </a>
              </div>
            </div>
            <textarea
              readOnly
              value={providerPrompt}
              rows={7}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs font-mono text-[#1A1D26] dark:text-[#C5CCD8] focus:outline-none"
            />
          </div>

          {/* Ready-to-Run Local PPTX Script (for Copilot and DeepArena) */}
          {codingMode && (
            <div className="space-y-1.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                    Ready-to-Run Script · {generatedScript.filename}
                  </span>
                  <span className="ms-2 text-[11px] font-mono text-[#5A6375] dark:text-[#98A2B3]">
                    {generatedScript.runCommand}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4]"
                  >
                    {scriptCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{scriptCopied ? 'Copied' : 'Copy Script'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadScript}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#3B60E4] dark:border-[#7BA0FF] text-xs font-semibold text-[#3B60E4] dark:text-[#9FB8FF] hover:bg-[#3B60E4]/10"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download {codeFormat === 'python' ? '.py' : '.mjs'}</span>
                  </button>
                </div>
              </div>
              <textarea
                readOnly
                value={generatedScript.code}
                rows={8}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#0D1016] text-[#E2E8F0] text-[11px] font-mono focus:outline-none"
              />
            </div>
          )}

          {/* Step 2: Paste Returned Slides -> Build & Download .PPTX */}
          <div className="space-y-2 pt-1">
            <label className="block text-xs font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
              Step 2 · Paste returned Markdown or JSON slides from {providerLabel} to build &amp; download your .PPTX
            </label>
            <textarea
              value={returnText}
              onChange={(e) => setReturnText(e.target.value)}
              rows={5}
              placeholder={'## Slide Title\n- Key point one\n- Key point two\n- Image: Visual description\n\nOr paste a JSON slide array from Copilot or DeepArena.'}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs font-mono text-[#1A1D26] dark:text-[#EFF2F7] focus:outline-none focus:border-[#3B60E4]"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              {deck && (
                <button
                  type="button"
                  onClick={() => setShowSlideSpeakModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#3B60E4] dark:border-[#7BA0FF] text-xs font-semibold text-[#3B60E4] dark:text-[#9FB8FF] hover:bg-[#3B60E4]/10"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>SlideSpeak API Transform</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleBuildFromProviderOutput}
                disabled={exporting || !returnText.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3B60E4] hover:bg-[#2F52CE] dark:bg-[#7BA0FF] dark:hover:bg-[#93B2FF] text-white dark:text-[#0D1016] text-xs font-semibold transition-colors disabled:opacity-45"
              >
                {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>Build &amp; Return .PPTX (with Images)</span>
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

        {/* Slide Outline + Visual Slide Editor */}
        {deck && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-[#5A6375] dark:text-[#98A2B3] tabular-nums">
                  Slide Outline ({deck.slides.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const fallbackImg =
                      deckImages.length > 0 ? deckImages[deck.slides.length % deckImages.length] : null;
                    const newSlide: SlideSpec = {
                      id: makeSafeId('slide'),
                      layout: 'agenda',
                      title: 'New Custom Slide',
                      bullets: ['Key insight one', 'Supporting evidence two'],
                      visualNote: 'Relevant high-resolution visual supporting this slide.',
                      imageDataUrl: fallbackImg?.dataUrl,
                      imageCaption: fallbackImg?.name,
                      speakerNotes: 'Add presenter talking points here.',
                    };
                    setDeck({ ...deck, slides: [...deck.slides, newSlide] });
                    setSelectedSlideIdx(deck.slides.length);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#3B60E4] dark:text-[#9FB8FF]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Slide</span>
                </button>
              </div>

              <div className="space-y-1.5 max-h-[520px] overflow-y-auto">
                {deck.slides.map((s, idx) => (
                  <div
                    key={s.id || idx}
                    className={`p-2.5 rounded-xl border transition-colors ${
                      idx === selectedSlideIdx
                        ? 'border-[#3B60E4] dark:border-[#7BA0FF] bg-[#E8EEFD]/60 dark:bg-[#1E2947]'
                        : 'border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedSlideIdx(idx)}
                        className="text-start flex-1 min-w-0"
                      >
                        <div className="text-[11px] font-medium text-[#3B60E4] dark:text-[#9FB8FF] tabular-nums">
                          {idx + 1}. {s.layout}
                        </div>
                        <div className="text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] truncate mt-0.5">
                          {s.title}
                        </div>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveSlide(idx, -1)}
                          aria-label="Move slide up"
                          className="p-1 text-[#5A6375] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSlide(idx, 1)}
                          aria-label="Move slide down"
                          className="p-1 text-[#5A6375] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (deck.slides.length <= 1) return;
                            const next = deck.slides.filter((_, i) => i !== idx);
                            setDeck({ ...deck, slides: next });
                            setSelectedSlideIdx(Math.max(0, idx - 1));
                          }}
                          aria-label="Delete slide"
                          className="p-1 text-[#5A6375] hover:text-red-500"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {activeSlide && (
              <div className="lg:col-span-8 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => slideImageInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4]"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#3B60E4] dark:text-[#7BA0FF]" />
                    <span>{activeSlide.imageDataUrl ? 'Replace Slide Image' : 'Add Slide Image'}</span>
                  </button>
                  <input
                    ref={slideImageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadSingleSlideImage(e.target.files);
                      e.currentTarget.value = '';
                    }}
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => exportDeckBinary(deck, 'pdf')}
                      disabled={exporting}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportDeckBinary(deck, 'pptx')}
                      disabled={exporting}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-xs font-semibold hover:opacity-90"
                    >
                      {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                      <span>Export .PPTX</span>
                    </button>
                  </div>
                </div>

                {/* 16:9 Slide Visual Preview */}
                <div
                  className={`aspect-[16/9] rounded-2xl border p-6 sm:p-8 flex flex-col justify-between transition-colors overflow-hidden ${
                    deck.theme === 'modern' || deck.theme === 'creative' || deck.theme === 'scientific'
                      ? 'bg-[#0D1016] border-[#2C3342] text-[#EFF2F7]'
                      : 'bg-white border-[#DDE3EE] text-[#1A1D26]'
                  }`}
                >
                  <div>
                    <div className="text-[11px] font-semibold text-[#7BA0FF] mb-1.5">
                      {(activeSlide.layout || 'slide').toUpperCase()} · SLIDE {selectedSlideIdx + 1}
                    </div>
                    <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight">
                      {activeSlide.title}
                    </h2>
                    {activeSlide.subtitle && (
                      <p className="mt-1 text-xs sm:text-sm opacity-75">{activeSlide.subtitle}</p>
                    )}
                  </div>

                  <div className="my-auto py-3 grid grid-cols-12 gap-4 items-center">
                    <div className={activeSlide.imageDataUrl ? 'col-span-7' : 'col-span-12'}>
                      <ul className="space-y-1.5 text-xs sm:text-sm list-disc ps-5 opacity-90">
                        {(activeSlide.bullets || []).map((b, bi) => (
                          <li key={bi}>{b}</li>
                        ))}
                      </ul>
                    </div>
                    {activeSlide.imageDataUrl && (
                      <div className="col-span-5 rounded-xl overflow-hidden border border-current/15 h-36 sm:h-44">
                        <img
                          src={activeSlide.imageDataUrl}
                          alt={activeSlide.imageCaption || activeSlide.title}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] opacity-60 tabular-nums">
                    <span className="truncate">{deck.title}</span>
                    <span>
                      {selectedSlideIdx + 1} / {deck.slides.length}
                    </span>
                  </div>
                </div>

                {/* Inline Slide Editor */}
                <div className="rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#5A6375] dark:text-[#98A2B3] mb-1">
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
                        className="w-full px-3 py-1.5 rounded-[10px] border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] text-xs text-[#1A1D26] dark:text-[#EFF2F7] focus:outline-none focus:border-[#3B60E4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#5A6375] dark:text-[#98A2B3] mb-1">
                        Slide Image Prompt / Visual Note
                      </label>
                      <input
                        type="text"
                        value={activeSlide.visualNote || ''}
                        onChange={(e) => {
                          const next = [...deck.slides];
                          next[selectedSlideIdx] = { ...activeSlide, visualNote: e.target.value };
                          setDeck({ ...deck, slides: next });
                        }}
                        placeholder="Describe the image for this slide"
                        className="w-full px-3 py-1.5 rounded-[10px] border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] text-xs text-[#1A1D26] dark:text-[#EFF2F7] focus:outline-none focus:border-[#3B60E4]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-[#5A6375] dark:text-[#98A2B3] mb-1">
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
                      className="w-full px-3 py-2 rounded-[10px] border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] text-xs text-[#1A1D26] dark:text-[#EFF2F7] focus:outline-none focus:border-[#3B60E4]"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Saved Presentations with Safe Erase Button */}
        {savedPresentations.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#5A6375] dark:text-[#98A2B3]">
              Saved Presentations ({savedPresentations.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {savedPresentations.map((item) => {
                const confirming = confirmDeleteId === item.id;
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] flex flex-col justify-between gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (item.presentation) {
                          setDeck(item.presentation);
                          setSelectedSlideIdx(0);
                        }
                      }}
                      className="text-start flex-1 min-w-0"
                    >
                      <div className="text-sm font-medium text-[#1A1D26] dark:text-[#EFF2F7] truncate hover:text-[#3B60E4] dark:hover:text-[#7BA0FF]">
                        {item.title}
                      </div>
                      <div className="mt-1 text-xs text-[#5A6375] dark:text-[#98A2B3]">{item.summary}</div>
                    </button>

                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[#DDE3EE]/60 dark:border-[#2C3342]/60">
                      {confirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] text-[11px] text-[#5A6375] dark:text-[#98A2B3]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => handleEraseSavedDeck(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold disabled:opacity-50"
                          >
                            {deletingId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                            <span>Erase</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`Erase ${item.title}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[#5A6375] dark:text-[#98A2B3] hover:text-red-500 hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Erase</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Office.js PowerPoint Add-in Modal */}
      {showAddinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                Microsoft PowerPoint Direct Integration (Office.js)
              </h2>
              <button
                type="button"
                onClick={() => setShowAddinModal(false)}
                className="text-xs text-[#5A6375] dark:text-[#98A2B3] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
              >
                Close
              </button>
            </div>
            <p className="text-sm text-[#5A6375] dark:text-[#98A2B3]">
              LUNA AI includes a live Office.js Taskpane Add-in that connects directly inside Microsoft PowerPoint (Desktop &amp; Web) to edit slides and add speaker notes inside your open presentation.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <a
                href="/office-addin/taskpane.html"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7]"
              >
                Preview Add-in Sidebar
              </a>
              <a
                href="/api/office-addin/manifest.xml"
                download="luna-ai-powerpoint-manifest.xml"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download manifest.xml</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* SlideSpeak API Transform Modal (images permanently enabled) */}
      {showSlideSpeakModal && deck && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#3B60E4] dark:text-[#7BA0FF]" />
                <h2 className="font-display text-lg font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                  SlideSpeak Transform (Images Always On)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSlideSpeakModal(false)}
                className="text-xs text-[#5A6375] dark:text-[#98A2B3] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
              >
                Close
              </button>
            </div>

            {slideSpeakConfigured ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={ssTemplate}
                    onChange={(e) => setSsTemplate(e.target.value as SlideSpeakTemplateId)}
                    disabled={ssRunning}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] text-xs"
                  >
                    {SLIDESPEAK_TEMPLATES.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={ssTone}
                    onChange={(e) => setSsTone(e.target.value as SlideSpeakToneId)}
                    disabled={ssRunning}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] text-xs"
                  >
                    {SLIDESPEAK_TONES.map((tn) => (
                      <option key={tn.id} value={tn.id}>
                        {tn.label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-xs text-[#5A6375] dark:text-[#98A2B3]">
                  Automatic slide images are permanently enabled for every transformation.
                </p>
                {ssStatus && (
                  <p className="text-xs text-[#3B60E4] dark:text-[#9FB8FF] bg-[#3B60E4]/10 border border-[#3B60E4]/20 rounded-xl p-3 flex items-center gap-2">
                    {ssRunning && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                    <span>{ssStatus}</span>
                  </p>
                )}
                {ssError && (
                  <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                    {ssError}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  {ssDownloadUrl && (
                    <a
                      href={ssDownloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download SlideSpeak .PPTX</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleRunSlideSpeakTransform}
                    disabled={ssRunning}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-xs font-semibold disabled:opacity-50"
                  >
                    {ssRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>Start Transformation</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-[#5A6375] dark:text-[#C5CCD8]">
                  Copy the formatted outline below (including image instructions for every slide) and open SlideSpeak.
                </p>
                <textarea
                  readOnly
                  value={formatDeckForSlideSpeak(deck).plainText}
                  rows={6}
                  className="w-full px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] text-xs font-mono"
                />
                {ssError && (
                  <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                    {ssError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyOutline(deck)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#3B60E4] dark:border-[#7BA0FF] text-xs font-semibold text-[#3B60E4] dark:text-[#9FB8FF]"
                  >
                    {ssCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{ssCopied ? 'Copied' : 'Copy Outline'}</span>
                  </button>
                  <a
                    href={SLIDESPEAK_APP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-xs font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open SlideSpeak</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
