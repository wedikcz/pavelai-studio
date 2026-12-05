import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  ExternalLink,
  Play,
  Route,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
} from 'lucide-react';
import type {
  FrontierModelId,
  FrontierModelSpec,
  ThinkingMode,
} from '../engine/frontierModels.ts';
import type { ApiEndpointSpec, ApiVersionSummary, ApiVersionTag } from '../engine/apiCatalog.ts';
import type { WorkerDispatchResult } from '../engine/workerRouter.ts';
import type { TrustedBaseUrlResult } from '../engine/trustedUrl.ts';

interface FrontierOmniViewProps {
  hasGeminiKey: boolean;
}

interface ManifestResponse {
  version: string;
  codename: string;
  base_url: string;
  trustedOrigin: TrustedBaseUrlResult;
  urls: {
    baseUrl: string;
    openapiUrl: string;
    mcpUrl: string;
    apiV6MetaUrl: string;
    apiV10ManifestUrl: string;
    workerDispatchUrl: string;
    wsUrl: string;
  };
  pairing: {
    curlCommand: string;
    mcpConfigJson: string;
    envSnippet: string;
  };
  apiVersions: ApiVersionSummary[];
  endpoints: ApiEndpointSpec[];
  frontierModels: FrontierModelSpec[];
  mcpTools: Array<{ name: string; description: string; plane: string }>;
  workerDispatchesRecent: WorkerDispatchResult[];
}

interface ProbeResponse {
  endpoint: string;
  status: number;
  ok: boolean;
  durationMs: number;
  body: unknown;
}

const THINKING_MODES: ThinkingMode[] = [
  'NetITHackAIOps',
  'RL-Chain',
  'XHIGH',
  'Deterministic-Policy',
  'MCP-Tool-Loop',
];

export const FrontierOmniView: React.FC<FrontierOmniViewProps> = ({ hasGeminiKey }) => {
  const [manifest, setManifest] = useState<ManifestResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Selected Frontier Omni model + Worker dispatch bench
  const [selectedModelId, setSelectedModelId] = useState<FrontierModelId>('deepseek-r1-moe-hackops');
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>('NetITHackAIOps');
  const [selectedTool, setSelectedTool] = useState<string>('worker_route');
  const [executionMode, setExecutionMode] = useState<'worker-deterministic' | 'gemini-live'>(
    'worker-deterministic'
  );
  const [objective, setObjective] = useState<string>(
    'Audit Kubernetes RFC1918 egress isolation, verify SSRF guard against metadata CIDR, and summarize NetITHackAIOps action plan.'
  );
  const [targetUrl, setTargetUrl] = useState<string>('https://docs.kernel.org');
  const [dispatching, setDispatching] = useState(false);
  const [dispatchOutcome, setDispatchOutcome] = useState<
    (WorkerDispatchResult & { liveGeminiModel?: string; liveOutputMarkdown?: string; error?: string }) | null
  >(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  // Embedded API v1-v10 explorer & live GET probe
  const [activeApiVersion, setActiveApiVersion] = useState<ApiVersionTag | 'all'>('v6');
  const [probeResult, setProbeResult] = useState<ProbeResponse | null>(null);
  const [probingPath, setProbingPath] = useState<string | null>(null);
  const [showOpenApiPreview, setShowOpenApiPreview] = useState(false);
  const [openApiJson, setOpenApiJson] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadManifest = useCallback(async () => {
    try {
      const res = await fetch('/api/v10/manifest');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching All-in-One Ship manifest`);
      }
      const data = (await res.json()) as ManifestResponse;
      setManifest(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Frontier & API manifest.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadManifest();
  }, [loadManifest]);

  const selectedModel = useMemo(
    () => manifest?.frontierModels.find((m) => m.id === selectedModelId) ?? manifest?.frontierModels[0] ?? null,
    [manifest, selectedModelId]
  );

  const visibleEndpoints = useMemo(() => {
    if (!manifest) return [];
    if (activeApiVersion === 'all') return manifest.endpoints;
    return manifest.apiVersions.find((v) => v.version === activeApiVersion)?.endpoints ?? [];
  }, [manifest, activeApiVersion]);

  const activeVersionMeta = useMemo(
    () =>
      activeApiVersion === 'all'
        ? null
        : manifest?.apiVersions.find((v) => v.version === activeApiVersion) ?? null,
    [manifest, activeApiVersion]
  );

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey((prev) => (prev === label ? null : prev)), 1800);
    } catch {
      // Clipboard fallback not fatal inside sandboxed iframes
    }
  };

  const handleDispatchWorker = async (viaMcp: boolean) => {
    if (!objective.trim()) {
      setDispatchError('Enter an autonomous objective before dispatching.');
      return;
    }
    setDispatching(true);
    setDispatchError(null);
    try {
      if (viaMcp) {
        const rpcRes = await fetch('/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: `ui-${Date.now()}`,
            method: 'tools/call',
            params: {
              name: selectedTool,
              arguments: {
                objective,
                modelId: selectedModelId,
                targetUrl: targetUrl.trim() || undefined,
              },
            },
          }),
        });
        const rpcJson = (await rpcRes.json()) as {
          result?: { structuredContent?: WorkerDispatchResult };
          error?: { message: string };
        };
        if (rpcJson.error) {
          setDispatchError(rpcJson.error.message);
        } else if (rpcJson.result?.structuredContent) {
          setDispatchOutcome(rpcJson.result.structuredContent);
        }
      } else {
        const res = await fetch('/api/v8/frontier/invoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            modelId: selectedModelId,
            thinkingMode,
            prompt: objective,
            targetUrl: targetUrl.trim() || undefined,
            executionMode,
          }),
        });
        const data = (await res.json()) as WorkerDispatchResult & {
          error?: string;
          liveGeminiModel?: string;
          liveOutputMarkdown?: string;
          workerDispatch?: WorkerDispatchResult;
        };
        if (!res.ok) {
          setDispatchError(data.error || `Dispatch returned HTTP ${res.status}`);
          if (data.trace) setDispatchOutcome(data);
          else if (data.workerDispatch) setDispatchOutcome(data.workerDispatch);
        } else {
          setDispatchOutcome(data);
        }
      }
      await loadManifest();
    } catch (err) {
      setDispatchError(err instanceof Error ? err.message : 'Worker dispatch failed.');
    } finally {
      setDispatching(false);
    }
  };

  const handleProbeGetEndpoint = async (pathTemplate: string) => {
    // Substitute :id parameter with live known seed ID for safe GET verification
    const concretePath = pathTemplate.replace(':id', 'ep-001');
    setProbingPath(pathTemplate);
    const started = performance.now();
    try {
      const res = await fetch(concretePath);
      const body = await res.json();
      setProbeResult({
        endpoint: concretePath,
        status: res.status,
        ok: res.ok,
        durationMs: Math.round(performance.now() - started),
        body,
      });
    } catch (err) {
      setProbeResult({
        endpoint: concretePath,
        status: 0,
        ok: false,
        durationMs: Math.round(performance.now() - started),
        body: { error: err instanceof Error ? err.message : 'Request failed' },
      });
    } finally {
      setProbingPath(null);
    }
  };

  const handleToggleOpenApi = async () => {
    if (showOpenApiPreview) {
      setShowOpenApiPreview(false);
      return;
    }
    if (!openApiJson) {
      try {
        const res = await fetch('/api/openapi.json');
        const json = await res.json();
        setOpenApiJson(JSON.stringify(json, null, 2));
      } catch (err) {
        setOpenApiJson(JSON.stringify({ error: String(err) }, null, 2));
      }
    }
    setShowOpenApiPreview(true);
  };

  if (loading) {
    return (
      <div className="space-y-4 p-6">
        <div className="h-28 animate-pulse rounded-xl bg-[#11161E]" />
        <div className="h-64 animate-pulse rounded-xl bg-[#11161E]" />
      </div>
    );
  }

  if (loadError || !manifest) {
    return (
      <div className="p-6">
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-5 text-sm text-rose-200">
          {loadError || 'Unable to load All-in-One Frontier & API manifest.'}
        </div>
      </div>
    );
  }

  const sharedCaps = manifest.frontierModels[0]?.universalCapabilities;

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Header Banner */}
      <section className="rounded-xl border border-[#232B38] bg-[#11161E] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <h2 className="font-display text-lg font-semibold text-white">
              Frontier Omni-Intelligent Models, Universal Worker &amp; API v1–v10 Hub
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Every Frontier profile shares a unified NetITHackAIOps-RL-Thinking contract and routes deterministically
              through the Universal Worker Switchboard and MCP 2024-11-05 Server. Canonical pairing URLs resolve
              strictly from <span className="font-mono text-slate-200">PUBLIC_BASE_URL</span> /{' '}
              <span className="font-mono text-slate-200">APP_URL</span> without trusting raw Host headers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 font-mono tabular-nums">
            <span>Models: {manifest.frontierModels.length}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>MCP Tools: {manifest.mcpTools.length}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>API Versions: v1–v10 ({manifest.endpoints.length} routes)</span>
          </div>
        </div>

        {/* Universal Shared Capabilities Strip */}
        {sharedCaps && (
          <div className="mt-4 grid grid-cols-1 gap-2 border-t border-[#232B38] pt-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <div className="text-slate-300">
              <span className="font-medium text-white">MCP Native Calling:</span> Enabled (JSON-RPC 2.0 + Streamable HTTP)
            </div>
            <div className="text-slate-300">
              <span className="font-medium text-white">Worker Dispatch Policy:</span> Always Worker-Routed (T0–T3)
            </div>
            <div className="text-slate-300">
              <span className="font-medium text-white">Reasoning Modes:</span>{' '}
              <span className="font-mono text-slate-200">{sharedCaps.thinkingModes.join(' / ')}</span>
            </div>
          </div>
        )}
      </section>

      {/* Section 1: Frontier Omni-Intelligent Model Grid */}
      <section aria-label="Frontier Omni Models">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-white">
            1. Frontier Omni-Intelligent Model Matrix
          </h3>
          <span className="text-xs text-slate-400">
            Select active Frontier profile for Universal Worker routing
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {manifest.frontierModels.map((model) => {
            const isSelected = model.id === selectedModelId;
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => {
                  setSelectedModelId(model.id);
                  if (model.runtimeTarget !== 'gemini-server') {
                    setExecutionMode('worker-deterministic');
                  }
                }}
                aria-pressed={isSelected}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                  isSelected
                    ? 'border-[#E11D48] bg-[#161C26]'
                    : 'border-[#232B38] bg-[#11161E] hover:border-[#334155]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Cpu className={`h-4 w-4 shrink-0 ${isSelected ? 'text-[#FB7185]' : 'text-slate-400'}`} />
                      <span className="font-mono text-[11px] uppercase tracking-wide text-slate-400">
                        {model.specialtyPlane}
                      </span>
                    </div>
                    <span className={`text-xs font-medium ${isSelected ? 'text-[#FB7185]' : 'text-slate-500'}`}>
                      {isSelected ? 'Selected' : 'Standby'}
                    </span>
                  </div>

                  <div className="mt-2 font-display text-base font-semibold text-white">
                    {model.displayName}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    {model.architecture}
                  </div>

                  <p className="mt-2 text-xs leading-relaxed text-slate-300">
                    {model.tagline}
                  </p>
                </div>

                <div className="mt-3 border-t border-[#232B38] pt-3">
                  <div className="text-[11px] text-slate-400">
                    {model.superpowers.join(' · ')}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono tabular-nums text-[11px] text-slate-400">
                    <span>Ctx: {(model.contextWindow / 1024).toFixed(0)}K</span>
                    <span>Arm: {model.recommendedStrategy}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 2: Universal Intelligent Worker & MCP Tool Bench */}
      <section className="rounded-xl border border-[#232B38] bg-[#11161E] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B38] pb-4">
          <div className="flex items-center gap-2.5">
            <Route className="h-4 w-4 text-[#FB7185]" />
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                2. Universal Intelligent Worker Switchboard &amp; MCP Execution Console
              </h3>
              <p className="text-xs text-slate-400">
                Active Model: <span className="font-medium text-white">{selectedModel?.displayName}</span> · Routes every tool call through pre-connect SSRF &amp; policy gates.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={dispatching}
              onClick={() => void handleDispatchWorker(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#BE123C] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{dispatching ? 'Routing…' : 'Dispatch via Worker'}</span>
            </button>
            <button
              type="button"
              disabled={dispatching}
              onClick={() => void handleDispatchWorker(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#161C26] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-[#475569] hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>Execute MCP tools/call</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <div>
              <label htmlFor="frontier-objective" className="block text-xs font-medium text-slate-300">
                Autonomous Objective / NetITHackAIOps Task
              </label>
              <textarea
                id="frontier-objective"
                rows={3}
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
                placeholder="Describe workflow, NetOps check, code refactor, or SSRF validation..."
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="frontier-thinking" className="block text-xs font-medium text-slate-300">
                  Thinking Mode
                </label>
                <select
                  id="frontier-thinking"
                  value={thinkingMode}
                  onChange={(e) => setThinkingMode(e.target.value as ThinkingMode)}
                  className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-2 text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                >
                  {THINKING_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="mcp-tool-select" className="block text-xs font-medium text-slate-300">
                  MCP Tool Target
                </label>
                <select
                  id="mcp-tool-select"
                  value={selectedTool}
                  onChange={(e) => setSelectedTool(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-2 text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                >
                  {manifest.mcpTools.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="frontier-target-url" className="block text-xs font-medium text-slate-300">
                  Target URL (SSRF Gate Input)
                </label>
                <input
                  id="frontier-target-url"
                  type="text"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                  placeholder="https://docs.kernel.org"
                />
              </div>

              <div>
                <label htmlFor="frontier-runtime" className="block text-xs font-medium text-slate-300">
                  Execution Backend
                </label>
                <select
                  id="frontier-runtime"
                  value={executionMode}
                  onChange={(e) =>
                    setExecutionMode(e.target.value as 'worker-deterministic' | 'gemini-live')
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-2.5 py-2 text-xs text-slate-100 focus:border-[#E11D48] focus:outline-none"
                >
                  <option value="worker-deterministic">Worker Deterministic Engine</option>
                  <option value="gemini-live" disabled={!hasGeminiKey}>
                    Gemini 4 Live Proxy {hasGeminiKey ? '(Ready)' : '(No Key)'}
                  </option>
                </select>
              </div>
            </div>
          </div>

          {/* Live Worker Trace & Output */}
          <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4 lg:col-span-7">
            <div className="flex items-center justify-between gap-2 border-b border-[#232B38] pb-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
                <Terminal className="h-3.5 w-3.5 text-slate-400" />
                <span>Worker Decision Trace &amp; Synthesis Result</span>
              </div>
              {dispatchOutcome && (
                <span
                  className={`font-mono text-xs ${
                    dispatchOutcome.allowed ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  HTTP {dispatchOutcome.statusCode} · {dispatchOutcome.executedTool}
                </span>
              )}
            </div>

            {dispatchError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2.5 text-xs text-rose-200"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{dispatchError}</span>
              </div>
            )}

            {dispatchOutcome ? (
              <div className="mt-3 space-y-3">
                <div className="space-y-1.5">
                  {dispatchOutcome.trace.map((step, i) => (
                    <div
                      key={`${step.stage}-${i}`}
                      className="flex items-start justify-between gap-3 rounded border border-[#1E2633] bg-[#11161E] px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-200">{step.stage}</span>
                        <span className="mx-1.5 text-slate-600">/</span>
                        <span className="text-slate-300">{step.detail}</span>
                      </div>
                      <span
                        className={`shrink-0 font-mono tabular-nums ${
                          step.status === 'blocked' ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {step.status} · {step.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>

                <pre className="max-h-56 overflow-auto rounded border border-[#1E2633] bg-[#090C10] p-3 font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre-wrap">
                  {dispatchOutcome.liveOutputMarkdown ||
                    (typeof (dispatchOutcome.result as { markdown?: string })?.markdown === 'string'
                      ? (dispatchOutcome.result as { markdown: string }).markdown
                      : JSON.stringify(dispatchOutcome.result, null, 2))}
                </pre>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-slate-500">
                Click <span className="font-medium text-slate-300">Dispatch via Worker</span> or{' '}
                <span className="font-medium text-slate-300">Execute MCP tools/call</span> to inspect live Worker intent classification, SSRF checking, and model synthesis.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 3: Trusted Canonical Public Base URL & All-in-One API v1-v10 */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Trusted Origin & MCP Client Pairing */}
        <div className="space-y-4 rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <h3 className="font-display text-sm font-semibold text-white">
                3. Single Trusted Public Origin &amp; MCP Pairing
              </h3>
            </div>
            <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap shrink-0">
              Source: {manifest.trustedOrigin.source}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-slate-400">
            Canonical links and OpenAPI <span className="font-mono text-slate-200">servers[]</span> ignore incoming HTTP{' '}
            <span className="font-mono text-slate-200">Host</span> and{' '}
            <span className="font-mono text-slate-200">X-Forwarded-Host</span> headers behind TLS proxies.
          </p>

          <div className="space-y-2 rounded-lg border border-[#232B38] bg-[#0D1117] p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Trusted base_url</span>
              <span className="truncate font-mono text-slate-100">{manifest.base_url}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">MCP Endpoint</span>
              <span className="truncate font-mono text-slate-100">{manifest.urls.mcpUrl}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">OpenAPI 3.1.0</span>
              <span className="truncate font-mono text-slate-100">{manifest.urls.openapiUrl}</span>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">CLI Pairing Command</span>
              <button
                type="button"
                onClick={() => void handleCopy('curl', manifest.pairing.curlCommand)}
                className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white whitespace-nowrap shrink-0"
              >
                {copiedKey === 'curl' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copiedKey === 'curl' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-[#232B38] bg-[#0D1117] p-2.5 font-mono text-[11px] text-slate-200">
              {manifest.pairing.curlCommand}
            </pre>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">MCP Client Config</span>
              <button
                type="button"
                onClick={() => void handleCopy('mcp', manifest.pairing.mcpConfigJson)}
                className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white whitespace-nowrap shrink-0"
              >
                {copiedKey === 'mcp' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copiedKey === 'mcp' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-[#232B38] bg-[#0D1117] p-2.5 font-mono text-[11px] text-slate-200">
              {manifest.pairing.mcpConfigJson}
            </pre>
          </div>
        </div>

        {/* All-in-One Embedded API v1-v10 Explorer */}
        <div className="space-y-4 rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[#FB7185]" />
              <h3 className="font-display text-sm font-semibold text-white">
                4. All-in-One Embedded API Explorer (v1–v10 · docs/API_V6.md)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleOpenApi()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#161C26] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{showOpenApiPreview ? 'Hide OpenAPI 3.1' : 'Inspect OpenAPI 3.1'}</span>
            </button>
          </div>

          {/* Version Switcher Tabs */}
          <div className="flex flex-wrap gap-1 rounded-lg bg-[#0D1117] p-1">
            {manifest.apiVersions.map((ver) => (
              <button
                key={ver.version}
                type="button"
                onClick={() => setActiveApiVersion(ver.version)}
                className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeApiVersion === ver.version
                    ? 'bg-[#E11D48] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {ver.version}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setActiveApiVersion('all')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeApiVersion === 'all'
                  ? 'bg-[#1E2633] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              All ({manifest.endpoints.length})
            </button>
          </div>

          {activeVersionMeta && (
            <div className="rounded-lg border border-[#232B38] bg-[#0D1117] px-3.5 py-2.5 text-xs">
              <div className="font-semibold text-white">
                {activeVersionMeta.version.toUpperCase()} — {activeVersionMeta.codename}
              </div>
              <div className="mt-0.5 text-slate-400">{activeVersionMeta.description}</div>
            </div>
          )}

          {showOpenApiPreview && openApiJson && (
            <pre className="max-h-64 overflow-auto rounded-lg border border-[#232B38] bg-[#090C10] p-3 font-mono text-[11px] text-slate-200">
              {openApiJson}
            </pre>
          )}

          {/* High-Density API Endpoint Grid */}
          <div className="overflow-x-auto rounded-lg border border-[#232B38]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[#232B38] bg-[#0D1117] text-[11px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">Method</th>
                  <th className="px-3 py-2 font-medium">Endpoint</th>
                  <th className="px-3 py-2 font-medium">Mode / Codes</th>
                  <th className="px-3 py-2 text-right font-medium">Live Probe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232B38] bg-[#11161E]">
                {visibleEndpoints.map((ep) => (
                  <tr key={`${ep.version}-${ep.method}-${ep.path}`} className="hover:bg-[#161C26]">
                    <td className="px-3 py-2.5 font-mono font-semibold whitespace-nowrap">
                      <span className={ep.method === 'GET' ? 'text-emerald-400' : 'text-amber-400'}>
                        {ep.method}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-slate-100">{ep.path}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">{ep.summary}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap">
                      <div>{ep.access}</div>
                      <div className="text-slate-500">{ep.statusCodes.join(', ')}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {ep.method === 'GET' ? (
                        <button
                          type="button"
                          disabled={probingPath === ep.path}
                          onClick={() => void handleProbeGetEndpoint(ep.path)}
                          className="rounded border border-[#334155] bg-[#0D1117] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#E11D48] hover:text-white whitespace-nowrap shrink-0"
                        >
                          {probingPath === ep.path ? 'Running…' : 'Probe GET'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          {ep.routedViaWorker ? 'Worker POST' : 'Gateway POST'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {probeResult && (
            <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3">
              <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                <span className="text-slate-200">GET {probeResult.endpoint}</span>
                <span className={probeResult.ok ? 'text-emerald-400' : 'text-rose-400'}>
                  HTTP {probeResult.status} · {probeResult.durationMs}ms
                </span>
              </div>
              <pre className="mt-2 max-h-48 overflow-auto rounded bg-[#090C10] p-2.5 font-mono text-[11px] text-slate-300">
                {JSON.stringify(probeResult.body, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
