import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Play,
  ShieldAlert,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import {
  buildSdkCodeSnippet,
  type AutoRlPolicyMode,
  type CopilotRunResult,
  type CopilotToolSpec,
  type OpenSdkId,
  type OpenSdkSpec,
} from '../engine/copilotSdk.ts';
import type { FrontierModelId, FrontierModelSpec } from '../engine/frontierModels.ts';
import type { RLEpisode, StrategyArm } from '../engine/types.ts';

interface CopilotSdkStudioViewProps {
  hasGeminiKey: boolean;
  onEpisodeRecorded?: (episode: RLEpisode, updatedArms: StrategyArm[]) => void;
}

interface CopilotStatePayload {
  trustedBaseUrl: string;
  trustedSource: string;
  sdks: OpenSdkSpec[];
  tools: CopilotToolSpec[];
  frontierModels: FrontierModelSpec[];
  banditArms: StrategyArm[];
  episodesCount: number;
  hasGeminiKey: boolean;
  recentRuns: CopilotRunResult[];
}

const POLICY_MODE_LABELS: Record<AutoRlPolicyMode, string> = {
  'auto-ucb1': 'Auto-UCB1 (Adaptive Explore/Exploit)',
  'exploit-best': 'Exploit Highest Mean Reward',
  'explore-uncertain': 'Explore Least-Sampled Arm',
  'deterministic-strict': 'Deterministic Strict (Zero-Egress)',
};

export const CopilotSdkStudioView: React.FC<CopilotSdkStudioViewProps> = ({
  hasGeminiKey,
  onEpisodeRecorded,
}) => {
  const [state, setState] = useState<CopilotStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Copilot Execution State
  const [prompt, setPrompt] = useState(
    'Validate https://docs.kernel.org against SSRF rules, audit policy decision tree, and evaluate UCB1 RL bandit stability.'
  );
  const [targetUrl, setTargetUrl] = useState('https://docs.kernel.org');
  const [policyMode, setPolicyMode] = useState<AutoRlPolicyMode>('auto-ucb1');
  const [selectedModelId, setSelectedModelId] = useState<FrontierModelId>('gemini-4-hydrogen');
  const [executionMode, setExecutionMode] = useState<'auto-rl-worker' | 'gemini-live'>(
    'auto-rl-worker'
  );
  const [enabledTools, setEnabledTools] = useState<string[]>([
    'ssrf_validate',
    'policy_audit',
    'rl_evaluate_offline',
  ]);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [latestRun, setLatestRun] = useState<CopilotRunResult | null>(null);

  // SDK Studio Options
  const [activeSdkId, setActiveSdkId] = useState<OpenSdkId>('google-genai-ts');
  const [includeToolSchemas, setIncludeToolSchemas] = useState(true);
  const [includeIdempotencyKey, setIncludeIdempotencyKey] = useState(true);
  const [streamSse, setStreamSse] = useState(false);
  const [copiedSdk, setCopiedSdk] = useState(false);

  const loadCopilotState = useCallback(async () => {
    try {
      const res = await fetch('/api/copilot/state');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading Copilot SDK studio state`);
      }
      const data = (await res.json()) as CopilotStatePayload;
      setState(data);
      if (data.recentRuns.length > 0 && !latestRun) {
        setLatestRun(data.recentRuns[0]);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Auto-RL Copilot Studio.');
    } finally {
      setLoading(false);
    }
  }, [latestRun]);

  useEffect(() => {
    void loadCopilotState();
  }, [loadCopilotState]);

  const topArm = useMemo(() => {
    if (!state?.banditArms.length) return null;
    return [...state.banditArms]
      .filter((a) => a.enabled)
      .sort((a, b) => b.ucbScore - a.ucbScore)[0] ?? null;
  }, [state]);

  const activeSdkSpec = useMemo(
    () => state?.sdks.find((s) => s.id === activeSdkId) ?? state?.sdks[0] ?? null,
    [state, activeSdkId]
  );

  const liveGeneratedCode = useMemo(() => {
    if (!state) return '';
    return buildSdkCodeSnippet({
      sdkId: activeSdkId,
      baseUrl: state.trustedBaseUrl,
      tenantId: 'tenant-redhat-sec',
      projectId: 'proj-zero-trust',
      modelId: selectedModelId,
      prompt,
      enabledTools,
      includeToolSchemas,
      includeIdempotencyKey,
      stream: streamSse,
    });
  }, [
    state,
    activeSdkId,
    selectedModelId,
    prompt,
    enabledTools,
    includeToolSchemas,
    includeIdempotencyKey,
    streamSse,
  ]);

  const handleToggleTool = (toolName: string) => {
    setEnabledTools((prev) =>
      prev.includes(toolName) ? prev.filter((t) => t !== toolName) : [...prev, toolName]
    );
  };

  const handleCopySdk = async () => {
    if (!liveGeneratedCode) return;
    try {
      await navigator.clipboard.writeText(liveGeneratedCode);
      setCopiedSdk(true);
      setTimeout(() => setCopiedSdk(false), 1800);
    } catch {
      // Clipboard blocked in some headless/iframe contexts
    }
  };

  const handleRunCopilot = async () => {
    if (!prompt.trim()) {
      setRunError('Enter an autonomous copilot prompt before executing.');
      return;
    }
    setRunning(true);
    setRunError(null);
    try {
      const res = await fetch('/api/copilot/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Tenant-Id': 'tenant-redhat-sec',
          'X-Project-Id': 'proj-zero-trust',
        },
        body: JSON.stringify({
          prompt,
          sdkId: activeSdkId,
          policyMode,
          preferredModelId: selectedModelId,
          enabledTools,
          targetUrl: targetUrl.trim() || undefined,
          executionMode,
        }),
      });
      const data = (await res.json()) as CopilotRunResult & { error?: string };
      if (!res.ok) {
        setRunError(data.error || `Execution returned HTTP ${res.status}`);
      } else {
        setLatestRun(data);
        setState((prev) =>
          prev
            ? {
                ...prev,
                banditArms: data.autoRl.updatedArms,
                episodesCount: prev.episodesCount + 1,
                recentRuns: [data, ...prev.recentRuns].slice(0, 12),
              }
            : prev
        );
        if (onEpisodeRecorded) {
          onEpisodeRecorded(data.autoRl.episode, data.autoRl.updatedArms);
        }
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Auto-RL Copilot execution failed.');
    } finally {
      setRunning(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 p-6">
        <div className="h-24 animate-pulse rounded-xl bg-[#11161E]" />
        <div className="h-80 animate-pulse rounded-xl bg-[#11161E]" />
      </div>
    );
  }

  if (loadError || !state) {
    return (
      <div className="p-6">
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-5 text-sm text-rose-200">
          {loadError || 'Unable to load Auto-RL Generative Copilot Studio.'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Studio Overview Strip */}
      <section className="rounded-xl border border-[#232B38] bg-[#11161E] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <h2 className="font-display text-lg font-semibold text-white">
              Auto-RL Generative Copilot Studio &amp; Open Calling SDKs
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              All-in-one embedded calling workbench linking UCB1 Reinforcement Learning, multi-tool Worker
              function execution, and ready-to-run TypeScript/Python/MCP calling SDKs bound to the canonical
              trusted origin.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-xs text-slate-300">
            <span>
              Top Arm:{' '}
              <span className="font-semibold text-emerald-400">{topArm?.id ?? '—'}</span>
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>UCB1: {(topArm?.ucbScore ?? 0).toFixed(3)}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>Episodes: {state.episodesCount}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>SDKs: {state.sdks.length}</span>
          </div>
        </div>
      </section>

      {/* Main Split Grid: Left Copilot Loop + Right Calling SDKs & Bandit Arms */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left 7 cols: Copilot Composer, Calling Tools & Auto-RL Feedback Loop */}
        <section className="space-y-5 rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B38] pb-4">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-[#FB7185]" />
              <h3 className="font-display text-sm font-semibold text-white">
                1. Auto-RL Function-Calling Trajectory Composer
              </h3>
            </div>
            <button
              type="button"
              disabled={running}
              onClick={() => void handleRunCopilot()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#BE123C] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{running ? 'Running Auto-RL Cycle…' : 'Run Auto-RL Copilot'}</span>
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="copilot-prompt" className="block text-xs font-medium text-slate-300">
                Generative Copilot Objective
              </label>
              <textarea
                id="copilot-prompt"
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
                placeholder="Describe objective for multi-tool Open Calling SDK & Auto-RL optimization..."
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="copilot-policy-mode" className="block text-xs font-medium text-slate-300">
                  Auto-RL Bandit Policy
                </label>
                <select
                  id="copilot-policy-mode"
                  value={policyMode}
                  onChange={(e) => setPolicyMode(e.target.value as AutoRlPolicyMode)}
                  className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-2 text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                >
                  {(Object.keys(POLICY_MODE_LABELS) as AutoRlPolicyMode[]).map((mode) => (
                    <option key={mode} value={mode}>
                      {POLICY_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="copilot-model" className="block text-xs font-medium text-slate-300">
                  Frontier Calling Model
                </label>
                <select
                  id="copilot-model"
                  value={selectedModelId}
                  onChange={(e) => setSelectedModelId(e.target.value as FrontierModelId)}
                  className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-2 text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                >
                  {state.frontierModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="copilot-target-url" className="block text-xs font-medium text-slate-300">
                  Tool Scope Target URL (SSRF Checked)
                </label>
                <input
                  id="copilot-target-url"
                  type="text"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="copilot-runtime" className="block text-xs font-medium text-slate-300">
                  Execution Runtime
                </label>
                <select
                  id="copilot-runtime"
                  value={executionMode}
                  onChange={(e) =>
                    setExecutionMode(e.target.value as 'auto-rl-worker' | 'gemini-live')
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-2 text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                >
                  <option value="auto-rl-worker">Auto-RL Worker + Tool Loop</option>
                  <option value="gemini-live" disabled={!hasGeminiKey}>
                    Gemini Live Function Calling {hasGeminiKey ? '(Ready)' : '(No Key)'}
                  </option>
                </select>
              </div>
            </div>

            {/* Selectable Open Calling Tool Schemas */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">
                  Enabled Open Calling Tool Declarations ({enabledTools.length}/{state.tools.length})
                </span>
                <span className="text-[11px] text-slate-500">
                  Routed via Universal Worker
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {state.tools.map((tool) => {
                  const checked = enabledTools.includes(tool.name);
                  return (
                    <label
                      key={tool.name}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                        checked
                          ? 'border-[#334155] bg-[#161C26] text-slate-100'
                          : 'border-[#232B38] bg-[#0D1117] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleTool(tool.name)}
                        className="mt-0.5 rounded border-slate-600 bg-[#090C10] text-[#E11D48] focus:ring-[#E11D48]"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-mono text-[11px] font-semibold text-white">
                          <span>{tool.name}</span>
                          <span className="text-slate-500">{tool.tier}</span>
                        </div>
                        <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                          {tool.description}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {runError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{runError}</span>
            </div>
          )}

          {/* Latest Run Trajectory + Closed-Loop RL Reward Card */}
          <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232B38] pb-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-white">
                <Wrench className="h-3.5 w-3.5 text-slate-400" />
                <span>Live Calling Trajectory &amp; Auto-RL Reward Loop</span>
              </div>
              {latestRun && (
                <span className="font-mono tabular-nums text-xs text-emerald-400">
                  {latestRun.autoRl.episode.id} · Reward {latestRun.autoRl.episode.reward.toFixed(3)}
                </span>
              )}
            </div>

            {latestRun ? (
              <div className="mt-3 space-y-3">
                {/* Auto-RL Delta Telemetry Bar */}
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#1E2633] bg-[#11161E] p-3 text-xs sm:grid-cols-4 font-mono tabular-nums">
                  <div>
                    <div className="text-[11px] text-slate-400">Selected Arm</div>
                    <div className="font-semibold text-white">{latestRun.autoRl.selectedArm}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">UCB1 Update</div>
                    <div className="text-emerald-400">
                      {latestRun.autoRl.armUcbBefore.toFixed(3)} → {latestRun.autoRl.armUcbAfter.toFixed(3)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Arm Pulls</div>
                    <div className="text-slate-200">
                      {latestRun.autoRl.armPullsBefore} → {latestRun.autoRl.armPullsAfter}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Outcome</div>
                    <div
                      className={
                        latestRun.autoRl.episode.outcome === 'blocked'
                          ? 'text-rose-400'
                          : latestRun.autoRl.episode.outcome === 'partial'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }
                    >
                      {latestRun.autoRl.episode.outcome.toUpperCase()}
                    </div>
                  </div>
                </div>

                {/* Tool Call Traces */}
                <div className="space-y-2">
                  {latestRun.toolCalls.map((tc) => (
                    <div
                      key={tc.callId}
                      className="rounded-lg border border-[#1E2633] bg-[#11161E] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono">
                          <CheckCircle2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              tc.ok ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          />
                          <span className="font-semibold text-white">{tc.toolName}</span>
                          <span className="text-slate-500">via {tc.workerDispatch.selectedModel.displayName}</span>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-400">
                          {tc.durationMs}ms · HTTP {tc.workerDispatch.statusCode}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-300">
                        {tc.workerDispatch.summary}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Synthesized Result */}
                <pre className="max-h-48 overflow-auto rounded border border-[#1E2633] bg-[#090C10] p-3 font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre-wrap">
                  {latestRun.finalSynthesisMarkdown}
                </pre>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-slate-500">
                Click <span className="font-medium text-slate-300">Run Auto-RL Copilot</span> to
                execute multi-tool function calls via the Universal Worker and observe live UCB1
                bandit adaptation.
              </div>
            )}
          </div>
        </section>

        {/* Right 5 cols: Full-Fledged Open Generative Calling SDKs + Live UCB1 Arm Leaderboard */}
        <section className="space-y-5 xl:col-span-5">
          {/* Open Calling SDK Code Studio */}
          <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232B38] pb-3.5">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-[#FB7185]" />
                <h3 className="font-display text-sm font-semibold text-white">
                  2. Open Generative Calling SDK Studio
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySdk()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#161C26] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0"
              >
                {copiedSdk ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedSdk ? 'Copied' : 'Copy SDK'}</span>
              </button>
            </div>

            {/* SDK Selector Buttons */}
            <div className="mt-3 flex flex-wrap gap-1 rounded-lg bg-[#0D1117] p-1">
              {state.sdks.map((sdk) => (
                <button
                  key={sdk.id}
                  type="button"
                  onClick={() => setActiveSdkId(sdk.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeSdkId === sdk.id
                      ? 'bg-[#E11D48] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {sdk.name}
                </button>
              ))}
            </div>

            {activeSdkSpec && (
              <div className="mt-3 rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-300">
                  <span>pkg: {activeSdkSpec.packageName}</span>
                  <span>{activeSdkSpec.transport}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{activeSdkSpec.description}</p>
              </div>
            )}

            {/* SDK Options */}
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeToolSchemas}
                  onChange={(e) => setIncludeToolSchemas(e.target.checked)}
                  className="rounded border-slate-600 bg-[#090C10] text-[#E11D48]"
                />
                <span>Tool Schemas</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeIdempotencyKey}
                  onChange={(e) => setIncludeIdempotencyKey(e.target.checked)}
                  className="rounded border-slate-600 bg-[#090C10] text-[#E11D48]"
                />
                <span>Idempotency Key</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={streamSse}
                  onChange={(e) => setStreamSse(e.target.checked)}
                  className="rounded border-slate-600 bg-[#090C10] text-[#E11D48]"
                />
                <span>Stream SSE</span>
              </label>
            </div>

            <pre className="mt-3 max-h-80 overflow-auto rounded-lg border border-[#232B38] bg-[#090C10] p-3 font-mono text-[11px] leading-relaxed text-slate-200">
              {liveGeneratedCode}
            </pre>

            <div className="mt-2.5 flex items-center justify-between font-mono text-[11px] text-slate-500">
              <span className="truncate">Origin: {state.trustedBaseUrl}</span>
              <span className="shrink-0">{state.trustedSource}</span>
            </div>
          </div>

          {/* Live Auto-RL UCB1 Strategy Arm Leaderboard */}
          <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" />
                <h3 className="font-display text-sm font-semibold text-white">
                  3. Live UCB1 Auto-RL Strategy Matrix
                </h3>
              </div>
              <span className="flex items-center gap-1 font-mono tabular-nums text-[11px] text-slate-400">
                <Activity className="h-3 w-3" />
                c = 0.65
              </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#232B38]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[#232B38] bg-[#0D1117] text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Strategy Arm</th>
                    <th className="px-3 py-2 text-right font-medium">Pulls</th>
                    <th className="px-3 py-2 text-right font-medium">Mean</th>
                    <th className="px-3 py-2 text-right font-medium">UCB1</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232B38] bg-[#11161E] font-mono tabular-nums">
                  {[...state.banditArms]
                    .sort((a, b) => b.ucbScore - a.ucbScore)
                    .map((arm) => {
                      const isWinner = topArm?.id === arm.id;
                      const isLastPulled = latestRun?.autoRl.selectedArm === arm.id;
                      return (
                        <tr
                          key={arm.id}
                          className={isLastPulled ? 'bg-[#161C26]' : 'hover:bg-[#161C26]'}
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2 text-slate-100">
                              <span>{arm.id}</span>
                              {isWinner && (
                                <span className="text-[10px] font-semibold text-emerald-400">
                                  TOP
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-300">{arm.pulls}</td>
                          <td className="px-3 py-2.5 text-right text-slate-300">
                            {arm.meanReward.toFixed(3)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-white">
                            {arm.ucbScore.toFixed(3)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
