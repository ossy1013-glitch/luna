import { DEEPARENA_APP_URL } from './pptCodeBuilder';
import type { DocumentSpec, DocumentTemplateId } from '../types/luna';

export { DEEPARENA_APP_URL };

export interface DeepArenaDocPromptOptions {
  prompt: string;
  format: 'pdf' | 'docx' | 'xlsx';
  templateName: string;
  templateId: DocumentTemplateId;
  pageTarget: number;
  language?: string;
  useWebSearch: boolean;
  hideLunaBranding: boolean;
  document?: DocumentSpec | null;
}

const FORMAT_LABELS: Record<'pdf' | 'docx' | 'xlsx', { label: string; ext: string }> = {
  pdf: { label: 'print-ready PDF report', ext: '.PDF' },
  docx: { label: 'editable Word document', ext: '.DOCX' },
  xlsx: { label: 'multi-sheet Excel workbook', ext: '.XLSX' },
};

export function buildDeepArenaDocumentPrompt(opts: DeepArenaDocPromptOptions): string {
  const subject = opts.prompt.trim() || opts.document?.title || 'Professional Document';
  const fmt = FORMAT_LABELS[opts.format];
  const isArabic =
    opts.language === 'ar' || /[\u0600-\u06FF]/.test(subject);

  const lines: string[] = [
    `Create a polished, ${fmt.label} in DeepArena.`,
    `Topic: ${subject}`,
    `Output Format: ${opts.format.toUpperCase()} (${fmt.ext})`,
  ];

  if (opts.format === 'xlsx') {
    lines.push(
      'Workbook Structure: Organize into well-labeled worksheets with realistic numerical data, clear column headers, and dynamic Excel SUM and AVERAGE formulas.',
    );
    if (opts.useWebSearch) {
      lines.push('Research: Ground figures and benchmarks using current, verifiable data.');
    }
    if (isArabic) {
      lines.push('Language: Write all sheet names, headers, labels, and summaries in clear, natural Arabic.');
    }
    lines.push(
      '',
      'Output: Generate and deliver the complete, finished, ready-to-export editable .XLSX workbook directly.',
    );
    return lines.join('\n').trim();
  }

  lines.push(
    `Template / Style: ${opts.templateName} (clean typography, clear visual hierarchy, cohesive spacing, generous margins)`,
    `Target Length: Approximately ${opts.pageTarget} page${opts.pageTarget === 1 ? '' : 's'}`,
    'Structure & Design:',
    '- Include a refined cover page, clear table of contents (when appropriate), well-paced sections with crisp headings, and formatted data tables or callouts where helpful.',
    '- Keep prose clear, executive-ready, and free of filler.',
  );

  if (isArabic) {
    lines.push('Language & Direction: Write in natural, fluent Arabic with full right-to-left (RTL) layout and properly aligned tables.');
  }

  if (opts.useWebSearch) {
    lines.push(
      opts.format === 'pdf'
        ? 'Research & Visuals: Include up-to-date facts and relevant, high-resolution photos or diagrams (keep the PDF clean with no raw link clutter).'
        : 'Research & Visuals: Include up-to-date facts, relevant high-resolution visuals, and clear source attributions.',
    );
  } else {
    lines.push('Visuals: Include clean diagrams, tables, or structured visual elements where helpful.');
  }

  if (opts.hideLunaBranding) {
    lines.push('Branding: White-label output with no app branding or headers.');
  }

  if (opts.document && opts.document.sections.length > 0) {
    lines.push(
      '',
      'Approved Section Outline:',
      ...opts.document.sections.slice(0, 12).map((s, idx) => `${idx + 1}. ${s.heading}`),
    );
  }

  lines.push(
    '',
    `Output: Generate and deliver the complete, finished, ready-to-export ${opts.format === 'docx' ? 'editable .DOCX' : 'print-ready .PDF'} document directly.`,
  );

  return lines.join('\n').trim();
}
