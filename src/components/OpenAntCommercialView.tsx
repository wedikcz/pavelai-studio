import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  KeyRound,
  Lock,
  Play,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  OpenAntLanguage,
  OpenAntSampleTarget,
  OpenAntScanResult,
} from '../engine/openAntSecurity.ts';
import type {
  BenchmarkDimension,
  CommercialPlanSpec,
  CommercialPlanTier,
  RateLimitDecision,
} from '../engine/commercialEngine.ts';

interface TenantApiKeyMeta {
  id: string;
  tenant_id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  status: 'active' | 'revoked';
  last_used_at: string | null;
  created_at: string;
}

interface CommercialOverviewPayload {
  tenantId: string;
  plan: {
    tenant_id: string;
    plan_tier: CommercialPlanTier;
    monthly_quota_requests: number;
    rpm_limit: number;
    sla_target_pct: number;
    max_swarms: number;
    updated_at: string;
  };
  usage: {
    tenant_id: string;
    period_month: string;
    requests_count: number;
    tokens_estimated: number;
    openant_scans_count: number;
    rl_episodes_count: number;
  };
  apiKeys: TenantApiKeyMeta[];
  rateLimit: RateLimitDecision;
  availablePlans: CommercialPlanSpec[];
}

interface WorkspaceAllowlistItem {
  path: string;
  label: string;
  language: OpenAntLanguage;
}

export const OpenAntCommercialView: React.FC = () => {
  const [tenantId, setTenantId] = useState<'tenant-redhat-sec' | 'tenant-pavel-lab'>(
    'tenant-redhat-sec'
  );

  // OpenAnt Scanner State
  const [presets, setPresets] = useState<OpenAntSampleTarget[]>([]);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceAllowlistItem[]>([]);
  const [selectedWorkspacePath, setSelectedWorkspacePath] = useState<string>('');
  const [targetName, setTargetName] = useState<string>('webhook_route.ts');
  const [language, setLanguage] = useState<OpenAntLanguage>('typescript');
  const [sourceCode, setSourceCode] = useState<string>('');
  const [scanResult, setScanResult] = useState<OpenAntScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Commercial SaaS State
  const [commercial, setCommercial] = useState<CommercialOverviewPayload | null>(null);
  const [newKeyName, setNewKeyName] = useState('CI/CD & OpenAnt Agent Key');
  const [issuedSecret, setIssuedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [commercialMsg, setCommercialMsg] = useState<string | null>(null);
  const [prometheusText, setPrometheusText] = useState<string>('');
  const [showMetrics, setShowMetrics] = useState(false);

  // Competitive Benchmark State
  const [benchmarkRows, setBenchmarkRows] = useState<BenchmarkDimension[]>([]);
  const [benchmarkFilter, setBenchmarkFilter] = useState<string>('All');

  const loadCommercial = useCallback(async (tid: string) => {
    const res = await fetch(`/api/commercial/overview?tenantId=${encodeURIComponent(tid)}`, {
      headers: { 'X-Tenant-Id': tid },
    });
    if (res.ok) {
      const data = (await res.json()) as CommercialOverviewPayload;
      setCommercial(data);
    }
  }, []);

  useEffect(() => {
    const boot = async () => {
      const [wsRes, bmRes] = await Promise.all([
        fetch('/api/openant/workspace-files'),
        fetch('/api/v10/benchmark'),
      ]);
      if (wsRes.ok) {
        const wsData = (await wsRes.json()) as {
          allowlist: WorkspaceAllowlistItem[];
          presets: OpenAntSampleTarget[];
        };
        setWorkspaceFiles(wsData.allowlist);
        setPresets(wsData.presets);
        if (wsData.presets[0]) {
          setTargetName(wsData.presets[0].filename);
          setLanguage(wsData.presets[0].language);
          setSourceCode(wsData.presets[0].sourceCode);
        }
      }
      if (bmRes.ok) {
        const bmData = (await bmRes.json()) as { rows: BenchmarkDimension[] };
        setBenchmarkRows(bmData.rows);
      }
    };
    void boot();
  }, []);

  useEffect(() => {
    void loadCommercial(tenantId);
  }, [tenantId, loadCommercial]);

  const handleRunOpenAnt = async (workspaceOverride?: string) => {
    setScanning(true);
    setScanError(null);
    try {
      const wsPath = workspaceOverride ?? selectedWorkspacePath;
      const res = await fetch('/api/openant/scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Tenant-Id': tenantId,
        },
        body: JSON.stringify(
          wsPath
            ? { workspaceFilePath: wsPath }
            : { sourceCode, targetName, language }
        ),
      });
      const data = (await res.json()) as OpenAntScanResult & { error?: string };
      if (!res.ok) {
        setScanError(data.error || 'OpenAnt verification failed.');
      } else {
        setScanResult(data);
        await loadCommercial(tenantId);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Network error running OpenAnt scan.');
    } finally {
      setScanning(false);
    }
  };

  const handleDownloadSarif = () => {
    if (!scanResult) return;
    const blob = new Blob([JSON.stringify(scanResult.sarifReport, null, 2)], {
      type: 'application/sarif+json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${scanResult.scanId}.sarif.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleChangePlan = async (tier: CommercialPlanTier) => {
    setCommercialMsg(null);
    const res = await fetch('/api/commercial/plan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-Id': tenantId,
      },
      body: JSON.stringify({ tier }),
    });
    if (res.ok) {
      setCommercialMsg(`Tenant "${tenantId}" switched to ${tier.toUpperCase()} tier.`);
      await loadCommercial(tenantId);
    }
  };

  const handleIssueKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setCommercialMsg(null);
    const res = await fetch('/api/commercial/keys', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-Id': tenantId,
      },
      body: JSON.stringify({
        name: newKeyName,
        scopes: ['read', 'worker', 'mcp', 'openant'],
      }),
    });
    const data = (await res.json()) as { plainTextKey?: string; error?: string };
    if (res.ok && data.plainTextKey) {
      setIssuedSecret(data.plainTextKey);
      setCopiedSecret(false);
      setCommercialMsg('Scoped API key generated. Copy it now — only its SHA-256 hash is stored.');
      await loadCommercial(tenantId);
    } else {
      setCommercialMsg(data.error || 'Failed to issue API key.');
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    const res = await fetch(`/api/commercial/keys/${encodeURIComponent(keyId)}`, {
      method: 'DELETE',
      headers: { 'X-Tenant-Id': tenantId },
    });
    if (res.ok) {
      setCommercialMsg(`Revoked API key ${keyId}.`);
      await loadCommercial(tenantId);
    }
  };

  const handleFetchMetrics = async () => {
    const res = await fetch('/metrics');
    if (res.ok) {
      setPrometheusText(await res.text());
      setShowMetrics(true);
    }
  };

  const filteredBenchmarkRows = useMemo(() => {
    if (benchmarkFilter === 'All') return benchmarkRows;
    return benchmarkRows.filter((r) => r.category === benchmarkFilter);
  }, [benchmarkRows, benchmarkFilter]);

  const quotaPct = useMemo(() => {
    if (!commercial) return 0;
    return Math.min(
      100,
      Number(
        (
          (commercial.usage.requests_count /
            Math.max(1, commercial.plan.monthly_quota_requests)) *
          100
        ).toFixed(2)
      )
    );
  }, [commercial]);

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Top Banner & Tenant Scope Switcher */}
      <section className="rounded-xl border border-[#232B38] bg-[#11161E] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#FB7185]" />
              <h2 className="font-display text-lg font-semibold text-white">
                OpenAnt 2-Stage Verifier &amp; Commercial Production Plane
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Stage 1 detects syntactic risks, Stage 2 verifies reachability &amp; exploit PoCs to eliminate false positives, Stage 3 synthesizes fail-closed diffs &amp; SARIF 2.1.0 under commercial multi-tenant quotas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="commercial-tenant-select" className="text-xs text-slate-400">
              Tenant Scope:
            </label>
            <select
              id="commercial-tenant-select"
              value={tenantId}
              onChange={(e) =>
                setTenantId(e.target.value as 'tenant-redhat-sec' | 'tenant-pavel-lab')
              }
              className="rounded-lg border border-[#334155] bg-[#0D1117] px-3 py-2 text-xs font-medium text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="tenant-redhat-sec">tenant-redhat-sec (Enterprise)</option>
              <option value="tenant-pavel-lab">tenant-pavel-lab (Pro)</option>
            </select>
            <button
              type="button"
              onClick={handleFetchMetrics}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#161C26] px-3 py-2 text-xs font-medium text-white hover:border-[#475569] whitespace-nowrap shrink-0"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              <span>Prometheus /metrics</span>
            </button>
          </div>
        </div>

        {showMetrics && prometheusText && (
          <div className="mt-4 rounded-lg border border-[#232B38] bg-[#0D1117] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs text-slate-300">
              <span className="font-mono font-semibold text-emerald-400">
                GET /metrics (OpenMetrics / Prometheus 0.0.4)
              </span>
              <button
                type="button"
                onClick={() => setShowMetrics(false)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <pre className="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed text-slate-300">
              {prometheusText}
            </pre>
          </div>
        )}
      </section>

      {/* Section 1: OpenAnt 3-Stage Autonomous Code Security Workbench */}
      <section
        aria-label="OpenAnt 3-Stage Autonomous Security Verifier"
        className="grid grid-cols-1 gap-6 xl:grid-cols-12"
      >
        <div className="space-y-4 rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-white">
              OpenAnt Stage 1 → 2 → 3 Code Audit Input
            </h3>
            <span className="font-mono text-[11px] text-slate-400">
              github.com/knostic/OpenAnt architecture
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setSelectedWorkspacePath('');
                  setTargetName(preset.filename);
                  setLanguage(preset.language);
                  setSourceCode(preset.sourceCode);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedWorkspacePath === '' && targetName === preset.filename
                    ? 'border-[#E11D48]/60 bg-[#E11D48]/15 text-white'
                    : 'border-[#232B38] bg-[#0D1117] text-slate-300 hover:border-[#334155]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="openant-ws-file" className="block text-[11px] text-slate-400">
                Or Scan Live Workspace File (Confined Allowlist)
              </label>
              <select
                id="openant-ws-file"
                value={selectedWorkspacePath}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedWorkspacePath(val);
                  if (val) {
                    const found = workspaceFiles.find((w) => w.path === val);
                    if (found) {
                      setTargetName(found.path);
                      setLanguage(found.language);
                    }
                    void handleRunOpenAnt(val);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none"
              >
                <option value="">-- Custom Snippet / Preset Editor --</option>
                {workspaceFiles.map((wf) => (
                  <option key={wf.path} value={wf.path}>
                    {wf.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="openant-lang" className="block text-[11px] text-slate-400">
                Language
              </label>
              <select
                id="openant-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value as OpenAntLanguage)}
                className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none"
              >
                <option value="typescript">TypeScript / JS</option>
                <option value="python">Python</option>
                <option value="sql">SQL</option>
                <option value="shell">Shell / Bash</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="openant-source" className="sr-only">
              Source code to audit with OpenAnt
            </label>
            <textarea
              id="openant-source"
              rows={11}
              value={sourceCode}
              onChange={(e) => {
                setSelectedWorkspacePath('');
                setSourceCode(e.target.value);
              }}
              placeholder="Paste TypeScript, JavaScript, Python, or SQL source code..."
              className="w-full rounded-lg border border-[#232B38] bg-[#0D1117] p-3 font-mono text-xs leading-relaxed text-slate-200 placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
            />
          </div>

          {scanError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300"
            >
              {scanError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={scanning}
              onClick={() => handleRunOpenAnt()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{scanning ? 'Verifying Stage 1 -> 2...' : 'Run OpenAnt 3-Stage Audit'}</span>
            </button>

            {scanResult && (
              <button
                type="button"
                onClick={handleDownloadSarif}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#161C26] px-3 py-2 text-xs font-medium text-white hover:border-[#475569] whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 text-sky-400" />
                <span>Export SARIF 2.1.0</span>
              </button>
            )}
          </div>
        </div>

        {/* Right Column: Verification Results */}
        <div className="space-y-4 rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">
              Stage 2 Exploit Proof &amp; Auto-Patch Ledger
            </h3>
            {scanResult && (
              <span className="font-mono text-xs text-slate-400">
                {scanResult.targetName} · {scanResult.linesScanned} lines
              </span>
            )}
          </div>

          {!scanResult ? (
            <div className="flex h-72 flex-col items-center justify-center rounded-lg border border-dashed border-[#232B38] bg-[#0D1117] p-6 text-center">
              <FileCode2 className="h-8 w-8 text-slate-500" />
              <p className="mt-3 text-sm font-medium text-slate-200">
                Ready for OpenAnt Stage 1 → Stage 2 Verification
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                Select a vulnerable or hardened preset (or audit live repo files like <span className="font-mono text-slate-300">server.ts</span>) to separate true exploitable vulnerabilities from defended false positives.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3">
                  <div className="text-[11px] text-slate-400">Stage 1 Candidates</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
                    {scanResult.metrics.stage1Candidates}
                  </div>
                </div>
                <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3">
                  <div className="text-[11px] text-slate-400">Confirmed Exploits</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-rose-400">
                    {scanResult.metrics.confirmedExploitable}
                  </div>
                </div>
                <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3">
                  <div className="text-[11px] text-slate-400">Mitigated FPs</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-400">
                    {scanResult.metrics.mitigatedFalsePositives}
                  </div>
                </div>
                <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3">
                  <div className="text-[11px] text-slate-400">FP Reduction</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-sky-400">
                    {scanResult.metrics.fpReductionPct.toFixed(1)}%
                  </div>
                </div>
              </div>

              {scanResult.findings.length === 0 ? (
                <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-4 text-xs text-emerald-300">
                  Zero Stage 1 risks triggered on <span className="font-mono">{scanResult.targetName}</span>.
                </div>
              ) : (
                <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                  {scanResult.findings.map((f) => {
                    const isConfirmed = f.verdict === 'CONFIRMED_EXPLOITABLE';
                    return (
                      <div
                        key={f.id}
                        className={`rounded-lg border p-3.5 ${
                          isConfirmed
                            ? 'border-rose-500/40 bg-[#181116]'
                            : 'border-emerald-500/35 bg-[#0E1714]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-white">
                            {isConfirmed ? (
                              <ShieldAlert className="h-4 w-4 text-rose-400" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            )}
                            <span>{f.category}</span>
                            <span className="font-mono text-[11px] text-slate-400">
                              L{f.line}:{f.column} · {f.ruleId}
                            </span>
                          </div>
                          <span
                            className={`font-mono text-[11px] font-semibold ${
                              isConfirmed ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            {isConfirmed ? 'EXPLOIT SURVIVED STAGE 2' : 'FALSE POSITIVE ELIMINATED'}
                          </span>
                        </div>

                        <p className="mt-1.5 text-xs text-slate-300">{f.stage2Outcome}</p>

                        <div className="mt-2 rounded border border-[#232B38] bg-[#090C10] p-2 font-mono text-[11px] text-slate-300">
                          <div className="text-slate-500">PoC Probe: {f.stage2PocVector}</div>
                          {isConfirmed ? (
                            <div className="mt-1.5 space-y-1">
                              <div className="text-rose-300">- {f.patchBefore}</div>
                              <div className="text-emerald-300">+ {f.patchAfter}</div>
                            </div>
                          ) : (
                            <div className="mt-1 text-emerald-300">
                              Proof: {f.mitigationEvidence}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Section 2: Commercial SaaS Tiers, Quota Metering & SHA-256 API Keys */}
      {commercial && (
        <section
          aria-label="Commercial Multi-Tenant SaaS Controls"
          className="grid grid-cols-1 gap-6 xl:grid-cols-12"
        >
          {/* Plans & Quota Utilization */}
          <div className="space-y-4 rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">
                Commercial Plans, Quotas &amp; SLA Metering ({commercial.tenantId})
              </h3>
              <span className="font-mono text-xs text-emerald-400">
                SLA {commercial.plan.sla_target_pct}%
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {commercial.availablePlans.map((planSpec) => {
                const active = commercial.plan.plan_tier === planSpec.tier;
                return (
                  <div
                    key={planSpec.tier}
                    className={`flex flex-col justify-between rounded-lg border p-3.5 ${
                      active
                        ? 'border-[#E11D48] bg-[#17121A]'
                        : 'border-[#232B38] bg-[#0D1117]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-white">
                          {planSpec.displayName}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-white">
                        ${planSpec.monthlyPriceUsd}
                        <span className="text-[11px] font-normal text-slate-400">/mo</span>
                      </div>
                      <ul className="mt-2 space-y-1 text-[11px] text-slate-400">
                        {planSpec.highlights.slice(0, 3).map((h) => (
                          <li key={h} className="truncate">
                            · {h}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={active}
                      onClick={() => handleChangePlan(planSpec.tier)}
                      className={`mt-3 w-full rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-emerald-500/20 text-emerald-300 cursor-default'
                          : 'border border-[#334155] bg-[#161C26] text-white hover:border-[#E11D48]'
                      }`}
                    >
                      {active ? 'Active Plan' : `Switch to ${planSpec.tier}`}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-lg border border-[#232B38] bg-[#0D1117] p-4 sm:grid-cols-2">
              <div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Monthly Request Quota ({commercial.usage.period_month})</span>
                  <span className="font-mono tabular-nums">
                    {commercial.usage.requests_count.toLocaleString()} /{' '}
                    {commercial.plan.monthly_quota_requests.toLocaleString()}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#1C2331]">
                  <div
                    className="h-full bg-[#E11D48]"
                    style={{ width: `${Math.max(2, quotaPct)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>RPM Burst Window</span>
                  <span className="font-mono tabular-nums">
                    {commercial.rateLimit.usedLastMinute} / {commercial.rateLimit.limitRpm} req/min
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#1C2331]">
                  <div
                    className="h-full bg-emerald-500"
                    style={{
                      width: `${Math.max(
                        3,
                        Math.min(
                          100,
                          (commercial.rateLimit.usedLastMinute /
                            Math.max(1, commercial.rateLimit.limitRpm)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Hashed API Key Custody */}
          <div className="space-y-4 rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#FB7185]" />
                <h3 className="font-display text-sm font-semibold text-white">
                  Scoped API Key Custody (SHA-256 + timingSafeEqual)
                </h3>
              </div>
              <Lock className="h-4 w-4 text-emerald-400" />
            </div>

            <form onSubmit={handleIssueKey} className="flex flex-wrap gap-2">
              <label htmlFor="api-key-label" className="sr-only">
                API Key Label
              </label>
              <input
                id="api-key-label"
                type="text"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Key name (e.g. GitHub Actions OpenAnt Runner)"
                className="min-w-[200px] flex-1 rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Issue Scoped API Key</span>
              </button>
            </form>

            {issuedSecret && (
              <div className="rounded-lg border border-amber-500/50 bg-amber-950/25 p-3">
                <div className="flex items-center justify-between text-xs font-medium text-amber-200">
                  <span>One-Time Plaintext Token (Only SHA-256 digest retained in SQLite):</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(issuedSecret);
                      setCopiedSecret(true);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-amber-500/40 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-900/40"
                  >
                    {copiedSecret ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedSecret ? 'Copied' : 'Copy Key'}</span>
                  </button>
                </div>
                <div className="mt-1.5 break-all font-mono text-xs text-white">
                  {issuedSecret}
                </div>
              </div>
            )}

            {commercialMsg && (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-300">
                {commercialMsg}
              </div>
            )}

            <div className="max-h-56 space-y-2 overflow-y-auto">
              {commercial.apiKeys.length === 0 ? (
                <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4 text-center text-xs text-slate-400">
                  No tenant API keys issued yet. Create one above to authenticate CLI / CI requests with <span className="font-mono text-slate-300">Authorization: Bearer pvl_live_...</span>
                </div>
              ) : (
                commercial.apiKeys.map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#232B38] bg-[#0D1117] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium text-white">
                        <span className="truncate">{k.name}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {k.key_prefix}...
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {k.status.toUpperCase()} · scopes: {k.scopes.join(', ')}
                      </div>
                    </div>
                    {k.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => handleRevokeKey(k.id)}
                        className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-950/40 whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Revoke</span>
                      </button>
                    ) : (
                      <span className="font-mono text-[11px] text-slate-500">Revoked</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      )}

      {/* Section 3: Honest Competitive Parity Matrix */}
      <section
        aria-label="Competitive Benchmark Matrix"
        className="rounded-xl border border-[#232B38] bg-[#11161E] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#FB7185]" />
            <h3 className="font-display text-sm font-semibold text-white">
              Competitive Parity Matrix: PavelAI Studio vs. Knostic OpenAnt &amp; Frontier Platforms
            </h3>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              'All',
              'Security & Containment',
              'Autonomy & RL',
              'API, MCP & SDKs',
              'Production & Docs',
            ].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setBenchmarkFilter(cat)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  benchmarkFilter === cat
                    ? 'border-[#E11D48]/60 bg-[#E11D48]/15 text-white'
                    : 'border-[#232B38] bg-[#0D1117] text-slate-400 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232B38] text-[11px] uppercase tracking-wide text-slate-400">
                <th className="py-2.5 pr-4">Capability Dimension</th>
                <th className="py-2.5 px-3 text-white">PavelAI Studio</th>
                <th className="py-2.5 px-3">Knostic OpenAnt</th>
                <th className="py-2.5 px-3">Manus 2.0</th>
                <th className="py-2.5 px-3">Perplexity Ent.</th>
                <th className="py-2.5 pl-3">LangGraph / CrewAI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2331]">
              {filteredBenchmarkRows.map((row) => (
                <tr key={row.id} className="hover:bg-[#161C26]/50">
                  <td className="py-3 pr-4">
                    <div className="font-medium text-slate-100">{row.capability}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{row.pavelAiDetail}</div>
                  </td>
                  <td className="py-3 px-3 font-mono font-semibold text-emerald-400 whitespace-nowrap">
                    {row.pavelAi}
                  </td>
                  {[row.openAnt, row.manus2, row.perplexityEnterprise, row.langGraphEnterprise].map(
                    (val, idx) => (
                      <td
                        key={idx}
                        className={`py-3 px-3 font-mono whitespace-nowrap ${
                          val === 'Strong'
                            ? 'text-sky-400'
                            : val === 'Partial'
                              ? 'text-amber-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {val}
                      </td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
