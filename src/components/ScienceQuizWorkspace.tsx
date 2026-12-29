import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  FlaskConical,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface ScienceTopic {
  id: number;
  slug: string;
  yearLevel: number;
  stageLabel: string;
  framework: string;
  strand: string;
  unitCode: string;
  unitTitle: string;
  subtopics: string[];
  keyConcepts: string[];
  learningObjectives: string;
  isCustom: boolean;
}

interface ScienceQuizQuestion {
  id: string;
  number: number;
  type: 'mcq' | 'short' | 'true-false' | 'fill-blank';
  strand: string;
  unitTitle: string;
  marks: number;
  question: string;
  options?: string[];
  answer: string;
  explanation: string;
}

interface ScienceQuizRecord {
  id: number;
  publicId: string;
  title: string;
  yearLevel: number;
  framework: string;
  schoolName?: string | null;
  strands: string[];
  topicIds: number[];
  difficulty: string;
  questionCount: number;
  totalMarks: number;
  includeAnswerKey: boolean;
  questions: ScienceQuizQuestion[];
  createdAt: string;
}

type QuestionTypeOption = 'mcq' | 'short' | 'true-false' | 'fill-blank';

const YEAR_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STRAND_OPTIONS = ['all', 'Biology', 'Chemistry', 'Physics', 'Earth & Space'] as const;
const QUESTION_TYPES: Array<{ id: QuestionTypeOption; label: string }> = [
  { id: 'mcq', label: 'Multiple Choice' },
  { id: 'short', label: 'Short Answer' },
  { id: 'true-false', label: 'True / False' },
  { id: 'fill-blank', label: 'Fill in the Blank' },
];

export function ScienceQuizWorkspace() {
  const [tab, setTab] = useState<'build' | 'database' | 'saved'>('build');
  const [topics, setTopics] = useState<ScienceTopic[]>([]);
  const [yearCounts, setYearCounts] = useState<Record<number, number>>({});
  const [quizzes, setQuizzes] = useState<ScienceQuizRecord[]>([]);
  const [loadingTopics, setLoadingTopics] = useState(true);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);

  // Filters
  const [selectedYear, setSelectedYear] = useState<number | 'all'>(8);
  const [selectedStrand, setSelectedStrand] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTopicIds, setSelectedTopicIds] = useState<number[]>([]);

  // Quiz Builder Controls
  const [quizTitle, setQuizTitle] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard' | 'mixed'>('medium');
  const [questionCount, setQuestionCount] = useState(10);
  const [questionTypes, setQuestionTypes] = useState<QuestionTypeOption[]>(['mcq', 'short']);
  const [extraInstructions, setExtraInstructions] = useState('');
  const [generating, setGenerating] = useState(false);
  const [exportingMode, setExportingMode] = useState<'student' | 'full' | 'answer-key' | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<ScienceQuizRecord | null>(null);
  const [showAnswersInPreview, setShowAnswersInPreview] = useState(true);

  // Add Custom Topic Form
  const [showAddTopic, setShowAddTopic] = useState(false);
  const [newYear, setNewYear] = useState(8);
  const [newStrand, setNewStrand] = useState('Biology');
  const [newCode, setNewCode] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newSubtopics, setNewSubtopics] = useState('');
  const [newConcepts, setNewConcepts] = useState('');
  const [newObjectives, setNewObjectives] = useState('');
  const [savingTopic, setSavingTopic] = useState(false);

  // Import Test PDF / Worksheet state
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importYear, setImportYear] = useState(8);
  const [importMode, setImportMode] = useState<'extract' | 'adapt'>('adapt');
  const [importMaxQuestions, setImportMaxQuestions] = useState(15);
  const [importTitle, setImportTitle] = useState('');
  const [importSaveAsTopic, setImportSaveAsTopic] = useState(true);
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState('');

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fetchTopics = async () => {
    setLoadingTopics(true);
    try {
      const res = await fetch('/api/science/topics');
      const data = (await res.json().catch(() => ({}))) as {
        topics?: ScienceTopic[];
        yearCounts?: Record<number, number>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load curriculum database.');
      setTopics(Array.isArray(data.topics) ? data.topics : []);
      setYearCounts(data.yearCounts || {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load curriculum database.');
    } finally {
      setLoadingTopics(false);
    }
  };

  const fetchQuizzes = async () => {
    setLoadingQuizzes(true);
    try {
      const res = await fetch('/api/science/quizzes');
      const data = (await res.json().catch(() => ({}))) as { quizzes?: ScienceQuizRecord[] };
      if (res.ok && Array.isArray(data.quizzes)) {
        setQuizzes(data.quizzes);
      }
    } catch {
      // ignore transient list failure
    } finally {
      setLoadingQuizzes(false);
    }
  };

  useEffect(() => {
    void fetchTopics();
    void fetchQuizzes();
  }, []);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return topics.filter((t) => {
      if (selectedYear !== 'all' && t.yearLevel !== selectedYear) return false;
      if (selectedStrand !== 'all' && t.strand !== selectedStrand) return false;
      if (q) {
        const hay = [
          t.unitTitle,
          t.unitCode,
          t.framework,
          t.strand,
          t.stageLabel,
          t.learningObjectives,
          ...(t.subtopics || []),
          ...(t.keyConcepts || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [topics, selectedYear, selectedStrand, searchQuery]);

  const toggleTopic = (id: number) => {
    setSelectedTopicIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const selectAllFiltered = () => {
    const ids = filteredTopics.map((t) => t.id);
    setSelectedTopicIds((prev) => Array.from(new Set([...prev, ...ids])));
  };

  const toggleQuestionType = (type: QuestionTypeOption) => {
    setQuestionTypes((prev) => {
      if (prev.includes(type)) {
        return prev.length > 1 ? prev.filter((x) => x !== type) : prev;
      }
      return [...prev, type];
    });
  };

  const handleGenerateQuiz = async () => {
    setError('');
    setNotice('');
    if (selectedTopicIds.length === 0 && selectedYear === 'all') {
      setError('Select a year level or at least one unit to generate a quiz.');
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch('/api/science/quizzes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          yearLevel: selectedYear === 'all' ? undefined : selectedYear,
          topicIds: selectedTopicIds,
          difficulty,
          questionCount,
          questionTypes,
          title: quizTitle.trim() || undefined,
          schoolName: schoolName.trim() || undefined,
          includeAnswerKey: true,
          extraInstructions: extraInstructions.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        quiz?: ScienceQuizRecord;
        error?: string;
      };
      if (!res.ok || !data.quiz) {
        throw new Error(data.error || 'Failed to generate quiz.');
      }
      setActiveQuiz(data.quiz);
      setQuizzes((prev) => [data.quiz!, ...prev.filter((q) => q.publicId !== data.quiz!.publicId)]);
      setNotice(`Generated "${data.quiz.title}" (${data.quiz.questionCount} questions, ${data.quiz.totalMarks} marks) and saved to database.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate quiz.');
    } finally {
      setGenerating(false);
    }
  };

  const handleExportPdf = async (
    quiz: ScienceQuizRecord,
    mode: 'student' | 'full' | 'answer-key',
  ) => {
    setError('');
    setExportingMode(mode);
    try {
      const res = await fetch('/api/science/quizzes/export-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicId: quiz.publicId,
          mode,
          quiz: {
            title: quiz.title,
            yearLevel: quiz.yearLevel,
            framework: quiz.framework,
            schoolName: quiz.schoolName,
            difficulty: quiz.difficulty,
            strands: quiz.strands,
            questions: quiz.questions,
          },
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'PDF export failed.');
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const match = cd.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || `cambridge-science-y${quiz.yearLevel}-${mode}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Downloaded ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExportingMode(null);
    }
  };

  const handleUpdateQuestion = (
    idx: number,
    patch: Partial<ScienceQuizQuestion>,
  ) => {
    if (!activeQuiz) return;
    const nextQuestions = activeQuiz.questions.map((q, i) =>
      i === idx ? { ...q, ...patch } : q,
    );
    const totalMarks = nextQuestions.reduce((acc, q) => acc + (Number(q.marks) || 1), 0);
    setActiveQuiz({ ...activeQuiz, questions: nextQuestions, totalMarks });
  };

  const handleAddTopic = async () => {
    if (!newTitle.trim()) {
      setError('Please enter a unit title.');
      return;
    }
    setSavingTopic(true);
    setError('');
    try {
      const res = await fetch('/api/science/topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          yearLevel: newYear,
          strand: newStrand,
          unitCode: newCode.trim() || undefined,
          unitTitle: newTitle.trim(),
          subtopics: newSubtopics,
          keyConcepts: newConcepts,
          learningObjectives: newObjectives.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { topic?: ScienceTopic; error?: string };
      if (!res.ok || !data.topic) throw new Error(data.error || 'Could not add unit.');
      setShowAddTopic(false);
      setNewCode('');
      setNewTitle('');
      setNewSubtopics('');
      setNewConcepts('');
      setNewObjectives('');
      setNotice(`Added "${data.topic.unitTitle}" to Year ${data.topic.yearLevel} database.`);
      await fetchTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add unit.');
    } finally {
      setSavingTopic(false);
    }
  };

  const handleDeleteCustomTopic = async (id: number) => {
    try {
      const res = await fetch(`/api/science/topics/${id}`, { method: 'DELETE' });
      if (!res.ok) return;
      setSelectedTopicIds((prev) => prev.filter((x) => x !== id));
      await fetchTopics();
    } catch {
      // ignore
    }
  };

  const handleDeleteQuiz = async (publicId: string) => {
    try {
      const res = await fetch(`/api/science/quizzes/${encodeURIComponent(publicId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return;
      setQuizzes((prev) => prev.filter((q) => q.publicId !== publicId));
      if (activeQuiz?.publicId === publicId) setActiveQuiz(null);
    } catch {
      // ignore
    }
  };

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const idx = reader.result.indexOf(',');
          resolve(idx >= 0 ? reader.result.slice(idx + 1) : reader.result);
        } else {
          reject(new Error('Could not read file.'));
        }
      };
      reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
      reader.readAsDataURL(file);
    });

  const handleImportFiles = async () => {
    if (importFiles.length === 0 || importing) return;
    setError('');
    setNotice('');
    setImporting(true);
    let lastQuiz: ScienceQuizRecord | null = null;
    let importedCount = 0;
    let failedCount = 0;
    let lastErr = '';

    try {
      for (let i = 0; i < importFiles.length; i++) {
        const file = importFiles[i];
        setImportStatus(`Processing ${i + 1} of ${importFiles.length}: ${file.name}...`);
        try {
          const base64Data = await readFileAsBase64(file);
          const res = await fetch('/api/science/quizzes/import-file', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: file.name,
              mimeType: file.type,
              base64Data,
              yearLevel: importYear,
              title: importFiles.length === 1 && importTitle.trim() ? importTitle.trim() : undefined,
              schoolName: schoolName.trim() || undefined,
              maxQuestions: importMaxQuestions,
              mode: importMode,
              saveAsTopic: importSaveAsTopic,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            quiz?: ScienceQuizRecord;
            error?: string;
          };
          if (!res.ok || !data.quiz) {
            throw new Error(data.error || `Failed to import ${file.name}`);
          }
          lastQuiz = data.quiz;
          importedCount++;
          setQuizzes((prev) => [data.quiz!, ...prev.filter((q) => q.publicId !== data.quiz!.publicId)]);
        } catch (err) {
          failedCount++;
          lastErr = err instanceof Error ? err.message : `Failed to import ${file.name}`;
        }
      }

      if (lastQuiz) {
        setActiveQuiz(lastQuiz);
        setTab('build');
        setSelectedYear(lastQuiz.yearLevel);
      }
      if (importSaveAsTopic && importedCount > 0) {
        await fetchTopics();
      }
      setImportFiles([]);
      setImportTitle('');
      if (importedCount > 0) {
        setShowImportPanel(false);
        setNotice(
          `Imported ${importedCount} file${importedCount === 1 ? '' : 's'} into your Science Quizzes database${
            failedCount > 0 ? ` (${failedCount} failed: ${lastErr})` : '.'
          }`,
        );
      } else {
        setError(lastErr || 'Could not import the selected file(s).');
      }
    } finally {
      setImporting(false);
      setImportStatus('');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 bg-[#F8FAFC] dark:bg-[#0E1016]">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
              <FlaskConical className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
                Cambridge Science Quiz Studio
              </h1>
              <p className="mt-0.5 text-sm text-[#64748B] dark:text-[#94A3B8]">
                Curriculum database for Years 1–11 (detailed Years 8 &amp; 9 booklets) — generate exam-style quizzes and download printable PDFs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setImportYear(typeof selectedYear === 'number' ? selectedYear : 8);
                setShowImportPanel((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#2563EB]/50 bg-[#EFF6FF] dark:bg-[#172033] text-[#1D4ED8] dark:text-[#93C5FD] hover:border-[#2563EB] text-xs font-semibold transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Test PDF</span>
            </button>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#EEF2F6] dark:bg-[#1C202B] border border-[#E2E8F0] dark:border-[#2A3042]">
              {(
                [
                  { id: 'build', label: 'Build Quiz', icon: Sparkles },
                  { id: 'database', label: `Database (${topics.length})`, icon: Database },
                  { id: 'saved', label: `Saved (${quizzes.length})`, icon: BookOpen },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      tab === item.id
                        ? 'bg-[#2563EB] text-white shadow-2xs'
                        : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Upload Test PDF / Worksheet Panel */}
        {showImportPanel && (
          <div className="rounded-2xl border border-[#2563EB]/35 bg-white dark:bg-[#141720] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  Upload Test PDF, Worksheet, or Images
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  Upload one or multiple files you have permission to use (.pdf, .docx, .png, .jpg, .webp, .txt — up to 15 MB each). Saved straight to your database for editing and PDF export.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportPanel(false)}
                aria-label="Close upload panel"
                className="p-1.5 rounded-lg text-[#64748B] hover:bg-black/5 dark:hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block rounded-xl border-2 border-dashed border-[#93C5FD] dark:border-[#2563EB]/50 bg-[#EFF6FF]/60 dark:bg-[#172033]/50 p-5 text-center cursor-pointer hover:border-[#2563EB] transition-colors">
              <input
                type="file"
                multiple
                accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.txt,.md"
                className="hidden"
                onChange={(e) => {
                  const list = Array.from(e.target.files || []);
                  if (list.length > 0) setImportFiles(list);
                  e.target.value = '';
                }}
              />
              <Upload className="w-5 h-5 mx-auto text-[#2563EB] mb-1.5" />
              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                {importFiles.length > 0
                  ? `${importFiles.length} file${importFiles.length === 1 ? '' : 's'} selected`
                  : 'Click to select PDF / DOCX / image files (batch supported)'}
              </div>
              {importFiles.length > 0 && (
                <div className="mt-1.5 flex flex-wrap justify-center gap-1.5">
                  {importFiles.map((f, i) => (
                    <span
                      key={`${f.name}-${i}`}
                      className="px-2 py-0.5 rounded bg-white dark:bg-[#0E1016] border border-[#BFDBFE] dark:border-[#2563EB]/40 text-[11px] text-[#1D4ED8] dark:text-[#93C5FD]"
                    >
                      {f.name}
                    </span>
                  ))}
                </div>
              )}
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">Year Level</span>
                <select
                  value={importYear}
                  onChange={(e) => setImportYear(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                >
                  {YEAR_OPTIONS.map((yr) => (
                    <option key={yr} value={yr}>
                      Year {yr}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">Mode</span>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'extract' | 'adapt')}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                >
                  <option value="adapt">Adapt new practice questions</option>
                  <option value="extract">Extract questions as written</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">Max Questions / File</span>
                <select
                  value={importMaxQuestions}
                  onChange={(e) => setImportMaxQuestions(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                >
                  {[10, 15, 20, 25, 30].map((n) => (
                    <option key={n} value={n}>
                      Up to {n}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">Custom Title (single file)</span>
                <input
                  type="text"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  placeholder="Auto from filename"
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[#475569] dark:text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={importSaveAsTopic}
                  onChange={(e) => setImportSaveAsTopic(e.target.checked)}
                  className="accent-[#2563EB]"
                />
                <span>Also save extracted topics to Curriculum Database</span>
              </label>

              <div className="flex items-center gap-2">
                {importing && importStatus && (
                  <span className="text-xs text-[#2563EB] inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {importStatus}
                  </span>
                )}
                <button
                  type="button"
                  disabled={importFiles.length === 0 || importing}
                  onClick={() => void handleImportFiles()}
                  className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>{importing ? 'Importing...' : `Import ${importFiles.length || ''} File${importFiles.length === 1 ? '' : 's'}`}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Status Messages */}
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-300">
            {error}
          </div>
        )}
        {notice && !error && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Year Pills (shared on Build + Database) */}
        {(tab === 'build' || tab === 'database') && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedYear('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                selectedYear === 'all'
                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                  : 'bg-white dark:bg-[#141720] border-[#E2E8F0] dark:border-[#2A3042] text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB]'
              }`}
            >
              All Years ({topics.length})
            </button>
            {YEAR_OPTIONS.map((yr) => {
              const highlight = yr === 8 || yr === 9;
              return (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(yr)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    selectedYear === yr
                      ? 'bg-[#2563EB] border-[#2563EB] text-white'
                      : highlight
                        ? 'bg-[#EFF6FF] dark:bg-[#172033] border-[#93C5FD] dark:border-[#2563EB]/50 text-[#1D4ED8] dark:text-[#93C5FD] hover:border-[#2563EB]'
                        : 'bg-white dark:bg-[#141720] border-[#E2E8F0] dark:border-[#2A3042] text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB]'
                  }`}
                >
                  Y{yr} {yearCounts[yr] ? `(${yearCounts[yr]})` : ''}
                </button>
              );
            })}
          </div>
        )}

        {/* TAB 1: BUILD QUIZ */}
        {tab === 'build' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Topic Selector */}
            <div className="lg:col-span-7 rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    1. Pick Units from Database
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {selectedTopicIds.length > 0
                      ? `${selectedTopicIds.length} unit${selectedTopicIds.length === 1 ? '' : 's'} selected`
                      : selectedYear === 'all'
                        ? 'Choose a year or pick specific units below'
                        : `Leave empty to include all Year ${selectedYear} units`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selectAllFiltered}
                    className="text-xs font-medium text-[#2563EB] hover:underline"
                  >
                    Select Shown
                  </button>
                  {selectedTopicIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTopicIds([])}
                      className="text-xs font-medium text-[#64748B] hover:text-red-500"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search units, subtopics, or keywords..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-xs focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <select
                  value={selectedStrand}
                  onChange={(e) => setSelectedStrand(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-xs"
                >
                  {STRAND_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s === 'all' ? 'All Strands' : s}
                    </option>
                  ))}
                </select>
              </div>

              {loadingTopics ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading Cambridge Science database...</span>
                </div>
              ) : filteredTopics.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#64748B]">
                  No units match your filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[460px] overflow-y-auto pr-1">
                  {filteredTopics.map((topic) => {
                    const checked = selectedTopicIds.includes(topic.id);
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => toggleTopic(topic.id)}
                        className={`text-start rounded-xl border p-3 transition-colors space-y-1.5 ${
                          checked
                            ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#172033]'
                            : 'border-[#E2E8F0] dark:border-[#242938] bg-[#F8FAFC] dark:bg-[#0E1016] hover:border-[#2563EB]/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#2563EB]">
                            Y{topic.yearLevel} · {topic.strand} · {topic.unitCode}
                          </div>
                          <div
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                                : 'border-[#CBD5E1] dark:border-[#3A4256]'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </div>
                        </div>
                        <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] leading-snug">
                          {topic.unitTitle}
                        </div>
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] line-clamp-2">
                          {(topic.subtopics || []).slice(0, 3).join(' · ')}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Quiz Settings */}
            <div className="lg:col-span-5 rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-4 sm:p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                2. Quiz &amp; PDF Settings
              </h2>

              <div className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">Quiz Title (optional)</span>
                  <input
                    type="text"
                    value={quizTitle}
                    onChange={(e) => setQuizTitle(e.target.value)}
                    placeholder={
                      selectedYear === 'all'
                        ? 'e.g. Cambridge Science Revision Quiz'
                        : `e.g. Year ${selectedYear} Science Checkpoint Quiz`
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] focus:outline-none focus:border-[#2563EB]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">School / Class Header (optional)</span>
                  <input
                    type="text"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="e.g. International Academy - Grade 8B"
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] focus:outline-none focus:border-[#2563EB]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">Questions</span>
                    <select
                      value={questionCount}
                      onChange={(e) => setQuestionCount(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                    >
                      {[5, 8, 10, 12, 15, 20, 25, 30].map((n) => (
                        <option key={n} value={n}>
                          {n} questions
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">Difficulty</span>
                    <select
                      value={difficulty}
                      onChange={(e) =>
                        setDifficulty(e.target.value as 'easy' | 'medium' | 'hard' | 'mixed')
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                    >
                      <option value="easy">Easy (Core)</option>
                      <option value="medium">Medium (Standard)</option>
                      <option value="hard">Hard (Checkpoint / Challenge)</option>
                      <option value="mixed">Mixed Progression</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-1.5">
                  <span className="font-medium text-[#475569] dark:text-[#CBD5E1] block">Question Types</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {QUESTION_TYPES.map((qt) => {
                      const active = questionTypes.includes(qt.id);
                      return (
                        <button
                          key={qt.id}
                          type="button"
                          onClick={() => toggleQuestionType(qt.id)}
                          className={`px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors text-start flex items-center justify-between ${
                            active
                              ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#172033] text-[#1D4ED8] dark:text-[#93C5FD]'
                              : 'border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-[#64748B]'
                          }`}
                        >
                          <span>{qt.label}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">Extra Instructions (optional)</span>
                  <textarea
                    rows={2}
                    value={extraInstructions}
                    onChange={(e) => setExtraInstructions(e.target.value)}
                    placeholder="e.g. Include one calculation on pressure or density, and one word equation..."
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] focus:outline-none focus:border-[#2563EB]"
                  />
                </label>
              </div>

              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerateQuiz()}
                className="w-full py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating Quiz...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Generate Quiz &amp; Preview</span>
                  </>
                )}
              </button>
            </div>

            {/* Quiz Preview & PDF Export */}
            {activeQuiz && (
              <div className="lg:col-span-12 rounded-2xl border border-[#2563EB]/30 bg-white dark:bg-[#141720] overflow-hidden shadow-sm">
                <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-[#242938] flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC] dark:bg-[#10131B]">
                  <div>
                    <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      {activeQuiz.title}
                    </h3>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Year {activeQuiz.yearLevel} · {activeQuiz.framework} · {activeQuiz.questionCount} questions · {activeQuiz.totalMarks} marks total
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAnswersInPreview((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-medium"
                    >
                      {showAnswersInPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showAnswersInPreview ? 'Hide Answers' : 'Show Answers'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingMode !== null}
                      onClick={() => void handleExportPdf(activeQuiz, 'student')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#2563EB] text-[#2563EB] dark:text-[#93C5FD] hover:bg-[#2563EB]/10 text-xs font-semibold disabled:opacity-50"
                    >
                      {exportingMode === 'student' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>Student PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingMode !== null}
                      onClick={() => void handleExportPdf(activeQuiz, 'answer-key')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-600/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 text-xs font-semibold disabled:opacity-50"
                    >
                      {exportingMode === 'answer-key' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5" />
                      )}
                      <span>Answer Key PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingMode !== null}
                      onClick={() => void handleExportPdf(activeQuiz, 'full')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {exportingMode === 'full' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>Full Quiz + Key PDF</span>
                    </button>
                  </div>
                </div>

                <div className="p-4 sm:p-6 space-y-4">
                  {activeQuiz.questions.map((q, idx) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-[#F8FAFC] dark:bg-[#0E1016] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold uppercase text-[#2563EB]">
                          Q{q.number || idx + 1} · {q.strand} · {q.unitTitle}
                        </span>
                        <span className="font-semibold text-[#64748B] tabular-nums">
                          {q.type} · [{q.marks} mark{q.marks === 1 ? '' : 's'}]
                        </span>
                      </div>

                      <textarea
                        rows={2}
                        value={q.question}
                        onChange={(e) => handleUpdateQuestion(idx, { question: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
                      />

                      {q.type === 'mcq' && q.options && q.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                          {q.options.map((opt, oi) => (
                            <div
                              key={oi}
                              className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] text-[#334155] dark:text-[#CBD5E1]"
                            >
                              <strong className="mr-1.5 text-[#2563EB]">{String.fromCharCode(65 + oi)}.</strong>
                              {opt.replace(/^[A-D][).:\s]+/i, '').trim()}
                            </div>
                          ))}
                        </div>
                      )}

                      {showAnswersInPreview && (
                        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-1 text-xs">
                          <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                            Answer:{' '}
                            <input
                              type="text"
                              value={q.answer}
                              onChange={(e) => handleUpdateQuestion(idx, { answer: e.target.value })}
                              className="ml-1 px-2 py-0.5 rounded border border-emerald-500/30 bg-white dark:bg-[#141720] text-[#0F172A] dark:text-[#F1F5F9] font-normal w-full sm:w-auto min-w-[240px]"
                            />
                          </div>
                          {q.explanation && (
                            <p className="text-[#475569] dark:text-[#CBD5E1]">
                              {q.explanation}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CURRICULUM DATABASE */}
        {tab === 'database' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search curriculum units, concepts, or objectives..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowAddTopic((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Booklet Unit</span>
              </button>
            </div>

            {showAddTopic && (
              <div className="rounded-2xl border border-[#2563EB]/30 bg-white dark:bg-[#141720] p-5 space-y-3 text-xs">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  Add Custom Booklet Unit to Database
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={newYear}
                    onChange={(e) => setNewYear(Number(e.target.value))}
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                  >
                    {YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>
                        Year {yr}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newStrand}
                    onChange={(e) => setNewStrand(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                  >
                    {['Biology', 'Chemistry', 'Physics', 'Earth & Space'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="Unit code (e.g. S8-REV)"
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                  />
                </div>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Unit Title (e.g. Booklet Term 2: Moments and Pressure)"
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <textarea
                    rows={3}
                    value={newSubtopics}
                    onChange={(e) => setNewSubtopics(e.target.value)}
                    placeholder="Subtopics (one per line or comma-separated)"
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                  />
                  <textarea
                    rows={3}
                    value={newConcepts}
                    onChange={(e) => setNewConcepts(e.target.value)}
                    placeholder="Key concepts / formulas (one per line or comma-separated)"
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                  />
                </div>
                <textarea
                  rows={2}
                  value={newObjectives}
                  onChange={(e) => setNewObjectives(e.target.value)}
                  placeholder="Learning objectives / what to test in quizzes"
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016]"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddTopic(false)}
                    className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingTopic}
                    onClick={() => void handleAddTopic()}
                    className="px-4 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {savingTopic ? 'Saving...' : 'Save to Database'}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredTopics.map((topic) => (
                <div
                  key={topic.id}
                  className="rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase text-[#2563EB]">
                        {topic.stageLabel} · {topic.strand} · {topic.unitCode}
                      </div>
                      <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                        {topic.unitTitle}
                      </h3>
                      <div className="text-[11px] text-[#64748B]">{topic.framework}</div>
                    </div>
                    {topic.isCustom && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomTopic(topic.id)}
                        aria-label={`Delete ${topic.unitTitle}`}
                        className="p-1.5 text-[#64748B] hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {topic.subtopics?.length > 0 && (
                    <div className="text-xs text-[#334155] dark:text-[#CBD5E1]">
                      <span className="font-semibold">Topics:</span> {topic.subtopics.join(' • ')}
                    </div>
                  )}

                  {topic.keyConcepts?.length > 0 && (
                    <ul className="space-y-0.5 text-[11px] text-[#475569] dark:text-[#94A3B8] list-disc pl-4">
                      {topic.keyConcepts.slice(0, 4).map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  )}

                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] italic">
                    {topic.learningObjectives}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: SAVED QUIZZES */}
        {tab === 'saved' && (
          <div className="space-y-3">
            {loadingQuizzes ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading saved quizzes...</span>
              </div>
            ) : quizzes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#2A3042] py-12 text-center text-xs text-[#64748B]">
                No saved quizzes yet. Generate your first Cambridge Science quiz in the Build Quiz tab.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {quizzes.map((quiz) => (
                  <div
                    key={quiz.publicId}
                    className="rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-semibold uppercase text-[#2563EB]">
                          Year {quiz.yearLevel} · {quiz.difficulty} · {quiz.totalMarks} marks
                        </div>
                        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                          {quiz.title}
                        </h3>
                        <p className="text-[11px] text-[#64748B]">
                          {quiz.questionCount} questions · {(quiz.strands || []).join(', ')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteQuiz(quiz.publicId)}
                        aria-label={`Delete ${quiz.title}`}
                        className="p-1.5 text-[#64748B] hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveQuiz(quiz);
                          setTab('build');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] text-xs font-medium hover:border-[#2563EB]"
                      >
                        Open &amp; Edit
                      </button>
                      <button
                        type="button"
                        disabled={exportingMode !== null}
                        onClick={() => void handleExportPdf(quiz, 'student')}
                        className="px-3 py-1.5 rounded-lg border border-[#2563EB]/50 text-[#2563EB] dark:text-[#93C5FD] text-xs font-medium"
                      >
                        Student PDF
                      </button>
                      <button
                        type="button"
                        disabled={exportingMode !== null}
                        onClick={() => void handleExportPdf(quiz, 'full')}
                        className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-medium"
                      >
                        Full + Key PDF
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
