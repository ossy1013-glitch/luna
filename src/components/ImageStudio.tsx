import { useRef, useState, type ChangeEvent } from 'react';
import { Download, Image as ImageIcon, Loader2, Sparkles, Upload } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { makeSafeId, saveArtifactRecord } from '../lib/firebase';
import type { GeneratedArtifact } from '../types/luna';

interface ImageStudioProps {
  uid: string | null;
  emailVerified: boolean;
  artifacts: GeneratedArtifact[];
}

interface GeneratedVisual {
  id: string;
  prompt: string;
  imageUrl: string;
  modelUsed: string;
  aspectRatio: string;
}

export function ImageStudio({ uid, emailVerified, artifacts }: ImageStudioProps) {
  const [tab, setTab] = useState<'svg' | 'raster' | 'analyze'>('svg');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '4:3' | '3:4'>('1:1');
  const [enhancing, setEnhancing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [gallery, setGallery] = useState<GeneratedVisual[]>([]);
  const [uploadImage, setUploadImage] = useState<{ base64: string; mimeType: string; preview: string } | null>(null);
  const [analysisText, setAnalysisText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const imageHistory = artifacts.filter((a) => a.type === 'image');

  const handleEnhancePrompt = async () => {
    if (!prompt.trim() || enhancing) return;
    setEnhancing(true);
    try {
      const res = await fetch('/api/gemini/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'enhance', prompt }),
      });
      const data = await res.json();
      if (res.ok && data.enhancedPrompt) {
        setPrompt(data.enhancedPrompt);
      }
    } finally {
      setEnhancing(false);
    }
  };

  const handleGenerate = async () => {
    if (!prompt.trim() || loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/gemini/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: tab,
          prompt,
          aspectRatio,
          imageBase64: uploadImage?.base64,
          mimeType: uploadImage?.mimeType,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Image request failed.');
      }

      if (tab === 'analyze') {
        setAnalysisText(data.analysis || '');
      } else if (tab === 'svg' && data.imageUrl) {
        const item: GeneratedVisual = {
          id: makeSafeId('img'),
          prompt,
          imageUrl: data.imageUrl,
          modelUsed: data.modelUsed || 'Vector SVG',
          aspectRatio,
        };
        setGallery((prev) => [item, ...prev]);
        if (uid && emailVerified) {
          await saveArtifactRecord(
            {
              id: item.id,
              type: 'image',
              title: prompt.slice(0, 100),
              summary: `${item.modelUsed} · ${aspectRatio}`,
              metadata: { aspectRatio, modelUsed: item.modelUsed },
            },
            uid,
          ).catch(() => {});
        }
      } else if (Array.isArray(data.images)) {
        const nextItems = data.images.map((url: string) => ({
          id: makeSafeId('img'),
          prompt,
          imageUrl: url,
          modelUsed: data.modelUsed || 'gemini-3.1-flash-lite-image',
          aspectRatio,
        }));
        setGallery((prev) => [...nextItems, ...prev]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setUploadImage({
        base64: dataUrl.split(',')[1] || '',
        mimeType: file.type || 'image/png',
        preview: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#17151F] dark:text-[#F7F6FA]">
            Image Generation Studio
          </h1>
          <p className="text-sm text-[#777386] dark:text-[#92909F]">
            Prompt enhancement, vector SVG illustration synthesis, raster image generation, and multimodal visual understanding.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#F1EFF6] dark:bg-[#191922] rounded-xl">
              {(
                [
                  { id: 'svg', label: 'Vector SVG Artwork' },
                  { id: 'raster', label: 'Raster Image (Pro Key)' },
                  { id: 'analyze', label: 'Image Understanding' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setTab(m.id);
                    setError('');
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    tab === m.id
                      ? 'bg-white dark:bg-[#111116] text-[#17151F] dark:text-[#F7F6FA] shadow-xs'
                      : 'text-[#777386] dark:text-[#92909F]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {tab !== 'analyze' && (
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}
                className="px-3 py-1.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-xs font-medium"
              >
                <option value="1:1">1:1 Square</option>
                <option value="16:9">16:9 Widescreen</option>
                <option value="4:3">4:3 Standard</option>
                <option value="3:4">3:4 Portrait</option>
              </select>
            )}
          </div>

          {tab === 'analyze' && (
            <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl border border-dashed border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922]">
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] text-xs font-medium"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadImage ? 'Change Image' : 'Upload Image to Analyze'}</span>
              </button>
              {uploadImage && (
                <img
                  src={uploadImage.preview}
                  alt="Uploaded preview"
                  className="h-20 w-20 object-cover rounded-xl border border-[#E4E1EE] dark:border-[#292936]"
                />
              )}
            </div>
          )}

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={
              tab === 'analyze'
                ? 'Ask anything about the uploaded image...'
                : 'Describe the visual scene, architecture, composition, lighting, and palette...'
            }
            className="w-full p-3 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm focus:outline-none focus:border-[#8057DC]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleEnhancePrompt}
              disabled={enhancing || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] text-xs font-medium hover:border-[#8057DC] disabled:opacity-40"
            >
              {enhancing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#8057DC] dark:text-[#9670F5]" />}
              <span>Enhance Prompt</span>
            </button>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={loading || !prompt.trim() || (tab === 'analyze' && !uploadImage)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
              <span>
                {loading
                  ? 'Processing...'
                  : tab === 'analyze'
                    ? 'Analyze Image'
                    : 'Generate Visual'}
              </span>
            </button>
          </div>

          {error && (
            <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              {error}
            </div>
          )}
        </div>

        {analysisText && (
          <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-5">
            <h2 className="font-display text-sm font-semibold mb-3">Visual Analysis</h2>
            <MarkdownRenderer content={analysisText} />
          </div>
        )}

        {gallery.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {gallery.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] overflow-hidden"
              >
                <div className="aspect-video bg-[#FAF9FC] dark:bg-[#09090D] flex items-center justify-center p-3">
                  <img
                    src={item.imageUrl}
                    alt={item.prompt}
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain rounded-lg"
                  />
                </div>
                <div className="p-3.5 flex items-center justify-between gap-3 border-t border-[#E4E1EE] dark:border-[#292936]">
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{item.prompt}</div>
                    <div className="text-[11px] text-[#777386] dark:text-[#92909F]">
                      {item.modelUsed} · {item.aspectRatio}
                    </div>
                  </div>
                  <a
                    href={item.imageUrl}
                    download={`luna-${item.id}.${item.imageUrl.includes('svg') ? 'svg' : 'png'}`}
                    className="p-2 rounded-lg border border-[#E4E1EE] dark:border-[#292936] hover:border-[#8057DC] shrink-0"
                    title="Download"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}

        {imageHistory.length > 0 && (
          <div className="text-xs text-[#777386] dark:text-[#92909F]">
            Saved studio prompts: {imageHistory.slice(0, 4).map((h) => h.title).join(' · ')}
          </div>
        )}
      </div>
    </div>
  );
}
