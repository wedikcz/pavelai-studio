export type CommercialPlanTier = 'starter' | 'pro' | 'enterprise';

export interface CommercialPlanSpec {
  tier: CommercialPlanTier;
  displayName: string;
  monthlyPriceUsd: number;
  monthlyQuotaRequests: number;
  rpmLimit: number;
  slaTargetPct: number;
  maxSwarms: number;
  dedicatedMicroVm: boolean;
  highlights: string[];
}

export const COMMERCIAL_PLANS: Record<CommercialPlanTier, CommercialPlanSpec> = {
  starter: {
    tier: 'starter',
    displayName: 'Starter Sandbox',
    monthlyPriceUsd: 0,
    monthlyQuotaRequests: 25_000,
    rpmLimit: 60,
    slaTargetPct: 99.5,
    maxSwarms: 3,
    dedicatedMicroVm: false,
    highlights: [
      '25K API / MCP requests / mo',
      '60 RPM sliding-window burst guard',
      'OpenAnt 3-Stage SAST + SARIF 2.1.0 export',
      'Shared SQLite tenant row isolation',
    ],
  },
  pro: {
    tier: 'pro',
    displayName: 'Pro Autonomy',
    monthlyPriceUsd: 149,
    monthlyQuotaRequests: 150_000,
    rpmLimit: 240,
    slaTargetPct: 99.9,
    maxSwarms: 12,
    dedicatedMicroVm: false,
    highlights: [
      '150K API / MCP requests / mo',
      '240 RPM burst + SHA-256 scoped API keys',
      'Auto-RL UCB1 Strategy Bandits + Timeline Replay',
      'Ed25519 Signed Markdown & Typst Exports',
    ],
  },
  enterprise: {
    tier: 'enterprise',
    displayName: 'Enterprise Dedicated',
    monthlyPriceUsd: 790,
    monthlyQuotaRequests: 1_000_000,
    rpmLimit: 1200,
    slaTargetPct: 99.95,
    maxSwarms: 100,
    dedicatedMicroVm: true,
    highlights: [
      '1M+ requests / mo · 1,200 RPM dedicated gateway',
      '99.95% SLA · OCI Ampere A1 / Firecracker T3 microVM',
      'Crypto-Shredding DEKs + Full Provenance Audit Ledger',
      'Zero Host-Header Spoof + Private VPC / Cloudflare Tunnel',
    ],
  },
};

export interface BenchmarkDimension {
  id: string;
  category: 'Security & Containment' | 'Autonomy & RL' | 'API, MCP & SDKs' | 'Production & Docs';
  capability: string;
  pavelAi: 'Full Support' | 'Native';
  pavelAiDetail: string;
  openAnt: 'Strong' | 'Partial' | 'None';
  manus2: 'Strong' | 'Partial' | 'None';
  perplexityEnterprise: 'Strong' | 'Partial' | 'None';
  langGraphEnterprise: 'Strong' | 'Partial' | 'None';
}

export const COMPETITOR_BENCHMARK_ROWS: BenchmarkDimension[] = [
  {
    id: 'openant-2stage',
    category: 'Security & Containment',
    capability: 'Stage 1 -> Stage 2 PoC Exploit Verification & False-Positive Elimination',
    pavelAi: 'Native',
    pavelAiDetail: 'Reachability + PoC verification + SARIF 2.1.0 + unified auto-patch diffs',
    openAnt: 'Strong',
    manus2: 'None',
    perplexityEnterprise: 'None',
    langGraphEnterprise: 'None',
  },
  {
    id: 't0-t4-ssrf',
    category: 'Security & Containment',
    capability: 'Deterministic T0-T4 Policy Gate + Pre-Connect RFC1918/Metadata SSRF Guard',
    pavelAi: 'Native',
    pavelAiDetail: 'D3 policy decision tree + approval gates + zero host-header trust',
    openAnt: 'Partial',
    manus2: 'Partial',
    perplexityEnterprise: 'None',
    langGraphEnterprise: 'Partial',
  },
  {
    id: 'crypto-shred',
    category: 'Security & Containment',
    capability: 'Per-Mission Crypto-Shredding DEKs + Hashed API Keys (SHA-256 / timingSafeEqual)',
    pavelAi: 'Native',
    pavelAiDetail: 'Instant DEK destruction + constant-time tenant key auth + ON DELETE RESTRICT',
    openAnt: 'None',
    manus2: 'None',
    perplexityEnterprise: 'Partial',
    langGraphEnterprise: 'Partial',
  },
  {
    id: 'ucb1-rl',
    category: 'Autonomy & RL',
    capability: 'Closed-Loop UCB1 Strategy Bandit Adaptation + Offline Sandbox & Timeline Replay',
    pavelAi: 'Native',
    pavelAiDetail: 'Live bounded reward updates + 5-step causal scrub + hypothetical shifts',
    openAnt: 'None',
    manus2: 'Partial',
    perplexityEnterprise: 'None',
    langGraphEnterprise: 'Partial',
  },
  {
    id: 'swarm-409',
    category: 'Autonomy & RL',
    capability: 'Multi-Agent Swarm Handoff DAG with Checkpoint Recovery & 409 Integrity Guards',
    pavelAi: 'Native',
    pavelAiDetail: 'D3 live communication topology + credit assignment + SQL RESTRICT guards',
    openAnt: 'None',
    manus2: 'Strong',
    perplexityEnterprise: 'None',
    langGraphEnterprise: 'Strong',
  },
  {
    id: 'frontier-omni',
    category: 'Autonomy & RL',
    capability: 'Unified Frontier Omni Router (DeepSeek R1 HackOps, Kimi-K3, Gemini 4, Manus 2.0)',
    pavelAi: 'Native',
    pavelAiDetail: 'NetITHackAIOps-RL-Thinking + live @google/genai server proxy',
    openAnt: 'None',
    manus2: 'Strong',
    perplexityEnterprise: 'Partial',
    langGraphEnterprise: 'Partial',
  },
  {
    id: 'mcp-worker',
    category: 'API, MCP & SDKs',
    capability: 'Complete MCP 2024-11-05 Server Routed Through Universal Intelligent Worker',
    pavelAi: 'Native',
    pavelAiDetail: '10 MCP tools + resources + prompts all passing SSRF/Policy/Audit gates',
    openAnt: 'None',
    manus2: 'Partial',
    perplexityEnterprise: 'Partial',
    langGraphEnterprise: 'Partial',
  },
  {
    id: 'open-sdks',
    category: 'API, MCP & SDKs',
    capability: 'Auto-RL Generative Copilot Studio for Open SDKs (@google/genai, OpenAI TS/Py, MCP)',
    pavelAi: 'Native',
    pavelAiDetail: 'Live multi-tool calling sandbox + copy-ready SDK snippets pinned to trusted origin',
    openAnt: 'None',
    manus2: 'Partial',
    perplexityEnterprise: 'Strong',
    langGraphEnterprise: 'Strong',
  },
  {
    id: 'api-v1-v10',
    category: 'API, MCP & SDKs',
    capability: 'All-in-One Embedded API v1-v10 + OpenAPI 3.1.0 + Pre-Stream Grounded SSE',
    pavelAi: 'Native',
    pavelAiDetail: 'Zero closed-DB stream bugs via pre-SSE grounding + idempotency ledger',
    openAnt: 'None',
    manus2: 'Partial',
    perplexityEnterprise: 'Strong',
    langGraphEnterprise: 'Strong',
  },
  {
    id: 'signed-exports',
    category: 'Production & Docs',
    capability: 'Ed25519 Signed Markdown, Typst (.typ), Provenance JSON & SARIF 2.1.0 Exports',
    pavelAi: 'Native',
    pavelAiDetail: 'Verifiable offset claim spans + cryptographic signature verification',
    openAnt: 'Strong',
    manus2: 'None',
    perplexityEnterprise: 'Partial',
    langGraphEnterprise: 'None',
  },
  {
    id: 'saas-metering',
    category: 'Production & Docs',
    capability: 'Multi-Tenant Quotas, Sliding-Window Rate Limiter & Prometheus /metrics Exposition',
    pavelAi: 'Native',
    pavelAiDetail: 'SQLite usage metering + Starter/Pro/Enterprise tiers + scrapeable metrics',
    openAnt: 'None',
    manus2: 'Strong',
    perplexityEnterprise: 'Strong',
    langGraphEnterprise: 'Strong',
  },
  {
    id: 'single-ship-oci',
    category: 'Production & Docs',
    capability: 'Zero-Cost Single-Ship Deployment on Oracle Cloud Always-Free Ampere A1',
    pavelAi: 'Native',
    pavelAiDetail: 'Self-contained SQLite + Node 24 + Caddy/Cloudflare Tunnel automation',
    openAnt: 'Strong',
    manus2: 'None',
    perplexityEnterprise: 'None',
    langGraphEnterprise: 'Partial',
  },
];

// Sliding-window in-memory RPM tracker per tenant
const tenantWindowMap = new Map<string, number[]>();

export interface RateLimitDecision {
  allowed: boolean;
  limitRpm: number;
  usedLastMinute: number;
  remaining: number;
  resetSeconds: number;
}

export function checkTenantRateLimit(tenantId: string, limitRpm: number): RateLimitDecision {
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (tenantWindowMap.get(tenantId) ?? []).filter((t) => t > windowStart);

  if (timestamps.length >= limitRpm) {
    const oldest = timestamps[0] ?? now;
    const resetSeconds = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
    tenantWindowMap.set(tenantId, timestamps);
    return {
      allowed: false,
      limitRpm,
      usedLastMinute: timestamps.length,
      remaining: 0,
      resetSeconds,
    };
  }

  timestamps.push(now);
  tenantWindowMap.set(tenantId, timestamps);
  const oldest = timestamps[0] ?? now;
  const resetSeconds = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));

  return {
    allowed: true,
    limitRpm,
    usedLastMinute: timestamps.length,
    remaining: Math.max(0, limitRpm - timestamps.length),
    resetSeconds,
  };
}

export function peekTenantRateLimit(tenantId: string, limitRpm: number): RateLimitDecision {
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (tenantWindowMap.get(tenantId) ?? []).filter((t) => t > windowStart);
  tenantWindowMap.set(tenantId, timestamps);
  const oldest = timestamps[0] ?? now;
  return {
    allowed: timestamps.length < limitRpm,
    limitRpm,
    usedLastMinute: timestamps.length,
    remaining: Math.max(0, limitRpm - timestamps.length),
    resetSeconds: timestamps.length > 0 ? Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000)) : 60,
  };
}

export function formatPrometheusMetrics(input: {
  uptimeSeconds: number;
  httpRequestsTotal: number;
  workerDispatchesTotal: number;
  rlEpisodesTotal: number;
  missionsTotal: number;
  documentsTotal: number;
  openAntScansTotal: number;
  openAntConfirmedTotal: number;
  foreignKeysEnforced: boolean;
  apiKeysActiveTotal: number;
}): string {
  return [
    '# HELP pavelai_uptime_seconds Process uptime in seconds',
    '# TYPE pavelai_uptime_seconds gauge',
    `pavelai_uptime_seconds ${input.uptimeSeconds}`,
    '# HELP pavelai_http_requests_total Total tracked API and gateway requests',
    '# TYPE pavelai_http_requests_total counter',
    `pavelai_http_requests_total ${input.httpRequestsTotal}`,
    '# HELP pavelai_worker_dispatches_total Total dispatches through the Universal Worker Switchboard',
    '# TYPE pavelai_worker_dispatches_total counter',
    `pavelai_worker_dispatches_total ${input.workerDispatchesTotal}`,
    '# HELP pavelai_rl_episodes_total Recorded UCB1 reinforcement learning episodes',
    '# TYPE pavelai_rl_episodes_total gauge',
    `pavelai_rl_episodes_total ${input.rlEpisodesTotal}`,
    '# HELP pavelai_missions_total Active and completed workflow missions',
    '# TYPE pavelai_missions_total gauge',
    `pavelai_missions_total ${input.missionsTotal}`,
    '# HELP pavelai_signed_documents_total Ed25519-signed Markdown and Typst documents',
    '# TYPE pavelai_signed_documents_total gauge',
    `pavelai_signed_documents_total ${input.documentsTotal}`,
    '# HELP pavelai_openant_scans_total Total OpenAnt 3-Stage security scans executed',
    '# TYPE pavelai_openant_scans_total counter',
    `pavelai_openant_scans_total ${input.openAntScansTotal}`,
    '# HELP pavelai_openant_confirmed_flaws_total Cumulative Stage-2 confirmed exploitable flaws',
    '# TYPE pavelai_openant_confirmed_flaws_total counter',
    `pavelai_openant_confirmed_flaws_total ${input.openAntConfirmedTotal}`,
    '# HELP pavelai_sqlite_foreign_keys_enforced Whether SQLite ON DELETE RESTRICT foreign keys are active (1=yes)',
    '# TYPE pavelai_sqlite_foreign_keys_enforced gauge',
    `pavelai_sqlite_foreign_keys_enforced ${input.foreignKeysEnforced ? 1 : 0}`,
    '# HELP pavelai_active_api_keys_total Number of active hashed tenant API keys',
    '# TYPE pavelai_active_api_keys_total gauge',
    `pavelai_active_api_keys_total ${input.apiKeysActiveTotal}`,
    '',
  ].join('\n');
}
