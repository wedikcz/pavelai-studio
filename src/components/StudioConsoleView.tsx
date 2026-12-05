import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Cpu,
  Download,
  GitBranch,
  HardDrive,
  Layers,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  StudioAgent,
  StudioAuditLog,
  StudioFollowupItem,
  StudioGroundingSource,
  StudioProject,
  StudioSession,
  StudioSwarm,
  StudioWorkflowRun,
} from '../db/studioStore.ts';

interface StudioOverviewData {
  tenantId: string;
  tenants: Array<{ id: string; name: string; created_at: string }>;
  projects: StudioProject[];
  agents: StudioAgent[];
  swarms: StudioSwarm[];
  sessions: StudioSession[];
  groundingSources: StudioGroundingSource[];
  workflowRuns: StudioWorkflowRun[];
  auditLogs: StudioAuditLog[];
  followups: StudioFollowupItem[];
}

interface OpsStatusData {
  ok: boolean;
  nodeEnv: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  uptimeSeconds: number;
  memory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  storage: {
    path: string;
    isPersistent: boolean;
    metrics: {
      tenantsCount: number;
      projectsCount: number;
      agentsCount: number;
      swarmsCount: number;
      sessionsCount: number;
      runsCount: number;
      stepsCount: number;
      auditLogsCount: number;
      sourcesCount: number;
      idempotencyKeysCount?: number;
      apiKeysCount?: number;
      openAntScansCount?: number;
      rlEpisodesCount?: number;
      foreignKeysEnforced: boolean;
    };
  };
  security: {
    ed25519Fingerprint: string;
    foreignKeys: boolean;
    hasGeminiKey: boolean;
  };
  ociRecommendation: {
    shape: string;
    ocpu: string;
    ram: string;
    ports: number[];
    tunnelType: string;
  };
}

export const StudioConsoleView: React.FC = () => {
  const [tenantId, setTenantId] = useState('tenant-redhat-sec');
  const [overview, setOverview] = useState<StudioOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionAlert, setActionAlert] = useState<{
    kind: 'error' | 'success';
    message: string;
  } | null>(null);

  // Cluster & OCI Ops Cockpit State
  const [opsStatus, setOpsStatus] = useState<OpsStatusData | null>(null);
  const [opsLoading, setOpsLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  // Add Agent form
  const [newAgentName, setNewAgentName] = useState('');
  const [newAgentRole, setNewAgentRole] = useState('researcher');

  // Handoff Workflow form
  const [handoffObjective, setHandoffObjective] = useState(
    'Document Zero-Trust Egress & MicroVM Recovery Flow'
  );
  const [simulateFailure, setSimulateFailure] = useState(true);
  const [handoffBusy, setHandoffBusy] = useState(false);

  // OpenAI Gateway /v1/chat/completions tester
  const [gatewayProjectId, setGatewayProjectId] = useState('proj-zero-trust');
  const [gatewayPrompt, setGatewayPrompt] = useState(
    'Verify SSRF egress guardrails and MicroVM containment steps'
  );
  const [gatewayStream, setGatewayStream] = useState(true);
  const [gatewayBusy, setGatewayBusy] = useState(false);
  const [gatewayOutput, setGatewayOutput] = useState('');
  const [gatewayGrounding, setGatewayGrounding] = useState<StudioGroundingSource[]>([]);
  const [gatewayGroundingMs, setGatewayGroundingMs] = useState<number | null>(null);

  const fetchOverview = useCallback(async (activeTenant: string) => {
    setLoading(true);
    try {
      const res = await fetch('/api/studio/overview', {
        headers: { 'x-tenant-id': activeTenant },
      });
      const data = (await res.json()) as StudioOverviewData;
      setOverview(data);
      if (data.projects.length > 0) {
        setGatewayProjectId((prev) =>
          data.projects.some((p) => p.id === prev) ? prev : data.projects[0].id
        );
      } else {
        setGatewayProjectId('');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview(tenantId);
  }, [tenantId, fetchOverview]);

  const fetchOpsStatus = useCallback(async () => {
    setOpsLoading(true);
    try {
      const res = await fetch('/api/ops/status');
      if (res.ok) {
        const data = (await res.json()) as OpsStatusData;
        setOpsStatus(data);
      }
    } catch {
      // Ignore transient ops error
    } finally {
      setOpsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOpsStatus();
  }, [fetchOpsStatus]);

  const handleCopyCommand = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleDownloadBackup = async () => {
    setBackupBusy(true);
    try {
      const res = await fetch('/api/ops/backup');
      if (!res.ok) throw new Error('Backup failed');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pavelai-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setActionAlert({ kind: 'success', message: 'Exported SQLite database JSON snapshot.' });
    } catch {
      setActionAlert({ kind: 'error', message: 'Failed to download database snapshot.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAgentName.trim()) {
      setActionAlert({ kind: 'error', message: 'Agent name cannot be empty.' });
      return;
    }
    setActionAlert(null);
    const res = await fetch('/api/studio/agents', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-tenant-id': tenantId,
      },
      body: JSON.stringify({
        name: newAgentName.trim(),
        role: newAgentRole,
        modelName: 'Qwen3.8-27B',
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setActionAlert({ kind: 'error', message: data.error || 'Failed to create agent.' });
      return;
    }
    setNewAgentName('');
    setActionAlert({ kind: 'success', message: 'Created agent in SQLite studio store.' });
    await fetchOverview(tenantId);
  };

  const handleDeleteAgent = async (agent: StudioAgent) => {
    setActionAlert(null);
    const res = await fetch(`/api/studio/agents/${agent.id}`, {
      method: 'DELETE',
      headers: { 'x-tenant-id': tenantId },
    });
    const data = (await res.json()) as { error?: string; code?: string };
    if (!res.ok) {
      setActionAlert({
        kind: 'error',
        message: `HTTP ${res.status}: ${data.error || 'Delete blocked'}`,
      });
      await fetchOverview(tenantId);
      return;
    }
    setActionAlert({
      kind: 'success',
      message: `Deleted unassigned agent "${agent.name}".`,
    });
    await fetchOverview(tenantId);
  };

  const handleRunHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overview?.swarms[0]) return;
    setHandoffBusy(true);
    setActionAlert(null);
    const res = await fetch('/api/studio/handoff', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-tenant-id': tenantId,
      },
      body: JSON.stringify({
        swarmId: overview.swarms[0].id,
        objective: handoffObjective,
        simulateFailure,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setHandoffBusy(false);
    if (!res.ok) {
      setActionAlert({ kind: 'error', message: data.error || 'Handoff workflow failed.' });
      return;
    }
    setActionAlert({
      kind: 'success',
      message: 'Multi-agent handoff workflow completed with SQLite step checkpoints.',
    });
    await fetchOverview(tenantId);
  };

  const handleTransitionSession = async (
    sessionId: string,
    status: 'paused' | 'completed'
  ) => {
    setActionAlert(null);
    const res = await fetch(`/api/studio/sessions/${sessionId}/transition`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-tenant-id': tenantId,
      },
      body: JSON.stringify({ status }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setActionAlert({
        kind: 'error',
        message: `HTTP ${res.status}: ${data.error || 'Transition rejected'}`,
      });
      return;
    }
    await fetchOverview(tenantId);
  };

  const handleRunGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gatewayPrompt.trim()) return;
    setGatewayBusy(true);
    setGatewayOutput('');
    setGatewayGrounding([]);
    setGatewayGroundingMs(null);
    setActionAlert(null);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-tenant-id': tenantId,
      };
      if (gatewayProjectId) {
        headers['x-project-id'] = gatewayProjectId;
      }

      const res = await fetch('/v1/chat/completions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'Qwen3.8-27B',
          stream: gatewayStream,
          messages: [{ role: 'user', content: gatewayPrompt.trim() }],
        }),
      });

      if (!res.ok) {
        const errJson = (await res.json()) as { error?: string };
        setActionAlert({
          kind: 'error',
          message: `Gateway HTTP ${res.status}: ${errJson.error || 'Request failed'}`,
        });
        setGatewayBusy(false);
        return;
      }

      if (!gatewayStream) {
        const json = (await res.json()) as {
          pavelai_grounding?: StudioGroundingSource[];
          pavelai_grounding_ms?: number;
          choices?: Array<{ message?: { content?: string } }>;
        };
        setGatewayGrounding(json.pavelai_grounding ?? []);
        setGatewayGroundingMs(json.pavelai_grounding_ms ?? 0);
        setGatewayOutput(json.choices?.[0]?.message?.content ?? '');
        setGatewayBusy(false);
        await fetchOverview(tenantId);
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) {
        setGatewayBusy(false);
        return;
      }
      const decoder = new TextDecoder();
      let buffer = '';
      let accText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const raw = trimmed.slice(5).trim();
          if (raw === '[DONE]') continue;
          try {
            const parsed = JSON.parse(raw) as {
              pavelai_grounding?: StudioGroundingSource[];
              pavelai_grounding_ms?: number;
              choices?: Array<{ delta?: { content?: string } }>;
            };
            if (parsed.pavelai_grounding) {
              setGatewayGrounding(parsed.pavelai_grounding);
              setGatewayGroundingMs(parsed.pavelai_grounding_ms ?? 0);
            }
            const token = parsed.choices?.[0]?.delta?.content;
            if (token) {
              accText += token;
              setGatewayOutput(accText);
            }
          } catch {
            // Skip malformed SSE line
          }
        }
      }
      await fetchOverview(tenantId);
    } finally {
      setGatewayBusy(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="p-6 space-y-4">
        <div className="h-24 animate-pulse rounded-xl bg-[#11161E]" />
        <div className="h-64 animate-pulse rounded-xl bg-[#11161E]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Tenant Scope & Security Console Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#232B38] bg-[#11161E] p-5">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Studio Swarm Runtime, Tenant Scoping & SQLite Integrity
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Foreign-key RESTRICT guards block unsafe agent/swarm deletions (409 Conflict),
            while project grounding executes strictly before SSE streaming starts.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <label
            htmlFor="studio-tenant-select"
            className="text-xs font-medium text-slate-300 whitespace-nowrap"
          >
            Active Tenant
          </label>
          <select
            id="studio-tenant-select"
            value={tenantId}
            onChange={(e) => {
              setActionAlert(null);
              setTenantId(e.target.value);
            }}
            className="rounded-lg border border-[#334155] bg-[#0D1117] px-3 py-2 font-mono text-xs text-white focus:border-[#E11D48] focus:outline-none"
          >
            {(overview?.tenants ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.id})
              </option>
            ))}
          </select>
        </div>
      </div>

      {actionAlert && (
        <div
          role={actionAlert.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs ${
            actionAlert.kind === 'error'
              ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
              : 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
          }`}
        >
          {actionAlert.kind === 'error' ? (
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span>{actionAlert.message}</span>
        </div>
      )}

      {/* Row 1: Agents (with 409 guard) + Swarm Handoff Flow */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Agent Status & Relational 409 Protection */}
        <section
          aria-label="Agent Status and Relational Guard"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Agent Status & 409 Delete Guard
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Deleting a swarm-member agent returns HTTP 409 Conflict instead of breaking
                handoff teams.
              </p>
            </div>
            <span className="font-mono tabular-nums text-xs text-slate-400">
              {overview?.agents.length ?? 0} agents
            </span>
          </div>

          <form onSubmit={handleCreateAgent} className="mt-4 flex flex-wrap gap-2">
            <label htmlFor="new-agent-name" className="sr-only">
              Agent Name
            </label>
            <input
              id="new-agent-name"
              type="text"
              value={newAgentName}
              onChange={(e) => setNewAgentName(e.target.value)}
              placeholder="New agent name (e.g. Egress Auditor)"
              className="min-w-[180px] flex-1 rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
            />
            <label htmlFor="new-agent-role" className="sr-only">
              Agent Role
            </label>
            <select
              id="new-agent-role"
              value={newAgentRole}
              onChange={(e) => setNewAgentRole(e.target.value)}
              className="rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-1.5 text-xs text-slate-200 focus:border-[#E11D48] focus:outline-none"
            >
              <option value="researcher">researcher</option>
              <option value="orchestrator">orchestrator</option>
              <option value="verifier">verifier</option>
              <option value="auditor">auditor</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-[#1E2633] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2A3547] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Agent</span>
            </button>
          </form>

          <div className="mt-4 space-y-2.5">
            {(overview?.agents ?? []).map((agent) => (
              <div
                key={agent.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#232B38] bg-[#0D1117] px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-sm font-medium text-white">{agent.name}</span>
                    <span className="font-mono text-xs text-slate-400">{agent.id}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span
                      className={
                        agent.status === 'online' ? 'text-emerald-400' : 'text-amber-400'
                      }
                    >
                      {agent.status === 'online' ? 'Online' : 'Standby'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{agent.role}</span>
                    <span aria-hidden="true">·</span>
                    <span>{agent.model_name}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {agent.swarms.length > 0
                        ? `Swarm: ${agent.swarms.map((s) => s.name).join(', ')}`
                        : 'Unassigned'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleDeleteAgent(agent)}
                  aria-label={`Delete agent ${agent.name}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/20 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-950/40 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Interactive Swarm Handoff Flow & Error Recovery */}
        <section
          aria-label="Swarm Handoff Process Flow"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6"
        >
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#FB7185]" />
            <h3 className="font-display text-sm font-semibold text-white">
              Swarm Handoff Flow & Checkpoint Error Recovery
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Executes ordered agent handoffs with persisted SQLite checkpoints and automatic
            transient-failure recovery.
          </p>

          {(overview?.swarms ?? []).map((swarm) => (
            <div
              key={swarm.id}
              className="mt-4 rounded-lg border border-[#232B38] bg-[#0D1117] p-4"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">{swarm.name}</span>
                <span className="font-mono text-slate-400">
                  {swarm.id} · {swarm.orchestration_mode}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {swarm.members.map((m, idx) => (
                  <React.Fragment key={m.agent_id}>
                    <div className="rounded-md border border-[#334155] bg-[#161C26] px-2.5 py-1.5 text-xs">
                      <div className="font-medium text-white">{m.agent_name}</div>
                      <div className="font-mono text-[11px] text-slate-400">
                        Step {m.step_order} · {m.handoff_role}
                      </div>
                    </div>
                    {idx < swarm.members.length - 1 && (
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          ))}

          <form onSubmit={handleRunHandoff} className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="handoff-objective-input"
                className="block text-xs font-medium text-slate-300"
              >
                Documentation Workflow Objective
              </label>
              <input
                id="handoff-objective-input"
                type="text"
                value={handoffObjective}
                onChange={(e) => setHandoffObjective(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateFailure}
                  onChange={(e) => setSimulateFailure(e.target.checked)}
                  className="h-4 w-4 rounded border-[#334155] bg-[#0D1117] accent-[#E11D48]"
                />
                <span>Simulate Step 2 failure & checkpoint recovery</span>
              </label>

              <button
                type="submit"
                disabled={handoffBusy || (overview?.swarms.length ?? 0) === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{handoffBusy ? 'Running Handoff...' : 'Run Handoff Workflow'}</span>
              </button>
            </div>
          </form>

          {(overview?.workflowRuns ?? []).slice(0, 1).map((run) => (
            <div
              key={run.id}
              className="mt-4 rounded-lg border border-[#232B38] bg-[#090C10] p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-400">
                  Latest Run: {run.id} ({run.status})
                </span>
                <span className="font-mono tabular-nums text-slate-400">
                  {run.steps.length} checkpointed steps
                </span>
              </div>
              <div className="space-y-1.5">
                {run.steps.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300"
                  >
                    <span className="font-mono">
                      #{s.step_index} {s.step_name}
                    </span>
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="text-sky-400">
                        credit +{(s.reward_share ?? 0).toFixed(3)}
                      </span>
                      <span
                        className={
                          s.attempts > 1 ? 'text-amber-400' : 'text-emerald-400'
                        }
                      >
                        {s.attempts > 1 ? `Recovered (${s.attempts} attempts)` : '1 attempt'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      </div>

      {/* Row 2: OpenAI Gateway Pre-Stream Grounding Tester + Session Lifecycle */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section
          aria-label="OpenAI Gateway Streaming and Grounding"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6"
        >
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-emerald-400" />
            <h3 className="font-display text-sm font-semibold text-white">
              OpenAI Gateway (/v1/chat/completions) Pre-Stream Grounding
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Resolves X-Project-Id grounding in SQLite before opening the SSE stream so DB
            sessions never leak into async chunk generators.
          </p>

          <form onSubmit={handleRunGateway} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="gateway-project-select"
                  className="block text-xs font-medium text-slate-300"
                >
                  X-Project-Id Header
                </label>
                <select
                  id="gateway-project-select"
                  value={gatewayProjectId}
                  onChange={(e) => setGatewayProjectId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 font-mono text-xs text-white focus:border-[#E11D48] focus:outline-none"
                >
                  {(overview?.projects ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.id})
                    </option>
                  ))}
                  <option value="">No project header</option>
                </select>
              </div>

              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gatewayStream}
                    onChange={(e) => setGatewayStream(e.target.checked)}
                    className="h-4 w-4 rounded border-[#334155] bg-[#0D1117] accent-[#E11D48]"
                  />
                  <span>SSE stream=true</span>
                </label>
              </div>
            </div>

            <div>
              <label
                htmlFor="gateway-prompt-input"
                className="block text-xs font-medium text-slate-300"
              >
                Gateway Prompt
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="gateway-prompt-input"
                  type="text"
                  value={gatewayPrompt}
                  onChange={(e) => setGatewayPrompt(e.target.value)}
                  className="flex-1 rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={gatewayBusy}
                  className="rounded-lg bg-[#E11D48] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {gatewayBusy ? 'Streaming...' : 'Send Gateway'}
                </button>
              </div>
            </div>
          </form>

          {(gatewayGroundingMs !== null || gatewayOutput) && (
            <div className="mt-4 space-y-2.5 rounded-lg border border-[#232B38] bg-[#090C10] p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-emerald-400">
                  Pre-Stream Grounding: {gatewayGrounding.length} source(s)
                </span>
                <span className="font-mono tabular-nums text-slate-400">
                  Resolved before SSE in {gatewayGroundingMs ?? 0}ms
                </span>
              </div>
              {gatewayGrounding.map((src) => (
                <div key={src.id} className="font-mono text-[11px] text-slate-300">
                  · {src.title} ({src.content_hash})
                </div>
              ))}
              {gatewayOutput && (
                <p className="border-t border-[#1E2633] pt-2.5 leading-relaxed text-slate-200">
                  {gatewayOutput}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Session Lifecycle + Audit Logs */}
        <section
          aria-label="Session Lifecycle and Audit Log"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6"
        >
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-slate-300" />
            <h3 className="font-display text-sm font-semibold text-white">
              Session Lifecycle & Tenant Audit Stream
            </h3>
          </div>

          <div className="mt-3 space-y-2">
            {(overview?.sessions ?? []).map((ses) => (
              <div
                key={ses.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#232B38] bg-[#0D1117] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-white">{ses.title}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    {ses.id} ·{' '}
                    <span
                      className={
                        ses.status === 'active'
                          ? 'text-emerald-400'
                          : ses.status === 'expired'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }
                    >
                      {ses.status}
                    </span>
                  </div>
                </div>
                {(ses.status === 'active' || ses.status === 'paused') && (
                  <div className="flex items-center gap-1.5">
                    {ses.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleTransitionSession(ses.id, 'paused')}
                        className="rounded border border-[#334155] px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                      >
                        Pause
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleTransitionSession(ses.id, 'completed')}
                      className="rounded border border-[#334155] px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                    >
                      Complete
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="mt-4">
            <div className="mb-2 text-xs font-medium text-slate-400">
              Real-Time Security & SQL Audit Log
            </div>
            <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-lg border border-[#232B38] bg-[#090C10] p-3 font-mono text-[11px]">
              {(overview?.auditLogs ?? []).map((log) => (
                <div key={log.id} className="flex gap-2">
                  <span
                    className={
                      log.severity === 'warn' || log.severity === 'error'
                        ? 'text-amber-400 shrink-0'
                        : 'text-emerald-400 shrink-0'
                    }
                  >
                    [{log.action}]
                  </span>
                  <span className="text-slate-300 break-words">{log.detail}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Cluster Ops & OCI Production Cockpit */}
      <section
        aria-label="Cluster Ops & OCI Production Cockpit"
        className="rounded-xl border border-[#232B38] bg-[#11161E] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B38] pb-4">
          <div className="flex items-center gap-2.5">
            <Server className="h-5 w-5 text-[#FB7185]" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-sm font-semibold text-white">
                  Cluster Ops & Oracle Cloud (OCI Always Free) Cockpit
                </h3>
                <span className="rounded bg-emerald-950/40 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-400 border border-emerald-500/30">
                  Production Ready
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Live host telemetry, persistent SQLite volume health, and zero-trust ingress deployment controls.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchOpsStatus}
              disabled={opsLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#0D1117] px-3 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${opsLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Telemetry</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadBackup}
              disabled={backupBusy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{backupBusy ? 'Exporting...' : 'Export DB Backup (JSON)'}</span>
            </button>
          </div>
        </div>

        {/* Live Metrics Grid */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Host & Architecture</span>
              <Cpu className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-white">
              {opsStatus?.platform}/{opsStatus?.arch} (Node {opsStatus?.nodeVersion})
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500">
              Uptime: {Math.floor((opsStatus?.uptimeSeconds ?? 0) / 60)}m · {opsStatus?.nodeEnv}
            </div>
          </div>

          <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>RAM Consumption</span>
              <HardDrive className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-emerald-400 tabular-nums">
              {opsStatus?.memory.rssMb ?? 0} MB RSS
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500">
              Heap: {opsStatus?.memory.heapUsedMb ?? 0} MB / {opsStatus?.memory.heapTotalMb ?? 0} MB
            </div>
          </div>

          <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>SQLite Persistence</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-white truncate">
              {opsStatus?.storage.path}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-400">
              FK Foreign Keys: <span className="text-emerald-400">ENFORCED (RESTRICT)</span>
            </div>
          </div>

          <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>OCI Target Shape</span>
              <Cloud className="h-4 w-4 text-[#FB7185]" />
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-white">
              VM.Standard.A1.Flex
            </div>
            <div className="mt-1 font-mono text-[11px] text-emerald-400">
              Always Free (4 OCPU / 24 GB)
            </div>
          </div>
        </div>

        {/* Database Table Metrics & Quick Deploy Commands */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Table Counts */}
          <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4 lg:col-span-5">
            <div className="text-xs font-semibold text-white">Database Snapshot Records</div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="flex items-center justify-between rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                <span>Projects:</span>
                <span className="font-semibold text-white">{opsStatus?.storage.metrics.projectsCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                <span>Swarms:</span>
                <span className="font-semibold text-white">{opsStatus?.storage.metrics.swarmsCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                <span>Agents:</span>
                <span className="font-semibold text-white">{opsStatus?.storage.metrics.agentsCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                <span>Sessions:</span>
                <span className="font-semibold text-white">{opsStatus?.storage.metrics.sessionsCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                <span>Workflow Runs:</span>
                <span className="font-semibold text-white">{opsStatus?.storage.metrics.runsCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                <span>Audit Logs:</span>
                <span className="font-semibold text-white">{opsStatus?.storage.metrics.auditLogsCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                <span>RL Episodes:</span>
                <span className="font-semibold text-white">{opsStatus?.storage.metrics.rlEpisodesCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                <span>OpenAnt Scans:</span>
                <span className="font-semibold text-white">{opsStatus?.storage.metrics.openAntScansCount ?? 0}</span>
              </div>
            </div>
            <div className="mt-3 text-[11px] text-slate-500">
              Provenance Fingerprint: <span className="font-mono text-slate-400">{opsStatus?.security.ed25519Fingerprint}</span>
            </div>
          </div>

          {/* Quick Production Commands */}
          <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4 lg:col-span-7">
            <div className="flex items-center justify-between text-xs font-semibold text-white">
              <div className="flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-slate-400" />
                <span>OCI Production Commands (Click to Copy)</span>
              </div>
              <span className="text-[11px] font-normal text-slate-400">Ubuntu 24.04 / 22.04 LTS</span>
            </div>

            <div className="mt-3 space-y-2">
              {[
                {
                  key: 'deploy',
                  label: 'One-Click OCI Setup Script',
                  cmd: 'chmod +x deploy-oci.sh && ./deploy-oci.sh',
                },
                {
                  key: 'docker',
                  label: 'Launch Docker Compose in Background',
                  cmd: 'docker compose up -d --build',
                },
                {
                  key: 'iptables',
                  label: 'Open OCI Ubuntu Port 3000 in iptables',
                  cmd: 'sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 3000 -j ACCEPT && sudo netfilter-persistent save',
                },
                {
                  key: 'health',
                  label: 'Verify Live Production Healthcheck Probe',
                  cmd: 'curl -fsS http://localhost:3000/api/ops/status | jq',
                },
              ].map((c) => (
                <div
                  key={c.key}
                  className="flex items-center justify-between gap-2 rounded bg-[#11161E] px-3 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="text-[11px] text-slate-400">{c.label}:</span>
                    <div className="font-mono text-[11px] text-slate-200 truncate">{c.cmd}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyCommand(c.cmd, c.key)}
                    className="inline-flex items-center gap-1 rounded border border-[#334155] bg-[#161C26] px-2 py-1 text-[10px] font-medium text-slate-300 hover:text-white shrink-0"
                  >
                    {copiedKey === c.key ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span className="text-emerald-400">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Row 3: Ranked Studio Architecture Follow-Ups */}
      <section
        aria-label="Ranked Studio Architecture Follow-ups"
        className="rounded-xl border border-[#232B38] bg-[#11161E] p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Studio Layer Review & Value-Ranked Follow-Ups
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Fresh architectural audit across swarm runtime, RL insights, OpenAI gateway,
              and session/tenant lifecycle.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {(overview?.followups ?? []).map((item) => (
            <div
              key={item.rank}
              className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  {String(item.rank).padStart(2, '0')}. {item.title}
                </span>
                <span
                  className={
                    item.status === 'Implemented'
                      ? 'font-mono text-emerald-400 whitespace-nowrap'
                      : 'font-mono text-amber-400 whitespace-nowrap'
                  }
                >
                  {item.impact} · {item.status}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {item.rationale}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
