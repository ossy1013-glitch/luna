export interface FigmaAdScene {
  timeRange?: string;
  visual?: string;
  onScreenText: string;
  voiceover?: string;
  imageDataUrl?: string;
}

export interface FigmaAdInput {
  brandName: string;
  tagline?: string;
  productDescription?: string;
  cta: string;
  accentColor: string;
  aspectRatio: '9:16' | '16:9';
  scenes: FigmaAdScene[];
  images?: string[];
}

export const FIGMA_APP_URL = 'https://www.figma.com/files/recents-and-sharing';

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxChars: number, maxLines = 3): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        lines.push(rest.length > maxChars + 2 ? `${rest.slice(0, maxChars - 1)}...` : rest);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function safeHex(hex: string): string {
  const clean = (hex || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : '#3B60E4';
}

function safeImageDataUrl(url?: string): string | null {
  if (!url || !url.startsWith('data:image/')) return null;
  return url;
}

/**
 * Generates clean, layered SVG artboards that paste directly into Figma
 * (`Ctrl+V` / `Cmd+V`) or import via drag-and-drop as fully editable vector
 * shapes, embedded product photos, and text layers.
 */
export function buildFigmaAdSvg(input: FigmaAdInput): string {
  const color = safeHex(input.accentColor);
  const frameW = input.aspectRatio === '9:16' ? 540 : 960;
  const frameH = input.aspectRatio === '9:16' ? 960 : 540;
  const gap = 80;
  const brand = (input.brandName || 'Your Brand').trim();
  const cta = (input.cta || 'Get Started').trim();
  const sharedImages = (input.images || []).filter((u) => Boolean(safeImageDataUrl(u)));

  const scenes: FigmaAdScene[] =
    input.scenes && input.scenes.length > 0
      ? input.scenes
      : [
          {
            timeRange: 'Frame 1',
            onScreenText: brand,
            voiceover: input.tagline || input.productDescription || 'Built for modern teams.',
          },
          {
            timeRange: 'Frame 2',
            onScreenText: (input.productDescription || 'Make every campaign stand out').slice(0, 56),
            voiceover: input.tagline || 'Editable vector layers ready for Figma.',
          },
          {
            timeRange: 'Frame 3',
            onScreenText: cta,
            voiceover: input.tagline || brand,
          },
        ];

  const totalW = scenes.length * frameW + (scenes.length - 1) * gap;
  const pad = input.aspectRatio === '9:16' ? 48 : 64;
  const headlineSize = input.aspectRatio === '9:16' ? 44 : 46;
  const maxCharsHeadline = input.aspectRatio === '9:16' ? 18 : 24;
  const maxCharsSub = input.aspectRatio === '9:16' ? 32 : 44;

  const framesSvg = scenes
    .map((scene, idx) => {
      const offsetX = idx * (frameW + gap);
      const isFinal = idx === scenes.length - 1;
      const sceneImage =
        safeImageDataUrl(scene.imageDataUrl) ||
        (sharedImages.length > 0 ? sharedImages[idx % sharedImages.length] : null);

      const isVertical = input.aspectRatio === '9:16';
      const headlineLines = wrapLines(scene.onScreenText || brand, maxCharsHeadline, 3);
      const lineStep = Math.round(headlineSize * 1.18);

      const subRaw = isFinal
        ? input.tagline || input.productDescription || ''
        : scene.voiceover || scene.visual || '';
      const subLines = subRaw ? wrapLines(subRaw, maxCharsSub, 2) : [];

      const textCenterX = sceneImage && !isVertical ? Math.round(frameW * 0.31) : frameW / 2;
      const blockTop = sceneImage
        ? isVertical
          ? Math.round(frameH * 0.56)
          : Math.round(frameH * 0.42 - ((headlineLines.length - 1) * lineStep) / 2)
        : Math.round(frameH * 0.44 - ((headlineLines.length - 1) * lineStep) / 2);
      const subTop = blockTop + headlineLines.length * lineStep + 26;

      const btnW = Math.min(frameW - pad * 2, Math.max(200, cta.length * 15 + 64));
      const btnH = 56;
      const btnX = Math.round(textCenterX - btnW / 2);
      const btnY = isVertical
        ? Math.round(frameH * (sceneImage ? 0.78 : 0.72))
        : Math.round(frameH * 0.73);

      const imgSvg = sceneImage
        ? isVertical
          ? `<clipPath id="img-clip-${idx}"><rect x="${pad}" y="${pad + 54}" width="${frameW - pad * 2}" height="320" rx="22"/></clipPath>
    <rect x="${pad}" y="${pad + 54}" width="${frameW - pad * 2}" height="320" rx="22" fill="#0F172A" stroke="#FFFFFF" stroke-opacity="0.16"/>
    <image href="${escapeXml(sceneImage)}" x="${pad}" y="${pad + 54}" width="${frameW - pad * 2}" height="320" preserveAspectRatio="xMidYMid slice" clip-path="url(#img-clip-${idx})"/>`
          : `<clipPath id="img-clip-${idx}"><rect x="${Math.round(frameW * 0.58)}" y="${pad + 52}" width="${Math.round(frameW * 0.36)}" height="${frameH - pad * 2 - 70}" rx="22"/></clipPath>
    <rect x="${Math.round(frameW * 0.58)}" y="${pad + 52}" width="${Math.round(frameW * 0.36)}" height="${frameH - pad * 2 - 70}" rx="22" fill="#0F172A" stroke="#FFFFFF" stroke-opacity="0.16"/>
    <image href="${escapeXml(sceneImage)}" x="${Math.round(frameW * 0.58)}" y="${pad + 52}" width="${Math.round(frameW * 0.36)}" height="${frameH - pad * 2 - 70}" preserveAspectRatio="xMidYMid slice" clip-path="url(#img-clip-${idx})"/>`
        : '';

      return `
  <g id="Scene-${idx + 1}-${escapeXml(brand.replace(/\s+/g, '-'))}" transform="translate(${offsetX}, 0)">
    <defs>
      <linearGradient id="bg-${idx}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0B1020"/>
        <stop offset="55%" stop-color="${color}" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="#0F172A"/>
      </linearGradient>
      <radialGradient id="glow-${idx}" cx="0.7" cy="0.25" r="0.75">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect x="0" y="0" width="${frameW}" height="${frameH}" rx="28" fill="#0B1020"/>
    <rect x="0" y="0" width="${frameW}" height="${frameH}" rx="28" fill="url(#bg-${idx})"/>
    <rect x="0" y="0" width="${frameW}" height="${frameH}" rx="28" fill="url(#glow-${idx})"/>
    <rect x="${pad}" y="${pad}" width="14" height="14" rx="7" fill="${color}"/>
    <text x="${pad + 26}" y="${pad + 12}" fill="#FFFFFF" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="22" font-weight="700">${escapeXml(brand.slice(0, 32))}</text>
    <text x="${frameW - pad}" y="${pad + 12}" text-anchor="end" fill="#CBD5E1" font-family="DM Sans, Arial, sans-serif" font-size="15" font-weight="500">${escapeXml(scene.timeRange || `Scene ${idx + 1}`)}</text>
    ${imgSvg}
    ${headlineLines
      .map(
        (line, li) =>
          `<text x="${textCenterX}" y="${blockTop + li * lineStep}" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="${headlineSize}" font-weight="700">${escapeXml(line)}</text>`,
      )
      .join('\n    ')}
    ${subLines
      .map(
        (line, li) =>
          `<text x="${textCenterX}" y="${subTop + li * 30}" text-anchor="middle" fill="#E2E8F0" font-family="DM Sans, Arial, sans-serif" font-size="21" font-weight="400">${escapeXml(line)}</text>`,
      )
      .join('\n    ')}
    ${
      isFinal
        ? `<g id="CTA-Button-${idx + 1}">
      <rect x="${btnX}" y="${btnY}" width="${btnW}" height="${btnH}" rx="16" fill="${color}"/>
      <text x="${textCenterX}" y="${btnY + 36}" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="23" font-weight="700">${escapeXml(cta.slice(0, 28))}</text>
    </g>`
        : ''
    }
    <rect x="${pad}" y="${frameH - pad}" width="${frameW - pad * 2}" height="6" rx="3" fill="#FFFFFF" fill-opacity="0.18"/>
    <rect x="${pad}" y="${frameH - pad}" width="${Math.round(((frameW - pad * 2) * (idx + 1)) / scenes.length)}" height="6" rx="3" fill="${color}"/>
  </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${frameH}" viewBox="0 0 ${totalW} ${frameH}" fill="none">
${framesSvg}
</svg>`;
}

export function buildFigmaAdBrief(input: FigmaAdInput): string {
  const lines = [
    `Brand: ${input.brandName || 'Your Brand'}`,
    input.tagline ? `Tagline: ${input.tagline}` : '',
    input.productDescription ? `Offer: ${input.productDescription}` : '',
    `Format: ${input.aspectRatio} (${input.aspectRatio === '9:16' ? '1080x1920' : '1920x1080'})`,
    `Brand Color: ${safeHex(input.accentColor).toUpperCase()}`,
    `CTA: ${input.cta || 'Get Started'}`,
    '',
    'Scenes:',
    ...input.scenes.map(
      (s, i) =>
        `${i + 1}. [${s.timeRange || `Scene ${i + 1}`}] ${s.onScreenText}${s.visual ? ` — Visual: ${s.visual}` : ''}${s.voiceover ? ` — Copy: ${s.voiceover}` : ''}`,
    ),
  ].filter(Boolean);
  return lines.join('\n');
}
