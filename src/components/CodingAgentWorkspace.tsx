import { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Check,
  Code2,
  Download,
  Eye,
  FileCode2,
  FolderPlus,
  GitCommitHorizontal,
  Loader2,
  Play,
  Plus,
  Search,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  createProjectWithFiles,
  deleteProjectFileRecord,
  getAuthHeaders,
  makeSafeId,
  saveProjectFileRecord,
  subscribeProjectFiles,
} from '../lib/firebase';
import type { CodingProject, ProjectFile } from '../types/luna';

interface CodingAgentWorkspaceProps {
  uid: string | null;
  emailVerified: boolean;
  projects: CodingProject[];
  onRequireAuth: () => void;
}

interface PendingChange {
  path: string;
  language: string;
  action: 'create' | 'update' | 'delete';
  explanation: string;
  content: string;
  previousContent: string;
}

const STARTER_FILES: Omit<ProjectFile, 'projectId'>[] = [
  {
    id: 'file_index_html',
    path: 'index.html',
    language: 'html',
    content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LUNA Sandbox App</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="card">
    <h1>LUNA Starter Workspace</h1>
    <p id="status">Ready for autonomous engineering.</p>
    <button id="actionBtn">Run Calculation</button>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
  },
  {
    id: 'file_styles_css',
    path: 'styles.css',
    language: 'css',
    content: `body {
  font-family: system-ui, sans-serif;
  background: #09090D;
  color: #F7F6FA;
  display: grid;
  place-items: center;
  min-height: 100vh;
  margin: 0;
}
.card {
  background: #111116;
  border: 1px solid #292936;
  border-radius: 16px;
  padding: 28px;
  max-width: 420px;
}
button {
  background: #9670F5;
  color: white;
  border: none;
  padding: 10px 16px;
  border-radius: 10px;
  cursor: pointer;
  font-weight: 600;
}`,
  },
  {
    id: 'file_app_js',
    path: 'app.js',
    language: 'javascript',
    content: `function calculateCompoundGrowth(principal, rate, years) {
  return Number((principal * Math.pow(1 + rate, years)).toFixed(2));
}

console.log('Projected 5-year value:', calculateCompoundGrowth(10000, 0.08, 5));

if (typeof document !== 'undefined') {
  const btn = document.getElementById('actionBtn');
  const status = document.getElementById('status');
  btn?.addEventListener('click', () => {
    const val = calculateCompoundGrowth(10000, 0.08, 5);
    if (status) status.textContent = 'Projected 5-year value: $' + val.toLocaleString();
  });
}`,
  },
];

export function CodingAgentWorkspace({
  uid,
  emailVerified,
  projects,
  onRequireAuth,
}: CodingAgentWorkspaceProps) {
  const [activeProject, setActiveProject] = useState<CodingProject | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>(
    STARTER_FILES.map((f) => ({ ...f, projectId: 'local_starter' })),
  );
  const [openTabs, setOpenTabs] = useState<string[]>(['index.html', 'app.js']);
  const [activePath, setActivePath] = useState<string>('app.js');
  const [fileSearch, setFileSearch] = useState('');
  const [rightTab, setRightTab] = useState<'preview' | 'terminal' | 'diff' | 'git'>('preview');

  const [agentPrompt, setAgentPrompt] = useState('');
  const [actionMode, setActionMode] = useState<'build' | 'refactor' | 'debug' | 'test' | 'explain'>('build');
  const [requireApproval, setRequireApproval] = useState(true);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentPlan, setAgentPlan] = useState<string[]>([]);
  const [agentSummary, setAgentSummary] = useState('');
  const [pendingChanges, setPendingChanges] = useState<PendingChange[]>([]);
  const [commitHistory, setCommitHistory] = useState<Array<{ id: string; message: string; time: string; files: number }>>([]);
  const [terminalLogs, setTerminalLogs] = useState<Array<{ level: string; text: string }>>([
    { level: 'info', text: 'LUNA Isolated Sandbox ready. Select a JS file and click Run in Sandbox.' },
  ]);
  const [runningSandbox, setRunningSandbox] = useState(false);

  useEffect(() => {
    if (!activeProject || !uid || !emailVerified) return;
    const unsub = subscribeProjectFiles(activeProject.id, uid, (cloudFiles) => {
      if (cloudFiles.length > 0) {
        setFiles(cloudFiles);
        if (!cloudFiles.some((f) => f.path === activePath)) {
          setActivePath(cloudFiles[0].path);
          setOpenTabs([cloudFiles[0].path]);
        }
      }
    });
    return () => unsub();
  }, [activeProject?.id, uid, emailVerified]);

  const activeFile = files.find((f) => f.path === activePath) || files[0];

  const filteredFiles = useMemo(() => {
    const q = fileSearch.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) => f.path.toLowerCase().includes(q) || f.content.toLowerCase().includes(q),
    );
  }, [files, fileSearch]);

  const previewHtml = useMemo(() => {
    const htmlFile = files.find((f) => f.path.endsWith('.html'));
    const cssFiles = files.filter((f) => f.path.endsWith('.css'));
    const jsFiles = files.filter((f) => f.path.endsWith('.js'));
    if (!htmlFile) {
      return `<html><body style="font-family:sans-serif;padding:24px;background:#09090D;color:#F7F6FA"><p>Add an index.html file to render live preview.</p></body></html>`;
    }
    let doc = htmlFile.content;
    const cssTag = `<style>\n${cssFiles.map((c) => c.content).join('\n')}\n</style>`;
    const jsTag = `<script>\n${jsFiles.map((j) => j.content).join('\n')}\n</script>`;
    doc = doc.replace(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi, '');
    doc = doc.replace(/<script[^>]+src=[^>]*><\/script>/gi, '');
    doc = doc.includes('</head>') ? doc.replace('</head>', `${cssTag}</head>`) : `${cssTag}${doc}`;
    doc = doc.includes('</body>') ? doc.replace('</body>', `${jsTag}</body>`) : `${doc}${jsTag}`;
    return doc;
  }, [files]);

  const handleCreateProject = async () => {
    if (!uid || !emailVerified) {
      onRequireAuth();
      return;
    }
    const name = `App_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
    const projId = makeSafeId('proj');
    const proj: CodingProject = {
      id: projId,
      name,
      description: 'LUNA Coding Agent workspace',
      framework: 'web-js',
    };
    const initialFiles: ProjectFile[] = STARTER_FILES.map((f) => ({
      ...f,
      id: makeSafeId('file'),
      projectId: projId,
    }));
    await createProjectWithFiles(proj, initialFiles, uid);
    setActiveProject(proj);
    setFiles(initialFiles);
    setOpenTabs(['index.html', 'app.js']);
    setActivePath('app.js');
  };

  const handleUpdateFileContent = (content: string) => {
    if (!activeFile) return;
    const updated = { ...activeFile, content };
    setFiles((prev) => prev.map((f) => (f.path === activeFile.path ? updated : f)));
    if (activeProject && uid && emailVerified) {
      saveProjectFileRecord(activeProject.id, updated, uid).catch(() => {});
    }
  };

  const handleAddFile = () => {
    const newPath = `module_${files.length + 1}.js`;
    const newFile: ProjectFile = {
      id: makeSafeId('file'),
      projectId: activeProject?.id || 'local_starter',
      path: newPath,
      language: 'javascript',
      content: `// ${newPath}\nexport function hello() {\n  return "Hello from ${newPath}";\n}\n`,
    };
    setFiles((prev) => [...prev, newFile]);
    setOpenTabs((prev) => (prev.includes(newPath) ? prev : [...prev, newPath]));
    setActivePath(newPath);
    if (activeProject && uid && emailVerified) {
      saveProjectFileRecord(activeProject.id, newFile, uid).catch(() => {});
    }
  };

  const handleDeleteFile = (file: ProjectFile) => {
    if (files.length <= 1) return;
    const remaining = files.filter((f) => f.path !== file.path);
    setFiles(remaining);
    setOpenTabs((prev) => prev.filter((p) => p !== file.path));
    if (activePath === file.path) setActivePath(remaining[0].path);
    if (activeProject && uid && emailVerified) {
      deleteProjectFileRecord(activeProject.id, file.id).catch(() => {});
    }
  };

  const applyChanges = async (changes: PendingChange[], commitMsg: string) => {
    let nextFiles = [...files];
    for (const ch of changes) {
      if (ch.action === 'delete') {
        const target = nextFiles.find((f) => f.path === ch.path);
        nextFiles = nextFiles.filter((f) => f.path !== ch.path);
        if (target && activeProject && uid && emailVerified) {
          await deleteProjectFileRecord(activeProject.id, target.id).catch(() => {});
        }
      } else {
        const existing = nextFiles.find((f) => f.path === ch.path);
        const fileObj: ProjectFile = existing
          ? { ...existing, content: ch.content, language: ch.language || existing.language }
          : {
              id: makeSafeId('file'),
              projectId: activeProject?.id || 'local_starter',
              path: ch.path,
              language: ch.language || 'javascript',
              content: ch.content,
            };
        if (existing) {
          nextFiles = nextFiles.map((f) => (f.path === ch.path ? fileObj : f));
        } else {
          nextFiles.push(fileObj);
        }
        if (activeProject && uid && emailVerified) {
          await saveProjectFileRecord(activeProject.id, fileObj, uid).catch(() => {});
        }
      }
    }

    setFiles(nextFiles);
    if (changes[0] && changes[0].action !== 'delete') {
      setActivePath(changes[0].path);
      setOpenTabs((prev) => (prev.includes(changes[0].path) ? prev : [...prev, changes[0].path]));
    }
    setPendingChanges([]);
    setCommitHistory((prev) => [
      {
        id: Math.random().toString(16).slice(2, 9),
        message: commitMsg || 'Apply LUNA Coding Agent changes',
        time: new Date().toLocaleTimeString(),
        files: changes.length,
      },
      ...prev,
    ]);
    setRightTab('preview');
  };

  const handleRunAgent = async () => {
    if (!agentPrompt.trim() || agentBusy) return;
    setAgentBusy(true);
    setTerminalLogs((prev) => [...prev, { level: 'info', text: `Agent started (${actionMode}): ${agentPrompt}` }]);
    try {
      const res = await fetch('/api/gemini/coding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: agentPrompt,
          projectName: activeProject?.name || 'LUNA Sandbox',
          actionMode,
          files: files.map((f) => ({ path: f.path, language: f.language, content: f.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Coding agent error.');

      setAgentPlan(data.plan || []);
      setAgentSummary(data.summary || '');
      const rawChanges = (data.fileChanges || []) as Array<{
        path: string;
        language: string;
        action: 'create' | 'update' | 'delete';
        explanation: string;
        content: string;
      }>;

      const mapped: PendingChange[] = rawChanges.map((ch) => ({
        ...ch,
        previousContent: files.find((f) => f.path === ch.path)?.content || '',
      }));

      if (mapped.length === 0) {
        setTerminalLogs((prev) => [...prev, { level: 'info', text: data.summary || 'Analysis complete.' }]);
      } else if (requireApproval) {
        setPendingChanges(mapped);
        setRightTab('diff');
        setTerminalLogs((prev) => [
          ...prev,
          { level: 'info', text: `Proposed ${mapped.length} file change(s). Review diff and approve to apply.` },
        ]);
      } else {
        await applyChanges(mapped, data.gitCommitMessage || agentPrompt.slice(0, 60));
        setTerminalLogs((prev) => [
          ...prev,
          { level: 'info', text: `Applied ${mapped.length} file change(s) automatically.` },
        ]);
      }
      setAgentPrompt('');
    } catch (err) {
      setTerminalLogs((prev) => [
        ...prev,
        { level: 'error', text: err instanceof Error ? err.message : 'Agent error' },
      ]);
      setRightTab('terminal');
    } finally {
      setAgentBusy(false);
    }
  };

  const handleRunInSandbox = async () => {
    if (!uid) {
      onRequireAuth();
      return;
    }
    if (!activeFile) return;
    setRunningSandbox(true);
    setRightTab('terminal');
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/sandbox/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: activeFile.content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sandbox execution failed');

      const nextLogs: Array<{ level: string; text: string }> = [
        { level: 'info', text: `Executed ${activeFile.path} in ${data.durationMs}ms` },
      ];
      for (const l of data.logs || []) {
        nextLogs.push({ level: l.level, text: l.message });
      }
      if (data.result !== null && data.result !== undefined) {
        nextLogs.push({ level: 'info', text: `Return value: ${data.result}` });
      }
      if (data.error) {
        nextLogs.push({ level: 'error', text: data.error });
      }
      setTerminalLogs((prev) => [...prev, ...nextLogs]);
    } catch (err) {
      setTerminalLogs((prev) => [
        ...prev,
        { level: 'error', text: err instanceof Error ? err.message : 'Sandbox error' },
      ]);
    } finally {
      setRunningSandbox(false);
    }
  };

  const handleDownloadZip = async () => {
    const zip = new JSZip();
    files.forEach((f) => zip.file(f.path, f.content));
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject?.name || 'luna-project'}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215]">
        <div className="flex flex-wrap items-center gap-2">
          <Code2 className="w-4 h-4 text-[#7C52DC] dark:text-[#9670F5]" />
          <span className="font-display text-sm font-semibold text-[#14131A] dark:text-[#F2F2F6]">
            Coding Assistant
          </span>
          <select
            value={activeProject?.id || 'local'}
            onChange={(e) => {
              const found = projects.find((p) => p.id === e.target.value) || null;
              setActiveProject(found);
            }}
            className="px-2.5 py-1 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#18181D] text-xs text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
          >
            <option value="local">Local Starter Sandbox</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleCreateProject}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors duration-150"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>New Cloud Project</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-[#666474] dark:text-[#9492A2] cursor-pointer">
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={(e) => setRequireApproval(e.target.checked)}
              className="accent-[#7C52DC]"
            />
            <span>Require Diff Approval</span>
          </label>
          <button
            type="button"
            onClick={handleRunInSandbox}
            disabled={runningSandbox}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 transition-opacity duration-150"
          >
            {runningSandbox ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>Run JS Sandbox</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors duration-150"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ZIP</span>
          </button>
        </div>
      </div>

      {/* Main Split IDE */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        {/* File Explorer */}
        <div className="lg:col-span-2 border-b lg:border-b-0 lg:border-e border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#0C0C0F] flex flex-col min-h-0">
          <div className="p-2.5 flex items-center justify-between gap-2 border-b border-[#E6E5EE] dark:border-[#2A2A34]">
            <div className="relative flex-1">
              <Search className="w-3 h-3 absolute start-2.5 top-2 text-[#666474] dark:text-[#9492A2]" />
              <input
                type="text"
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                placeholder="Search files..."
                className="w-full ps-7 pe-2 py-1 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] text-xs text-[#14131A] dark:text-[#F2F2F6] placeholder:text-[#666474] dark:placeholder:text-[#9492A2] focus:outline-none focus:border-[#7C52DC]"
              />
            </div>
            <button
              type="button"
              onClick={handleAddFile}
              title="New File"
              aria-label="New File"
              className="p-1.5 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6] hover:bg-white dark:hover:bg-[#18181D] transition-colors duration-150"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {filteredFiles.map((file) => (
              <div
                key={file.path}
                className={`group flex items-center justify-between px-2.5 py-1.5 rounded-[10px] text-xs transition-colors duration-150 ${
                  file.path === activeFile?.path
                    ? 'bg-white dark:bg-[#18181D] text-[#14131A] dark:text-[#F2F2F6] border border-[#E6E5EE] dark:border-[#2A2A34] shadow-xs'
                    : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActivePath(file.path);
                    setOpenTabs((prev) => (prev.includes(file.path) ? prev : [...prev, file.path]));
                  }}
                  className="flex items-center gap-2 flex-1 text-start truncate"
                >
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[#7C52DC] dark:text-[#9670F5]" />
                  <span className="truncate font-mono">{file.path}</span>
                </button>
                {files.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteFile(file)}
                    aria-label={`Delete ${file.path}`}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-[#666474] hover:text-red-500 transition-opacity duration-150"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Code Editor */}
        <div className="lg:col-span-5 flex flex-col min-h-[280px] border-b lg:border-b-0 lg:border-e border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215]">
          <div className="flex items-center overflow-x-auto border-b border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#0C0C0F]">
            {openTabs.map((tabPath) => (
              <div
                key={tabPath}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-mono border-e border-[#E6E5EE] dark:border-[#2A2A34] shrink-0 transition-colors duration-150 ${
                  tabPath === activeFile?.path
                    ? 'bg-white dark:bg-[#121215] text-[#14131A] dark:text-[#F2F2F6]'
                    : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                }`}
              >
                <button type="button" onClick={() => setActivePath(tabPath)}>
                  {tabPath}
                </button>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tabPath}`}
                    onClick={() => {
                      const next = openTabs.filter((t) => t !== tabPath);
                      setOpenTabs(next);
                      if (activePath === tabPath && next[0]) setActivePath(next[0]);
                    }}
                    className="hover:text-red-500"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <textarea
            value={activeFile?.content || ''}
            onChange={(e) => handleUpdateFileContent(e.target.value)}
            spellCheck={false}
            aria-label="Code editor"
            className="flex-1 w-full p-4 bg-transparent font-mono text-[13px] leading-relaxed text-[#14131A] dark:text-[#F2F2F6] resize-none focus:outline-none"
          />
        </div>

        {/* Preview / Terminal / Diff / Git */}
        <div className="lg:col-span-5 flex flex-col min-h-[280px] bg-[#F7F7F9] dark:bg-[#0C0C0F]">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215]">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'preview', label: 'Preview', icon: Eye },
                  { id: 'terminal', label: 'Terminal', icon: TerminalIcon },
                  { id: 'diff', label: `Diff (${pendingChanges.length})`, icon: Code2 },
                  { id: 'git', label: 'History', icon: GitCommitHorizontal },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRightTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-xs font-medium transition-colors duration-150 ${
                      rightTab === tab.id
                        ? 'bg-[#F1F0F6] dark:bg-[#202027] text-[#14131A] dark:text-[#F2F2F6]'
                        : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {agentBusy && rightTab === 'diff' && (
              <div className="mb-3 p-4 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] space-y-2.5">
                <div className="h-3.5 w-48 luna-skeleton" />
                <div className="h-3 w-full luna-skeleton" />
                <div className="h-3 w-4/5 luna-skeleton" />
              </div>
            )}

            {rightTab === 'preview' && (
              <iframe
                title="LUNA Code Preview"
                sandbox="allow-scripts"
                srcDoc={previewHtml}
                className="w-full h-full min-h-[260px] rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white"
              />
            )}

            {rightTab === 'terminal' && (
              <div className="font-mono text-xs space-y-1.5 p-3 rounded-xl bg-[#18181D] border border-[#2A2A34] text-[#F2F2F6] min-h-full">
                {terminalLogs.map((entry, idx) => (
                  <div
                    key={idx}
                    className={
                      entry.level === 'error'
                        ? 'text-red-400'
                        : entry.level === 'warn'
                          ? 'text-amber-400'
                          : 'text-[#D4D2E0]'
                    }
                  >
                    <span className="text-[#9670F5] me-2">$</span>
                    <span className="whitespace-pre-wrap">{entry.text}</span>
                  </div>
                ))}
              </div>
            )}

            {rightTab === 'diff' && (
              <div className="space-y-3">
                {pendingChanges.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#E6E5EE] dark:border-[#2A2A34] bg-white/60 dark:bg-[#18181D]/60 p-6 text-center space-y-1">
                    <Code2 className="w-5 h-5 mx-auto text-[#7C52DC] dark:text-[#9670F5] opacity-80" />
                    <div className="text-xs font-medium text-[#14131A] dark:text-[#F2F2F6]">
                      No pending diffs
                    </div>
                    <p className="text-xs text-[#666474] dark:text-[#9492A2]">
                      Ask the Coding Assistant below to build, refactor, debug, or write tests.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="p-3 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] space-y-2">
                      <div className="text-xs font-semibold text-[#14131A] dark:text-[#F2F2F6]">{agentSummary}</div>
                      {agentPlan.length > 0 && (
                        <ul className="text-xs text-[#666474] dark:text-[#9492A2] list-disc ps-4 space-y-0.5">
                          {agentPlan.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ul>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => applyChanges(pendingChanges, agentSummary.slice(0, 70))}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-medium hover:opacity-90 transition-opacity duration-150"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve & Apply All</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingChanges([])}
                          className="px-3 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] text-xs text-[#14131A] dark:text-[#F2F2F6]"
                        >
                          Discard
                        </button>
                      </div>
                    </div>

                    {pendingChanges.map((ch) => (
                      <div
                        key={ch.path}
                        className="rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] overflow-hidden"
                      >
                        <div className="px-3 py-2 border-b border-[#E6E5EE] dark:border-[#2A2A34] flex items-center justify-between text-xs font-mono">
                          <span className="text-[#14131A] dark:text-[#F2F2F6]">{ch.path}</span>
                          <span className="text-[#7C52DC] dark:text-[#B69BFF]">{ch.action}</span>
                        </div>
                        <div className="p-3 text-xs text-[#666474] dark:text-[#9492A2]">
                          {ch.explanation}
                        </div>
                        <pre className="p-3 bg-[#18181D] text-emerald-300 font-mono text-[11px] overflow-x-auto max-h-48">
                          {ch.content}
                        </pre>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            {rightTab === 'git' && (
              <div className="space-y-2">
                {commitHistory.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#E6E5EE] dark:border-[#2A2A34] bg-white/60 dark:bg-[#18181D]/60 p-6 text-center">
                    <p className="text-xs text-[#666474] dark:text-[#9492A2]">
                      Applied Coding Assistant edits appear as history entries here.
                    </p>
                  </div>
                ) : (
                  commitHistory.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] text-xs"
                    >
                      <div className="font-medium text-[#14131A] dark:text-[#F2F2F6]">{c.message}</div>
                      <div className="mt-1 text-[#666474] dark:text-[#9492A2] font-mono tabular-nums">
                        {c.id} · {c.files} file(s) · {c.time}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Coding Assistant Prompt Bar */}
      <div className="p-3 border-t border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215]">
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
          <select
            value={actionMode}
            onChange={(e) => setActionMode(e.target.value as typeof actionMode)}
            className="px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#18181D] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
          >
            <option value="build">Build Feature / App</option>
            <option value="refactor">Refactor Code</option>
            <option value="debug">Debug & Fix</option>
            <option value="test">Generate Tests</option>
            <option value="explain">Explain Codebase</option>
          </select>
          <input
            type="text"
            value={agentPrompt}
            onChange={(e) => setAgentPrompt(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleRunAgent()}
            placeholder="e.g. Build an interactive Pomodoro timer dashboard with statistics and keyboard shortcuts..."
            className="flex-1 px-3.5 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#18181D] text-sm text-[#14131A] dark:text-[#F2F2F6] placeholder:text-[#666474] dark:placeholder:text-[#9492A2] focus:outline-none focus:border-[#7C52DC]"
          />
          <button
            type="button"
            onClick={handleRunAgent}
            disabled={agentBusy || !agentPrompt.trim()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap transition-opacity duration-150"
          >
            {agentBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{agentBusy ? 'Engineering...' : 'Run Assistant'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
