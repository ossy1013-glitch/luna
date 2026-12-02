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
          modelUsed: 'Vector SVG',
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
          modelUsed: 'LUNA Image Studio',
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
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 bg-[#FFFFFF] dark:bg-[#121215]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#14131A] dark:text-[#F2F2F6]">
            Image Generation
          </h1>
          <p className="mt-1 text-sm text-[#666474] dark:text-[#9492A2]">
            Prompt enhancement, vector SVG artwork synthesis, raster generation, and visual analysis.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/70 dark:bg-[#18181D] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#F1F0F6] dark:bg-[#202027] border border-[#E6E5EE]/60 dark:border-[#2A2A34] rounded-xl">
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
                  className={`px-3 py-1.5 rounded-[10px] text-xs font-medium transition-colors duration-150 ${
                    tab === m.id
                      ? 'bg-white dark:bg-[#121215] text-[#14131A] dark:text-[#F2F2F6] shadow-2xs'
                      : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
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
                className="px-3 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs font-medium"
              >
                <option value="1:1">1:1 Square</option>
                <option value="16:9">16:9 Widescreen</option>
                <option value="4:3">4:3 Standard</option>
                <option value="3:4">3:4 Portrait</option>
              </select>
            )}
          </div>

          {tab === 'analyze' && (
            <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl border border-dashed border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215]">
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#18181D] text-xs font-medium hover:border-[#7C52DC] transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadImage ? 'Change Image' : 'Upload Image to Analyze'}</span>
              </button>
              {uploadImage && (
                <img
                  src={uploadImage.preview}
                  alt="Uploaded preview"
                  className="h-20 w-20 object-cover rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34]"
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
            className="w-full p-3.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-sm focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleEnhancePrompt}
              disabled={enhancing || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs font-medium hover:border-[#7C52DC] transition-colors disabled:opacity-40"
            >
              {enhancing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#7C52DC] dark:text-[#9670F5]" />}
              <span>Enhance Prompt</span>
            </button>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={loading || !prompt.trim() || (tab === 'analyze' && !uploadImage)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#7C52DC] hover:bg-[#6B42CB] dark:bg-[#9670F5] dark:hover:bg-[#A483F8] text-white text-sm font-medium transition-colors duration-150 disabled:opacity-45"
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

        {loading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] overflow-hidden">
              <div className="aspect-video bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
              <div className="p-3.5 space-y-2">
                <div className="h-3.5 w-3/4 rounded bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
                <div className="h-3 w-1/3 rounded bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
              </div>
            </div>
          </div>
        )}

        {!loading && gallery.length === 0 && !analysisText && (
          <div className="rounded-2xl border border-dashed border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/40 dark:bg-[#18181D]/40 px-6 py-10 text-center space-y-1.5">
            <ImageIcon className="w-6 h-6 mx-auto text-[#7C52DC] dark:text-[#9670F5] opacity-80" />
            <div className="text-sm font-medium text-[#14131A] dark:text-[#F2F2F6]">
              Your generated visuals will appear here
            </div>
            <p className="text-xs text-[#666474] dark:text-[#9492A2] max-w-md mx-auto">
              Synthesize crisp vector illustrations, generate raster artwork, or upload an image for visual analysis.
            </p>
          </div>
        )}

        {analysisText && (
          <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5">
            <h2 className="font-display text-sm font-semibold mb-3">Visual Analysis</h2>
            <MarkdownRenderer content={analysisText} />
          </div>
        )}

        {gallery.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {gallery.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] overflow-hidden"
              >
                <div className="aspect-video bg-[#F7F7F9] dark:bg-[#0C0C0F] flex items-center justify-center p-3">
                  <img
                    src={item.imageUrl}
                    alt={item.prompt}
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain rounded-lg"
                  />
                </div>
                <div className="p-3.5 flex items-center justify-between gap-3 border-t border-[#E6E5EE] dark:border-[#2A2A34]">
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{item.prompt}</div>
                    <div className="text-[11px] text-[#666474] dark:text-[#9492A2]">
                      {item.modelUsed} · {item.aspectRatio}
                    </div>
                  </div>
                  <a
                    href={item.imageUrl}
                    download={`luna-${item.id}.${item.imageUrl.includes('svg') ? 'svg' : 'png'}`}
                    className="p-2 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] hover:border-[#7C52DC] shrink-0 transition-colors"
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
