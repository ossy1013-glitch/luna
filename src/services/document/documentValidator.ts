import type { DocumentSection, DocumentSpec } from '../../types/luna';
import { getSectionParagraphs, isDocumentRtl, normalizeTableRows, safeHttpUrl } from './documentFormatter';
import { getTemplateConfig, recommendTemplateForPrompt } from './documentTemplates';

export interface DocumentValidationResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
  document: DocumentSpec;
}

/**
 * Validates and normalizes a DocumentSpec without inventing fake facts, statistics, or references.
 */
export function validateAndNormalizeDocument(raw: Partial<DocumentSpec>): DocumentValidationResult {
  const warnings: string[] = [];
  const errors: string[] = [];

  const title = String(raw.title || '').trim() || 'Untitled Document';
  if (!raw.title || !raw.title.trim()) {
    warnings.push('Document title was empty and defaulted to "Untitled Document".');
  }

  const templateId = raw.template || recommendTemplateForPrompt(`${title} ${raw.docType || ''}`);
  const tpl = getTemplateConfig(templateId);
  const pageSize = raw.pageSize === 'LETTER' ? 'LETTER' : raw.pageSize === 'A4' ? 'A4' : tpl.defaultPageSize;
  const isRtl = isDocumentRtl({ ...raw, title });
  const language = raw.language && raw.language !== 'auto' ? raw.language : isRtl ? 'ar' : 'en';
  const fontFamily = raw.fontFamily || (isRtl && tpl.defaultFontFamily === 'sans' ? 'arabic' : tpl.defaultFontFamily);
  const fontSize =
    typeof raw.fontSize === 'number' && Number.isFinite(raw.fontSize)
      ? Math.min(18, Math.max(8, raw.fontSize))
      : tpl.defaultFontSize;

  const rawSections = Array.isArray(raw.sections) ? raw.sections : [];
  const normalizedSections: DocumentSection[] = [];

  rawSections.forEach((sec, idx) => {
    if (!sec) return;
    const heading = String(sec.heading || '').trim();
    const paragraphs = getSectionParagraphs(sec);
    const body = paragraphs.join('\n\n');
    const bullets = Array.isArray(sec.bullets)
      ? sec.bullets.map((b) => String(b ?? '').trim()).filter(Boolean)
      : undefined;
    const orderedList = Array.isArray(sec.orderedList)
      ? sec.orderedList.map((b) => String(b ?? '').trim()).filter(Boolean)
      : undefined;
    const quote = typeof sec.quote === 'string' && sec.quote.trim() ? sec.quote.trim() : undefined;
    const callout =
      sec.callout && typeof sec.callout.text === 'string' && sec.callout.text.trim()
        ? {
            title: sec.callout.title?.trim() || undefined,
            text: sec.callout.text.trim(),
          }
        : undefined;
    const hyperlinks = Array.isArray(sec.hyperlinks)
      ? sec.hyperlinks
          .map((link) => {
            const safeUrl = safeHttpUrl(link?.url);
            if (!safeUrl) return null;
            return {
              label: String(link?.label || safeUrl).trim(),
              url: safeUrl,
            };
          })
          .filter((item): item is { label: string; url: string } => Boolean(item))
      : undefined;
    const footnotes = Array.isArray(sec.footnotes)
      ? sec.footnotes.map((f) => String(f ?? '').trim()).filter(Boolean)
      : undefined;

    let table = undefined;
    if (sec.table && (Array.isArray(sec.table.headers) || Array.isArray(sec.table.rows))) {
      const normalized = normalizeTableRows(sec.table.headers || [], sec.table.rows || []);
      if (normalized.headers.length > 0 && normalized.rows.length > 0) {
        table = {
          caption: sec.table.caption?.trim() || undefined,
          headers: normalized.headers,
          rows: normalized.rows,
        };
      }
    }

    const image =
      sec.image && (sec.image.dataUrl || safeHttpUrl(sec.image.imageUrl) || safeHttpUrl(sec.image.thumbnailUrl))
        ? {
            dataUrl: sec.image.dataUrl,
            imageUrl: safeHttpUrl(sec.image.imageUrl) || undefined,
            thumbnailUrl: safeHttpUrl(sec.image.thumbnailUrl) || undefined,
            caption: sec.image.caption?.trim() || undefined,
            sourceUrl: safeHttpUrl(sec.image.sourceUrl) || undefined,
          }
        : undefined;

    const hasContent =
      heading ||
      paragraphs.length > 0 ||
      (bullets && bullets.length > 0) ||
      (orderedList && orderedList.length > 0) ||
      quote ||
      callout ||
      table ||
      image ||
      (hyperlinks && hyperlinks.length > 0);

    if (!hasContent) {
      warnings.push(`Skipped empty section #${idx + 1}.`);
      return;
    }

    const level: 1 | 2 | 3 = sec.level === 2 ? 2 : sec.level === 3 ? 3 : 1;

    normalizedSections.push({
      id: sec.id || `sec_${idx + 1}`,
      heading,
      subheading: sec.subheading?.trim() || undefined,
      level,
      body,
      paragraphs,
      bullets: bullets && bullets.length > 0 ? bullets : undefined,
      orderedList: orderedList && orderedList.length > 0 ? orderedList : undefined,
      quote,
      callout,
      hyperlinks: hyperlinks && hyperlinks.length > 0 ? hyperlinks : undefined,
      footnotes: footnotes && footnotes.length > 0 ? footnotes : undefined,
      pageBreakBefore: Boolean(sec.pageBreakBefore),
      imageQuery: sec.imageQuery,
      table,
      chart: sec.chart,
      image,
    });
  });

  if (normalizedSections.length === 0) {
    errors.push('Document must contain at least one section with content.');
  }

  const normalizedDoc: DocumentSpec = {
    title,
    subtitle: raw.subtitle?.trim() || undefined,
    author: raw.hideLunaBranding && raw.author && /luna/i.test(raw.author) ? undefined : raw.author?.trim() || undefined,
    organization: raw.organization?.trim() || undefined,
    date: raw.date?.trim() || new Date().toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    language,
    docType: raw.docType?.trim() || tpl.name,
    template: tpl.id,
    pageSize,
    fontFamily,
    fontSize,
    includeCoverPage: raw.includeCoverPage ?? tpl.includeCoverByDefault,
    includeTableOfContents: raw.includeTableOfContents ?? (tpl.includeTocByDefault && normalizedSections.length >= 4),
    showPageBorders: raw.showPageBorders ?? tpl.showPageBordersByDefault,
    executiveSummary: raw.executiveSummary?.trim() || undefined,
    hideLunaBranding: Boolean(raw.hideLunaBranding),
    sections: normalizedSections,
    sources: Array.isArray(raw.sources)
      ? raw.sources
          .map((s) => {
            const url = safeHttpUrl(s?.uri);
            return url ? { title: String(s?.title || url).trim(), uri: url } : null;
          })
          .filter((s): s is { title: string; uri: string } => Boolean(s))
      : undefined,
  };

  return {
    valid: errors.length === 0,
    warnings,
    errors,
    document: normalizedDoc,
  };
}
