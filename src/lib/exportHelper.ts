import { clearGoogleAccessToken, getGoogleAccessToken } from './firebase';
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
    /\b(create|generate|make|build|export|write|produce|draft|prepare|download|give me|convert|save|turn .* into)\b/i.test(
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
  const googleToken = format === 'pptx' ? getGoogleAccessToken() : null;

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
      skipBinary: Boolean(googleToken && format === 'pptx'),
    }),
  });
  const data = await res.json().catch(() => ({} as Record<string, unknown>));
  if (!res.ok) {
    throw new Error((data.error as string) || `Failed to generate ${format.toUpperCase()} file.`);
  }

  let fileBase64 = String(data.fileBase64 || '');
  let mimeType = String(data.mimeType || 'application/octet-stream');
  let filename = String(data.filename || `luna-output.${format}`);
  let sizeBytes = Number(data.sizeBytes || 0);
  const modelUsed = typeof data.modelUsed === 'string' && data.modelUsed.trim() ? data.modelUsed : undefined;
  const sources =
    format === 'pdf'
      ? []
      : Array.isArray(data.sources)
        ? (data.sources as Array<{ title: string; uri: string }>)
        : [];

  if (format === 'pptx') {
    const pres = data.presentation as PresentationSpec;
    let googlePresentationId: string | undefined;
    let googleSlidesUrl: string | undefined;

    if (googleToken && pres) {
      try {
        const slidesRes = await createGoogleSlidesAndExportPptx(pres, googleToken);
        googlePresentationId = slidesRes.presentationId;
        googleSlidesUrl = slidesRes.googleSlidesUrl;
        pres.googlePresentationId = googlePresentationId;
        pres.googleSlidesUrl = googleSlidesUrl;
        fileBase64 = slidesRes.fileBase64;
        mimeType = slidesRes.mimeType;
        filename = slidesRes.filename;
        sizeBytes = slidesRes.sizeBytes;
      } catch {
        // Fallback to local PPTX export if Google token expired or Slides API failed
        const fallbackRes = await fetch('/api/presentations/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ format: 'pptx', presentation: pres }),
        });
        if (fallbackRes.ok) {
          const blob = await fallbackRes.blob();
          sizeBytes = blob.size;
          if (autoDownload) {
            triggerBlobDownload(blob, filename);
          }
          return {
            format: 'pptx',
            filename,
            title: pres?.title || prompt.slice(0, 80),
            sizeBytes,
            summary: `${pres?.slides?.length || 0} slides · ${pres?.theme || 'modern'} theme`,
            sources,
            presentationSpec: pres,
          };
        }
      }
    }

    if (autoDownload && fileBase64) {
      triggerBase64Download(fileBase64, mimeType, filename);
    }

    return {
      format: 'pptx',
      filename,
      title: pres?.title || prompt.slice(0, 80),
      sizeBytes,
      summary: googleSlidesUrl
        ? `${pres?.slides?.length || 0} slides · Generated with Google Slides`
        : `${pres?.slides?.length || 0} slides · ${pres?.theme || 'modern'} theme`,
      sources,
      presentationSpec: pres,
      googlePresentationId,
      googleSlidesUrl,
    };
  }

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
  if (file.format === 'pptx' && file.presentationSpec) {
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

  if (file.documentSpec) {
    const res = await fetch('/api/documents/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: file.format, document: file.documentSpec }),
    });
    if (!res.ok) throw new Error(`Failed to export ${file.format.toUpperCase()} file.`);
    triggerBlobDownload(await res.blob(), file.filename);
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
  const res = await fetch('/api/documents/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ format, document }),
  });
  if (!res.ok) throw new Error(`${format.toUpperCase()} export failed.`);
  triggerBlobDownload(await res.blob(), `${slug}.${format}`);
  return {};
}
