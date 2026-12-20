import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { triggerBlobDownload } from '../lib/exportHelper';
import {
  analyzePythonIssues,
  applyPythonFixes,
  extractWorkspaceSymbols,
  getClosestSuggestions,
  needsExternalPackages,
  type PyIssue,
  type PySuggestion,
} from '../lib/pythonAssist';
import type { LanguageCode } from '../types/luna';

interface PythonCompilerWorkspaceProps {
  language: LanguageCode;
}

interface PyFile {
  name: string;
  content: string;
}

interface ConsoleEntry {
  kind: 'stdout' | 'stderr' | 'info' | 'error';
  text: string;
}

interface CompileSummary {
  ok: boolean;
  filename: string;
  durationMs: number;
  pythonVersion?: string;
  astSummary?: {
    functions: string[];
    classes: string[];
    imports: string[];
    lines: number;
  };
  bytecode?: string;
  error?: string;
}

const STORAGE_KEY = 'luna_python_compiler_files_v1';
const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/';

const EXAMPLES: Array<{ id: string; label: string; stdin: string; files: PyFile[] }> = [
  {
    id: 'hello',
    label: 'Hello & Input',
    stdin: 'LUNA\n3\n',
    files: [
      {
        name: 'main.py',
        content: `# Welcome to LUNA Python Compiler (CPython 3.12 via WebAssembly)
name = input("Your name: ").strip() or "World"
count = int(input("Repeat count: ").strip() or "3")

print(f"Hello, {name}!")
for i in range(1, count + 1):
    squares = [n * n for n in range(1, i + 3)]
    print(f"Step {i}: squares = {squares}")
`,
      },
    ],
  },
  {
    id: 'algo',
    label: 'Algorithms',
    stdin: '',
    files: [
      {
        name: 'main.py',
        content: `def fibonacci(n: int) -> list[int]:
    seq = [0, 1]
    while len(seq) < n:
        seq.append(seq[-1] + seq[-2])
    return seq[:n]

def quicksort(arr: list[int]) -> list[int]:
    if len(arr) <= 1:
        return arr
    pivot = arr[len(arr) // 2]
    left = [x for x in arr if x < pivot]
    mid = [x for x in arr if x == pivot]
    right = [x for x in arr if x > pivot]
    return quicksort(left) + mid + quicksort(right)

print("Fibonacci(12):", fibonacci(12))
unsorted = [42, 7, 19, 3, 88, 12, 5, 29, 7]
print("Sorted:", quicksort(unsorted))
`,
      },
    ],
  },
  {
    id: 'multifile',
    label: 'Multi-file Import',
    stdin: '',
    files: [
      {
        name: 'main.py',
        content: `from stats_helper import summarize

scores = [78, 85, 92, 88, 95, 73, 91, 84]
report = summarize(scores)

print("=== Score Report ===")
for key, value in report.items():
    print(f"{key:>10}: {value}")
`,
      },
      {
        name: 'stats_helper.py',
        content: `import statistics

def summarize(values: list[float]) -> dict:
    return {
        "count": len(values),
        "min": min(values),
        "max": max(values),
        "mean": round(statistics.mean(values), 2),
        "median": round(statistics.median(values), 2),
        "stdev": round(statistics.stdev(values), 2) if len(values) > 1 else 0.0,
    }
`,
      },
    ],
  },
  {
    id: 'oop',
    label: 'Classes & JSON',
    stdin: '',
    files: [
      {
        name: 'main.py',
        content: `from dataclasses import dataclass, asdict
import json

@dataclass
class Task:
    title: str
    done: bool = False
    priority: int = 1

tasks = [
    Task("Design architecture", done=True, priority=1),
    Task("Write unit tests", done=False, priority=2),
    Task("Deploy to production", done=False, priority=1),
]

pending = [asdict(t) for t in tasks if not t.done]
print(json.dumps({"pending_count": len(pending), "tasks": pending}, indent=2))
`,
      },
    ],
  },
];

// Self-contained Pyodide Web Worker script (runs real CPython in a background thread so infinite loops can be killed cleanly)
const WORKER_SCRIPT = `
importScripts("${PYODIDE_INDEX_URL}pyodide.js");

let pyodide = null;
let readyPromise = null;

async function ensurePyodide() {
  if (pyodide) return pyodide;
  if (!readyPromise) {
    self.postMessage({ type: "status", status: "loading" });
    readyPromise = loadPyodide({ indexURL: "${PYODIDE_INDEX_URL}" }).then((py) => {
      pyodide = py;
      self.postMessage({ type: "status", status: "ready", version: py.version });
      return py;
    });
  }
  return readyPromise;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  try {
    const py = await ensurePyodide();

    if (msg.type === "warmup") {
      return;
    }

    const files = Array.isArray(msg.files) ? msg.files : [];
    const activeFile = String(msg.activeFile || "main.py");
    const activeContent = String(msg.code || "");
    const stdinText = String(msg.stdin || "");

    // Sync workspace files into Pyodide virtual filesystem so cross-file imports work
    try {
      const existing = py.FS.readdir("/home/pyodide");
      for (const name of existing) {
        if (name.endsWith(".py")) {
          try { py.FS.unlink("/home/pyodide/" + name); } catch (_) {}
        }
      }
    } catch (_) {}

    for (const f of files) {
      const safeName = String(f.name || "").replace(/[^a-zA-Z0-9._-]/g, "");
      if (safeName && safeName.endsWith(".py")) {
        py.FS.writeFile("/home/pyodide/" + safeName, String(f.content || ""));
      }
    }
    py.runPython("import importlib; importlib.invalidate_caches()");

    if (msg.type === "compile") {
      const started = performance.now();
      py.globals.set("__luna_src__", activeContent);
      py.globals.set("__luna_file__", activeFile);
      const resultJson = await py.runPythonAsync(\`
import ast, dis, io, json, sys, traceback
src = __luna_src__
fname = __luna_file__
try:
    code_obj = compile(src, fname, "exec")
    tree = ast.parse(src, fname)
    funcs = [n.name for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]
    classes = [n.name for n in ast.walk(tree) if isinstance(n, ast.ClassDef)]
    imports = []
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            imports.extend([a.name for a in n.names])
        elif isinstance(n, ast.ImportFrom) and n.module:
            imports.append(n.module)
    buf = io.StringIO()
    old_stdout = sys.stdout
    sys.stdout = buf
    try:
        dis.dis(code_obj)
    finally:
        sys.stdout = old_stdout
    res = {
        "ok": True,
        "pythonVersion": sys.version.split()[0],
        "astSummary": {
            "functions": funcs[:30],
            "classes": classes[:30],
            "imports": list(dict.fromkeys(imports))[:30],
            "lines": len(src.splitlines()),
        },
        "bytecode": buf.getvalue()[:12000],
    }
except SyntaxError as e:
    res = {
        "ok": False,
        "error": f"SyntaxError in {fname} (line {e.lineno}, col {e.offset}): {e.msg}" + chr(10) + (e.text or ""),
    }
except Exception:
    res = {"ok": False, "error": traceback.format_exc()}
json.dumps(res)
\`);
      const parsed = JSON.parse(resultJson);
      self.postMessage({
        type: "compiled",
        durationMs: Math.round(performance.now() - started),
        filename: activeFile,
        ...parsed,
      });
      return;
    }

    if (msg.type === "run") {
      self.postMessage({ type: "status", status: "running" });

      // Only scan/load external packages when non-stdlib third-party imports exist (huge speed boost!)
      if (msg.checkPackages) {
        try {
          await py.loadPackagesFromImports(activeContent, {
            messageCallback: (m) => self.postMessage({ type: "info", text: m }),
          });
        } catch (pkgErr) {
          self.postMessage({ type: "info", text: "Note: " + String(pkgErr) });
        }
      }

      // Remove stale cached modules for workspace files so edits take effect immediately
      const moduleNames = files
        .map((f) => String(f.name || "").replace(/\\.py$/i, ""))
        .filter(Boolean);
      py.globals.set("__luna_mods__", py.toPy(moduleNames));
      py.runPython(\`
import sys
for _m in list(__luna_mods__):
    if _m in sys.modules:
        del sys.modules[_m]
\`);

      py.setStdout({
        batched: (line) => self.postMessage({ type: "stdout", text: line }),
      });
      py.setStderr({
        batched: (line) => self.postMessage({ type: "stderr", text: line }),
      });

      py.globals.set("__luna_src__", activeContent);
      py.globals.set("__luna_file__", activeFile);
      py.globals.set("__luna_stdin__", stdinText);

      const started = performance.now();
      let ok = true;
      let errText = "";

      try {
        await py.runPythonAsync(\`
import io, sys, traceback
sys.path.insert(0, "/home/pyodide") if "/home/pyodide" not in sys.path else None
_old_stdin = sys.stdin
sys.stdin = io.StringIO(__luna_stdin__)
try:
    _compiled = compile(__luna_src__, __luna_file__, "exec")
    _ns = {"__name__": "__main__", "__file__": __luna_file__}
    exec(_compiled, _ns)
finally:
    sys.stdin = _old_stdin
\`);
      } catch (runErr) {
        ok = false;
        errText = String(runErr && runErr.message ? runErr.message : runErr);
      }

      self.postMessage({
        type: "done",
        ok,
        error: errText || undefined,
        durationMs: Math.round(performance.now() - started),
      });
    }
  } catch (err) {
    self.postMessage({
      type: "done",
      ok: false,
      error: String(err && err.message ? err.message : err),
      durationMs: 0,
    });
  }
};
`;

function loadSavedFiles(): PyFile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((f) => f && f.name)) {
        return parsed.map((f) => ({ name: String(f.name), content: String(f.content || '') }));
      }
    }
  } catch {
    // Ignore storage errors
  }
  return EXAMPLES[0].files.map((f) => ({ ...f }));
}

export function PythonCompilerWorkspace({ language }: PythonCompilerWorkspaceProps) {
  const isAr = language === 'ar';

  const [files, setFiles] = useState<PyFile[]>(() => loadSavedFiles());
  const [activeFile, setActiveFile] = useState<string>(() => loadSavedFiles()[0]?.name || 'main.py');
  const [stdinText, setStdinText] = useState<string>(EXAMPLES[0].stdin);
  const [rightTab, setRightTab] = useState<'output' | 'stdin' | 'bytecode'>('output');

  const [engineState, setEngineState] = useState<'idle' | 'loading' | 'ready' | 'running'>('idle');
  const [pythonVersion, setPythonVersion] = useState<string>('3.12');
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);
  const [lastRunStatus, setLastRunStatus] = useState<{ ok: boolean; durationMs: number } | null>(null);
  const [compileSummary, setCompileSummary] = useState<CompileSummary | null>(null);
  const [copied, setCopied] = useState(false);

  const [addingFile, setAddingFile] = useState(false);
  const [newFileName, setNewFileName] = useState('');

  // mBlock-style autocomplete popup state
  const [suggestions, setSuggestions] = useState<PySuggestion[]>([]);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
  const [suggestionPos, setSuggestionPos] = useState<{ top: number; left: number } | null>(null);
  const [activeWordRange, setActiveWordRange] = useState<{ start: number; end: number } | null>(null);

  // Grammarly-style mistake review & ask-before-auto-correct state
  const [ignoredIssueIds, setIgnoredIssueIds] = useState<Set<string>>(() => new Set());
  const [showReviewPanel, setShowReviewPanel] = useState(false);
  const [pendingAction, setPendingAction] = useState<'run' | 'compile' | null>(null);
  const [selectedFixIds, setSelectedFixIds] = useState<Set<string>>(() => new Set());

  const workerRef = useRef<Worker | null>(null);
  const workerUrlRef = useRef<string | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLPreElement | null>(null);

  const currentFile = useMemo(
    () => files.find((f) => f.name === activeFile) || files[0],
    [files, activeFile],
  );

  const lineNumbers = useMemo(() => {
    const count = (currentFile?.content || '').split('\n').length;
    return Array.from({ length: Math.max(1, count) }, (_, i) => String(i + 1)).join('\n');
  }, [currentFile?.content]);

  const workspaceSymbols = useMemo(() => extractWorkspaceSymbols(files), [files]);

  const allIssues = useMemo(
    () => analyzePythonIssues(currentFile?.content || '', workspaceSymbols),
    [currentFile?.content, workspaceSymbols],
  );

  const activeIssues = useMemo(
    () => allIssues.filter((issue) => !ignoredIssueIds.has(`${currentFile?.name || ''}:${issue.id}`)),
    [allIssues, ignoredIssueIds, currentFile?.name],
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(files));
    } catch {
      // Ignore quota errors
    }
  }, [files]);

  const disposeWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    if (workerUrlRef.current) {
      URL.revokeObjectURL(workerUrlRef.current);
      workerUrlRef.current = null;
    }
  }, []);

  const ensureWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;
    const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    workerUrlRef.current = url;
    const worker = new Worker(url);

    worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.type === 'status') {
        if (msg.status === 'loading') setEngineState('loading');
        if (msg.status === 'ready') {
          if (msg.version) setPythonVersion(String(msg.version));
          setEngineState('ready');
        }
        if (msg.status === 'running') setEngineState('running');
      } else if (msg.type === 'stdout') {
        setConsoleLogs((prev) => [...prev, { kind: 'stdout', text: String(msg.text ?? '') }]);
      } else if (msg.type === 'stderr') {
        setConsoleLogs((prev) => [...prev, { kind: 'stderr', text: String(msg.text ?? '') }]);
      } else if (msg.type === 'info') {
        setConsoleLogs((prev) => [...prev, { kind: 'info', text: String(msg.text ?? '') }]);
      } else if (msg.type === 'compiled') {
        setEngineState('ready');
        setCompileSummary({
          ok: Boolean(msg.ok),
          filename: String(msg.filename || 'main.py'),
          durationMs: Number(msg.durationMs || 0),
          pythonVersion: msg.pythonVersion,
          astSummary: msg.astSummary,
          bytecode: msg.bytecode,
          error: msg.error,
        });
        setRightTab('bytecode');
        if (!msg.ok && msg.error) {
          setConsoleLogs((prev) => [...prev, { kind: 'error', text: String(msg.error) }]);
        }
      } else if (msg.type === 'done') {
        setEngineState('ready');
        setLastRunStatus({ ok: Boolean(msg.ok), durationMs: Number(msg.durationMs || 0) });
        if (!msg.ok && msg.error) {
          setConsoleLogs((prev) => [...prev, { kind: 'error', text: String(msg.error) }]);
        }
      }
    };

    worker.onerror = (err) => {
      setEngineState('idle');
      setConsoleLogs((prev) => [
        ...prev,
        { kind: 'error', text: err.message || 'Python runtime failed to load.' },
      ]);
    };

    workerRef.current = worker;
    return worker;
  }, []);

  // Pre-warm Pyodide immediately in the background when opening the Python Compiler so Run feels instant
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const worker = ensureWorker();
      worker.postMessage({ type: 'warmup' });
    }, 120);
    return () => {
      window.clearTimeout(timer);
      disposeWorker();
    };
  }, [disposeWorker, ensureWorker]);

  const executeRunNow = useCallback(
    (codeOverride?: string) => {
      if (!currentFile) return;
      const codeToRun = codeOverride !== undefined ? codeOverride : currentFile.content;
      const nextFiles =
        codeOverride !== undefined
          ? files.map((f) => (f.name === currentFile.name ? { ...f, content: codeOverride } : f))
          : files;
      setRightTab('output');
      setConsoleLogs([]);
      setLastRunStatus(null);
      setSuggestions([]);
      const worker = ensureWorker();
      if (engineState === 'idle') setEngineState('loading');
      else setEngineState('running');
      worker.postMessage({
        type: 'run',
        files: nextFiles,
        activeFile: currentFile.name,
        code: codeToRun,
        stdin: stdinText,
        checkPackages: needsExternalPackages(codeToRun, nextFiles),
      });
    },
    [currentFile, engineState, ensureWorker, files, stdinText],
  );

  const executeCompileNow = useCallback(
    (codeOverride?: string) => {
      if (!currentFile) return;
      const codeToCheck = codeOverride !== undefined ? codeOverride : currentFile.content;
      const nextFiles =
        codeOverride !== undefined
          ? files.map((f) => (f.name === currentFile.name ? { ...f, content: codeOverride } : f))
          : files;
      setCompileSummary(null);
      const worker = ensureWorker();
      if (engineState === 'idle') setEngineState('loading');
      worker.postMessage({
        type: 'compile',
        files: nextFiles,
        activeFile: currentFile.name,
        code: codeToCheck,
      });
    },
    [currentFile, engineState, ensureWorker, files],
  );

  const handleRun = useCallback(() => {
    if (!currentFile) return;
    if (activeIssues.length > 0) {
      setSelectedFixIds(new Set(activeIssues.filter((i) => i.applyFix).map((i) => i.id)));
      setPendingAction('run');
      return;
    }
    executeRunNow();
  }, [activeIssues, currentFile, executeRunNow]);

  const handleCompileCheck = useCallback(() => {
    if (!currentFile) return;
    if (activeIssues.length > 0) {
      setSelectedFixIds(new Set(activeIssues.filter((i) => i.applyFix).map((i) => i.id)));
      setPendingAction('compile');
      return;
    }
    executeCompileNow();
  }, [activeIssues, currentFile, executeCompileNow]);

  const handleAcceptSingleIssue = useCallback(
    (issue: PyIssue) => {
      if (!currentFile || !issue.applyFix) return;
      setFiles((prev) =>
        prev.map((f) => (f.name === currentFile.name ? { ...f, content: issue.applyFix!(f.content) } : f)),
      );
      editorRef.current?.focus();
    },
    [currentFile],
  );

  const handleIgnoreSingleIssue = useCallback(
    (issue: PyIssue) => {
      if (!currentFile) return;
      const key = `${currentFile.name}:${issue.id}`;
      setIgnoredIssueIds((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    },
    [currentFile],
  );

  const handleAcceptAllIssues = useCallback(() => {
    if (!currentFile) return;
    const fixable = activeIssues.filter((i) => i.applyFix);
    if (fixable.length === 0) return;
    const updated = applyPythonFixes(currentFile.content, fixable);
    setFiles((prev) => prev.map((f) => (f.name === currentFile.name ? { ...f, content: updated } : f)));
    setShowReviewPanel(false);
    editorRef.current?.focus();
  }, [activeIssues, currentFile]);

  const handleConfirmAutoCorrect = useCallback(() => {
    if (!currentFile || !pendingAction) return;
    const action = pendingAction;
    const chosen = activeIssues.filter((i) => i.applyFix && selectedFixIds.has(i.id));
    const nextCode = chosen.length > 0 ? applyPythonFixes(currentFile.content, chosen) : currentFile.content;
    if (chosen.length > 0) {
      setFiles((prev) => prev.map((f) => (f.name === currentFile.name ? { ...f, content: nextCode } : f)));
    }
    setPendingAction(null);
    if (action === 'run') executeRunNow(nextCode);
    else executeCompileNow(nextCode);
  }, [activeIssues, currentFile, executeCompileNow, executeRunNow, pendingAction, selectedFixIds]);

  const handleProceedWithoutFixing = useCallback(() => {
    const action = pendingAction;
    setPendingAction(null);
    if (action === 'run') executeRunNow();
    else if (action === 'compile') executeCompileNow();
  }, [executeCompileNow, executeRunNow, pendingAction]);

  const handleStop = useCallback(() => {
    disposeWorker();
    setEngineState('idle');
    setConsoleLogs((prev) => [...prev, { kind: 'info', text: 'Execution stopped.' }]);
  }, [disposeWorker]);

  const updateCurrentContent = (val: string) => {
    if (!currentFile) return;
    setFiles((prev) => prev.map((f) => (f.name === currentFile.name ? { ...f, content: val } : f)));
  };

  const updateSuggestionsForCaret = useCallback(
    (code: string, caretPos: number, forceShow = false) => {
      const el = editorRef.current;
      const before = code.slice(0, caretPos);
      const match = before.match(/([.]?)([a-zA-Z_][a-zA-Z0-9_]*)$/);
      const dotOnly = before.endsWith('.');

      if (!match && !(forceShow || dotOnly)) {
        setSuggestions([]);
        setActiveWordRange(null);
        return;
      }

      const afterDot = dotOnly || Boolean(match?.[1]);
      const prefix = dotOnly ? '' : match?.[2] || '';
      if (!forceShow && !afterDot && prefix.length < 1) {
        setSuggestions([]);
        return;
      }

      const matches = getClosestSuggestions(prefix, workspaceSymbols, afterDot, 7);
      if (matches.length === 0) {
        setSuggestions([]);
        return;
      }

      const linesBefore = before.split('\n');
      const lineIdx = linesBefore.length - 1;
      const colIdx = linesBefore[lineIdx].length;
      const scrollTop = el?.scrollTop || 0;
      const top = Math.max(12, (lineIdx + 1) * 24 + 16 - scrollTop);
      const left = Math.min(340, Math.max(8, colIdx * 7.8 + 16));

      setActiveWordRange({ start: caretPos - prefix.length, end: caretPos });
      setSuggestionPos({ top, left });
      setSuggestions(matches);
      setActiveSuggestionIdx(0);
    },
    [workspaceSymbols],
  );

  const applySuggestion = useCallback(
    (item: PySuggestion) => {
      const el = editorRef.current;
      if (!el || !currentFile) return;
      const value = currentFile.content;
      const start = activeWordRange?.start ?? el.selectionStart;
      const end = activeWordRange?.end ?? el.selectionEnd;

      // Match current line indentation for multi-line snippets (like for / if / def / try)
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const indentMatch = value.slice(lineStart, start).match(/^\s*/);
      const baseIndent = indentMatch ? indentMatch[0] : '';
      const indentedInsert = item.insertText.replace(/\n/g, `\n${baseIndent}`);
      const extraNewlinesBeforeCaret = (item.insertText.slice(0, item.cursorOffset).match(/\n/g) || []).length;
      const nextCaret = start + item.cursorOffset + extraNewlinesBeforeCaret * baseIndent.length;

      const next = `${value.slice(0, start)}${indentedInsert}${value.slice(end)}`;
      updateCurrentContent(next);
      setSuggestions([]);
      setActiveWordRange(null);

      window.requestAnimationFrame(() => {
        el.focus();
        el.selectionStart = el.selectionEnd = nextCaret;
      });
    },
    [activeWordRange, currentFile],
  );

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const target = e.currentTarget;
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const value = target.value;

    // Run shortcut
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleRun();
      return;
    }

    // Manual autocomplete shortcut
    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      updateSuggestionsForCaret(value, start, true);
      return;
    }

    // Autocomplete popup navigation
    if (suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveSuggestionIdx((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveSuggestionIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSuggestions([]);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applySuggestion(suggestions[activeSuggestionIdx]);
        return;
      }
    }

    // Tab / Shift+Tab indentation
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const linePrefix = value.slice(lineStart, lineStart + 4);
        const removeCount = linePrefix.match(/^ {1,4}/)?.[0].length || 0;
        if (removeCount > 0) {
          const next = `${value.slice(0, lineStart)}${value.slice(lineStart + removeCount)}`;
          updateCurrentContent(next);
          window.requestAnimationFrame(() => {
            target.selectionStart = target.selectionEnd = Math.max(lineStart, start - removeCount);
          });
        }
      } else {
        const next = `${value.slice(0, start)}    ${value.slice(end)}`;
        updateCurrentContent(next);
        window.requestAnimationFrame(() => {
          target.selectionStart = target.selectionEnd = start + 4;
        });
      }
      return;
    }

    // Auto-indent on Enter (adds +4 spaces after ":")
    if (e.key === 'Enter') {
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const beforeCursor = value.slice(lineStart, start);
      const currentIndent = beforeCursor.match(/^\s*/)?.[0] || '';
      const trimmedRight = beforeCursor.trimEnd();
      const extraIndent = trimmedRight.endsWith(':') ? '    ' : '';
      e.preventDefault();
      const insertion = `\n${currentIndent}${extraIndent}`;
      const next = `${value.slice(0, start)}${insertion}${value.slice(end)}`;
      updateCurrentContent(next);
      window.requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + insertion.length;
      });
      return;
    }

    // Auto-close pairs & wrap selection: (), [], {}, "", ''
    const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
    const closers = new Set([')', ']', '}', '"', "'"]);

    if (closers.has(e.key) && start === end && value[start] === e.key) {
      // Skip over already-present closing char
      e.preventDefault();
      window.requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 1;
      });
      return;
    }

    if (pairs[e.key]) {
      const closeChar = pairs[e.key];
      e.preventDefault();
      if (start !== end) {
        const selected = value.slice(start, end);
        const next = `${value.slice(0, start)}${e.key}${selected}${closeChar}${value.slice(end)}`;
        updateCurrentContent(next);
        window.requestAnimationFrame(() => {
          target.selectionStart = start + 1;
          target.selectionEnd = end + 1;
        });
      } else {
        const next = `${value.slice(0, start)}${e.key}${closeChar}${value.slice(end)}`;
        updateCurrentContent(next);
        window.requestAnimationFrame(() => {
          target.selectionStart = target.selectionEnd = start + 1;
        });
      }
      return;
    }

    // Delete matching empty pair on Backspace
    if (e.key === 'Backspace' && start === end && start > 0) {
      const prev = value[start - 1];
      const curr = value[start];
      if (pairs[prev] && pairs[prev] === curr) {
        e.preventDefault();
        const next = `${value.slice(0, start - 1)}${value.slice(start + 1)}`;
        updateCurrentContent(next);
        window.requestAnimationFrame(() => {
          target.selectionStart = target.selectionEnd = start - 1;
        });
      }
    }
  };

  const handleAddFile = () => {
    let clean = newFileName.trim().replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!clean) return;
    if (!clean.endsWith('.py')) clean += '.py';
    if (files.some((f) => f.name === clean)) {
      setActiveFile(clean);
      setAddingFile(false);
      setNewFileName('');
      return;
    }
    setFiles((prev) => [
      ...prev,
      { name: clean, content: `# ${clean}\ndef greet(name: str) -> str:\n    return f"Hello from ${clean}, {name}!"\n` },
    ]);
    setActiveFile(clean);
    setAddingFile(false);
    setNewFileName('');
  };

  const handleDeleteFile = (name: string) => {
    if (files.length <= 1) return;
    const next = files.filter((f) => f.name !== name);
    setFiles(next);
    if (activeFile === name) {
      setActiveFile(next[0].name);
    }
  };

  const handleCopy = async () => {
    if (!currentFile) return;
    try {
      await navigator.clipboard.writeText(currentFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownload = () => {
    if (!currentFile) return;
    triggerBlobDownload(new Blob([currentFile.content], { type: 'text/x-python' }), currentFile.name);
  };

  const loadExample = (example: (typeof EXAMPLES)[number]) => {
    const cloned = example.files.map((f) => ({ ...f }));
    setFiles(cloned);
    setActiveFile(cloned[0].name);
    setStdinText(example.stdin);
    setConsoleLogs([]);
    setLastRunStatus(null);
    setCompileSummary(null);
    setRightTab('output');
  };

  const isBusy = engineState === 'loading' || engineState === 'running';

  return (
    <div className="h-full flex flex-col bg-[#FFFFFF] dark:bg-[#121215] overflow-hidden">
      {/* Header Toolbar */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-[#E6E5EE] dark:border-[#2A2A34] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-[#14131A] dark:text-[#F2F2F6]">
              {isAr ? 'مترجم بايثون' : 'Python Compiler'}
            </h1>
            <span className="text-[11px] font-mono text-[#7C52DC] dark:text-[#B69BFF]">
              CPython {pythonVersion}
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[11px] ${
                engineState === 'ready'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : engineState === 'loading' || engineState === 'running'
                    ? 'text-[#7C52DC] dark:text-[#B69BFF]'
                    : 'text-[#666474] dark:text-[#9492A2]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  engineState === 'ready'
                    ? 'bg-emerald-500'
                    : engineState === 'loading' || engineState === 'running'
                      ? 'bg-[#7C52DC] animate-pulse'
                      : 'bg-[#8E8C9E]'
                }`}
              />
              {engineState === 'ready'
                ? 'Ready (instant)'
                : engineState === 'loading'
                  ? 'Warming up...'
                  : engineState === 'running'
                    ? 'Running...'
                    : 'Idle'}
            </span>
          </div>
          <p className="text-xs text-[#666474] dark:text-[#9492A2]">
            {isAr
              ? 'إكمال تلقائي ذكي وإغلاق تلقائي للأقواس واقتراح أقرب أمر مثل mBlock مع تشغيل فوري.'
              : 'Smart auto-close & mBlock-style closest-match suggestions with instant pre-warmed execution.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Load Python example"
            onChange={(e) => {
              const ex = EXAMPLES.find((item) => item.id === e.target.value);
              if (ex) loadExample(ex);
              e.target.value = '';
            }}
            defaultValue=""
            className="px-3 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#18181D] text-xs text-[#14131A] dark:text-[#F2F2F6]"
          >
            <option value="" disabled>
              Examples...
            </option>
            {EXAMPLES.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowReviewPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border text-xs font-medium transition-colors tabular-nums ${
              activeIssues.length > 0
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:border-amber-500'
                : 'border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {activeIssues.length > 0 ? (
              <Sparkles className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {activeIssues.length > 0
                ? `${activeIssues.length} ${activeIssues.length === 1 ? 'mistake' : 'mistakes'}`
                : 'No mistakes'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleCompileCheck}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4] transition-colors disabled:opacity-45"
          >
            <FileCode2 className="w-3.5 h-3.5 text-[#3B60E4] dark:text-[#7BA0FF]" />
            <span>Compile Check</span>
          </button>

          {isBusy ? (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[10px] bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>{engineState === 'loading' ? 'Cancel Load' : 'Stop'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRun}
              title="Run Python (Ctrl/Cmd + Enter)"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[10px] bg-[#3B60E4] hover:bg-[#2F52CE] dark:bg-[#7BA0FF] dark:hover:bg-[#93B2FF] text-white dark:text-[#0D1016] text-xs font-semibold transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Run</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left: Code Editor */}
        <div className="lg:col-span-7 flex flex-col min-h-[280px] border-b lg:border-b-0 lg:border-e border-[#E6E5EE] dark:border-[#2A2A34]">
          {/* File Tabs */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/80 dark:bg-[#18181D] overflow-x-auto">
            <div className="flex items-center gap-1 min-w-0">
              {files.map((f) => {
                const isActive = f.name === currentFile?.name;
                return (
                  <div
                    key={f.name}
                    className={`group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-xs font-mono cursor-pointer transition-colors shrink-0 ${
                      isActive
                        ? 'bg-white dark:bg-[#121215] text-[#14131A] dark:text-[#F2F2F6] border border-[#E6E5EE] dark:border-[#2A2A34]'
                        : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                    }`}
                    onClick={() => setActiveFile(f.name)}
                  >
                    <span>{f.name}</span>
                    {files.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Delete ${f.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteFile(f.name);
                        }}
                        className="opacity-60 hover:opacity-100 hover:text-red-500"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}

              {addingFile ? (
                <div className="inline-flex items-center gap-1 ms-1">
                  <input
                    type="text"
                    autoFocus
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddFile();
                      if (e.key === 'Escape') {
                        setAddingFile(false);
                        setNewFileName('');
                      }
                    }}
                    placeholder="helper.py"
                    className="w-28 px-2 py-0.5 rounded border border-[#7C52DC] bg-white dark:bg-[#121215] font-mono text-xs focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddFile}
                    className="px-2 py-0.5 rounded bg-[#7C52DC] text-white text-[11px]"
                  >
                    Add
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingFile(true)}
                  title="New Python file"
                  className="p-1 rounded-[8px] text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6] hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                title="Copy code"
                className="p-1.5 rounded-[8px] text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                title="Download .py file"
                className="p-1.5 rounded-[8px] text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Code Textarea with Synchronized Line Numbers & mBlock-style Autocomplete */}
          <div className="relative flex-1 min-h-0 flex bg-[#FAFAFC] dark:bg-[#0D0D11] overflow-hidden font-mono text-[13px] leading-6">
            <pre
              ref={gutterRef}
              aria-hidden="true"
              className="select-none text-end py-4 px-3 bg-[#F3F2F8] dark:bg-[#14141A] text-[#8E8C9E] border-e border-[#E6E5EE] dark:border-[#22222B] overflow-hidden min-w-[44px]"
            >
              {lineNumbers}
            </pre>
            <div className="relative flex-1 min-w-0 h-full">
              <textarea
                ref={editorRef}
                value={currentFile?.content || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  const caret = e.target.selectionStart;
                  updateCurrentContent(val);
                  updateSuggestionsForCaret(val, caret);
                }}
                onKeyDown={handleEditorKeyDown}
                onBlur={() => {
                  window.setTimeout(() => setSuggestions([]), 150);
                }}
                onScroll={(e) => {
                  if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                  if (suggestions.length > 0) setSuggestions([]);
                }}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                dir="ltr"
                className="w-full h-full py-4 px-4 bg-transparent text-[#14131A] dark:text-[#F2F2F6] focus:outline-none resize-none overflow-auto whitespace-pre"
              />

              {suggestions.length > 0 && suggestionPos && (
                <div
                  role="listbox"
                  aria-label="Code suggestions"
                  style={{ top: suggestionPos.top, left: suggestionPos.left }}
                  className="absolute z-30 w-72 max-w-[90%] rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white/95 dark:bg-[#18181D]/95 backdrop-blur shadow-lg overflow-hidden"
                >
                  {suggestions.map((item, idx) => {
                    const selected = idx === activeSuggestionIdx;
                    return (
                      <button
                        key={`${item.kind}_${item.label}`}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applySuggestion(item);
                        }}
                        className={`w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left transition-colors ${
                          selected
                            ? 'bg-[#7C52DC]/15 dark:bg-[#9670F5]/20 text-[#14131A] dark:text-[#F2F2F6]'
                            : 'text-[#4B4958] dark:text-[#C5C3D1] hover:bg-[#F1F0F6] dark:hover:bg-[#23232C]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#7C52DC]/12 dark:bg-[#9670F5]/18 text-[#7C52DC] dark:text-[#C4AEFF] shrink-0">
                            {item.kind}
                          </span>
                          <span className="font-mono text-xs font-semibold truncate">{item.label}</span>
                        </div>
                        <span className="text-[10px] text-[#666474] dark:text-[#9492A2] truncate max-w-[125px]">
                          {item.detail}
                        </span>
                      </button>
                    );
                  })}
                  <div className="px-3 py-1 border-t border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] text-[10px] text-[#666474] dark:text-[#9492A2] flex justify-between">
                    <span>Tab / Enter to insert</span>
                    <span>Ctrl+Space</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Grammarly-Style Ask-Before-Fix Bar & Expandable Review Panel */}
          {activeIssues.length > 0 && (
            <div className="border-t border-amber-500/30 bg-amber-500/8 dark:bg-amber-500/10">
              <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShowReviewPanel((v) => !v)}
                  className="flex items-center gap-2 text-amber-800 dark:text-amber-300 min-w-0 text-left hover:underline"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate font-medium">
                    {activeIssues.length === 1
                      ? `Line ${activeIssues[0].line}: ${activeIssues[0].message}`
                      : `${activeIssues.length} mistakes detected — review before auto-correcting`}
                  </span>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowReviewPanel((v) => !v)}
                    className="px-2.5 py-1 rounded-lg border border-amber-500/40 text-amber-900 dark:text-amber-200 text-[11px] font-medium hover:bg-amber-500/15"
                  >
                    {showReviewPanel ? 'Hide' : 'Review'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFixIds(new Set(activeIssues.filter((i) => i.applyFix).map((i) => i.id)));
                      setShowReviewPanel(true);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-[11px] font-semibold hover:opacity-90"
                  >
                    Ask &amp; Fix ({activeIssues.filter((i) => i.applyFix).length})
                  </button>
                </div>
              </div>

              {showReviewPanel && (
                <div className="max-h-52 overflow-y-auto border-t border-amber-500/20 bg-white dark:bg-[#13161C] divide-y divide-[#DDE3EE] dark:divide-[#2C3342]">
                  {activeIssues.map((issue) => (
                    <div key={issue.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 space-y-0.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-[#5A6375] dark:text-[#98A2B3] tabular-nums">
                            Line {issue.line}
                          </span>
                          <span className="font-mono text-[11px] line-through text-red-600 dark:text-red-400">
                            {issue.original}
                          </span>
                          <span className="text-[#5A6375] dark:text-[#98A2B3]">→</span>
                          <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            {issue.suggestion}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">{issue.message}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleIgnoreSingleIssue(issue)}
                          className="px-2 py-1 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] text-[11px] text-[#5A6375] dark:text-[#98A2B3] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
                        >
                          Ignore
                        </button>
                        {issue.applyFix && (
                          <button
                            type="button"
                            onClick={() => handleAcceptSingleIssue(issue)}
                            className="px-2.5 py-1 rounded-lg bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-[11px] font-semibold hover:opacity-90"
                          >
                            Accept
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {activeIssues.filter((i) => i.applyFix).length > 1 && (
                    <div className="px-3.5 py-2 flex justify-end bg-[#F8FAFC] dark:bg-[#0D1016]">
                      <button
                        type="button"
                        onClick={handleAcceptAllIssues}
                        className="px-3 py-1 rounded-lg bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-[11px] font-semibold hover:opacity-90"
                      >
                        Accept All Fixes
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Console Output, Stdin, and Compile/Bytecode Panel */}
        <div className="lg:col-span-5 flex flex-col min-h-[240px] bg-[#FFFFFF] dark:bg-[#121215]">
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/80 dark:bg-[#18181D]">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'output', label: 'Output' },
                  { id: 'stdin', label: 'Input (stdin)' },
                  { id: 'bytecode', label: 'Bytecode & AST' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRightTab(tab.id)}
                  className={`px-2.5 py-1 rounded-[8px] text-xs font-medium transition-colors ${
                    rightTab === tab.id
                      ? 'bg-white dark:bg-[#121215] text-[#14131A] dark:text-[#F2F2F6] border border-[#E6E5EE] dark:border-[#2A2A34]'
                      : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {rightTab === 'output' && (
              <button
                type="button"
                onClick={() => {
                  setConsoleLogs([]);
                  setLastRunStatus(null);
                }}
                title="Clear output"
                className="p-1 rounded-[8px] text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {rightTab === 'output' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="flex-1 overflow-auto p-4 font-mono text-[13px] leading-6 bg-[#0B0D14] text-[#E5E7EB]">
                {engineState === 'loading' && consoleLogs.length === 0 && (
                  <div className="flex items-center gap-2 text-[#A78BFA] text-xs">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading Python 3.12 WebAssembly runtime (first run only)...</span>
                  </div>
                )}

                {consoleLogs.length === 0 && engineState !== 'loading' && engineState !== 'running' && (
                  <div className="text-[#6B7280] text-xs flex items-center gap-2">
                    <Terminal className="w-4 h-4" />
                    <span>Press Run (or Ctrl/Cmd + Enter) to execute {currentFile?.name}.</span>
                  </div>
                )}

                {consoleLogs.map((entry, idx) => (
                  <pre
                    key={idx}
                    className={`whitespace-pre-wrap break-words ${
                      entry.kind === 'stderr' || entry.kind === 'error'
                        ? 'text-red-400'
                        : entry.kind === 'info'
                          ? 'text-[#94A3B8] italic text-xs'
                          : 'text-[#F3F4F6]'
                    }`}
                  >
                    {entry.text}
                  </pre>
                ))}

                {engineState === 'running' && (
                  <div className="flex items-center gap-2 text-[#A78BFA] text-xs mt-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Running...</span>
                  </div>
                )}
              </div>

              {lastRunStatus && (
                <div className="px-4 py-2 border-t border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#18181D] flex items-center justify-between text-xs">
                  <div
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      lastRunStatus.ok
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {lastRunStatus.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5" />
                    )}
                    <span>{lastRunStatus.ok ? 'Finished successfully' : 'Exited with error'}</span>
                  </div>
                  <span className="font-mono text-[#666474] dark:text-[#9492A2] tabular-nums">
                    {lastRunStatus.durationMs} ms
                  </span>
                </div>
              )}
            </div>
          )}

          {rightTab === 'stdin' && (
            <div className="flex-1 flex flex-col p-4 gap-2 bg-[#FAFAFC] dark:bg-[#0D0D11]">
              <label className="text-xs text-[#666474] dark:text-[#9492A2]">
                Lines entered here are passed sequentially to Python <code className="font-mono">input()</code> calls.
              </label>
              <textarea
                value={stdinText}
                onChange={(e) => setStdinText(e.target.value)}
                placeholder={'Alice\n42\n'}
                spellCheck={false}
                dir="ltr"
                className="flex-1 p-3 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] font-mono text-xs text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC] resize-none"
              />
            </div>
          )}

          {rightTab === 'bytecode' && (
            <div className="flex-1 overflow-auto p-4 space-y-4 bg-[#0B0D14] text-[#E5E7EB]">
              {!compileSummary ? (
                <div className="text-xs text-[#6B7280]">
                  Click <strong>Compile Check</strong> to verify syntax, inspect functions/classes/imports, and view CPython bytecode disassembly.
                </div>
              ) : !compileSummary.ok ? (
                <pre className="font-mono text-xs text-red-400 whitespace-pre-wrap">
                  {compileSummary.error}
                </pre>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs text-emerald-400">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Compiled cleanly ({compileSummary.filename})
                    </span>
                    <span className="font-mono text-[#94A3B8]">{compileSummary.durationMs} ms</span>
                  </div>

                  {compileSummary.astSummary && (
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-white/5 border border-white/10">
                        <div className="text-[#94A3B8] mb-1">Functions</div>
                        <div className="font-mono text-[#F3F4F6] break-words">
                          {compileSummary.astSummary.functions.join(', ') || 'None'}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white/5 border border-white/10">
                        <div className="text-[#94A3B8] mb-1">Classes</div>
                        <div className="font-mono text-[#F3F4F6] break-words">
                          {compileSummary.astSummary.classes.join(', ') || 'None'}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white/5 border border-white/10 col-span-2">
                        <div className="text-[#94A3B8] mb-1">Imports ({compileSummary.astSummary.lines} lines)</div>
                        <div className="font-mono text-[#F3F4F6] break-words">
                          {compileSummary.astSummary.imports.join(', ') || 'None'}
                        </div>
                      </div>
                    </div>
                  )}

                  {compileSummary.bytecode && (
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#A78BFA] mb-1.5">
                        CPython Bytecode Disassembly
                      </div>
                      <pre className="font-mono text-[11px] leading-5 text-[#CBD5E1] whitespace-pre overflow-x-auto p-3 rounded-lg bg-black/40 border border-white/10">
                        {compileSummary.bytecode}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Grammarly-Style Ask-Before-Auto-Correct Confirmation Modal */}
      {pendingAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#1A1E27] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
                  Mistakes Found — Auto-Correct First?
                </h2>
                <p className="mt-1 text-xs text-[#5A6375] dark:text-[#98A2B3]">
                  We found {activeIssues.length} {activeIssues.length === 1 ? 'mistake' : 'mistakes'} in <strong>{currentFile?.name}</strong>. Nothing is changed unless you approve the fixes below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="text-xs text-[#5A6375] dark:text-[#98A2B3] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
              >
                Close
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {activeIssues.map((issue) => {
                const checked = selectedFixIds.has(issue.id);
                return (
                  <label
                    key={issue.id}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#3B60E4]/50 bg-[#E8EEFD]/40 dark:bg-[#1E2947]/50'
                        : 'border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!issue.applyFix}
                      checked={checked}
                      onChange={(e) => {
                        setSelectedFixIds((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(issue.id);
                          else next.delete(issue.id);
                          return next;
                        });
                      }}
                      className="mt-0.5 accent-[#3B60E4]"
                    />
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-[#5A6375] dark:text-[#98A2B3] tabular-nums">
                          Line {issue.line}
                        </span>
                        <span className="font-mono text-[11px] line-through text-red-600 dark:text-red-400">
                          {issue.original}
                        </span>
                        <span className="text-[#5A6375] dark:text-[#98A2B3]">→</span>
                        <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          {issue.suggestion}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">{issue.message}</p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] text-xs font-medium text-[#5A6375] dark:text-[#98A2B3] hover:text-[#1A1D26] dark:hover:text-[#EFF2F7]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleProceedWithoutFixing}
                className="px-3.5 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B60E4]"
              >
                {pendingAction === 'run' ? 'Run As Is' : 'Check As Is'}
              </button>
              <button
                type="button"
                onClick={handleConfirmAutoCorrect}
                className="px-4 py-2 rounded-xl bg-[#3B60E4] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] text-xs font-semibold hover:opacity-90"
              >
                {pendingAction === 'run'
                  ? `Fix Selected (${selectedFixIds.size}) & Run`
                  : `Fix Selected (${selectedFixIds.size}) & Check`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
