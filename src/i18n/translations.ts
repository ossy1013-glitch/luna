import type { LanguageCode } from '../types/luna';

export interface LanguageOption {
  code: LanguageCode;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}

export const LANGUAGES: LanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', dir: 'ltr' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', dir: 'rtl' },
  { code: 'fr', label: 'French', nativeLabel: 'Français', dir: 'ltr' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', dir: 'ltr' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', dir: 'ltr' },
  { code: 'zh', label: 'Chinese', nativeLabel: '中文', dir: 'ltr' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語', dir: 'ltr' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', dir: 'ltr' },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português', dir: 'ltr' },
];

type TranslationKeys = {
  tagline: string;
  newChat: string;
  searchConversations: string;
  pinnedChats: string;
  recentChats: string;
  aiTools: string;
  moreTools: string;
  tools: string;
  pinChat: string;
  unpinChat: string;
  helpful: string;
  notHelpful: string;
  aiChat: string;
  deepResearch: string;
  planningMode: string;
  codingAgent: string;
  websiteBuilder: string;
  documentStudio: string;
  presentationStudio: string;
  imageStudio: string;
  fileAnalysis: string;
  promoStudio: string;
  settings: string;
  adminDashboard: string;
  signIn: string;
  signOut: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  shortcutChat: string;
  shortcutResearch: string;
  shortcutApp: string;
  shortcutPresentation: string;
  shortcutDocument: string;
  shortcutFile: string;
  composerPlaceholder: string;
  send: string;
  stop: string;
  voiceAssistant: string;
  webSearch: string;
  noConversations: string;
  profile: string;
  theme: string;
  language: string;
};

const EN: TranslationKeys = {
  tagline: 'Intelligence Without Limits.',
  newChat: 'New Chat',
  searchConversations: 'Search conversations...',
  pinnedChats: 'Pinned',
  recentChats: 'History',
  aiTools: 'Tools',
  moreTools: 'More Tools',
  tools: 'Tools',
  pinChat: 'Pin conversation',
  unpinChat: 'Unpin conversation',
  helpful: 'Helpful',
  notHelpful: 'Not helpful',
  aiChat: 'AI Chat',
  deepResearch: 'Web Research',
  planningMode: 'Task Planner',
  codingAgent: 'Coding Assistant',
  websiteBuilder: 'Website Builder',
  documentStudio: 'Document Generator',
  presentationStudio: 'Presentation Studio',
  imageStudio: 'Image Generation',
  fileAnalysis: 'File Analysis',
  promoStudio: 'Ad Video & Growth',
  settings: 'Settings',
  adminDashboard: 'Owner Console',
  signIn: 'Sign In',
  signOut: 'Sign Out',
  welcomeTitle: 'What can I help you with?',
  welcomeSubtitle: 'Ask a question, write and debug code, research the web, or generate files.',
  shortcutChat: 'Analyze & explain',
  shortcutResearch: 'Web Research',
  shortcutApp: 'Coding Assistant',
  shortcutPresentation: 'Presentation Studio',
  shortcutDocument: 'Document Generator',
  shortcutFile: 'File Analysis',
  composerPlaceholder: 'Message LUNA AI...',
  send: 'Send',
  stop: 'Stop',
  voiceAssistant: 'Voice Assistant',
  webSearch: 'Web Search',
  noConversations: 'No conversations yet',
  profile: 'User Profile',
  theme: 'Theme',
  language: 'Language',
};

const AR: TranslationKeys = {
  tagline: 'ذكاء بلا حدود.',
  newChat: 'محادثة جديدة',
  searchConversations: 'ابحث في المحادثات...',
  pinnedChats: 'المثبتة',
  recentChats: 'المحادثات الأخيرة',
  aiTools: 'أدوات الذكاء الاصطناعي',
  moreTools: 'المزيد من الأدوات',
  tools: 'الأدوات',
  pinChat: 'تثبيت المحادثة',
  unpinChat: 'إلغاء التثبيت',
  helpful: 'مفيد',
  notHelpful: 'غير مفيد',
  aiChat: 'الدردشة الذكية',
  deepResearch: 'بحث الويب',
  planningMode: 'وضع التخطيط',
  codingAgent: 'مساعد البرمجة',
  websiteBuilder: 'منشئ المواقع',
  documentStudio: 'مولّد المستندات',
  presentationStudio: 'استوديو العروض',
  imageStudio: 'توليد الصور',
  fileAnalysis: 'تحليل الملفات',
  promoStudio: 'فيديو الإعلان والتسويق',
  settings: 'الإعدادات',
  adminDashboard: 'لوحة المالك',
  signIn: 'تسجيل الدخول',
  signOut: 'تسجيل الخروج',
  welcomeTitle: 'كيف يمكن لـ LUNA مساعدتك اليوم؟',
  welcomeSubtitle: 'اطرح سؤالاً، اكتب البرمجيات، ابحث في الويب، أو أنشئ مستندات احترافية.',
  shortcutChat: 'تحليل وشرح',
  shortcutResearch: 'بحث الويب',
  shortcutApp: 'مساعد البرمجة',
  shortcutPresentation: 'استوديو العروض',
  shortcutDocument: 'مولّد المستندات',
  shortcutFile: 'تحليل الملفات',
  composerPlaceholder: 'أرسل رسالة إلى LUNA AI...',
  send: 'إرسال',
  stop: 'إيقاف',
  voiceAssistant: 'المساعد الصوتي',
  webSearch: 'بحث الويب',
  noConversations: 'لا توجد محادثات بعد',
  profile: 'الملف الشخصي',
  theme: 'المظهر',
  language: 'اللغة',
};

const FR: TranslationKeys = {
  ...EN,
  tagline: 'Intelligence sans limites.',
  newChat: 'Nouvelle discussion',
  searchConversations: 'Rechercher...',
  recentChats: 'Discussions récentes',
  aiChat: 'Chat IA',
  deepResearch: 'Recherche approfondie',
  planningMode: 'Mode Planification',
  codingAgent: 'Agent de Code',
  websiteBuilder: 'Créateur de Sites',
  documentStudio: 'Studio Documents',
  presentationStudio: 'Studio Présentations',
  imageStudio: 'Studio Images',
  fileAnalysis: 'Analyse de fichiers',
  settings: 'Paramètres',
  signIn: 'Connexion',
  signOut: 'Déconnexion',
  welcomeTitle: 'Bienvenue sur LUNA AI',
  welcomeSubtitle: 'Un espace intelligent unifié. Des possibilités illimitées.',
  shortcutChat: 'Démarrer une conversation',
  shortcutResearch: 'Rechercher un sujet',
  shortcutApp: 'Construire une application',
  shortcutPresentation: 'Créer une présentation',
  shortcutDocument: 'Générer un document',
  shortcutFile: 'Analyser un fichier',
  composerPlaceholder: 'Demandez anything à LUNA AI, joignez des fichiers...',
  send: 'Envoyer',
  stop: 'Arrêter',
  voiceAssistant: 'Assistant vocal',
  webSearch: 'Recherche Web',
};

const ES: TranslationKeys = {
  ...EN,
  tagline: 'Inteligencia sin límites.',
  newChat: 'Nueva conversación',
  searchConversations: 'Buscar conversaciones...',
  recentChats: 'Chats recientes',
  aiChat: 'Chat IA',
  deepResearch: 'Investigación profunda',
  planningMode: 'Modo Planificación',
  codingAgent: 'Agente de Código',
  documentStudio: 'Estudio de Documentos',
  presentationStudio: 'Estudio de Presentaciones',
  imageStudio: 'Estudio de Imágenes',
  fileAnalysis: 'Análisis de Archivos',
  settings: 'Ajustes',
  signIn: 'Iniciar sesión',
  signOut: 'Cerrar sesión',
  welcomeTitle: 'Bienvenido a LUNA AI',
  welcomeSubtitle: 'Un espacio de trabajo inteligente. Posibilidades ilimitadas.',
  shortcutChat: 'Iniciar una conversación',
  shortcutResearch: 'Investigar un tema',
  shortcutApp: 'Crear una aplicación',
  shortcutPresentation: 'Crear una presentación',
  shortcutDocument: 'Generar un documento',
  shortcutFile: 'Analizar un archivo',
  composerPlaceholder: 'Pregunta lo que quieras a LUNA AI o adjunta archivos...',
  send: 'Enviar',
  stop: 'Detener',
  voiceAssistant: 'Asistente de voz',
  webSearch: 'Búsqueda web',
};

const DE: TranslationKeys = {
  ...EN,
  tagline: 'Intelligenz ohne Grenzen.',
  newChat: 'Neuer Chat',
  searchConversations: 'Unterhaltungen suchen...',
  recentChats: 'Letzte Chats',
  aiChat: 'KI-Chat',
  deepResearch: 'Tiefenrecherche',
  planningMode: 'Planungsmodus',
  codingAgent: 'Coding-Agent',
  documentStudio: 'Dokument-Studio',
  presentationStudio: 'Präsentations-Studio',
  imageStudio: 'Bild-Studio',
  fileAnalysis: 'Dateianalyse',
  settings: 'Einstellungen',
  signIn: 'Anmelden',
  signOut: 'Abmelden',
  welcomeTitle: 'Willkommen bei LUNA AI',
  welcomeSubtitle: 'Ein intelligenter Arbeitsbereich. Unbegrenzte Möglichkeiten.',
  shortcutChat: 'Gespräch beginnen',
  shortcutResearch: 'Thema recherchieren',
  shortcutApp: 'Anwendung entwickeln',
  shortcutPresentation: 'Präsentation erstellen',
  shortcutDocument: 'Dokument erzeugen',
  shortcutFile: 'Datei analysieren',
  composerPlaceholder: 'Fragen Sie LUNA AI etwas oder hängen Sie Dateien an...',
  send: 'Senden',
  stop: 'Stopp',
  voiceAssistant: 'Sprachassistent',
  webSearch: 'Websuche',
};

const ZH: TranslationKeys = {
  ...EN,
  tagline: '无限智能。',
  newChat: '新对话',
  searchConversations: '搜索对话...',
  recentChats: '最近对话',
  aiChat: 'AI 对话',
  deepResearch: '深度研究',
  planningMode: '规划模式',
  codingAgent: '编程助手',
  documentStudio: '文档工作室',
  presentationStudio: '演示文稿工作室',
  imageStudio: '图像工作室',
  fileAnalysis: '文件分析',
  settings: '设置',
  signIn: '登录',
  signOut: '退出登录',
  welcomeTitle: '欢迎使用 LUNA AI',
  welcomeSubtitle: '一个智能工作区，无限可能。',
  shortcutChat: '开始对话',
  shortcutResearch: '研究主题',
  shortcutApp: '构建应用',
  shortcutPresentation: '创建演示文稿',
  shortcutDocument: '生成文档',
  shortcutFile: '分析文件',
  composerPlaceholder: '向 LUNA AI 提问、上传文件或切换工具...',
  send: '发送',
  stop: '停止',
  voiceAssistant: '语音助手',
  webSearch: '网页搜索',
};

const JA: TranslationKeys = {
  ...EN,
  tagline: '限界のない知性。',
  newChat: '新しいチャット',
  searchConversations: '会話を検索...',
  recentChats: '最近のチャット',
  aiChat: 'AIチャット',
  deepResearch: 'ディープリサーチ',
  planningMode: 'プランニング',
  codingAgent: 'コーディングエージェント',
  documentStudio: 'ドキュメントスタジオ',
  presentationStudio: 'プレゼンスタジオ',
  imageStudio: '画像スタジオ',
  fileAnalysis: 'ファイル分析',
  settings: '設定',
  signIn: 'サインイン',
  signOut: 'サインアウト',
  welcomeTitle: 'LUNA AI へようこそ',
  welcomeSubtitle: 'ひとつの知的ワークスペース。無限の可能性。',
  shortcutChat: '会話を始める',
  shortcutResearch: 'トピックを調査する',
  shortcutApp: 'アプリを構築する',
  shortcutPresentation: 'プレゼンを作成する',
  shortcutDocument: 'ドキュメントを生成',
  shortcutFile: 'ファイルを分析する',
  composerPlaceholder: 'LUNA AI に質問する、ファイルを添付する...',
  send: '送信',
  stop: '停止',
  voiceAssistant: '音声アシスタント',
  webSearch: 'ウェブ検索',
};

const HI: TranslationKeys = {
  ...EN,
  tagline: 'सीमाओं से परे बुद्धिमत्ता।',
  newChat: 'नई चैट',
  searchConversations: 'बातचीत खोजें...',
  recentChats: 'हाल की चैट',
  aiChat: 'AI चैट',
  deepResearch: 'गहन शोध',
  planningMode: 'योजना मोड',
  codingAgent: 'कोडिंग एजेंट',
  documentStudio: 'दस्तावेज़ स्टूडियो',
  presentationStudio: 'प्रेज़ेंटेशन स्टूडियो',
  imageStudio: 'इमेज स्टूडियो',
  fileAnalysis: 'फ़ाइल विश्लेषण',
  settings: 'सेटिंग्स',
  signIn: 'साइन इन',
  signOut: 'साइन आउट',
  welcomeTitle: 'LUNA AI में आपका स्वागत है',
  welcomeSubtitle: 'एक बुद्धिमान कार्यक्षेत्र। असीमित संभावनाएँ।',
  shortcutChat: 'बातचीत शुरू करें',
  shortcutResearch: 'किसी विषय पर शोध करें',
  shortcutApp: 'एक एप्लिकेशन बनाएं',
  shortcutPresentation: 'प्रेज़ेंटेशन बनाएं',
  shortcutDocument: 'दस्तावेज़ जनरेट करें',
  shortcutFile: 'फ़ाइल का विश्लेषण करें',
  composerPlaceholder: 'LUNA AI से कुछ भी पूछें या फ़ाइल संलग्न करें...',
  send: 'भेजें',
  stop: 'रोकें',
  voiceAssistant: 'वॉयस असिस्टेंट',
  webSearch: 'वेब खोज',
};

const PT: TranslationKeys = {
  ...EN,
  tagline: 'Inteligência sem limites.',
  newChat: 'Nova conversa',
  searchConversations: 'Buscar conversas...',
  recentChats: 'Conversas recentes',
  aiChat: 'Chat IA',
  deepResearch: 'Pesquisa profunda',
  planningMode: 'Modo Planejamento',
  codingAgent: 'Agente de Código',
  documentStudio: 'Estúdio de Documentos',
  presentationStudio: 'Estúdio de Apresentações',
  imageStudio: 'Estúdio de Imagens',
  fileAnalysis: 'Análise de Arquivos',
  settings: 'Configurações',
  signIn: 'Entrar',
  signOut: 'Sair',
  welcomeTitle: 'Bem-vindo ao LUNA AI',
  welcomeSubtitle: 'Um espaço inteligente. Possibilidades ilimitadas.',
  shortcutChat: 'Iniciar uma conversa',
  shortcutResearch: 'Pesquisar um tema',
  shortcutApp: 'Construir um aplicativo',
  shortcutPresentation: 'Criar uma apresentação',
  shortcutDocument: 'Gerar um documento',
  shortcutFile: 'Analisar um arquivo',
  composerPlaceholder: 'Pergunte qualquer coisa ao LUNA AI ou anexe arquivos...',
  send: 'Enviar',
  stop: 'Parar',
  voiceAssistant: 'Assistente de voz',
  webSearch: 'Pesquisa na Web',
};

const DICTIONARIES: Record<LanguageCode, TranslationKeys> = {
  en: EN,
  ar: AR,
  fr: FR,
  es: ES,
  de: DE,
  zh: ZH,
  ja: JA,
  hi: HI,
  pt: PT,
};

export function t(lang: LanguageCode): TranslationKeys {
  return DICTIONARIES[lang] || EN;
}
