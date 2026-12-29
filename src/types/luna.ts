export type WorkspaceMode =
  | 'chat'
  | 'arena'
  | 'models'
  | 'images'
  | 'data'
  | 'api'
  | 'research'
  | 'planning'
  | 'humanizer'
  | 'python'
  | 'documents'
  | 'presentations'
  | 'science'
  | 'quran'
  | 'files'
  | 'promo';

export type ThemeMode = 'dark' | 'light' | 'system';

export type LanguageCode = 'en' | 'ar' | 'fr' | 'es' | 'de' | 'zh' | 'ja' | 'hi' | 'pt';

export type ThinkingDepth = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export interface GeneratedChatFile {
  format: 'pdf' | 'docx' | 'pptx';
  filename: string;
  title: string;
  sizeBytes: number;
  summary: string;
  sources?: Citation[];
  modelUsed?: string;
  documentSpec?: DocumentSpec;
  presentationSpec?: PresentationSpec;
  presentationId?: string;
  exportUrl?: string;
  googlePresentationId?: string;
  googleSlidesUrl?: string;
}

export interface UserPreferences {
  theme: ThemeMode;
  language: LanguageCode;
  defaultModel: string;
  responseStyle: 'balanced' | 'concise' | 'detailed' | 'technical';
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  voiceSpeed: number;
  notificationsEnabled: boolean;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: 'user' | 'admin';
  preferences: UserPreferences;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Citation {
  title: string;
  uri: string;
}

export interface ChatAttachment {
  name: string;
  mimeType: string;
  size: number;
  base64Data?: string;
  textContent?: string;
}

export type PptWorkflowProvider = 'slidespeak' | 'deeparena';

export interface PptWorkflowState {
  stage: 'choose-provider' | 'generating-script' | 'awaiting-approval' | 'building' | 'completed' | 'error';
  topic: string;
  slideCount: number;
  theme: PresentationSpec['theme'];
  provider?: PptWorkflowProvider;
  scriptText?: string;
  presentationSpec?: PresentationSpec;
  slideSpeakConfigured?: boolean;
  externalUrl?: string;
  statusNote?: string;
  error?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  userId?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoningSummary?: string;
  model?: string;
  requestedModel?: string;
  fallbackReason?: string;
  parentMessageId?: string;
  citations?: Citation[];
  attachments?: Array<{ name: string; mimeType: string; size: number }>;
  generatedFile?: GeneratedChatFile;
  pptWorkflow?: PptWorkflowState;
  createdAt: number | unknown;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  mode: WorkspaceMode;
  model: string;
  language: string;
  pinned: boolean;
  messageCount: number;
  lastMessagePreview: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlanTask {
  id: string;
  title: string;
  description: string;
  tool: string;
  dependsOn: string[];
  status: 'pending' | 'running' | 'completed' | 'failed';
  output?: string;
  citations?: Citation[];
  error?: string;
}

export interface ExecutionPlan {
  id: string;
  userId?: string;
  title: string;
  objective: string;
  reasoningSummary?: string;
  requirements?: string[];
  status: 'draft' | 'approved' | 'executing' | 'completed' | 'failed';
  tasks: PlanTask[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectFile {
  id: string;
  projectId: string;
  userId?: string;
  path: string;
  language: string;
  content: string;
  updatedAt?: unknown;
}

export interface CodingProject {
  id: string;
  userId?: string;
  name: string;
  description: string;
  framework: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SiteFile {
  path: string;
  language: 'html' | 'css' | 'javascript' | 'json' | 'text';
  content: string;
}

export interface PublishedSite {
  slug: string;
  userId?: string;
  title: string;
  description: string;
  customDomain?: string;
  siteType?: string;
  files: SiteFile[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DocumentTemplateId =
  | 'business-report'
  | 'academic-assignment'
  | 'research-paper'
  | 'modern-minimalist'
  | 'executive-report'
  | 'cv-resume'
  | 'project-proposal'
  | 'meeting-report'
  | 'school-assignment'
  | 'presentation-notes';

export type DocumentPageSize = 'A4' | 'LETTER';

export type DocumentFontFamily = 'sans' | 'serif' | 'arabic';

export interface DocumentHyperlink {
  label: string;
  url: string;
}

export interface DocumentTable {
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface DocumentSection {
  id?: string;
  heading: string;
  subheading?: string;
  level?: 1 | 2 | 3;
  body: string;
  paragraphs?: string[];
  bullets?: string[];
  orderedList?: string[];
  quote?: string;
  callout?: {
    title?: string;
    text: string;
  };
  hyperlinks?: DocumentHyperlink[];
  footnotes?: string[];
  pageBreakBefore?: boolean;
  imageQuery?: string;
  table?: DocumentTable;
  chart?: {
    title: string;
    labels: string[];
    values: number[];
    unit?: string;
  };
  image?: {
    imageUrl?: string;
    thumbnailUrl?: string;
    dataUrl?: string;
    caption?: string;
    sourceUrl?: string;
  };
}

export interface DocumentSpec {
  title: string;
  subtitle?: string;
  author?: string;
  organization?: string;
  date?: string;
  language?: string;
  docType?: string;
  template?: DocumentTemplateId;
  pageSize?: DocumentPageSize;
  fontFamily?: DocumentFontFamily;
  fontSize?: number;
  includeCoverPage?: boolean;
  includeTableOfContents?: boolean;
  showPageBorders?: boolean;
  executiveSummary?: string;
  hideLunaBranding?: boolean;
  sections: DocumentSection[];
  sources?: Citation[];
}

export interface SpreadsheetSpec {
  title: string;
  sheets: Array<{
    name: string;
    columns: string[];
    rows: Array<Array<string | number>>;
    summaryFormulaLabel?: string;
  }>;
}

export interface SlideSpec {
  id: string;
  layout: 'cover' | 'agenda' | 'two-column' | 'comparison' | 'timeline' | 'chart-data' | 'metrics' | 'conclusion';
  title: string;
  subtitle?: string;
  bullets?: string[];
  leftTitle?: string;
  leftPoints?: string[];
  rightTitle?: string;
  rightPoints?: string[];
  metrics?: Array<{ label: string; value: string; note?: string }>;
  chart?: {
    title: string;
    type: 'bar' | 'line' | 'pie';
    labels: string[];
    values: number[];
  };
  visualNote?: string;
  imageDataUrl?: string;
  imageCaption?: string;
  speakerNotes?: string;
}

export interface PresentationSpec {
  title: string;
  subtitle?: string;
  audience?: string;
  objective?: string;
  theme: 'corporate' | 'academic' | 'minimalist' | 'modern' | 'creative' | 'educational' | 'scientific';
  language?: string;
  slides: SlideSpec[];
  sources?: Citation[];
  googlePresentationId?: string;
  googleSlidesUrl?: string;
}

export interface GeneratedArtifact {
  id: string;
  userId?: string;
  type: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'research' | 'image' | 'website';
  title: string;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt?: unknown;
  updatedAt?: unknown;
}
