import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Loader2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { makeSafeId, savePlanRecord } from '../lib/firebase';
import type { ExecutionPlan, LanguageCode, PlanTask } from '../types/luna';

interface PlanningWorkspaceProps {
  uid: string | null;
  emailVerified: boolean;
  savedPlans: ExecutionPlan[];
  language: LanguageCode;
  onRequireAuth: () => void;
}

export function PlanningWorkspace({
  uid,
  emailVerified,
  savedPlans,
  language,
  onRequireAuth,
}: PlanningWorkspaceProps) {
  const [objective, setObjective] = useState('');
  const [context, setContext] = useState('');
  const [activePlan, setActivePlan] = useState<ExecutionPlan | null>(null);
  const [generating, setGenerating] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState('');

  const persistPlan = async (plan: ExecutionPlan, isNew: boolean) => {
    if (!uid || !emailVerified) return;
    try {
      await savePlanRecord(plan, uid, isNew);
    } catch {
      // Non-blocking UI save
    }
  };

  const handleGeneratePlan = async () => {
    if (!objective.trim()) return;
    setError('');
    setGenerating(true);
    try {
      const res = await fetch('/api/gemini/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objective, context, language }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create plan.');

      const plan: ExecutionPlan = {
        id: makeSafeId('plan'),
        title: data.plan.title || objective.slice(0, 80),
        objective: data.plan.objective || objective,
        reasoningSummary: data.plan.reasoningSummary,
        requirements: data.plan.requirements || [],
        status: 'draft',
        tasks: (data.plan?.tasks || []).map((task: Omit<PlanTask, 'status'>, idx: number) => ({
          id: task.id || `task_${idx + 1}`,
          title: task.title || `Step ${idx + 1}`,
          description: task.description || '',
          tool: task.tool || 'reasoning',
          dependsOn: Array.isArray(task.dependsOn) ? task.dependsOn : [],
          status: 'pending',
        })),
      };
      setActivePlan(plan);
      await persistPlan(plan, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleApproveAndExecute = async (startFromTaskId?: string) => {
    if (!activePlan) return;
    setError('');
    setExecuting(true);

    const updatedPlan: ExecutionPlan = {
      ...activePlan,
      status: 'executing',
      tasks: activePlan.tasks.map((t) => ({ ...t })),
    };
    setActivePlan(updatedPlan);

    const completedResults: Array<{ title: string; output: string }> = updatedPlan.tasks
      .filter((t) => t.status === 'completed' && t.output)
      .map((t) => ({ title: t.title, output: t.output! }));

    let shouldRun = !startFromTaskId;
    for (let i = 0; i < updatedPlan.tasks.length; i++) {
      const task = updatedPlan.tasks[i];
      if (task.id === startFromTaskId) shouldRun = true;
      if (!shouldRun || task.status === 'completed') continue;

      updatedPlan.tasks[i] = { ...task, status: 'running', error: undefined };
      setActivePlan({ ...updatedPlan, tasks: [...updatedPlan.tasks] });

      try {
        const res = await fetch('/api/gemini/plan/execute-step', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            objective: updatedPlan.objective,
            task,
            completedResults,
            language,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Task execution failed');

        updatedPlan.tasks[i] = {
          ...task,
          status: 'completed',
          output: data.output,
          citations: data.citations || [],
        };
        completedResults.push({ title: task.title, output: data.output });
      } catch (err) {
        updatedPlan.tasks[i] = {
          ...task,
          status: 'failed',
          error: err instanceof Error ? err.message : 'Execution error',
        };
        updatedPlan.status = 'failed';
        setActivePlan({ ...updatedPlan, tasks: [...updatedPlan.tasks] });
        await persistPlan(updatedPlan, false);
        setExecuting(false);
        return;
      }

      setActivePlan({ ...updatedPlan, tasks: [...updatedPlan.tasks] });
    }

    updatedPlan.status = 'completed';
    setActivePlan(updatedPlan);
    await persistPlan(updatedPlan, false);
    setExecuting(false);
  };

  const completedCount = activePlan?.tasks.filter((t) => t.status === 'completed').length || 0;
  const totalCount = activePlan?.tasks.length || 0;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#14131A] dark:text-[#F2F2F6]">
              Task Planner
            </h1>
            <p className="text-sm text-[#666474] dark:text-[#9492A2]">
              Break complex goals into editable task steps, approve them, and execute with tracked deliverables.
            </p>
          </div>
          {!uid && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="px-3.5 py-2 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors duration-150"
            >
              Sign in to save plans
            </button>
          )}
        </div>

        {/* Plan Creation Form */}
        <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
              Complex Objective
            </label>
            <textarea
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              rows={3}
              placeholder="e.g. Launch a B2B developer SaaS product in 90 days including market research, architecture, pricing, and GTM plan."
              className="w-full p-3 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-sm text-[#14131A] dark:text-[#F2F2F6] placeholder:text-[#666474] dark:placeholder:text-[#9492A2] focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="Optional constraints, budget, stack, or target audience..."
              className="flex-1 px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-sm text-[#14131A] dark:text-[#F2F2F6] placeholder:text-[#666474] dark:placeholder:text-[#9492A2] focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
            />
            <button
              type="button"
              onClick={handleGeneratePlan}
              disabled={generating || !objective.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#7C52DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap transition-opacity duration-150"
            >
              {generating && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{generating ? 'Structuring Plan...' : 'Create Execution Plan'}</span>
            </button>
          </div>
          {error && (
            <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              {error}
            </p>
          )}
        </div>

        {/* Skeleton Loading State */}
        {generating && (
          <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 space-y-4">
            <div className="h-5 w-1/2 luna-skeleton" />
            <div className="h-1.5 w-full luna-skeleton" />
            <div className="space-y-3">
              {[0, 1, 2].map((item) => (
                <div
                  key={item}
                  className="p-4 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] space-y-2"
                >
                  <div className="h-3.5 w-24 luna-skeleton" />
                  <div className="h-4 w-2/3 luna-skeleton" />
                  <div className="h-3 w-full luna-skeleton" />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Empty State */}
        {!generating && !activePlan && savedPlans.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/40 dark:bg-[#18181D]/40 px-6 py-10 text-center space-y-1.5">
            <Circle className="w-6 h-6 mx-auto text-[#7C52DC] dark:text-[#9670F5] opacity-80" />
            <div className="text-sm font-medium text-[#14131A] dark:text-[#F2F2F6]">
              No execution plans yet
            </div>
            <p className="text-xs text-[#666474] dark:text-[#9492A2] max-w-md mx-auto">
              Enter a complex goal above to generate an editable step-by-step plan and execute tasks sequentially.
            </p>
          </div>
        )}

        {/* Active Plan Inspector & Execution Runner */}
        {activePlan && !generating && (
          <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E6E5EE] dark:border-[#2A2A34]">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-[#666474] dark:text-[#9492A2] tabular-nums">
                  <span>Status: {activePlan.status}</span>
                  <span>·</span>
                  <span>
                    {completedCount} / {totalCount} completed ({progressPct}%)
                  </span>
                </div>
                <h2 className="font-display text-lg font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                  {activePlan.title}
                </h2>
                {activePlan.reasoningSummary && (
                  <p className="text-xs text-[#666474] dark:text-[#9492A2] max-w-2xl">
                    {activePlan.reasoningSummary}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {activePlan.status !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => {
                      const newTask: PlanTask = {
                        id: `task_${activePlan.tasks.length + 1}`,
                        title: 'New Custom Step',
                        description: 'Describe the deliverable for this step.',
                        tool: 'reasoning',
                        dependsOn: [],
                        status: 'pending',
                      };
                      setActivePlan({
                        ...activePlan,
                        tasks: [...activePlan.tasks, newTask],
                      });
                    }}
                    disabled={executing}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC] disabled:opacity-50 transition-colors duration-150"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Task</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleApproveAndExecute()}
                  disabled={executing || activePlan.status === 'completed'}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity duration-150"
                >
                  {executing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  <span>
                    {activePlan.status === 'completed'
                      ? 'Plan Completed'
                      : executing
                        ? 'Executing...'
                        : 'Approve & Execute Plan'}
                  </span>
                </button>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full h-1.5 rounded-full bg-[#F1F0F6] dark:bg-[#202027] overflow-hidden">
              <div
                className="h-full bg-[#7C52DC] dark:bg-[#9670F5] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Tasks */}
            <div className="space-y-3">
              {activePlan.tasks.map((task, idx) => (
                <div
                  key={task.id}
                  className="rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 flex-1">
                      <div className="mt-0.5 shrink-0">
                        {task.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        ) : task.status === 'running' ? (
                          <Loader2 className="w-4 h-4 text-[#7C52DC] dark:text-[#9670F5] animate-spin" />
                        ) : task.status === 'failed' ? (
                          <AlertCircle className="w-4 h-4 text-red-500" />
                        ) : (
                          <Circle className="w-4 h-4 text-[#666474] dark:text-[#9492A2]" />
                        )}
                      </div>
                      <div className="flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#666474] dark:text-[#9492A2]">
                          <span className="tabular-nums">Step {String(idx + 1).padStart(2, '0')}</span>
                          <span>·</span>
                          <span>Tool: {task.tool}</span>
                          {task.dependsOn.length > 0 && (
                            <>
                              <span>·</span>
                              <span>Depends on: {task.dependsOn.join(', ')}</span>
                            </>
                          )}
                        </div>
                        {activePlan.status === 'draft' ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={task.title}
                              onChange={(e) => {
                                const next = [...activePlan.tasks];
                                next[idx] = { ...task, title: e.target.value };
                                setActivePlan({ ...activePlan, tasks: next });
                              }}
                              className="w-full px-2.5 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] text-sm font-medium text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
                            />
                            <textarea
                              value={task.description}
                              onChange={(e) => {
                                const next = [...activePlan.tasks];
                                next[idx] = { ...task, description: e.target.value };
                                setActivePlan({ ...activePlan, tasks: next });
                              }}
                              rows={2}
                              className="w-full px-2.5 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] text-xs text-[#666474] dark:text-[#9492A2] focus:outline-none focus:border-[#7C52DC]"
                            />
                          </div>
                        ) : (
                          <>
                            <h3 className="text-sm font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                              {task.title}
                            </h3>
                            <p className="text-xs text-[#666474] dark:text-[#9492A2]">
                              {task.description}
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    {activePlan.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActivePlan({
                            ...activePlan,
                            tasks: activePlan.tasks.filter((_, ti) => ti !== idx),
                          });
                        }}
                        className="p-1.5 rounded-[10px] text-[#666474] hover:text-red-500"
                        title="Remove step"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {task.error && (
                    <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg p-2.5">
                      {task.error}
                    </div>
                  )}

                  {task.output && (
                    <div className="pt-3 border-t border-[#E6E5EE] dark:border-[#2A2A34]">
                      <MarkdownRenderer content={task.output} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Saved Plans History */}
        {savedPlans.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#666474] dark:text-[#9492A2]">
              Saved Plans
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {savedPlans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActivePlan(p)}
                  className="text-start p-3.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors duration-150"
                >
                  <div className="text-sm font-medium text-[#14131A] dark:text-[#F2F2F6] truncate">
                    {p.title}
                  </div>
                  <div className="mt-1 text-xs text-[#666474] dark:text-[#9492A2] tabular-nums">
                    {p.status} · {p.tasks.length} steps
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
