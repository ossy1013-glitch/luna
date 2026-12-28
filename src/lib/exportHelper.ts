import { auth, clearGoogleAccessToken, getGoogleAccessToken } from './firebase';
import { exportDocument } from '../services/document/documentExporter';
import type {
  DocumentSection,
  DocumentSpec,
  GeneratedChatFile,
  LanguageCode,
  PresentationSpec,
  SlideSpec,
} from '../types/luna';

export async function createGoogleSlidesAndExportPptx(
  presentation: PresentationSpec,
  explicitToken?: string,
): Promise<{
  presentationId: string;
  googleSlidesUrl: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  fileBase64: string;
}> {
  const token = explicitToken || getGoogleAccessToken();
  if (!token) {
    throw new Error('Please sign in with Google to connect Google Slides.');
  }

  const res = await fetch('/api/google-slides/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ presentation }),
  });

  const data = await res.json().catch(() => ({} as Record<string, unknown>));
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      clearGoogleAccessToken();
    }
    throw new Error((data.error as string) || 'Failed to create Google Slides presentation.');
  }

  const presentationId = String(data.presentationId || '');
  const googleSlidesUrl = String(data.googleSlidesUrl || '');
  if (!presentationId || !googleSlidesUrl.startsWith('https://docs.google.com/presentation/')) {
    throw new Error('Unexpected response from Google Slides API.');
  }

  return {
    presentationId,
    googleSlidesUrl,
    filename: String(data.filename || 'luna-presentation.pptx'),
    mimeType: String(
      data.mimeType || 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ),
    sizeBytes: Number(data.sizeBytes || 0),
    fileBase64: String(data.fileBase64 || ''),
  };
}

export async function downloadGoogleSlidesPptx(
  presentationId: string,
  filename: string,
  explicitToken?: string,
): Promise<void> {
  const token = explicitToken || getGoogleAccessToken();
  if (!token) {
    throw new Error('Please sign in with Google to export from Google Slides.');
  }

  const res = await fetch(
    `/api/google-slides/export/${encodeURIComponent(presentationId)}?filename=${encodeURIComponent(filename)}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      clearGoogleAccessToken();
    }
    const data = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(data.error || 'Failed to export .PPTX from Google Slides.');
  }

  const blob = await res.blob();
  triggerBlobDownload(blob, filename.endsWith('.pptx') ? filename : `${filename}.pptx`);
}

export function detectDirectFileIntent(text: string): 'pdf' | 'docx' | 'pptx' | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized || normalized.length < 6) return null;

  // Never trigger file generation for yes/no capability questions or informational questions
  const isInfoQuestion =
    /^(what is|what are|how does|how do|why is|explain what|tell me about|ما هو|ما هي|كيف يعمل)\b/i.test(
      normalized,
    ) &&
    !/\b(create|generate|make|build|export|write|produce|draft|convert|save|انشئ|أنشئ|اعمل|اكتب|اصنع|حول|صدر|صمم)\b/i.test(
      normalized,
    );
  if (isInfoQuestion) return null;

  const isCapabilityQuestion =
    /^(do\s+(?:you|u)|does\s+(?:this|luna|it|the app)|did\s+(?:you|u)|are\s+(?:you|u)\s+(?:able\s+to|capable\s+of|making|creating)|r\s+u\s+(?:able\s+to|making|creating)|is\s+(?:it|luna)\s+able\s+to|is\s+there\s+a\s+way\s+to|هل\s+(?:يمكنك|تستطيع|تقدر|تعمل|تسوي|تنشئ|تصمم|بتعمل|بتسوي))/i.test(
      normalized,
    );
  if (isCapabilityQuestion) return null;

  const isPoliteCapabilityOnly =
    /^(?:can|could|would|will)\s+(?:you|u)\s+(?:even\s+)?(?:make|create|generate|build|do|export|design|produce)\s+(?:a\s+|an\s+|some\s+)?(?:presentations?|slides?|slide decks?|powerpoints?|pptx|ppts?|pdfs?|word documents?|word docs?|docx)\s*\??$/i.test(
      normalized,
    );
  if (isPoliteCapabilityOnly) return null;

  const hasActionVerb =
    /\b(create|generate|make|build|design|export|write|produce|draft|prepare|download|give me|convert|save|turn .* into)\b/i.test(
      normalized,
    ) ||
    /(انشئ|أنشئ|اعمل|اكتب|اصنع|صمم|جهز|حول|صدر|ملف|تقرير|عرض)/i.test(normalized);

  if (!hasActionVerb) return null;

  if (
    /\b(powerpoint|pptx|ppt|slide deck|slides|presentation)\b/i.test(normalized) ||
    /(باوربوينت|بوربوينت|عرض تقديمي|شرائح)/i.test(normalized)
  ) {
    return 'pptx';
  }
  if (
    /\b(word|docx|word doc|word document|ms word)\b/i.test(normalized) ||
    /(وورد|ملف وورد|مستند وورد)/i.test(normalized)
  ) {
    return 'docx';
  }
  if (/\b(pdf)\b/i.test(normalized) || /(بي دي اف|pdf)/i.test(normalized)) {
    return 'pdf';
  }

  return null;
}

export function cleanPresentationTopic(prompt: string): string {
  const raw = (prompt || '').trim();
  if (!raw) return 'Presentation';
  const cleaned = raw
    .replace(/^(?:hey|hi|ok|okay|please)[,\s]+/i, '')
    .replace(
      /^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?(?:ask|tell)\s+(?:deeparena|luna(?:\s*ai)?)\s+to\s+/i,
      '',
    )
    .replace(/^(?:ask|tell)\s+(?:deeparena|luna(?:\s*ai)?)\s+to\s+/i, '')
    .replace(/^(?:deeparena|luna(?:\s*ai)?)[,:\s]+/i, '')
    .replace(/^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?/i, '')
    .replace(
      /^(?:please\s+)?(?:make|create|generate|build|design|draft|prepare|produce|give|export)\s+(?:me\s+|us\s+)?/i,
      '',
    )
    .replace(
      /^(?:a|an|the)\s+(?:\d+\s*[-\s]?slides?\s+)?(?:editable\s+|professional\s+|modern\s+|corporate\s+|minimalist\s+|academic\s+|creative\s+|educational\s+|scientific\s+)?(?:powerpoint|pptx|ppt|slide\s+deck|slides|presentation)(?:\s+deck|\s+file)?\s*/i,
      '',
    )
    .replace(/^(?:about|on|for|regarding|covering|titled|called)\s+/i, '')
    .replace(/\s+(?:in|with|using)\s+deeparena\b.*$/i, '')
    .trim();
  return cleaned.length >= 3 ? cleaned : raw;
}

export function parsePresentationOptions(prompt: string): {
  topic: string;
  slideCount: number;
  theme: PresentationSpec['theme'];
} {
  const lower = (prompt || '').toLowerCase();
  const countMatch = lower.match(/\b(\d{1,2})\s*[-\s]?slides?\b/);
  const slideCount = countMatch ? Math.min(14, Math.max(4, Number(countMatch[1]))) : 7;

  let theme: PresentationSpec['theme'] = 'modern';
  if (/\bcorporate|business|executive\b/.test(lower)) theme = 'corporate';
  else if (/\bminimalist|minimal|clean\b/.test(lower)) theme = 'minimalist';
  else if (/\bacademic|university|lecture|thesis\b/.test(lower)) theme = 'academic';
  else if (/\bcreative|bold|colorful\b/.test(lower)) theme = 'creative';
  else if (/\beducational|school|classroom|lesson\b/.test(lower)) theme = 'educational';
  else if (/\bscientific|science|lab|research\b/.test(lower)) theme = 'scientific';

  return { topic: cleanPresentationTopic(prompt), slideCount, theme };
}

export function slugifyPptxFilename(title: string): string {
  const slug = (title || 'presentation')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'presentation'}.pptx`;
}

export async function generateApprovedPresentation({
  spec,
  topic,
  slideCount,
  theme,
  language,
  autoDownload = true,
}: {
  spec: PresentationSpec;
  topic: string;
  slideCount: number;
  theme: PresentationSpec['theme'];
  language?: LanguageCode | 'auto';
  autoDownload?: boolean;
}): Promise<GeneratedChatFile> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
  } catch {
    // Guest access supported
  }

  const res = await fetch('/api/v1/presentations/create', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      topic: spec.title || topic,
      slideCount: spec.slides?.length || slideCount,
      theme: spec.theme || theme,
      language: language && language !== 'auto' ? language : undefined,
      includeImages: true,
      spec,
    }),
  });
  const data = await res.json().catch(() => ({} as Record<string, unknown>));
  if (!res.ok) {
    throw new Error((data.error as string) || 'Failed to build PowerPoint presentation.');
  }

  const pres = (data.presentation as PresentationSpec) || spec;
  const presentationId = typeof data.id === 'string' && data.id ? data.id : undefined;
  const exportUrl =
    typeof data.exportUrl === 'string' && data.exportUrl
      ? data.exportUrl
      : presentationId
        ? `/api/v1/presentations/${encodeURIComponent(presentationId)}/export`
        : undefined;
  const modelUsed =
    typeof data.modelUsed === 'string' && data.modelUsed.trim() ? data.modelUsed : undefined;
  const filename = slugifyPptxFilename(pres?.title || topic);

  let sizeBytes = 0;
  let blob: Blob | null = null;
  if (exportUrl) {
    const exportRes = await fetch(exportUrl);
    if (exportRes.ok) {
      blob = await exportRes.blob();
      sizeBytes = blob.size;
    }
  }
  if (!blob) {
    const fallbackRes = await fetch('/api/presentations/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'pptx', presentation: pres }),
    });
    if (fallbackRes.ok) {
      blob = await fallbackRes.blob();
      sizeBytes = blob.size;
    }
  }

  if (autoDownload && blob) {
    triggerBlobDownload(blob, filename);
  }

  const slideTotal = pres?.slides?.length || slideCount;
  return {
    format: 'pptx',
    filename,
    title: pres?.title || topic,
    sizeBytes,
    summary: `${slideTotal} editable slides · ${pres?.theme || theme} theme · visuals, charts & speaker notes`,
    sources: [],
    modelUsed,
    presentationSpec: pres,
    presentationId,
    exportUrl,
  };
}

export function detectHideLunaBranding(text: string): boolean {
  const normalized = (text || '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    /\b(without|no|remove|erase|delete|hide|strip|omit|drop|exclude|skip)\s+(the\s+)?(luna(?:\s*ai)?|luna\s+header|luna\s+part|luna\s+branding|luna\s+logo|luna\s+banner|branding|logo|watermark|header\s+logo)\b/i.test(
      normalized,
    ) ||
    /\b(erase|remove|delete|hide)\s+(the\s+)?(top|above|upper)\s+(luna|banner|header|logo)\b/i.test(
      normalized,
    ) ||
    /\b(unbranded|white[\s-]?label|no\s+brand(?:ing)?|clean\s+no\s+luna)\b/i.test(normalized) ||
    /(بدون|بلا|ازالة|إزالة|امسح|مسح|شيل|احذف|حذف|اخفي|إخفاء)\s+(شعار\s+|اسم\s+|كلمة\s+|جزء\s+|بانر\s+|رأس\s+|ترويسة\s+)?(لونا|luna|الشعار|العلامة التجارية)/i.test(
      normalized,
    )
  );
}

export function triggerBase64Download(base64: string, mimeType: string, filename: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function generateDirectFile({
  prompt,
  format,
  language,
  contextText,
  useWebSearch = true,
  autoDownload = true,
}: {
  prompt: string;
  format: 'pdf' | 'docx' | 'pptx';
  language?: LanguageCode | 'auto';
  contextText?: string;
  useWebSearch?: boolean;
  autoDownload?: boolean;
}): Promise<GeneratedChatFile> {
  if (format === 'pptx') {
    const opts = parsePresentationOptions(prompt);
    const topicWithContext = contextText
      ? `${opts.topic}\n\nReference context:\n${contextText.slice(0, 3000)}`
      : opts.topic;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
    } catch {
      // Guest access supported by /api/v1/presentations/create
    }

    const res = await fetch('/api/v1/presentations/create', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        topic: topicWithContext,
        slideCount: opts.slideCount,
        theme: opts.theme,
        language: language && language !== 'auto' ? language : undefined,
        includeImages: true,
      }),
    });
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    if (!res.ok) {
      throw new Error((data.error as string) || 'Failed to generate PowerPoint presentation.');
    }

    const pres = data.presentation as PresentationSpec;
    const presentationId = typeof data.id === 'string' && data.id ? data.id : undefined;
    const exportUrl =
      typeof data.exportUrl === 'string' && data.exportUrl
        ? data.exportUrl
        : presentationId
          ? `/api/v1/presentations/${encodeURIComponent(presentationId)}/export`
          : undefined;
    const modelUsed =
      typeof data.modelUsed === 'string' && data.modelUsed.trim() ? data.modelUsed : undefined;
    const filename = slugifyPptxFilename(pres?.title || opts.topic);

    let sizeBytes = 0;
    let blob: Blob | null = null;
    if (exportUrl) {
      const exportRes = await fetch(exportUrl);
      if (exportRes.ok) {
        blob = await exportRes.blob();
        sizeBytes = blob.size;
      }
    }
    if (!blob && pres) {
      const fallbackRes = await fetch('/api/presentations/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'pptx', presentation: pres }),
      });
      if (fallbackRes.ok) {
        blob = await fallbackRes.blob();
        sizeBytes = blob.size;
      }
    }

    if (autoDownload && blob) {
      triggerBlobDownload(blob, filename);
    }

    const slideTotal = pres?.slides?.length || opts.slideCount;
    return {
      format: 'pptx',
      filename,
      title: pres?.title || opts.topic,
      sizeBytes,
      summary: `${slideTotal} editable slides · ${pres?.theme || opts.theme} theme · visuals, charts & speaker notes`,
      sources: [],
      modelUsed,
      presentationSpec: pres,
      presentationId,
      exportUrl,
    };
  }

  const res = await fetch('/api/direct/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      format,
      language,
      contextText,
      useWebSearch,
      hideLunaBranding: detectHideLunaBranding(prompt),
      skipBinary: false,
    }),
  });
  const data = await res.json().catch(() => ({} as Record<string, unknown>));
  if (!res.ok) {
    throw new Error((data.error as string) || `Failed to generate ${format.toUpperCase()} file.`);
  }

  const fileBase64 = String(data.fileBase64 || '');
  const mimeType = String(data.mimeType || 'application/octet-stream');
  const filename = String(data.filename || `luna-output.${format}`);
  const sizeBytes = Number(data.sizeBytes || 0);
  const modelUsed = typeof data.modelUsed === 'string' && data.modelUsed.trim() ? data.modelUsed : undefined;
  const sources =
    format === 'pdf'
      ? []
      : Array.isArray(data.sources)
        ? (data.sources as Array<{ title: string; uri: string }>)
        : [];

  if (autoDownload && fileBase64) {
    triggerBase64Download(fileBase64, mimeType, filename);
  }

  const doc = data.document as DocumentSpec;
  return {
    format,
    filename,
    title: doc?.title || prompt.slice(0, 80),
    sizeBytes,
    summary:
      doc?.executiveSummary?.slice(0, 220) ||
      `${doc?.sections?.length || 0} structured sections`,
    sources: format === 'pdf' ? [] : sources,
    modelUsed,
    documentSpec: doc,
  };
}

export function markdownToDocumentSpec(
  title: string,
  markdown: string,
  language: LanguageCode,
): DocumentSpec {
  const lines = markdown.replace(/\r/g, '').split('\n');
  const sections: DocumentSection[] = [];
  let currentHeading = 'Overview';
  let currentBody: string[] = [];
  let currentBullets: string[] = [];

  const flush = () => {
    const body = currentBody.join('\n').replace(/[*`]/g, '').trim();
    if (body || currentBullets.length > 0) {
      sections.push({
        heading: currentHeading,
        body: body || 'Key highlights:',
        bullets: currentBullets.length > 0 ? currentBullets : undefined,
      });
    }
    currentBody = [];
    currentBullets = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const headingMatch = line.match(/^#{1,3}\s+(.+)/);
    if (headingMatch) {
      flush();
      currentHeading = headingMatch[1].replace(/[*`]/g, '').trim();
      continue;
    }
    const bulletMatch = line.match(/^[-*•]\s+(.+)/) || line.match(/^\d+\.\s+(.+)/);
    if (bulletMatch) {
      currentBullets.push(bulletMatch[1].replace(/[*`]/g, '').trim());
    } else if (line) {
      currentBody.push(line);
    }
  }
  flush();

  if (sections.length === 0) {
    sections.push({
      heading: 'Response',
      body: markdown.replace(/[#*`]/g, '').trim() || 'Generated by LUNA AI.',
    });
  }

  return {
    title: title.slice(0, 90) || 'LUNA AI Document',
    subtitle: 'Generated directly from LUNA AI Chat',
    docType: 'AI Document',
    language,
    executiveSummary: sections[0]?.body?.slice(0, 320),
    sections,
  };
}

export function markdownToPresentationSpec(
  title: string,
  markdown: string,
  language: LanguageCode,
): PresentationSpec {
  const doc = markdownToDocumentSpec(title, markdown, language);
  const slides: SlideSpec[] = [
    {
      id: 'slide_cover',
      layout: 'cover',
      title: doc.title,
      subtitle: doc.subtitle || 'Prepared with LUNA AI',
    },
    ...doc.sections.slice(0, 12).map((sec, idx) => {
      const points =
        sec.bullets && sec.bullets.length > 0
          ? sec.bullets.slice(0, 6)
          : sec.body
              .split(/(?<=[.!?])\s+/)
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 5);
      return {
        id: `slide_${idx + 1}`,
        layout: (idx === doc.sections.length - 1 ? 'conclusion' : 'agenda') as SlideSpec['layout'],
        title: sec.heading,
        bullets: points.length > 0 ? points : [sec.body.slice(0, 180)],
        speakerNotes: sec.body.slice(0, 400),
      };
    }),
  ];

  return {
    title: doc.title,
    subtitle: 'Exported from LUNA AI Chat',
    theme: 'modern',
    language,
    slides,
  };
}

export async function exportExistingChatFile(file: GeneratedChatFile): Promise<void> {
  if (file.format === 'pptx') {
    if (file.exportUrl) {
      try {
        const res = await fetch(file.exportUrl);
        if (res.ok) {
          triggerBlobDownload(await res.blob(), file.filename);
          return;
        }
      } catch {
        // Fallback below
      }
    }
    if (file.presentationSpec) {
      const token = getGoogleAccessToken();
      if (file.googlePresentationId && token) {
        try {
          await downloadGoogleSlidesPptx(file.googlePresentationId, file.filename, token);
          return;
        } catch {
          // Fallback below
        }
      }
      const res = await fetch('/api/presentations/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'pptx', presentation: file.presentationSpec }),
      });
      if (!res.ok) throw new Error('Failed to export PowerPoint file.');
      triggerBlobDownload(await res.blob(), file.filename);
      return;
    }
  }

  if (file.documentSpec && (file.format === 'pdf' || file.format === 'docx')) {
    await exportDocument(file.format, file.documentSpec, file.filename);
  }
}

export async function exportMarkdownMessageDirectly(
  format: 'pdf' | 'docx' | 'pptx',
  title: string,
  markdown: string,
  language: LanguageCode,
): Promise<{ googleSlidesUrl?: string }> {
  const cleanTitle = title.replace(/[#*`]/g, '').trim().slice(0, 60) || 'LUNA AI Output';
  const slug =
    cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) ||
    'luna-ai';

  if (format === 'pptx') {
    const presentation = markdownToPresentationSpec(cleanTitle, markdown, language);
    const token = getGoogleAccessToken();
    if (token) {
      try {
        const slidesRes = await createGoogleSlidesAndExportPptx(presentation, token);
        triggerBase64Download(slidesRes.fileBase64, slidesRes.mimeType, slidesRes.filename);
        return { googleSlidesUrl: slidesRes.googleSlidesUrl };
      } catch {
        // Fallback to local export if token expired
      }
    }
    const res = await fetch('/api/presentations/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'pptx', presentation }),
    });
    if (!res.ok) throw new Error('PPTX export failed.');
    triggerBlobDownload(await res.blob(), `${slug}.pptx`);
    return {};
  }

  const document = markdownToDocumentSpec(cleanTitle, markdown, language);
  await exportDocument(format, document, `${slug}.${format}`);
  return {};
}
