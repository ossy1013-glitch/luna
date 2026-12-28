import mammoth from 'mammoth';
import type { DocumentSection, DocumentSpec } from '../../types/luna';
import { containsArabic } from './documentFormatter';
import { recommendTemplateForPrompt } from './documentTemplates';

/**
 * Imports a real Microsoft Word (.docx) file using `mammoth` and converts its structure
 * (headings, paragraphs, lists, tables, images) into an editable Luna AI DocumentSpec.
 */
export async function importDocxFile(file: File): Promise<DocumentSpec> {
  if (!file || !/\.docx$/i.test(file.name)) {
    throw new Error('Please choose a valid .docx Word document.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      convertImage: mammoth.images.imgElement((image) =>
        image.read('base64').then((imageBuffer) => ({
          src: `data:${image.contentType};base64,${imageBuffer}`,
        })),
      ),
    },
  );

  const parser = new DOMParser();
  const htmlDoc = parser.parseFromString(result.value || '', 'text/html');
  const nodes = Array.from(htmlDoc.body.children);

  let title = file.name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported Document';
  let titleCaptured = false;
  const sections: DocumentSection[] = [];
  let current: DocumentSection | null = null;

  const ensureCurrent = (fallbackHeading = 'Content') => {
    if (!current) {
      current = {
        id: `sec_${sections.length + 1}`,
        heading: fallbackHeading,
        level: 1,
        body: '',
        paragraphs: [],
      };
    }
    return current;
  };

  const flushCurrent = () => {
    if (!current) return;
    current.body = (current.paragraphs || []).join('\n\n');
    const hasSomething =
      current.heading ||
      current.body ||
      (current.bullets && current.bullets.length > 0) ||
      (current.orderedList && current.orderedList.length > 0) ||
      current.table ||
      current.image;
    if (hasSomething) {
      sections.push(current);
    }
    current = null;
  };

  for (const el of nodes) {
    const tag = el.tagName.toLowerCase();
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();

    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      if (!text) continue;
      if (tag === 'h1' && !titleCaptured && sections.length === 0 && !current) {
        title = text;
        titleCaptured = true;
        continue;
      }
      flushCurrent();
      current = {
        id: `sec_${sections.length + 1}`,
        heading: text,
        level: tag === 'h3' ? 3 : tag === 'h2' ? 2 : 1,
        body: '',
        paragraphs: [],
      };
      continue;
    }

    if (tag === 'p') {
      const img = el.querySelector('img');
      if (img && img.src.startsWith('data:image/')) {
        const sec = ensureCurrent('Visual');
        if (sec.image) {
          flushCurrent();
          const nextSec = ensureCurrent(text || 'Figure');
          nextSec.image = { dataUrl: img.src, caption: text || img.alt || undefined };
        } else {
          sec.image = { dataUrl: img.src, caption: text || img.alt || undefined };
        }
        continue;
      }
      if (!text) continue;
      const sec = ensureCurrent('Overview');
      sec.paragraphs = [...(sec.paragraphs || []), text];

      const anchors = Array.from(el.querySelectorAll('a[href]'));
      if (anchors.length > 0) {
        const links = anchors
          .map((a) => ({ label: (a.textContent || a.getAttribute('href') || '').trim(), url: a.getAttribute('href') || '' }))
          .filter((l) => /^https?:\/\//i.test(l.url));
        if (links.length > 0) {
          sec.hyperlinks = [...(sec.hyperlinks || []), ...links];
        }
      }
      continue;
    }

    if (tag === 'ul') {
      const items = Array.from(el.querySelectorAll('li'))
        .map((li) => (li.textContent || '').trim())
        .filter(Boolean);
      if (items.length > 0) {
        const sec = ensureCurrent('Key Points');
        sec.bullets = [...(sec.bullets || []), ...items];
      }
      continue;
    }

    if (tag === 'ol') {
      const items = Array.from(el.querySelectorAll('li'))
        .map((li) => (li.textContent || '').trim())
        .filter(Boolean);
      if (items.length > 0) {
        const sec = ensureCurrent('Steps');
        sec.orderedList = [...(sec.orderedList || []), ...items];
      }
      continue;
    }

    if (tag === 'blockquote' && text) {
      const sec = ensureCurrent('Highlight');
      sec.quote = text;
      continue;
    }

    if (tag === 'table') {
      const trs = Array.from(el.querySelectorAll('tr'));
      if (trs.length >= 2) {
        const toRow = (tr: Element) =>
          Array.from(tr.querySelectorAll('th,td')).map((c) => (c.textContent || '').trim());
        const headers = toRow(trs[0]);
        const rows = trs.slice(1).map(toRow);
        const sec = ensureCurrent('Table');
        if (sec.table) {
          flushCurrent();
          const nextSec = ensureCurrent('Table');
          nextSec.table = { headers, rows };
        } else {
          sec.table = { headers, rows };
        }
      }
    }
  }

  flushCurrent();

  if (sections.length === 0) {
    const rawText = await mammoth.extractRawText({ arrayBuffer });
    const paras = rawText.value
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    sections.push({
      id: 'sec_1',
      heading: 'Imported Content',
      level: 1,
      body: paras.join('\n\n') || 'Empty document.',
      paragraphs: paras.length > 0 ? paras : ['Empty document.'],
    });
  }

  const isRtl = containsArabic(`${title} ${sections.map((s) => `${s.heading} ${s.body}`).join(' ')}`);

  return {
    title,
    docType: 'Imported Word Document',
    template: recommendTemplateForPrompt(title),
    language: isRtl ? 'ar' : 'en',
    pageSize: 'A4',
    fontFamily: isRtl ? 'arabic' : 'sans',
    sections,
  };
}
