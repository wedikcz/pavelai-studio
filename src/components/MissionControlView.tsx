import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Lock,
  Play,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type {
  EvidenceClaim,
  Mission,
  MissionTask,
  StrategyArmId,
  WorkflowDocument,
  WorkflowEvent,
} from '../engine/types.ts';
import { SwarmTopologyGraph } from './SwarmTopologyGraph.tsx';

interface MissionControlViewProps {
  mission: Mission | undefined;
  claims: EvidenceClaim[];
  document: WorkflowDocument | undefined;
  events: WorkflowEvent[];
  hasGeminiKey: boolean;
  composerOpen: boolean;
  onToggleComposer: (open: boolean) => void;
  onLaunchMission: (payload: {
    prompt: string;
    targetUrl?: string;
    strategyArm: StrategyArmId | 'auto';
    engineMode: 'deterministic-local' | 'gemini-server' | 'ollama';
    requireApprovalGate: boolean;
    hasScopeAuthorization: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  onResolveApproval: (
    missionId: string,
    decision: 'approved' | 'denied'
  ) => Promise<void>;
  onRunTerminalCommand: (missionId: string, command: string) => Promise<void>;
  onVerifyDocument: (
    docId: string
  ) => Promise<{ verified: boolean; artifactHash: string; publicKeyFingerprint: string }>;
}

type WorkbenchPaneTab = 'plan' | 'topology' | 'terminal' | 'evidence' | 'document';

function taskStatusBadge(status: MissionTask['status']): {
  label: string;
  cls: string;
} {
  switch (status) {
    case 'completed':
      return { label: 'Completed', cls: 'text-emerald-400' };
    case 'awaiting_approval':
      return { label: 'Approval Gate', cls: 'text-amber-400' };
    case 'running':
      return { label: 'Running', cls: 'text-sky-400' };
    case 'blocked':
    case 'failed':
      return { label: 'Blocked', cls: 'text-rose-400' };
    default:
      return { label: 'Queued', cls: 'text-slate-400' };
  }
}

export const MissionControlView: React.FC<MissionControlViewProps> = ({
  mission,
  claims,
  document,
  events,
  hasGeminiKey,
  composerOpen,
  onToggleComposer,
  onLaunchMission,
  onResolveApproval,
  onRunTerminalCommand,
  onVerifyDocument,
}) => {
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchPaneTab>('plan');
  const [prompt, setPrompt] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [strategyArm, setStrategyArm] = useState<StrategyArmId | 'auto'>('auto');
  const [engineMode, setEngineMode] = useState<
    'deterministic-local' | 'gemini-server' | 'ollama'
  >('deterministic-local');
  const [requireApprovalGate, setRequireApprovalGate] = useState(true);
  const [hasScopeAuthorization, setHasScopeAuthorization] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [terminalInput, setTerminalInput] = useState('');
  const [terminalBusy, setTerminalBusy] = useState(false);
  const [docViewMode, setDocViewMode] = useState<'markdown' | 'typst'>('markdown');
  const [verifyState, setVerifyState] = useState<{
    docId: string;
    verified: boolean;
    fingerprint: string;
  } | null>(null);

  const missionEvents = useMemo(() => {
    if (!mission) return events;
    const filtered = events.filter(
      (e) => e.missionId === mission.id || e.type === 'pty.line'
    );
    return filtered.slice(-40);
  }, [events, mission]);

  const missionPtyLines = useMemo(() => {
    return missionEvents.filter((e) => e.type === 'pty.line');
  }, [missionEvents]);

  const handleLaunchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      setFormError('Workflow documentation prompt is required.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    const res = await onLaunchMission({
      prompt: prompt.trim(),
      targetUrl: targetUrl.trim() || undefined,
      strategyArm,
      engineMode,
      requireApprovalGate,
      hasScopeAuthorization,
    });
    setSubmitting(false);
    if (!res.ok) {
      setFormError(res.error || 'Failed to launch mission.');
      return;
    }
    setPrompt('');
    setTargetUrl('');
    onToggleComposer(false);
  };

  const handleCommandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mission || !terminalInput.trim()) return;
    setTerminalBusy(true);
    await onRunTerminalCommand(mission.id, terminalInput.trim());
    setTerminalInput('');
    setTerminalBusy(false);
  };

  const handleVerify = async () => {
    if (!document) return;
    const result = await onVerifyDocument(document.id);
    setVerifyState({
      docId: document.id,
      verified: result.verified,
      fingerprint: result.publicKeyFingerprint,
    });
  };

  const handleExportMarkdown = () => {
    if (!document) return;
    const blob = new Blob([document.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${document.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid h-full grid-cols-1 gap-4 p-4 sm:p-6 xl:grid-cols-12">
      {/* Left/Center Pane: Executive Chat & Manus-like Composer */}
      <section
        aria-label="Executive Mission Stream"
        className="flex flex-col rounded-xl border border-[#232B38] bg-[#11161E] xl:col-span-6"
      >
        <div className="flex items-center justify-between border-b border-[#232B38] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="font-display truncate text-sm font-semibold text-white">
              {mission ? mission.title : 'Select or Launch a Mission'}
            </h2>
            {mission && (
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-mono">{mission.id}</span>
                <span aria-hidden="true">·</span>
                <span>{mission.modelName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{mission.strategyArm}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onToggleComposer(!composerOpen)}
            className="rounded-lg border border-[#334155] bg-[#161C26] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#475569] hover:text-white whitespace-nowrap shrink-0"
          >
            {composerOpen ? 'Hide Composer' : 'Compose Mission'}
          </button>
        </div>

        {/* Mission Composer */}
        {composerOpen && (
          <form
            onSubmit={handleLaunchSubmit}
            className="border-b border-[#232B38] bg-[#0D1117] p-5 space-y-4"
          >
            <div>
              <label
                htmlFor="mission-prompt-input"
                className="block text-xs font-medium text-slate-300"
              >
                Workflow Documentation Objective
              </label>
              <textarea
                id="mission-prompt-input"
                rows={3}
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="Describe the workflow to audit, verify, and document (e.g., Document zero-trust Kubernetes egress & SSRF guard pipeline)"
                className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#11161E] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="strategy-select"
                  className="block text-xs font-medium text-slate-400"
                >
                  RL Strategy Arm
                </label>
                <select
                  id="strategy-select"
                  value={strategyArm}
                  onChange={(e) => setStrategyArm(e.target.value as StrategyArmId | 'auto')}
                  className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#11161E] px-2.5 py-2 text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                >
                  <option value="auto">Auto (UCB1 Bandit)</option>
                  <option value="local-wasm-script">WASM T0 + MicroVM T3</option>
                  <option value="search-crawl-verify">SearXNG + SSRF Crawl</option>
                  <option value="cache-first">Cache + Local Retrieval</option>
                  <option value="deep-re-inspect">T2 Static RE Inspection</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="runtime-select"
                  className="block text-xs font-medium text-slate-400"
                >
                  Model Plane Runtime
                </label>
                <select
                  id="runtime-select"
                  value={engineMode}
                  onChange={(e) =>
                    setEngineMode(
                      e.target.value as 'deterministic-local' | 'gemini-server' | 'ollama'
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#11161E] px-2.5 py-2 text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                >
                  <option value="deterministic-local">
                    Deterministic Local Policy Engine
                  </option>
                  <option value="gemini-server">
                    Gemini 4 Hydrogen {hasGeminiKey ? '(Server Key Ready)' : '(Key Required)'}
                  </option>
                  <option value="ollama">Local Ollama (127.0.0.1:11434)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="target-url-input"
                  className="block text-xs font-medium text-slate-400"
                >
                  Target Scope URL (Optional)
                </label>
                <input
                  id="target-url-input"
                  type="text"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="https://docs.kernel.org/"
                  className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#11161E] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireApprovalGate}
                    onChange={(e) => setRequireApprovalGate(e.target.checked)}
                    className="h-4 w-4 rounded border-[#334155] bg-[#11161E] accent-[#E11D48]"
                  />
                  <span>Require T3 Approval Gate</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasScopeAuthorization}
                    onChange={(e) => setHasScopeAuthorization(e.target.checked)}
                    className="h-4 w-4 rounded border-[#334155] bg-[#11161E] accent-[#E11D48]"
                  />
                  <span>T2 RE Scope Authorized</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#BE123C] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{submitting ? 'Launching...' : 'Launch Mission'}</span>
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{formError}</span>
              </div>
            )}
          </form>
        )}

        {/* Executive Stream Turns */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {!mission ? (
            <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-6 text-center text-sm text-slate-400">
              No active mission selected. Click Compose Mission to begin.
            </div>
          ) : (
            <>
              {mission.turns.map((turn) => (
                <article
                  key={turn.id}
                  className={`rounded-lg border p-4 ${
                    turn.role === 'user'
                      ? 'border-[#2D3748] bg-[#161C26]'
                      : 'border-[#232B38] bg-[#0D1117]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-white">{turn.title}</h3>
                    <span className="font-mono tabular-nums text-[11px] text-slate-400">
                      seq #{turn.seq}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-200">
                    {turn.content}
                  </p>
                  {turn.meta && (
                    <div className="mt-2.5 text-xs text-slate-400">{turn.meta}</div>
                  )}
                </article>
              ))}

              {/* Pending Approval Gate Control */}
              {mission.approvalGate?.status === 'pending' && (
                <div
                  role="region"
                  aria-label="Human Approval Gate"
                  className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-4"
                >
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-amber-200">
                        Approval Gate: {mission.approvalGate.capability} (Tier{' '}
                        {mission.approvalGate.tier})
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        {mission.approvalGate.reason}
                      </p>
                      <div className="mt-2 font-mono text-[11px] text-slate-400 break-all">
                        Target: {mission.approvalGate.targetResource}
                      </div>
                      <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onResolveApproval(mission.id, 'approved')}
                          className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0"
                        >
                          Approve Execution
                        </button>
                        <button
                          type="button"
                          onClick={() => onResolveApproval(mission.id, 'denied')}
                          className="rounded-lg border border-rose-500/50 bg-[#161C26] px-3.5 py-2 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-950/40 whitespace-nowrap shrink-0"
                        >
                          Deny Gate
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {mission.errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <div>
                    <div className="font-semibold">Execution Error</div>
                    <div className="mt-1 text-rose-300">{mission.errorMessage}</div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Right Split Pane: Plan & DAG | Terminal | Evidence | Document */}
      <section
        aria-label="Mission Workbench"
        className="flex flex-col rounded-xl border border-[#232B38] bg-[#11161E] xl:col-span-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232B38] px-4 py-2.5">
          <div
            role="tablist"
            aria-label="Workbench Views"
            className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#0D1117] p-1"
          >
            {(
              [
                { id: 'plan', label: 'Plan & DAG' },
                { id: 'topology', label: 'Swarm Topology' },
                { id: 'terminal', label: 'Terminal' },
                { id: 'evidence', label: `Evidence (${claims.length})` },
                { id: 'document', label: 'Document' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={workbenchTab === tab.id}
                onClick={() => setWorkbenchTab(tab.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 whitespace-nowrap shrink-0 ${
                  workbenchTab === tab.id
                    ? 'bg-[#1E2633] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {mission && (
            <span className="font-mono text-[11px] text-slate-400">
              {mission.dekFingerprint}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {workbenchTab === 'topology' && (
            <SwarmTopologyGraph mission={mission} events={events} />
          )}

          {workbenchTab === 'plan' && mission && (
            <div className="space-y-5">
              {/* SVG Task Dependency Graph */}
              <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-200">
                    Execution Task DAG
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums text-slate-400">
                      {mission.tasks.filter((t) => t.status === 'completed').length}/
                      {mission.tasks.length} nodes completed
                    </span>
                    <button
                      type="button"
                      onClick={() => setWorkbenchTab('topology')}
                      className="rounded border border-[#334155] bg-[#161C26] px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:border-sky-400/50 hover:text-white whitespace-nowrap shrink-0"
                    >
                      Swarm Topology →
                    </button>
                  </div>
                </div>
                <div className="w-full">
                  <svg
                    viewBox="0 0 604 88"
                    className="h-auto w-full"
                    role="img"
                    aria-label="Mission task dependency graph"
                  >
                    {mission.tasks.map((task, idx) => {
                      const x = 6 + idx * 120;
                      const strokeColor =
                        task.status === 'completed'
                          ? '#16A34A'
                          : task.status === 'awaiting_approval'
                            ? '#D97706'
                            : task.status === 'blocked' || task.status === 'failed'
                              ? '#DC2626'
                              : '#334155';
                      return (
                        <g key={task.id}>
                          {idx < mission.tasks.length - 1 && (
                            <line
                              x1={x + 110}
                              y1={44}
                              x2={x + 120}
                              y2={44}
                              stroke="#334155"
                              strokeWidth="2"
                            />
                          )}
                          <rect
                            x={x}
                            y={14}
                            width={110}
                            height={58}
                            rx={8}
                            fill="#161C26"
                            stroke={strokeColor}
                            strokeWidth="1.5"
                          />
                          <text
                            x={x + 9}
                            y={35}
                            fill="#94A3B8"
                            fontSize="9.5"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            T{task.tier} · Node {idx + 1}
                          </text>
                          <text
                            x={x + 9}
                            y={54}
                            fill="#F1F5F9"
                            fontSize="9.5"
                            fontFamily="Plus Jakarta Sans, sans-serif"
                          >
                            {task.capability}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>

              {/* Manus-like Todo Checklist */}
              <div className="space-y-2.5">
                {mission.tasks.map((task, idx) => {
                  const badge = taskStatusBadge(task.status);
                  return (
                    <div
                      key={task.id}
                      className="rounded-lg border border-[#232B38] bg-[#0D1117] px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {task.status === 'completed' ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : task.status === 'awaiting_approval' ? (
                            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
                          ) : (
                            <Clock className="h-4 w-4 shrink-0 text-slate-500" />
                          )}
                          <span className="truncate text-sm font-medium text-slate-100">
                            {idx + 1}. {task.title}
                          </span>
                        </div>
                        <span
                          className={`text-xs font-medium whitespace-nowrap shrink-0 ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-6 text-xs text-slate-400">
                        <span className="font-mono text-slate-300">{task.capability}</span>
                        <span aria-hidden="true">·</span>
                        <span>Tier {task.tier}</span>
                        <span aria-hidden="true">·</span>
                        <span>Net: {task.network}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {task.durationMs}ms
                        </span>
                      </div>
                      {task.outputSummary && (
                        <div className="mt-1.5 pl-6 text-xs text-slate-300">
                          {task.outputSummary}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {workbenchTab === 'terminal' && (
            <div className="flex h-full flex-col rounded-lg border border-[#232B38] bg-[#090C10]">
              <div className="flex items-center justify-between border-b border-[#232B38] px-4 py-2 text-xs text-slate-400">
                <div className="flex items-center gap-2">
                  <Terminal className="h-3.5 w-3.5 text-slate-300" />
                  <span>Deterministic Sandbox PTY Stream</span>
                </div>
                <span className="font-mono tabular-nums">
                  {missionPtyLines.length} lines
                </span>
              </div>
              <div
                data-testid="pty-stream"
                className="flex-1 space-y-1.5 overflow-y-auto p-4 font-mono text-xs leading-relaxed text-slate-200 min-h-[260px]"
              >
                {missionPtyLines.length === 0 ? (
                  <div className="text-slate-500">
                    Waiting for sandbox PTY events. Try running "help" below.
                  </div>
                ) : (
                  missionPtyLines.map((ev) => (
                    <div key={ev.seq} className="flex gap-3">
                      <span className="shrink-0 tabular-nums text-slate-500">
                        #{String(ev.seq).padStart(3, '0')}
                      </span>
                      <span className="break-all text-slate-200">{ev.summary}</span>
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={handleCommandSubmit}
                className="flex items-center gap-2 border-t border-[#232B38] p-3"
              >
                <label htmlFor="pty-cmd-input" className="sr-only">
                  Sandbox command
                </label>
                <input
                  id="pty-cmd-input"
                  type="text"
                  value={terminalInput}
                  onChange={(e) => setTerminalInput(e.target.value)}
                  placeholder='Run T0 command (e.g. "ssrf http://169.254.169.254", "rl status", "help")'
                  className="flex-1 rounded-md border border-[#232B38] bg-[#11161E] px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={terminalBusy || !mission}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1E2633] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2A3547] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3 w-3" />
                  <span>Execute</span>
                </button>
              </form>
            </div>
          )}

          {workbenchTab === 'evidence' && (
            <div className="space-y-3">
              {claims.length === 0 ? (
                <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-6 text-center text-xs text-slate-400">
                  No verified evidence spans recorded for this mission yet.
                </div>
              ) : (
                claims.map((claim) => (
                  <div
                    key={claim.id}
                    className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-emerald-400">
                        {claim.verified ? 'Verified Claim' : 'Unverified'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-400">
                        Confidence {(claim.confidence * 100).toFixed(0)}% · offset{' '}
                        {claim.spanOffset}..{claim.spanOffset + claim.spanLength}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-100">
                      {claim.claim}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="text-amber-300">Untrusted Source Fenced</span>
                      <span aria-hidden="true">·</span>
                      <span>{claim.sourceTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono truncate max-w-[240px]">
                        {claim.sourceUrl}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {workbenchTab === 'document' && (
            <div className="space-y-4">
              {!document ? (
                <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-6 text-center text-xs text-slate-400">
                  Workflow document will be synthesized and Ed25519-signed once all tasks
                  complete.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#232B38] bg-[#0D1117] p-3.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium text-white">
                        <FileText className="h-4 w-4 text-[#FB7185]" />
                        <span className="truncate">{document.title}</span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-400 truncate">
                        {document.artifactHash.slice(0, 34)}... ·{' '}
                        {document.publicKeyFingerprint}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center rounded-md bg-[#161C26] p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setDocViewMode('markdown')}
                          className={`rounded px-2.5 py-1 text-xs ${
                            docViewMode === 'markdown'
                              ? 'bg-[#232B38] text-white'
                              : 'text-slate-400'
                          }`}
                        >
                          Markdown
                        </button>
                        <button
                          type="button"
                          onClick={() => setDocViewMode('typst')}
                          className={`rounded px-2.5 py-1 text-xs ${
                            docViewMode === 'typst'
                              ? 'bg-[#232B38] text-white'
                              : 'text-slate-400'
                          }`}
                        >
                          Typst
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleVerify}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#334155] bg-[#161C26] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0"
                      >
                        <Lock className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Verify Signature</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleExportMarkdown}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#1E2633] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#2A3547] whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Export</span>
                      </button>
                    </div>
                  </div>

                  {verifyState && verifyState.docId === document.id && (
                    <div
                      role="status"
                      className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/25 px-3.5 py-2 text-xs text-emerald-300"
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span>
                        {verifyState.verified
                          ? `Ed25519 Signature Valid (${verifyState.fingerprint})`
                          : 'Signature mismatch detected'}
                      </span>
                    </div>
                  )}

                  <pre className="whitespace-pre-wrap rounded-lg border border-[#232B38] bg-[#0D1117] p-4 font-mono text-xs leading-relaxed text-slate-200">
                    {docViewMode === 'markdown' ? document.markdown : document.typstSource}
                  </pre>
                </>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
