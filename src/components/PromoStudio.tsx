import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  ImagePlus,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react';
import { getLunaModelInfo } from '../lib/models';
import { triggerBlobDownload } from '../lib/exportHelper';
import { buildFigmaAdBrief, buildFigmaAdSvg, FIGMA_APP_URL, type FigmaAdInput } from '../lib/figmaExport';
import type { LanguageCode } from '../types/luna';

interface PromoStudioProps {
  language: LanguageCode;
  userEmail?: string | null;
}

interface AdUploadedImage {
  id: string;
  name: string;
  dataUrl: string;
}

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
        resolve(canvas.toDataURL(outType, 0.86));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

interface AdHook {
  label: string;
  text: string;
}

interface AdScene {
  timeRange: string;
  visual: string;
  onScreenText: string;
  voiceover: string;
}

interface GeneratedAdCampaign {
  campaignTitle: string;
  tagline: string;
  brandColor: string;
  hooks: AdHook[];
  scenes: AdScene[];
  captions: {
    tiktokReels: string;
    metaInstagram: string;
    linkedinYoutube: string;
    googleSearchHeadline: string;
    googleSearchDesc: string;
  };
  targetingTips: string[];
  launchChecklist: string[];
  modelUsed?: string;
}

const PLATFORMS = [
  'Instagram & TikTok Reels',
  'Meta Ads (Facebook & Instagram)',
  'YouTube Shorts & Video',
  'LinkedIn B2B Campaign',
  'Google Search & Display',
];

const GOALS = [
  'Sales & Conversions',
  'Brand Awareness',
  'Lead Generation',
  'App Installs',
  'Product Launch',
];

const TONES = [
  'Bold & Modern',
  'Warm & Trustworthy',
  'Energetic & Playful',
  'Luxury & Minimalist',
  'Urgent & Direct Response',
];

const PRESETS = [
  {
    brand: 'Velvet Roast Coffee',
    product: 'Small-batch specialty arabica coffee beans delivered fresh within 48 hours of roasting.',
    audience: 'Coffee lovers & remote workers aged 24–45',
    cta: 'Order Fresh Today',
    color: '#92400E',
  },
  {
    brand: 'PulseFit App',
    product: '20-minute home HIIT & mobility workouts personalized by your schedule with zero equipment.',
    audience: 'Busy professionals wanting quick daily fitness',
    cta: 'Start Free 7 Days',
    color: '#0EA5E9',
  },
  {
    brand: 'Noor Skincare',
    product: 'Clean fragrance-free vitamin C brightening serum for sensitive and dry skin.',
    audience: 'Skincare enthusiasts seeking dermatologist-safe glow',
    cta: 'Shop the Glow',
    color: '#7C52DC',
  },
];

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const remaining = [current, ...words.slice(i + 1)].join(' ');
        lines.push(remaining.length > 48 ? `${remaining.slice(0, 45)}...` : remaining);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [124, 82, 220];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function isArabicText(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

export function PromoStudio({ language, userEmail }: PromoStudioProps) {
  const isArUi = language === 'ar';

  const [brandName, setBrandName] = useState('');
  const [productDescription, setProductDescription] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [platform, setPlatform] = useState(PLATFORMS[0]);
  const [goal, setGoal] = useState(GOALS[0]);
  const [tone, setTone] = useState(TONES[0]);
  const [durationSeconds, setDurationSeconds] = useState<15 | 30 | 60>(30);
  const [cta, setCta] = useState('Shop Now');
  const [accentColor, setAccentColor] = useState('#3B60E4');
  const [aspectRatio, setAspectRatio] = useState<'9:16' | '16:9'>('9:16');

  const [generating, setGenerating] = useState(false);
  const [campaign, setCampaign] = useState<GeneratedAdCampaign | null>(null);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  // Ad Images State (always requested when building an ad)
  const [adImages, setAdImages] = useState<AdUploadedImage[]>([]);
  const [showImagePromptModal, setShowImagePromptModal] = useState(false);
  const loadedImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Figma Export Modal State
  const [showFigmaModal, setShowFigmaModal] = useState(false);
  const [figmaEmail, setFigmaEmail] = useState(userEmail || '');
  const [figmaStatus, setFigmaStatus] = useState('');
  const [figmaError, setFigmaError] = useState('');

  useEffect(() => {
    if (userEmail) setFigmaEmail(userEmail);
  }, [userEmail]);

  useEffect(() => {
    adImages.forEach((item) => {
      if (!loadedImagesRef.current.has(item.id)) {
        const img = new Image();
        img.onload = () => {
          loadedImagesRef.current.set(item.id, img);
        };
        img.src = item.dataUrl;
      }
    });
  }, [adImages]);

  // Video Preview & WebM Export State
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [recording, setRecording] = useState(false);

  const previewDurationMs = 9000; // Crisp 9s preview loop regardless of 15/30/60s script pacing

  const drawFrame = useCallback(
    (normT: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const activeBrand = brandName.trim() || campaign?.campaignTitle || 'Your Brand';
      const activeCta = cta.trim() || 'Get Started';
      const colorHex = campaign?.brandColor || accentColor;
      const [r, g, b] = hexToRgb(colorHex);

      const scenes: AdScene[] =
        campaign && campaign.scenes.length > 0
          ? campaign.scenes
          : [
              {
                timeRange: '0s–5s',
                visual: 'Opening hook',
                onScreenText: activeBrand,
                voiceover: '',
              },
              {
                timeRange: '5s–10s',
                visual: 'Value proposition',
                onScreenText: productDescription.trim().slice(0, 48) || 'Built for real impact',
                voiceover: '',
              },
              {
                timeRange: '10s–15s',
                visual: 'Call to action',
                onScreenText: activeCta,
                voiceover: '',
              },
            ];

      const sceneCount = scenes.length;
      const clampedT = Math.max(0, Math.min(0.9999, normT));
      const sceneFloat = clampedT * sceneCount;
      const sceneIdx = Math.min(sceneCount - 1, Math.floor(sceneFloat));
      const localT = sceneFloat - sceneIdx;
      const scene = scenes[sceneIdx];
      const isFinalScene = sceneIdx === sceneCount - 1;

      // Dark studio gradient background with animated brand glow
      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      bgGrad.addColorStop(0, '#070B14');
      bgGrad.addColorStop(0.55, `rgba(${Math.round(r * 0.25)}, ${Math.round(g * 0.25)}, ${Math.round(b * 0.35)}, 1)`);
      bgGrad.addColorStop(1, '#090D18');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Moving atmospheric radial orb
      const orbX = w * (0.25 + 0.5 * Math.sin(normT * Math.PI * 2));
      const orbY = h * (0.3 + 0.25 * Math.cos(normT * Math.PI * 2));
      const orbGrad = ctx.createRadialGradient(orbX, orbY, 10, orbX, orbY, w * 0.65);
      orbGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.52)`);
      orbGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = orbGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle architectural grid lines
      ctx.strokeStyle = 'rgba(255,255,255,0.045)';
      ctx.lineWidth = 1;
      const step = aspectRatio === '9:16' ? 48 : 64;
      for (let x = 0; x < w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Smooth fade/slide envelope per scene
      const enter = Math.min(1, localT / 0.16);
      const exit = Math.min(1, (1 - localT) / 0.12);
      const alpha = Math.max(0, Math.min(1, Math.min(enter, exit)));
      const slideY = (1 - Math.pow(enter, 0.45)) * 28;

      const pad = aspectRatio === '9:16' ? 48 : 64;
      const textDir = isArabicText(scene.onScreenText || activeBrand) ? 'rtl' : 'ltr';
      ctx.direction = textDir;

      // Top brand bar
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.95)`;
      ctx.beginPath();
      ctx.roundRect(pad, pad, 14, 14, 7);
      ctx.fill();
      ctx.direction = isArabicText(activeBrand) ? 'rtl' : 'ltr';
      ctx.font = `700 ${aspectRatio === '9:16' ? 22 : 24}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(activeBrand.slice(0, 32), pad + 26, pad + 7);
      ctx.font = `600 15px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.textAlign = 'right';
      ctx.fillText(scene.timeRange || `Scene ${sceneIdx + 1}/${sceneCount}`, w - pad, pad + 7);
      ctx.restore();

      // Optional uploaded product/brand image frame
      const activeAdImgItem = adImages.length > 0 ? adImages[sceneIdx % adImages.length] : null;
      const activeImgEl = activeAdImgItem ? loadedImagesRef.current.get(activeAdImgItem.id) || null : null;

      ctx.save();
      ctx.globalAlpha = alpha;

      const isVert = aspectRatio === '9:16';
      if (activeImgEl) {
        const imgX = isVert ? pad : Math.round(w * 0.57);
        const imgY = isVert ? pad + 52 + slideY * 0.4 : pad + 52;
        const imgW = isVert ? w - pad * 2 : Math.round(w * 0.36);
        const imgH = isVert ? 330 : h - pad * 2 - 78;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(imgX, imgY, imgW, imgH, 22);
        ctx.clip();
        // Cover-fit image
        const imgRatio = activeImgEl.width / Math.max(1, activeImgEl.height);
        const boxRatio = imgW / Math.max(1, imgH);
        let sx = 0;
        let sy = 0;
        let sw = activeImgEl.width;
        let sh = activeImgEl.height;
        if (imgRatio > boxRatio) {
          sw = activeImgEl.height * boxRatio;
          sx = (activeImgEl.width - sw) / 2;
        } else {
          sh = activeImgEl.width / boxRatio;
          sy = (activeImgEl.height - sh) / 2;
        }
        ctx.drawImage(activeImgEl, sx, sy, sw, sh, imgX, imgY, imgW, imgH);
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(imgX, imgY, imgW, imgH, 22);
        ctx.stroke();
      }

      // Main animated headline copy
      ctx.direction = textDir;
      const headlineSize = activeImgEl ? (isVert ? 42 : 44) : isVert ? 50 : 54;
      ctx.font = `800 ${headlineSize}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const textCenterX = activeImgEl && !isVert ? Math.round(w * 0.3) : w / 2;
      const maxTextWidth = activeImgEl && !isVert ? Math.round(w * 0.44) : w - pad * 2;
      const lines = wrapCanvasText(ctx, scene.onScreenText || activeBrand, maxTextWidth, 3);
      const lineHeight = headlineSize * 1.18;
      const blockTop = activeImgEl
        ? isVert
          ? h * 0.56 + slideY * 0.6
          : h * 0.42 - ((lines.length - 1) * lineHeight) / 2 + slideY * 0.6
        : h * 0.46 - ((lines.length - 1) * lineHeight) / 2 + slideY;
      lines.forEach((line, idx) => {
        ctx.fillText(line, textCenterX, blockTop + idx * lineHeight);
      });

      // Supporting tagline/subtext
      const subText = isFinalScene
        ? campaign?.tagline || productDescription.trim().slice(0, 80)
        : scene.voiceover.slice(0, 92) || scene.visual.slice(0, 92);
      if (subText) {
        ctx.font = `500 ${isVert ? 21 : 22}px system-ui, -apple-system, sans-serif`;
        ctx.fillStyle = 'rgba(240,242,250,0.82)';
        const subLines = wrapCanvasText(ctx, subText, maxTextWidth * 0.92, 2);
        const subTop = blockTop + lines.length * lineHeight + 22;
        subLines.forEach((sl, idx) => {
          ctx.fillText(sl, textCenterX, subTop + idx * 30);
        });
      }

      // CTA Pill Button on final scene (or bottom badge on earlier scenes)
      if (isFinalScene) {
        const btnFontSize = isVert ? 24 : 22;
        ctx.font = `700 ${btnFontSize}px system-ui, -apple-system, sans-serif`;
        const btnText = activeCta.slice(0, 26);
        const btnW = Math.min(maxTextWidth, Math.max(200, ctx.measureText(btnText).width + 56));
        const btnH = 58;
        const btnX = textCenterX - btnW / 2;
        const btnY = h * (activeImgEl && isVert ? 0.78 : 0.72) + slideY * 0.5;
        ctx.fillStyle = colorHex;
        ctx.beginPath();
        ctx.roundRect(btnX, btnY, btnW, btnH, 16);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(btnText, textCenterX, btnY + btnH / 2 + 1);
      }
      ctx.restore();

      // Bottom progress bar
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(pad, h - pad - 6, w - pad * 2, 6);
      ctx.fillStyle = colorHex;
      ctx.fillRect(pad, h - pad - 6, (w - pad * 2) * clampedT, 6);
    },
    [accentColor, adImages, aspectRatio, brandName, campaign, cta, productDescription],
  );

  // Redraw when static inputs or campaign change
  useEffect(() => {
    drawFrame(progress);
  }, [drawFrame, progress]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) return;
    let startTs: number | null = null;
    const baseProgress = progress >= 0.99 ? 0 : progress;

    const tick = (ts: number) => {
      if (startTs === null) startTs = ts;
      const elapsed = ts - startTs;
      const next = baseProgress + elapsed / previewDurationMs;
      if (next >= 1) {
        setProgress(0);
        startTs = ts;
      } else {
        setProgress(next);
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleAddAdImages = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError('');
    const next: AdUploadedImage[] = [];
    for (const file of Array.from(fileList).slice(0, 6)) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const dataUrl = await fileToResizedDataUrl(file);
        next.push({
          id: `adimg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          dataUrl,
        });
      } catch {
        // Skip unreadable image
      }
    }
    if (next.length > 0) {
      setAdImages((prev) => [...prev, ...next].slice(0, 6));
      setShowImagePromptModal(false);
    }
  };

  const handleRemoveAdImage = (id: string) => {
    loadedImagesRef.current.delete(id);
    setAdImages((prev) => prev.filter((img) => img.id !== id));
  };

  const runAdGeneration = async () => {
    if ((!brandName.trim() && !productDescription.trim()) || generating) return;
    setError('');
    setGenerating(true);
    setIsPlaying(false);
    try {
      const res = await fetch('/api/ads/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandName: brandName.trim(),
          productDescription: productDescription.trim(),
          targetAudience: targetAudience.trim(),
          platform,
          goal,
          tone,
          durationSeconds,
          cta: cta.trim(),
          language: 'auto',
          hasImages: adImages.length > 0,
          imageNames: adImages.map((i) => i.name),
        }),
      });
      const data = (await res.json()) as GeneratedAdCampaign & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to generate ad campaign.');
      setCampaign(data);
      if (data.brandColor) setAccentColor(data.brandColor);
      setProgress(0);
      setIsPlaying(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ad generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerate = async () => {
    if ((!brandName.trim() && !productDescription.trim()) || generating) return;
    // Always ask the user for product/brand images when creating an ad
    if (adImages.length === 0) {
      setShowImagePromptModal(true);
      return;
    }
    await runAdGeneration();
  };

  const handleDownloadVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || recording) return;
    if (typeof MediaRecorder === 'undefined' || !('captureStream' in canvas)) {
      setError('Video recording is not supported in this browser. Try Chrome, Edge, or Firefox.');
      return;
    }

    setError('');
    setIsPlaying(false);
    setRecording(true);

    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      recorder.start();
      const recordDurationMs = 7500;
      const start = performance.now();

      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          const t = Math.min(1, (now - start) / recordDurationMs);
          setProgress(t);
          drawFrame(t);
          if (t < 1) {
            window.requestAnimationFrame(step);
          } else {
            resolve();
          }
        };
        window.requestAnimationFrame(step);
      });

      recorder.stop();
      const blob = await done;
      const slug =
        (brandName.trim() || campaign?.campaignTitle || 'custom-ad')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'custom-ad';
      triggerBlobDownload(blob, `${slug}-${aspectRatio === '9:16' ? 'vertical' : 'landscape'}.webm`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export ad video.');
    } finally {
      setRecording(false);
      setProgress(0.01);
    }
  };

  const handleDownloadKit = () => {
    if (!campaign) return;
    const lines = [
      `CAMPAIGN: ${campaign.campaignTitle}`,
      `TAGLINE: ${campaign.tagline}`,
      `BRAND: ${brandName || 'Your Brand'}`,
      `PLATFORM: ${platform} | GOAL: ${goal} | TONE: ${tone} | DURATION: ${durationSeconds}s`,
      '',
      '=== HOOKS ===',
      ...campaign.hooks.map((h, i) => `${i + 1}. [${h.label}] ${h.text}`),
      '',
      '=== VIDEO SCRIPT & STORYBOARD ===',
      ...campaign.scenes.flatMap((s, i) => [
        `Scene ${i + 1} (${s.timeRange})`,
        `  On-Screen: ${s.onScreenText}`,
        `  Visual: ${s.visual}`,
        `  Voiceover: ${s.voiceover}`,
      ]),
      '',
      '=== PLATFORM CAPTIONS ===',
      `TikTok / Reels:\n${campaign.captions.tiktokReels}`,
      '',
      `Meta / Instagram:\n${campaign.captions.metaInstagram}`,
      '',
      `LinkedIn / YouTube:\n${campaign.captions.linkedinYoutube}`,
      '',
      `Google Search Headline: ${campaign.captions.googleSearchHeadline}`,
      `Google Search Description: ${campaign.captions.googleSearchDesc}`,
      '',
      '=== TARGETING TIPS ===',
      ...campaign.targetingTips.map((t) => `- ${t}`),
      '',
      '=== LAUNCH CHECKLIST ===',
      ...campaign.launchChecklist.map((c) => `- [ ] ${c}`),
    ];
    const slug = (brandName || 'ad-campaign').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'ad-campaign';
    triggerBlobDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), `${slug}-ad-kit.txt`);
  };

  const getFigmaInput = (): FigmaAdInput => {
    const activeBrand = brandName.trim() || campaign?.campaignTitle || 'Your Brand';
    const activeScenes =
      campaign && campaign.scenes.length > 0
        ? campaign.scenes
        : [
            {
              timeRange: '0s–5s',
              visual: 'Hero product visual with clean background',
              onScreenText: productDescription.trim().slice(0, 60) || activeBrand,
              voiceover: `Meet ${activeBrand}.`,
            },
            {
              timeRange: '5s–15s',
              visual: 'Call-to-action end card',
              onScreenText: cta.trim() || 'Get Started',
              voiceover: productDescription.trim().slice(0, 90) || '',
            },
          ];
    return {
      brandName: activeBrand,
      tagline: campaign?.tagline,
      productDescription: productDescription.trim(),
      cta: cta.trim() || 'Get Started',
      accentColor: campaign?.brandColor || accentColor,
      aspectRatio,
      scenes: activeScenes,
      images: adImages.map((img) => img.dataUrl),
    };
  };

  const handleOpenFigmaModal = () => {
    setFigmaStatus('');
    setFigmaError('');
    setShowFigmaModal(true);
  };

  const handleCopyFigmaSvg = async () => {
    setFigmaError('');
    try {
      await navigator.clipboard.writeText(buildFigmaAdSvg(getFigmaInput()));
      setFigmaStatus('Editable SVG layers copied! Open Figma and press Ctrl+V (or Cmd+V).');
      setCopiedKey('figma_svg');
      window.setTimeout(() => setCopiedKey(''), 2200);
    } catch {
      setFigmaError('Could not copy SVG automatically. Use Download .svg instead.');
    }
  };

  const handleDownloadFigmaSvg = () => {
    const svg = buildFigmaAdSvg(getFigmaInput());
    const slug = (brandName || campaign?.campaignTitle || 'ad-frames').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'ad-frames';
    triggerBlobDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${slug}-figma-artboards.svg`);
    setFigmaStatus('Downloaded editable .svg artboards. Drag the file straight onto your Figma canvas.');
  };

  const handleCopyFigmaBrief = async () => {
    setFigmaError('');
    try {
      await navigator.clipboard.writeText(buildFigmaAdBrief(getFigmaInput()));
      setFigmaStatus('Ad brief copied for Figma comments or handoff notes.');
      setCopiedKey('figma_brief');
      window.setTimeout(() => setCopiedKey(''), 2200);
    } catch {
      setFigmaError('Could not copy brief automatically.');
    }
  };

  const handleCopyFigmaEmail = async () => {
    if (!figmaEmail.trim()) return;
    try {
      await navigator.clipboard.writeText(figmaEmail.trim());
      setCopiedKey('figma_email');
      window.setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      setFigmaError('Could not copy email automatically.');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 bg-[#FFFFFF] dark:bg-[#13161C]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#1A1D26] dark:text-[#EFF2F7]">
              {isArUi ? 'مولّد الإعلانات المجاني لأي مشروع' : 'Free Custom Ad & Video Generator'}
            </h1>
            <p className="mt-1 text-sm text-[#5A6375] dark:text-[#98A2B3]">
              {isArUi
                ? 'أنشئ إعلاناً كاملاً وفيديو قابل للتنزيل لأي علامة تجارية أو منتج أو خدمة مجاناً بالكامل، ثم أرسله إلى Figma.'
                : 'Create custom video ads, scripts, hooks, and captions for any brand — free, with editable Figma artboard export.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenFigmaModal}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#3B60E4] dark:border-[#7BA0FF] text-xs font-semibold text-[#3B60E4] dark:text-[#9FB8FF] hover:bg-[#3B60E4]/10 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Send to Figma</span>
            </button>
            {campaign && (
              <button
                type="button"
                onClick={handleDownloadKit}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#1A1E27] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4] transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Ad Kit (.txt)</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Custom Brand Form */}
          <div className="lg:col-span-7 rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/70 dark:bg-[#18181D] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                  Brand / Product Name
                </label>
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="e.g. Velvet Roast Coffee"
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-sm text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                  Target Audience
                </label>
                <input
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder="e.g. Busy founders, runners, parents..."
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-sm text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                What are you advertising? (Product, offer, or key benefit)
              </label>
              <textarea
                value={productDescription}
                onChange={(e) => setProductDescription(e.target.value)}
                rows={3}
                dir="auto"
                placeholder="Describe your product, service, offer, or problem it solves in any language..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-sm text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC] resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                  Platform
                </label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs text-[#14131A] dark:text-[#F2F2F6]"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                  Campaign Goal
                </label>
                <select
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs text-[#14131A] dark:text-[#F2F2F6]"
                >
                  {GOALS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                  Tone & Style
                </label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs text-[#14131A] dark:text-[#F2F2F6]"
                >
                  {TONES.map((tn) => (
                    <option key={tn} value={tn}>
                      {tn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                  Call to Action
                </label>
                <input
                  type="text"
                  value={cta}
                  onChange={(e) => setCta(e.target.value)}
                  placeholder="Shop Now"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs text-[#14131A] dark:text-[#F2F2F6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                  Script Duration
                </label>
                <div className="flex gap-1 p-1 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215]">
                  {([15, 30, 60] as const).map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setDurationSeconds(sec)}
                      className={`flex-1 py-1 rounded-[8px] text-xs font-medium transition-colors ${
                        durationSeconds === sec
                          ? 'bg-[#7C52DC] dark:bg-[#9670F5] text-white'
                          : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1">
                  Brand Color
                </label>
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215]">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer"
                  />
                  <span className="font-mono text-xs text-[#666474] dark:text-[#9492A2]">
                    {accentColor.toUpperCase()}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.brand}
                    type="button"
                    onClick={() => {
                      setBrandName(preset.brand);
                      setProductDescription(preset.product);
                      setTargetAudience(preset.audience);
                      setCta(preset.cta);
                      setAccentColor(preset.color);
                    }}
                    className="px-2.5 py-1 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-[11px] text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6] hover:border-[#7C52DC]/60 transition-colors"
                  >
                    Try: {preset.brand}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleGenerate}
                disabled={generating || (!brandName.trim() && !productDescription.trim())}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#7C52DC] hover:bg-[#6B42CB] dark:bg-[#9670F5] dark:hover:bg-[#A483F8] text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-45"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{generating ? 'Generating Free Ad...' : 'Generate Free Ad'}</span>
              </button>
            </div>

            {/* Ad Images Uploader (always requested when creating an ad) */}
            <div className="rounded-xl border border-dashed border-[#3B60E4]/50 dark:border-[#7BA0FF]/50 bg-[#E8EEFD]/35 dark:bg-[#1E2947]/35 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                  <ImagePlus className="w-4 h-4 text-[#3B60E4] dark:text-[#7BA0FF]" />
                  <span>
                    {isArUi ? 'صور الإعلان (مطلوبة لإعلان أفضل)' : 'Ad Images (Add photos for your video & Figma frames)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="px-3 py-1 rounded-lg bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-[11px] font-semibold hover:opacity-90"
                >
                  {adImages.length > 0 ? 'Add More Images' : 'Upload Images'}
                </button>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleAddAdImages(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
              </div>
              {adImages.length === 0 ? (
                <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
                  Upload up to 6 product, logo, or brand photos — they appear directly inside your video preview and Figma SVG artboards.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {adImages.map((img) => (
                    <div
                      key={img.id}
                      className="relative group w-16 h-16 rounded-lg overflow-hidden border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C]"
                    >
                      <img src={img.dataUrl} alt={img.name} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemoveAdImage(img.id)}
                        aria-label={`Remove ${img.name}`}
                        className="absolute top-0.5 right-0.5 p-1 rounded-full bg-black/70 text-white opacity-90 hover:opacity-100"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {error && <p className="text-xs text-red-500">{error}</p>}
          </div>

          {/* Right: Live Custom Video Ad Canvas & Download */}
          <div className="lg:col-span-5 rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/70 dark:bg-[#18181D] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                <Video className="w-4 h-4 text-[#7C52DC] dark:text-[#9670F5]" />
                <span>Custom Video Preview</span>
              </div>
              <div className="flex gap-1 p-0.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215]">
                {(['9:16', '16:9'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspectRatio(ratio)}
                    className={`px-2 py-0.5 rounded-[7px] text-[11px] font-medium transition-colors ${
                      aspectRatio === ratio
                        ? 'bg-[#7C52DC] dark:bg-[#9670F5] text-white'
                        : 'text-[#666474] dark:text-[#9492A2]'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-center bg-[#070B14] rounded-xl overflow-hidden border border-[#2A2A34] p-2">
              <canvas
                ref={canvasRef}
                width={aspectRatio === '9:16' ? 540 : 960}
                height={aspectRatio === '9:16' ? 960 : 540}
                className={
                  aspectRatio === '9:16'
                    ? 'h-[360px] w-auto rounded-lg'
                    : 'w-full h-auto max-h-[300px] rounded-lg'
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  disabled={recording}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC] disabled:opacity-50"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProgress(0);
                    setIsPlaying(true);
                  }}
                  disabled={recording}
                  title="Restart preview"
                  className="p-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6] disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenFigmaModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-[#3B60E4] dark:border-[#7BA0FF] text-xs font-semibold text-[#3B60E4] dark:text-[#9FB8FF] hover:bg-[#3B60E4]/10"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Figma</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadVideo}
                  disabled={recording}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[10px] bg-[#1A1D26] dark:bg-[#EFF2F7] text-white dark:text-[#0D1016] text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {recording ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5" />}
                  <span>{recording ? 'Rendering...' : 'Download Video (.webm)'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Generated Campaign Output */}
        {campaign && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                  {campaign.campaignTitle}
                </h2>
                <p className="text-xs text-[#666474] dark:text-[#9492A2] mt-0.5">{campaign.tagline}</p>
              </div>
              {campaign.modelUsed && (
                <div className="text-xs text-[#7C52DC] dark:text-[#B69BFF] font-medium">
                  Generated by {getLunaModelInfo(campaign.modelUsed).engineName}
                </div>
              )}
            </div>

            {/* Hooks */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {campaign.hooks.map((hook, i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/70 dark:bg-[#18181D] p-4 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#7C52DC] dark:text-[#B69BFF]">
                      {hook.label}
                    </div>
                    <p dir="auto" className="text-sm text-[#14131A] dark:text-[#F2F2F6] mt-1 leading-relaxed">
                      {hook.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(`hook_${i}`, hook.text)}
                    className="self-end inline-flex items-center gap-1 text-[11px] text-[#666474] dark:text-[#9492A2] hover:text-[#7C52DC]"
                  >
                    {copiedKey === `hook_${i}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === `hook_${i}` ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              ))}
            </div>

            {/* Storyboard & Script */}
            <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                Video Storyboard &amp; Voiceover Script ({durationSeconds}s)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {campaign.scenes.map((scene, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/60 dark:bg-[#121215] p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-semibold text-[#7C52DC] dark:text-[#B69BFF]">
                      <span>Scene {idx + 1}</span>
                      <span className="tabular-nums">{scene.timeRange}</span>
                    </div>
                    <div dir="auto" className="text-sm font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                      “{scene.onScreenText}”
                    </div>
                    <p dir="auto" className="text-xs text-[#666474] dark:text-[#9492A2]">
                      <strong className="text-[#14131A] dark:text-[#C5C3D1]">Visual:</strong> {scene.visual}
                    </p>
                    {scene.voiceover && (
                      <p dir="auto" className="text-xs text-[#666474] dark:text-[#9492A2]">
                        <strong className="text-[#14131A] dark:text-[#C5C3D1]">Voiceover:</strong> {scene.voiceover}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Platform Captions */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(
                [
                  { key: 'tiktokReels', title: 'TikTok & Reels Caption', text: campaign.captions.tiktokReels },
                  { key: 'metaInstagram', title: 'Meta / Instagram Primary Text', text: campaign.captions.metaInstagram },
                  { key: 'linkedinYoutube', title: 'LinkedIn / YouTube Description', text: campaign.captions.linkedinYoutube },
                  {
                    key: 'googleSearch',
                    title: 'Google Search Ad',
                    text: `${campaign.captions.googleSearchHeadline}\n${campaign.captions.googleSearchDesc}`,
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.key}
                  className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/60 dark:bg-[#18181D] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                      {item.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(item.key, item.text)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#666474] dark:text-[#9492A2] hover:text-[#7C52DC]"
                    >
                      {copiedKey === item.key ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === item.key ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p dir="auto" className="text-xs leading-relaxed whitespace-pre-wrap text-[#4B4958] dark:text-[#C5C3D1]">
                    {item.text}
                  </p>
                </div>
              ))}
            </div>

            {/* Targeting & Launch Checklist */}
            {(campaign.targetingTips.length > 0 || campaign.launchChecklist.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {campaign.targetingTips.length > 0 && (
                  <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-4 space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[#7C52DC] dark:text-[#B69BFF]">
                      Targeting Tips
                    </h3>
                    <ul className="space-y-1.5 text-xs text-[#4B4958] dark:text-[#C5C3D1] list-disc ps-4">
                      {campaign.targetingTips.map((tip, i) => (
                        <li key={i} dir="auto">{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {campaign.launchChecklist.length > 0 && (
                  <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-4 space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[#7C52DC] dark:text-[#B69BFF]">
                      Launch Checklist
                    </h3>
                    <ul className="space-y-1.5 text-xs text-[#4B4958] dark:text-[#C5C3D1] list-disc ps-4">
                      {campaign.launchChecklist.map((step, i) => (
                        <li key={i} dir="auto">{step}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Send to Figma Step-by-Step Modal */}
      {showFigmaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#3B60E4] dark:text-[#7BA0FF]" />
                <h2 className="font-display text-lg font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                  Send Ad Frames to Figma
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowFigmaModal(false)}
                className="text-xs text-[#5A6375] dark:text-[#98A2B3] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
              >
                Close
              </button>
            </div>

            <div className="rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-[#5A6375] dark:text-[#98A2B3]">
                  Your signed-in email for Figma
                </label>
                <span className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
                  Private · editable vector layers
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="email"
                  value={figmaEmail}
                  onChange={(e) => setFigmaEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] text-xs text-[#1A1D26] dark:text-[#EFF2F7] focus:outline-none focus:border-[#3B60E4]"
                />
                <button
                  type="button"
                  onClick={handleCopyFigmaEmail}
                  disabled={!figmaEmail.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4] disabled:opacity-45"
                >
                  {copiedKey === 'figma_email' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'figma_email' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-[#5A6375] dark:text-[#C5CCD8]">
              Figma&apos;s REST API cannot create new <code>.fig</code> files automatically, so we generate multi-frame layered SVG artboards that import straight into Figma as fully editable vectors and text layers.
            </p>

            <div className="rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] p-3.5 space-y-2.5 text-xs">
              <div className="font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">Step 1 · Export your editable ad layers</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyFigmaSvg}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#3B60E4] dark:border-[#7BA0FF] text-xs font-semibold text-[#3B60E4] dark:text-[#9FB8FF] hover:bg-[#3B60E4]/10"
                >
                  {copiedKey === 'figma_svg' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'figma_svg' ? 'SVG Layers Copied' : 'Copy SVG Layers'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadFigmaSvg}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .svg Artboards</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyFigmaBrief}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4]"
                >
                  {copiedKey === 'figma_brief' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'figma_brief' ? 'Brief Copied' : 'Copy Ad Brief'}</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 max-w-sm">
                <div className="font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">Step 2 · Paste onto your Figma canvas</div>
                <div className="text-[#5A6375] dark:text-[#98A2B3]">
                  Open a file in Figma and press <strong>Ctrl+V</strong> (or <strong>Cmd+V</strong>), or drag the downloaded <code>.svg</code> file onto the canvas.
                </div>
              </div>
              <a
                href={FIGMA_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-xs font-semibold hover:opacity-90"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Figma</span>
              </a>
            </div>

            {figmaStatus && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
                {figmaStatus}
              </p>
            )}
            {figmaError && (
              <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                {figmaError}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Always-Ask-For-Images Modal Before Generating Ad */}
      {showImagePromptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <ImagePlus className="w-5 h-5 text-[#3B60E4] dark:text-[#7BA0FF] shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                  Add Images for Your Ad?
                </h2>
                <p className="mt-1 text-xs text-[#5A6375] dark:text-[#98A2B3]">
                  We always ask for product, logo, or brand photos before building an ad so your video preview and Figma frames look polished and authentic.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowImagePromptModal(false)}
                className="px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] text-xs font-medium text-[#5A6375] dark:text-[#98A2B3] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowImagePromptModal(false);
                  void runAdGeneration();
                }}
                className="px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4]"
              >
                Continue Without Images
              </button>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-xs font-semibold hover:opacity-90"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Upload Images</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
