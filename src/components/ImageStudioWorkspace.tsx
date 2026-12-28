import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { DEEPARENA_APP_URL } from '../lib/pptCodeBuilder';

interface PromptHistoryItem {
  id: string;
  mode: 'generate' | 'edit';
  rawPrompt: string;
  preparedPrompt: string;
  aspectRatio: string;
  createdAt: string;
}

interface ImportedItem {
  id: string;
  mode: 'generate' | 'edit';
  label: string;
  dataUrl: string;
  createdAt: string;
}

const HISTORY_STORAGE_KEY = 'luna_deeparena_image_prompts_v1';

const STYLE_OPTIONS = [
  { value: 'auto', label: 'Auto / Natural' },
  { value: 'Photorealistic photography', label: 'Photorealistic' },
  { value: 'Editorial studio photography', label: 'Editorial Studio' },
  { value: 'Cinematic concept art', label: 'Cinematic Concept' },
  { value: 'Clean 3D product render', label: '3D Render' },
  { value: 'Modern digital illustration', label: 'Digital Illustration' },
  { value: 'Minimalist vector graphic', label: 'Minimalist Vector' },
];

const LIGHTING_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'Soft natural daylight', label: 'Natural Daylight' },
  { value: 'Golden hour warm sunlight', label: 'Golden Hour' },
  { value: 'Clean high-key studio lighting', label: 'High-Key Studio' },
  { value: 'Moody dramatic rim lighting', label: 'Dramatic Rim Light' },
  { value: 'Subtle neon twilight ambiance', label: 'Twilight Accent' },
];

function loadPromptHistory(): PromptHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PromptHistoryItem[]).slice(0, 15) : [];
  } catch {
    return [];
  }
}

export function ImageStudioWorkspace() {
  const [tab, setTab] = useState<'generate' | 'edit'>('generate');
  const [prompt, setPrompt] = useState('');
  const [editInstruction, setEditInstruction] = useState('');
  const [style, setStyle] = useState('auto');
  const [lighting, setLighting] = useState('auto');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [sourceImage, setSourceImage] = useState<string | null>(null);
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [preparedPrompt, setPreparedPrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<PromptHistoryItem[]>(loadPromptHistory);
  const [gallery, setGallery] = useState<ImportedItem[]>([]);
  const sourceInputRef = useRef<HTMLInputElement>(null);
  const resultInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 15)));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  const handleImageFile = (file: File | null | undefined, target: 'source' | 'result') => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please upload a PNG, JPEG, or WebP image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (target === 'source') {
          setSourceImage(reader.result);
        } else {
          setResultImage(reader.result);
          setGallery((prev) => [
            {
              id: `${Date.now()}`,
              mode: tab,
              label: (tab === 'edit' ? editInstruction : prompt).trim() || file.name,
              dataUrl: reader.result as string,
              createdAt: new Date().toLocaleTimeString(),
            },
            ...prev.slice(0, 11),
          ]);
        }
        setError('');
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePreparePrompt = async () => {
    const raw = (tab === 'edit' ? editInstruction : prompt).trim();
    if (!raw || loading) return;
    setLoading(true);
    setError('');
    setCopied(false);
    try {
      const res = await fetch('/api/v1/images/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: tab,
          prompt: tab === 'generate' ? raw : undefined,
          instruction: tab === 'edit' ? raw : undefined,
          style,
          lighting: tab === 'generate' ? lighting : undefined,
          aspectRatio,
          negativePrompt: negativePrompt.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        preparedPrompt?: string;
        error?: string;
      };
      if (!res.ok || !data.preparedPrompt) {
        throw new Error(data.error || 'Could not prepare DeepArena prompt.');
      }

      setPreparedPrompt(data.preparedPrompt);
      try {
        await navigator.clipboard.writeText(data.preparedPrompt);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        // clipboard may be blocked in some contexts
      }

      setHistory((prev) => [
        {
          id: `${Date.now()}`,
          mode: tab,
          rawPrompt: raw,
          preparedPrompt: data.preparedPrompt!,
          aspectRatio,
          createdAt: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 14),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not prepare DeepArena prompt.');
    } finally {
      setLoading(false);
    }
  };

  const copyText = async (text: string) => {
    if (!text.trim()) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const downloadImage = (dataUrl: string, name: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = name;
    a.click();
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 bg-[#FFFFFF] dark:bg-[#0D0E11] text-[#111827] dark:text-[#F1F3F5]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] dark:border-white/[0.08] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#3B5CE6]/15 text-[#3B5CE6] dark:text-[#7BA0FF] flex items-center justify-center">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Image Studio · DeepArena</h1>
              <p className="text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                Build structured image and edit prompts for DeepArena (Gemini image generation is disabled)
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-xl bg-[#F3F4F6] dark:bg-[#1B1D22] p-1 border border-[#E5E7EB] dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setTab('generate');
                setError('');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                tab === 'generate'
                  ? 'bg-white dark:bg-[#2A2D36] text-[#111827] dark:text-white shadow-sm'
                  : 'text-[#6B7280] dark:text-[#9AA0A6]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Generate
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('edit');
                setError('');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                tab === 'edit'
                  ? 'bg-white dark:bg-[#2A2D36] text-[#111827] dark:text-white shadow-sm'
                  : 'text-[#6B7280] dark:text-[#9AA0A6]'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" /> Edit Image
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#3B5CE6]/25 bg-[#3B5CE6]/5 px-4 py-3 text-xs text-[#374151] dark:text-[#CBD5E1] flex flex-wrap items-center justify-between gap-3">
          <span>
            Engine set to <strong>DeepArena</strong>. Because DeepArena does not offer a public developer API, prepare your prompt here, copy it, and generate directly on DeepArena. You can import your finished image back here to preview and compare.
          </span>
          <a
            href={DEEPARENA_APP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3B5CE6] hover:bg-[#2F4ED1] text-white font-medium shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open DeepArena
          </a>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Controls */}
          <div className="lg:col-span-5 rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-5 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#4B5563] dark:text-[#B5B9C2]">Platform</span>
                <div className="w-full rounded-lg border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] px-2.5 py-2 text-xs font-medium">
                  DeepArena (Web)
                </div>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#4B5563] dark:text-[#B5B9C2]">Aspect Ratio</span>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="w-full rounded-lg border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] px-2.5 py-2 text-xs"
                >
                  <option value="1:1">1:1 Square</option>
                  <option value="16:9">16:9 Landscape</option>
                  <option value="4:3">4:3 Classic</option>
                  <option value="3:4">3:4 Portrait</option>
                  <option value="9:16">9:16 Vertical</option>
                  <option value="3:2">3:2 Photo</option>
                  <option value="2:3">2:3 Poster</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#4B5563] dark:text-[#B5B9C2]">Style</span>
                <select
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  className="w-full rounded-lg border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] px-2.5 py-2 text-xs"
                >
                  {STYLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {tab === 'generate' && (
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#4B5563] dark:text-[#B5B9C2]">Lighting</span>
                  <select
                    value={lighting}
                    onChange={(e) => setLighting(e.target.value)}
                    className="w-full rounded-lg border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] px-2.5 py-2 text-xs"
                  >
                    {LIGHTING_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {tab === 'generate' ? (
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-[#4B5563] dark:text-[#B5B9C2]">Prompt</span>
                <textarea
                  dir="auto"
                  rows={5}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe the scene, subject, composition, colors, and mood..."
                  className="w-full rounded-xl border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] p-3 text-sm resize-none focus:outline-none focus:border-[#3B5CE6]"
                />
              </label>
            ) : (
              <>
                <div className="space-y-2">
                  <input
                    ref={sourceInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageFile(e.target.files?.[0], 'source')}
                  />
                  <button
                    type="button"
                    onClick={() => sourceInputRef.current?.click()}
                    className="w-full py-2.5 rounded-xl border border-dashed border-[#D1D5DB] dark:border-white/[0.2] text-xs font-medium text-[#4B5563] dark:text-[#B5B9C2] hover:border-[#3B5CE6] flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4" />
                    {sourceImage ? 'Replace reference image' : 'Attach local reference image (for comparison)'}
                  </button>
                </div>

                <label className="block space-y-1.5 text-xs">
                  <span className="font-medium text-[#4B5563] dark:text-[#B5B9C2]">Edit Instruction</span>
                  <textarea
                    dir="auto"
                    rows={4}
                    value={editInstruction}
                    onChange={(e) => setEditInstruction(e.target.value)}
                    placeholder="e.g. Change the background to a sunlit minimalist studio, keep the subject unchanged..."
                    className="w-full rounded-xl border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] p-3 text-sm resize-none focus:outline-none focus:border-[#3B5CE6]"
                  />
                </label>
              </>
            )}

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-[#4B5563] dark:text-[#B5B9C2]">Avoid (optional)</span>
              <input
                dir="auto"
                type="text"
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                placeholder="e.g. blurry text, extra hands, watermark"
                className="w-full rounded-lg border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] px-3 py-2 text-xs focus:outline-none focus:border-[#3B5CE6]"
              />
            </label>

            <button
              type="button"
              disabled={loading || !(tab === 'edit' ? editInstruction : prompt).trim()}
              onClick={() => void handlePreparePrompt()}
              className="w-full py-2.5 rounded-xl bg-[#3B5CE6] hover:bg-[#496BF0] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Prepare &amp; Copy DeepArena Prompt
            </button>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-300">
                {error}
              </div>
            )}
          </div>

          {/* Prepared Prompt & Preview Canvas */}
          <div className="lg:col-span-7 flex flex-col gap-5">
            <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">DeepArena-Ready Prompt</h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!preparedPrompt}
                    onClick={() => void copyText(preparedPrompt)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={DEEPARENA_APP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-[#3B5CE6] hover:bg-[#496BF0] text-white text-xs font-medium inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Go to DeepArena
                  </a>
                </div>
              </div>

              <textarea
                dir="auto"
                rows={4}
                value={preparedPrompt}
                onChange={(e) => setPreparedPrompt(e.target.value)}
                placeholder="Your structured DeepArena prompt will appear here, ready to copy and paste..."
                className="w-full rounded-xl border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#0D0E11] p-3 text-xs leading-relaxed focus:outline-none focus:border-[#3B5CE6]"
              />
            </div>

            <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-5 flex flex-col gap-4 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {tab === 'edit' && sourceImage && resultImage ? 'Before / After Preview' : 'Import DeepArena Result'}
                </h2>
                <div className="flex items-center gap-2">
                  <input
                    ref={resultInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageFile(e.target.files?.[0], 'result')}
                  />
                  <button
                    type="button"
                    onClick={() => resultInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] text-xs font-medium inline-flex items-center gap-1 hover:border-[#3B5CE6]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload Result
                  </button>
                  {resultImage && (
                    <button
                      type="button"
                      onClick={() => downloadImage(resultImage, `deeparena-image-${Date.now()}.png`)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#3B5CE6] text-white text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> PNG
                    </button>
                  )}
                </div>
              </div>

              {tab === 'edit' && sourceImage ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                  <div className="rounded-xl overflow-hidden border border-[#E5E7EB] dark:border-white/[0.08] bg-black/5 dark:bg-black/30 flex items-center justify-center min-h-[220px]">
                    <img src={sourceImage} alt="Reference" className="max-h-[320px] w-full object-contain" />
                  </div>
                  <div className="rounded-xl overflow-hidden border border-[#E5E7EB] dark:border-white/[0.08] bg-black/5 dark:bg-black/30 flex items-center justify-center min-h-[220px]">
                    {resultImage ? (
                      <img src={resultImage} alt="DeepArena result" className="max-h-[320px] w-full object-contain" />
                    ) : (
                      <span className="text-xs text-[#6B7280] px-4 text-center">
                        Upload the edited image from DeepArena to compare side by side
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl overflow-hidden border border-[#E5E7EB] dark:border-white/[0.08] bg-black/5 dark:bg-black/30 flex-1 flex items-center justify-center min-h-[260px]">
                  {resultImage ? (
                    <img src={resultImage} alt="DeepArena result" className="max-h-[400px] w-full object-contain" />
                  ) : (
                    <span className="text-xs text-[#6B7280] px-4 text-center">
                      Download your image from DeepArena and click Upload Result to preview it here
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Saved Prompts */}
        {history.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Recent DeepArena Prompts</h2>
              <button
                type="button"
                onClick={() => setHistory([])}
                className="text-xs text-[#6B7280] hover:text-red-500 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                    <span className="uppercase font-medium">
                      {item.mode} · {item.aspectRatio}
                    </span>
                    <span>{item.createdAt}</span>
                  </div>
                  <p dir="auto" className="text-xs line-clamp-3 text-[#111827] dark:text-[#E5E7EB]">
                    {item.preparedPrompt}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreparedPrompt(item.preparedPrompt)}
                      className="text-[11px] font-medium text-[#3B5CE6] dark:text-[#7BA0FF] hover:underline"
                    >
                      Load Prompt
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText(item.preparedPrompt)}
                      className="text-[11px] font-medium text-[#6B7280] hover:text-[#111827] dark:hover:text-white"
                    >
                      Copy
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Session Imported Gallery */}
        {gallery.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold">Imported DeepArena Results</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              {gallery.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setResultImage(g.dataUrl)}
                  className="rounded-xl overflow-hidden border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] text-start hover:border-[#3B5CE6]"
                >
                  <img src={g.dataUrl} alt={g.label} className="w-full h-28 object-cover" />
                  <div className="p-2 text-[10px] truncate">{g.label}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
