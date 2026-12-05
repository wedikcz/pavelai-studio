import type { CapabilityName, StrategyArmId } from './types.ts';

export type FrontierModelId =
  | 'deepseek-r1-moe-hackops'
  | 'kimi-k3-code'
  | 'gemini-4-hydrogen'
  | 'gemini-4-neon'
  | 'manus-2.0-max'
  | 'muse-amber';

export type ThinkingMode =
  | 'RL-Chain'
  | 'XHIGH'
  | 'NetITHackAIOps'
  | 'Deterministic-Policy'
  | 'MCP-Tool-Loop';

export type FrontierPlane =
  | 'netops-sec'
  | 'code-synthesis'
  | 'rl-bandit'
  | 'policy-ssrf'
  | 'studio-swarm'
  | 'frontier-reasoning'
  | 'doc-provenance'
  | 'api-discovery';

export interface FrontierUniversalCapabilities {
  mcpNativeCalling: boolean;
  workerAlwaysRouted: boolean;
  netItHackAiOpsThinking: boolean;
  rlRewardSelfCritique: boolean;
  ssrfZeroTrustFencing: boolean;
  ed25519ProvenanceSigning: boolean;
  thinkingModes: ThinkingMode[];
  supportedApiVersions: string[];
}

export interface FrontierModelSpec {
  id: FrontierModelId;
  displayName: string;
  family: string;
  architecture: string;
  specialtyPlane: FrontierPlane;
  recommendedStrategy: StrategyArmId;
  defaultCapability: CapabilityName;
  contextWindow: number;
  maxOutputTokens: number;
  runtimeTarget: 'worker-local-moe' | 'worker-code-sandbox' | 'gemini-server' | 'worker-swarm-max';
  geminiApiModelId?: 'gemini-4-hydrogen' | 'gemini-4-neon';
  requiresPaidGeminiKey?: boolean;
  tagline: string;
  superpowers: string[];
  universalCapabilities: FrontierUniversalCapabilities;
}

const SHARED_UNIVERSAL_CAPABILITIES: FrontierUniversalCapabilities = {
  mcpNativeCalling: true,
  workerAlwaysRouted: true,
  netItHackAiOpsThinking: true,
  rlRewardSelfCritique: true,
  ssrfZeroTrustFencing: true,
  ed25519ProvenanceSigning: true,
  thinkingModes: [
    'RL-Chain',
    'XHIGH',
    'NetITHackAIOps',
    'Deterministic-Policy',
    'MCP-Tool-Loop',
  ],
  supportedApiVersions: ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9', 'v10'],
};

export const FRONTIER_OMNI_MODELS: FrontierModelSpec[] = [
  {
    id: 'deepseek-r1-moe-hackops',
    displayName: 'DeepSeek R1 MoE HackOps',
    family: 'DeepSeek-R1 MoE',
    architecture: '671B Total / 37B Active MoE · 16 Routed Experts',
    specialtyPlane: 'netops-sec',
    recommendedStrategy: 'deep-re-inspect',
    defaultCapability: 're.static',
    contextWindow: 131072,
    maxOutputTokens: 32768,
    runtimeTarget: 'worker-local-moe',
    tagline:
      'Dual-use NetOps, eBPF telemetry, SSRF/RBAC hardening, and deterministic exploit-mitigation SOP reasoning.',
    superpowers: [
      'NetITHackAIOps RL-Thinking',
      'RFC1918 & Metadata SSRF Proof',
      'Static RE Scope Verification',
      'Zero-Trust Firewall Synthesis',
    ],
    universalCapabilities: { ...SHARED_UNIVERSAL_CAPABILITIES },
  },
  {
    id: 'kimi-k3-code',
    displayName: 'Kimi-K3-Code',
    family: 'Moonshot Kimi Code Series',
    architecture: '262K Long-Horizon Repo AST + Patch Synthesizer',
    specialtyPlane: 'code-synthesis',
    recommendedStrategy: 'local-wasm-script',
    defaultCapability: 'sandbox.wasm',
    contextWindow: 262144,
    maxOutputTokens: 65536,
    runtimeTarget: 'worker-code-sandbox',
    tagline:
      'Multi-file TypeScript, Python orchestrator, SQLite/PostgreSQL DDL, and Firecracker sandbox code synthesis.',
    superpowers: [
      '262K Cross-File AST Reasoning',
      'Zero-Regression Refactor Engine',
      'MCP Schema & OpenAPI Auto-Bind',
      'Unit Test & Contract Verification',
    ],
    universalCapabilities: { ...SHARED_UNIVERSAL_CAPABILITIES },
  },
  {
    id: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen',
    family: 'Gemini 4 Agentic Flash',
    architecture: '1M Context · Low-Latency Server-Side Proxy (@google/genai)',
    specialtyPlane: 'frontier-reasoning',
    recommendedStrategy: 'search-crawl-verify',
    defaultCapability: 'knowledge.retrieve',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    runtimeTarget: 'gemini-server',
    geminiApiModelId: 'gemini-4-hydrogen',
    requiresPaidGeminiKey: false,
    tagline:
      'Fast multimodal & structured JSON Worker orchestrator backed by server-side Gemini API key hygiene.',
    superpowers: [
      '1M Context Evidence Grounding',
      'Structured JSON Schema Tooling',
      'Untrusted-Data Boundary Parsing',
      'Sub-Second API Routing',
    ],
    universalCapabilities: { ...SHARED_UNIVERSAL_CAPABILITIES },
  },
  {
    id: 'gemini-4-neon',
    displayName: 'Gemini 4 Neon',
    family: 'Gemini 4 Deep STEM & Coding Pro',
    architecture: '1M Context · XHIGH ThinkingLevel Deep Pro (@google/genai)',
    specialtyPlane: 'rl-bandit',
    recommendedStrategy: 'local-wasm-script',
    defaultCapability: 'sandbox.microvm',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    runtimeTarget: 'gemini-server',
    geminiApiModelId: 'gemini-4-neon',
    requiresPaidGeminiKey: true,
    tagline:
      'Heavy architectural verification, formal RL reward proofs, and complex cross-plane coding orchestration.',
    superpowers: [
      'XHIGH Deep Verification Tree',
      'RL Counterfactual Reward Proofs',
      'Multi-Plane Swarm Consensus',
      'Formal Contract Derivation',
    ],
    universalCapabilities: { ...SHARED_UNIVERSAL_CAPABILITIES },
  },
  {
    id: 'manus-2.0-max',
    displayName: 'Manus 2.0 Model Max',
    family: 'Manus Autonomous Executor',
    architecture: '512K Hierarchical Task DAG + Swarm Handoff Planner',
    specialtyPlane: 'studio-swarm',
    recommendedStrategy: 'local-wasm-script',
    defaultCapability: 'sandbox.microvm',
    contextWindow: 524288,
    maxOutputTokens: 65536,
    runtimeTarget: 'worker-swarm-max',
    tagline:
      'Full Manus-like autonomous multi-agent workflow conductor with checkpoint recovery and T3 approval gates.',
    superpowers: [
      'Autonomous Multi-Agent Handoffs',
      'Checkpoint Error Recovery',
      'Idempotent Execution Ledger',
      'End-to-End SOP Ship Automation',
    ],
    universalCapabilities: { ...SHARED_UNIVERSAL_CAPABILITIES },
  },
  {
    id: 'muse-amber',
    displayName: 'Muse Amber',
    family: 'Muse Creative & Spec Engine',
    architecture: '128K Multimodal SOP, Typst & Topology Composer',
    specialtyPlane: 'doc-provenance',
    recommendedStrategy: 'cache-first',
    defaultCapability: 'report.sign',
    contextWindow: 131072,
    maxOutputTokens: 32768,
    runtimeTarget: 'worker-local-moe',
    tagline:
      'Executive workflow runbooks, Typst blueprints, D3 topology narratives, and Ed25519 provenance framing.',
    superpowers: [
      'Typst + Markdown Dual Output',
      'Citation Span Grounding',
      'Ed25519 Signed Artifact Framing',
      'Operator-Ready Runbook Clarity',
    ],
    universalCapabilities: { ...SHARED_UNIVERSAL_CAPABILITIES },
  },
];

export function getFrontierModelById(id: string): FrontierModelSpec | undefined {
  return FRONTIER_OMNI_MODELS.find((m) => m.id === id);
}

export interface RouteIntentClassification {
  plane: FrontierPlane;
  recommendedModel: FrontierModelSpec;
  recommendedTool: string;
  thinkingMode: ThinkingMode;
  confidence: number;
  rationale: string;
}

/**
 * Deterministic Worker intent router that inspects incoming objectives,
 * selects the optimal Frontier Omni model and execution plane, and returns a transparent rationale.
 */
export function classifyWorkerIntent(
  objective: string,
  preferredModelId?: string
): RouteIntentClassification {
  const explicit = preferredModelId ? getFrontierModelById(preferredModelId) : undefined;
  const text = objective.toLowerCase();

  if (/\b(openant|sast|sarif|vuln|sqli|injection|deserialization|auto-patch|code scan)\b/.test(text)) {
    const model = explicit || getFrontierModelById('deepseek-r1-moe-hackops')!;
    return {
      plane: 'netops-sec',
      recommendedModel: model,
      recommendedTool: 'openant_audit',
      thinkingMode: 'NetITHackAIOps',
      confidence: 0.96,
      rationale: 'Detected OpenAnt two-stage security verification intent; routing to OpenAnt SAST->PoC Verifier.',
    };
  }

  if (/\b(ssrf|cidr|firewall|ebpf|exploit|nmap|secops|netops|hackops|cve|rbac|reverse|binary)\b/.test(text)) {
    const model = explicit || getFrontierModelById('deepseek-r1-moe-hackops')!;
    return {
      plane: 'netops-sec',
      recommendedModel: model,
      recommendedTool: text.includes('http') || text.includes('url') ? 'ssrf_validate' : 'policy_audit',
      thinkingMode: 'NetITHackAIOps',
      confidence: 0.94,
      rationale: 'Detected NetSec / HackOps / SSRF terminology; routing to isolated policy & RE plane.',
    };
  }

  if (/\b(code|typescript|python|sql|refactor|schema|migration|ast|patch|api|openapi|endpoint)\b/.test(text)) {
    const model = explicit || getFrontierModelById('kimi-k3-code')!;
    return {
      plane: 'code-synthesis',
      recommendedModel: model,
      recommendedTool: 'frontier_reason',
      thinkingMode: 'XHIGH',
      confidence: 0.92,
      rationale: 'Detected codebase/API synthesis keywords; routing to Kimi-K3-Code long-horizon plane.',
    };
  }

  if (/\b(rl|bandit|ucb1|reward|episode|sandbox|counterfactual|eval)\b/.test(text)) {
    const model = explicit || getFrontierModelById('gemini-4-neon')!;
    return {
      plane: 'rl-bandit',
      recommendedModel: model,
      recommendedTool: 'rl_evaluate_offline',
      thinkingMode: 'RL-Chain',
      confidence: 0.91,
      rationale: 'Detected RL bandit / reward evaluation objective; routing to Scenario Sandbox evaluator.',
    };
  }

  if (/\b(swarm|handoff|topology|agent|dag|studio|checkpoint|recover)\b/.test(text)) {
    const model = explicit || getFrontierModelById('manus-2.0-max')!;
    return {
      plane: 'studio-swarm',
      recommendedModel: model,
      recommendedTool: 'studio_handoff',
      thinkingMode: 'MCP-Tool-Loop',
      confidence: 0.93,
      rationale: 'Detected multi-agent swarm orchestration intent; routing to Manus 2.0 Max + Studio handoff DAG.',
    };
  }

  if (/\b(doc|sop|typst|markdown|sign|ed25519|evidence|report|runbook)\b/.test(text)) {
    const model = explicit || getFrontierModelById('muse-amber')!;
    return {
      plane: 'doc-provenance',
      recommendedModel: model,
      recommendedTool: 'frontier_reason',
      thinkingMode: 'Deterministic-Policy',
      confidence: 0.89,
      rationale: 'Detected documentation & cryptographic provenance intent; routing to Muse Amber composer.',
    };
  }

  const defaultModel = explicit || getFrontierModelById('gemini-4-hydrogen')!;
  return {
    plane: 'frontier-reasoning',
    recommendedModel: defaultModel,
    recommendedTool: 'worker_route',
    thinkingMode: 'RL-Chain',
    confidence: 0.86,
    rationale: 'General autonomous orchestration request routed via Universal Worker hub.',
  };
}
