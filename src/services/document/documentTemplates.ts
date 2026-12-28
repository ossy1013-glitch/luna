import type { DocumentFontFamily, DocumentPageSize, DocumentTemplateId } from '../../types/luna';

export interface DocumentTemplateConfig {
  id: DocumentTemplateId;
  name: string;
  shortName: string;
  description: string;
  category: 'business' | 'academic' | 'career' | 'general';
  // Visual identity (6-digit hex without '#')
  primaryColor: string;
  accentColor: string;
  textColor: string;
  mutedColor: string;
  softBgColor: string;
  borderColor: string;
  coverStyle: 'editorial-band' | 'classic-frame' | 'minimal-rule' | 'executive-split' | 'cv-header' | 'academic-center';
  defaultFontFamily: DocumentFontFamily;
  wordLatinFont: string;
  wordArabicFont: string;
  pdfLatinFont: 'NotoSans' | 'NotoSerif';
  defaultFontSize: number; // pt
  titleSize: number; // pt
  h1Size: number; // pt
  h2Size: number; // pt
  h3Size: number; // pt
  lineHeight: number;
  marginPt: { top: number; right: number; bottom: number; left: number };
  marginTwips: { top: number; right: number; bottom: number; left: number };
  includeCoverByDefault: boolean;
  includeTocByDefault: boolean;
  showPageBordersByDefault: boolean;
  defaultPageSize: DocumentPageSize;
  badgeText: string;
}

const ptToTwips = (pt: number) => Math.round(pt * 20);

function makeMargins(top: number, right: number, bottom: number, left: number) {
  return {
    marginPt: { top, right, bottom, left },
    marginTwips: {
      top: ptToTwips(top),
      right: ptToTwips(right),
      bottom: ptToTwips(bottom),
      left: ptToTwips(left),
    },
  };
}

export const DOCUMENT_TEMPLATES: DocumentTemplateConfig[] = [
  {
    id: 'business-report',
    name: 'Professional Business Report',
    shortName: 'Business Report',
    description: 'Clean corporate hierarchy with executive summary callout, crisp tables, and accent rules.',
    category: 'business',
    primaryColor: '1E3A8A',
    accentColor: '2563EB',
    textColor: '0F172A',
    mutedColor: '475569',
    softBgColor: 'EFF6FF',
    borderColor: 'CBD5E1',
    coverStyle: 'editorial-band',
    defaultFontFamily: 'sans',
    wordLatinFont: 'Calibri',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSans',
    defaultFontSize: 10.5,
    titleSize: 28,
    h1Size: 16,
    h2Size: 13,
    h3Size: 11.5,
    lineHeight: 1.48,
    ...makeMargins(62, 56, 62, 56),
    includeCoverByDefault: true,
    includeTocByDefault: true,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'BUSINESS REPORT',
  },
  {
    id: 'academic-assignment',
    name: 'Academic Assignment',
    shortName: 'Academic',
    description: 'Formal serif typography, generous margins, structured headings, and clean academic cover.',
    category: 'academic',
    primaryColor: '1E293B',
    accentColor: '334155',
    textColor: '111827',
    mutedColor: '4B5563',
    softBgColor: 'F8FAFC',
    borderColor: 'CBD5E1',
    coverStyle: 'academic-center',
    defaultFontFamily: 'serif',
    wordLatinFont: 'Georgia',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSerif',
    defaultFontSize: 11,
    titleSize: 24,
    h1Size: 15,
    h2Size: 12.5,
    h3Size: 11.5,
    lineHeight: 1.55,
    ...makeMargins(72, 68, 72, 68),
    includeCoverByDefault: true,
    includeTocByDefault: false,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'ACADEMIC ASSIGNMENT',
  },
  {
    id: 'research-paper',
    name: 'Research Paper',
    shortName: 'Research Paper',
    description: 'Publication-grade serif paper layout with abstract card, numbered headings, tables, and citations.',
    category: 'academic',
    primaryColor: '0F172A',
    accentColor: '0369A1',
    textColor: '0F172A',
    mutedColor: '475569',
    softBgColor: 'F0F9FF',
    borderColor: 'CBD5E1',
    coverStyle: 'academic-center',
    defaultFontFamily: 'serif',
    wordLatinFont: 'Georgia',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSerif',
    defaultFontSize: 10.5,
    titleSize: 23,
    h1Size: 14.5,
    h2Size: 12,
    h3Size: 11,
    lineHeight: 1.52,
    ...makeMargins(66, 62, 66, 62),
    includeCoverByDefault: true,
    includeTocByDefault: true,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'RESEARCH PAPER',
  },
  {
    id: 'modern-minimalist',
    name: 'Modern Minimalist',
    shortName: 'Minimalist',
    description: 'Airy contemporary typography with refined slate ink, generous whitespace, and hairline dividers.',
    category: 'general',
    primaryColor: '111827',
    accentColor: '374151',
    textColor: '1F2937',
    mutedColor: '6B7280',
    softBgColor: 'F9FAFB',
    borderColor: 'E5E7EB',
    coverStyle: 'minimal-rule',
    defaultFontFamily: 'sans',
    wordLatinFont: 'Segoe UI',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSans',
    defaultFontSize: 10.5,
    titleSize: 30,
    h1Size: 16,
    h2Size: 12.5,
    h3Size: 11,
    lineHeight: 1.55,
    ...makeMargins(68, 64, 68, 64),
    includeCoverByDefault: false,
    includeTocByDefault: false,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'DOCUMENT',
  },
  {
    id: 'executive-report',
    name: 'Executive Report',
    shortName: 'Executive',
    description: 'High-impact navy split cover with board-ready summary box, metrics tables, and crisp page framing.',
    category: 'business',
    primaryColor: '0B192C',
    accentColor: '0F4C81',
    textColor: '0F172A',
    mutedColor: '475569',
    softBgColor: 'EEF4FA',
    borderColor: 'BFD0E2',
    coverStyle: 'executive-split',
    defaultFontFamily: 'sans',
    wordLatinFont: 'Calibri',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSans',
    defaultFontSize: 10.5,
    titleSize: 29,
    h1Size: 16.5,
    h2Size: 13,
    h3Size: 11.5,
    lineHeight: 1.48,
    ...makeMargins(60, 54, 60, 54),
    includeCoverByDefault: true,
    includeTocByDefault: true,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'EXECUTIVE BRIEF',
  },
  {
    id: 'cv-resume',
    name: 'Professional CV / Resume',
    shortName: 'CV / Resume',
    description: 'Compact single-flow resume layout with crisp accent header, tight spacing, and clear section rules.',
    category: 'career',
    primaryColor: '0F3D3E',
    accentColor: '0D7377',
    textColor: '111827',
    mutedColor: '4B5563',
    softBgColor: 'F0FDFA',
    borderColor: 'CCFBF1',
    coverStyle: 'cv-header',
    defaultFontFamily: 'sans',
    wordLatinFont: 'Calibri',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSans',
    defaultFontSize: 10,
    titleSize: 24,
    h1Size: 12.5,
    h2Size: 11,
    h3Size: 10.5,
    lineHeight: 1.38,
    ...makeMargins(42, 46, 42, 46),
    includeCoverByDefault: false,
    includeTocByDefault: false,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'CURRICULUM VITAE',
  },
  {
    id: 'project-proposal',
    name: 'Project Proposal',
    shortName: 'Proposal',
    description: 'Persuasive teal-indigo proposal layout for scope, milestones, deliverables, and budgets.',
    category: 'business',
    primaryColor: '134E4A',
    accentColor: '0F766E',
    textColor: '0F172A',
    mutedColor: '475569',
    softBgColor: 'F0FDFA',
    borderColor: '99F6E4',
    coverStyle: 'editorial-band',
    defaultFontFamily: 'sans',
    wordLatinFont: 'Calibri',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSans',
    defaultFontSize: 10.5,
    titleSize: 28,
    h1Size: 16,
    h2Size: 13,
    h3Size: 11.5,
    lineHeight: 1.48,
    ...makeMargins(60, 56, 60, 56),
    includeCoverByDefault: true,
    includeTocByDefault: true,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'PROJECT PROPOSAL',
  },
  {
    id: 'meeting-report',
    name: 'Meeting Report',
    shortName: 'Meeting',
    description: 'Structured agenda, decisions, action-items table, and next steps formatted for quick team sharing.',
    category: 'business',
    primaryColor: '312E81',
    accentColor: '4F46E5',
    textColor: '111827',
    mutedColor: '4B5563',
    softBgColor: 'EEF2FF',
    borderColor: 'C7D2FE',
    coverStyle: 'minimal-rule',
    defaultFontFamily: 'sans',
    wordLatinFont: 'Calibri',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSans',
    defaultFontSize: 10,
    titleSize: 22,
    h1Size: 14,
    h2Size: 12,
    h3Size: 10.5,
    lineHeight: 1.42,
    ...makeMargins(52, 50, 52, 50),
    includeCoverByDefault: false,
    includeTocByDefault: false,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'MEETING MINUTES',
  },
  {
    id: 'school-assignment',
    name: 'School Assignment',
    shortName: 'School',
    description: 'Clear student-friendly layout with classic page border option, readable spacing, and neat headings.',
    category: 'academic',
    primaryColor: '1D4ED8',
    accentColor: '2563EB',
    textColor: '1E293B',
    mutedColor: '475569',
    softBgColor: 'EFF6FF',
    borderColor: 'BFDBFE',
    coverStyle: 'classic-frame',
    defaultFontFamily: 'sans',
    wordLatinFont: 'Calibri',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSans',
    defaultFontSize: 11.5,
    titleSize: 25,
    h1Size: 15.5,
    h2Size: 13,
    h3Size: 11.5,
    lineHeight: 1.56,
    ...makeMargins(62, 58, 62, 58),
    includeCoverByDefault: true,
    includeTocByDefault: false,
    showPageBordersByDefault: true,
    defaultPageSize: 'A4',
    badgeText: 'SCHOOL ASSIGNMENT',
  },
  {
    id: 'presentation-notes',
    name: 'Presentation Notes',
    shortName: 'Notes',
    description: 'Scannable speaker notes & handout format with callout boxes, concise bullets, and clear pacing.',
    category: 'general',
    primaryColor: '3F3F46',
    accentColor: '7C3AED',
    textColor: '18181B',
    mutedColor: '52525B',
    softBgColor: 'F5F3FF',
    borderColor: 'DDD6FE',
    coverStyle: 'minimal-rule',
    defaultFontFamily: 'sans',
    wordLatinFont: 'Calibri',
    wordArabicFont: 'Arial',
    pdfLatinFont: 'NotoSans',
    defaultFontSize: 10.5,
    titleSize: 24,
    h1Size: 14.5,
    h2Size: 12,
    h3Size: 11,
    lineHeight: 1.46,
    ...makeMargins(54, 54, 54, 54),
    includeCoverByDefault: false,
    includeTocByDefault: false,
    showPageBordersByDefault: false,
    defaultPageSize: 'A4',
    badgeText: 'PRESENTATION NOTES',
  },
];

export const DOCUMENT_TEMPLATE_MAP: Record<DocumentTemplateId, DocumentTemplateConfig> =
  DOCUMENT_TEMPLATES.reduce(
    (acc, tpl) => {
      acc[tpl.id] = tpl;
      return acc;
    },
    {} as Record<DocumentTemplateId, DocumentTemplateConfig>,
  );

export function getTemplateConfig(id?: string): DocumentTemplateConfig {
  if (id && id in DOCUMENT_TEMPLATE_MAP) {
    return DOCUMENT_TEMPLATE_MAP[id as DocumentTemplateId];
  }
  return DOCUMENT_TEMPLATE_MAP['business-report'];
}

export function recommendTemplateForPrompt(prompt: string): DocumentTemplateId {
  const p = (prompt || '').toLowerCase();
  if (/\b(cv|resume|curriculum vitae|job application|career summary)\b|سيرة ذاتية|السي في/i.test(p)) {
    return 'cv-resume';
  }
  if (/\b(meeting|minutes|agenda|standup|sync notes|action items|debrief)\b|محضر اجتماع|اجتماع/i.test(p)) {
    return 'meeting-report';
  }
  if (/\b(proposal|bid|rfp|sow|scope of work|client pitch|partnership offer)\b|مقترح مشروع|عرض مشروع/i.test(p)) {
    return 'project-proposal';
  }
  if (/\b(research paper|thesis|dissertation|literature review|journal|abstract|empirical|study paper)\b|بحث علمي|ورقة بحثية|أطروحة/i.test(p)) {
    return 'research-paper';
  }
  if (/\b(academic|essay|university|college|term paper|coursework|homework|assignment)\b|واجب جامعي|مقال أكاديمي/i.test(p)) {
    if (/\b(school|grade|class|high school|middle school|student|worksheet|homework)\b|مدرسة|صف|طالب/i.test(p)) {
      return 'school-assignment';
    }
    return 'academic-assignment';
  }
  if (/\b(school|grade|student|homework|classroom|lesson)\b|واجب مدرسي|مدرسة|درس/i.test(p)) {
    return 'school-assignment';
  }
  if (/\b(presentation notes|speaker notes|handout|talking points|keynote script|slide notes)\b|ملاحظات العرض|كلمة|إلقاء/i.test(p)) {
    return 'presentation-notes';
  }
  if (/\b(executive|board|c-suite|ceo|quarterly review|annual review|kpi summary|investor)\b|تقرير تنفيذي|مجلس الإدارة/i.test(p)) {
    return 'executive-report';
  }
  if (/\b(minimal|minimalist|simple|clean note|memo|one-pager|brief note)\b|بسيط|مذكرة|مختصر/i.test(p)) {
    return 'modern-minimalist';
  }
  return 'business-report';
}

export const DOCUMENT_FONT_OPTIONS: Array<{
  id: DocumentFontFamily;
  label: string;
  wordLatin: string;
  pdfLatin: 'NotoSans' | 'NotoSerif';
  previewStack: string;
}> = [
  {
    id: 'sans',
    label: 'Modern Sans (Calibri / Noto Sans)',
    wordLatin: 'Calibri',
    pdfLatin: 'NotoSans',
    previewStack: 'ui-sans-serif, system-ui, "Noto Sans", "Noto Sans Arabic", sans-serif',
  },
  {
    id: 'serif',
    label: 'Editorial Serif (Georgia / Noto Serif)',
    wordLatin: 'Georgia',
    pdfLatin: 'NotoSerif',
    previewStack: 'Georgia, "Noto Serif", "Noto Sans Arabic", serif',
  },
  {
    id: 'arabic',
    label: 'Arabic Editorial (Noto Sans Arabic)',
    wordLatin: 'Arial',
    pdfLatin: 'NotoSans',
    previewStack: '"Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif',
  },
];

export const PAGE_DIMENSIONS_PT: Record<DocumentPageSize, { width: number; height: number }> = {
  A4: { width: 595.28, height: 841.89 },
  LETTER: { width: 612, height: 792 },
};

export const PAGE_DIMENSIONS_TWIPS: Record<DocumentPageSize, { width: number; height: number }> = {
  A4: { width: 11906, height: 16838 },
  LETTER: { width: 12240, height: 15840 },
};
