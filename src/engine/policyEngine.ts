import type {
  CapabilityContract,
  CapabilityName,
  CandidateScore,
  MissionTask,
  PolicyDecision,
  StrategyArmId,
} from './types.ts';

export const CAPABILITY_REGISTRY: Record<CapabilityName, CapabilityContract> = {
  'cache.lookup': {
    tool: 'cache.lookup',
    tier: 0,
    network: 'none',
    filesystem: 'none',
    deterministic: true,
    timeoutMs: 250,
    baseCost: 0.02,
    description: 'Tenant-scoped encrypted cache lookup for verified documentation fragments.',
  },
  'knowledge.retrieve': {
    tool: 'knowledge.retrieve',
    tier: 0,
    network: 'internal-only',
    filesystem: 'readonly-workspace',
    deterministic: true,
    timeoutMs: 1200,
    baseCost: 0.08,
    description: 'Hybrid BM25 + vector RRF retrieval and reranking across local index.',
  },
  'web.search': {
    tool: 'web.search',
    tier: 1,
    network: 'egress-allowlist',
    filesystem: 'none',
    deterministic: false,
    timeoutMs: 6000,
    baseCost: 0.16,
    description: 'Keyless SearXNG meta-search query decomposition with freshness filters.',
  },
  'web.crawl': {
    tool: 'web.crawl',
    tier: 1,
    network: 'egress-allowlist',
    filesystem: 'none',
    deterministic: false,
    timeoutMs: 30000,
    baseCost: 0.25,
    description: 'Headless Playwright/Readability extraction guarded by strict SSRF validation.',
  },
  'sandbox.wasm': {
    tool: 'sandbox.wasm',
    tier: 0,
    network: 'none',
    filesystem: 'ephemeral-opfs',
    deterministic: true,
    timeoutMs: 4000,
    baseCost: 0.05,
    description: 'Zero-network in-browser/worker WASM deterministic AST, schema, and hash runner.',
  },
  'sandbox.microvm': {
    tool: 'sandbox.microvm',
    tier: 3,
    network: 'egress-allowlist',
    filesystem: 'isolated-vm',
    deterministic: false,
    timeoutMs: 45000,
    baseCost: 0.45,
    description: 'Ephemeral microVM runner for shell/Python workflow verification (requires T3 approval).',
  },
  're.static': {
    tool: 're.static',
    tier: 2,
    network: 'none',
    filesystem: 'isolated-vm',
    deterministic: true,
    timeoutMs: 60000,
    baseCost: 0.55,
    description: 'Dual-use static binary & manifest inspection (requires explicit scope authorization).',
  },
  'report.sign': {
    tool: 'report.sign',
    tier: 0,
    network: 'none',
    filesystem: 'readonly-workspace',
    deterministic: true,
    timeoutMs: 1500,
    baseCost: 0.04,
    description: 'Typst/Markdown synthesis with SHA-256 hash manifest and Ed25519 signature.',
  },
};

const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/i,
  /^fe80:/i,
  /^fc00:/i,
  /^fd00:/i,
];

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
]);

export interface SSRFCheckResult {
  allowed: boolean;
  normalizedUrl: string;
  reason: string;
}

export function validateUrlForSSRF(rawUrl: string): SSRFCheckResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { allowed: false, normalizedUrl: '', reason: 'URL cannot be empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, normalizedUrl: trimmed, reason: 'Malformed URL syntax.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      allowed: false,
      normalizedUrl: parsed.toString(),
      reason: `Blocked protocol "${parsed.protocol}" — only http/https allowed.`,
    };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();

  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.internal') || hostname.endsWith('.local')) {
    return {
      allowed: false,
      normalizedUrl: parsed.toString(),
      reason: `SSRF guard blocked internal/metadata hostname "${hostname}".`,
    };
  }

  for (const pattern of PRIVATE_IP_PATTERNS) {
    if (pattern.test(hostname)) {
      return {
        allowed: false,
        normalizedUrl: parsed.toString(),
        reason: `SSRF guard blocked private or link-local IP "${hostname}".`,
      };
    }
  }

  return {
    allowed: true,
    normalizedUrl: parsed.toString(),
    reason: 'Public HTTP(S) target verified against SSRF deny list.',
  };
}

export interface PolicyEvaluationInput {
  capability: CapabilityName | string;
  targetUrl?: string;
  hasScopeAuthorization?: boolean;
  needsDynamicVerification?: boolean;
  promptComplexity?: 'low' | 'medium' | 'high';
}

/**
 * Deterministic policy engine implementing §0 & §4.7:
 * 1. Hard rules (registry lookup, SSRF guard, dual-use scope gate, T3/T4 approval gate)
 * 2. Scored utility of candidate actions along cheap escalation order
 */
export function evaluateCapabilityPolicy(input: PolicyEvaluationInput): PolicyDecision {
  const cap = input.capability as CapabilityName;
  const contract = CAPABILITY_REGISTRY[cap];

  if (!contract) {
    return {
      allowed: false,
      tier: 4,
      requiresApproval: true,
      reason: `Rejected unknown capability "${input.capability}" outside registry allowlist.`,
      selectedCapability: 'cache.lookup',
      utilityScore: 0,
      candidateScores: [],
    };
  }

  if ((cap === 'web.crawl' || cap === 'web.search') && input.targetUrl) {
    const ssrf = validateUrlForSSRF(input.targetUrl);
    if (!ssrf.allowed) {
      return {
        allowed: false,
        tier: contract.tier,
        requiresApproval: false,
        reason: ssrf.reason,
        selectedCapability: cap,
        utilityScore: 0,
        candidateScores: [
          {
            capability: cap,
            utility: 0,
            allowed: false,
            reason: ssrf.reason,
          },
        ],
      };
    }
  }

  if (cap === 're.static' && !input.hasScopeAuthorization) {
    return {
      allowed: false,
      tier: contract.tier,
      requiresApproval: true,
      reason: 'Dual-use T2 capability "re.static" requires explicit ownership/scope authorization.',
      selectedCapability: cap,
      utilityScore: 0,
      candidateScores: [
        {
          capability: cap,
          utility: 0,
          allowed: false,
          reason: 'Missing scope authorization hash or ownership attestation.',
        },
      ],
    };
  }

  const candidates: CapabilityName[] = [
    'cache.lookup',
    'knowledge.retrieve',
    'web.search',
    'web.crawl',
    'sandbox.wasm',
    'sandbox.microvm',
    're.static',
    'report.sign',
  ];

  const complexityWeight =
    input.promptComplexity === 'high' ? 1.0 : input.promptComplexity === 'medium' ? 0.72 : 0.45;

  const candidateScores: CandidateScore[] = candidates.map((c) => {
    const spec = CAPABILITY_REGISTRY[c];
    let allowed = true;
    let reason = 'Permitted by capability contract.';

    if (c === 're.static' && !input.hasScopeAuthorization) {
      allowed = false;
      reason = 'Blocked: missing T2 RE scope authorization.';
    } else if ((c === 'web.crawl' || c === 'web.search') && input.targetUrl) {
      const check = validateUrlForSSRF(input.targetUrl);
      if (!check.allowed) {
        allowed = false;
        reason = check.reason;
      }
    }

    const determinismBonus = spec.deterministic ? 0.24 : 0.05;
    const matchBonus = c === cap ? 0.42 : 0;
    const utility = allowed
      ? Number(Math.max(0.05, complexityWeight + determinismBonus + matchBonus - spec.baseCost).toFixed(3))
      : 0;

    return { capability: c, utility, allowed, reason };
  });

  const requiresApproval = contract.tier >= 3 || (cap === 're.static' && Boolean(input.hasScopeAuthorization));
  const selectedScore = candidateScores.find((s) => s.capability === cap)?.utility ?? 0.5;

  return {
    allowed: true,
    tier: contract.tier,
    requiresApproval,
    reason: requiresApproval
      ? `Tier ${contract.tier} execution permitted pending human approval gate.`
      : `Permitted under Tier ${contract.tier} (${contract.network}, fs:${contract.filesystem}).`,
    selectedCapability: cap,
    utilityScore: selectedScore,
    candidateScores: candidateScores.sort((a, b) => b.utility - a.utility),
  };
}

export function inferStrategyForPrompt(prompt: string, includeApprovalTier: boolean): StrategyArmId {
  const lower = prompt.toLowerCase();
  if (lower.includes('binary') || lower.includes('ghidra') || lower.includes('reverse') || lower.includes('elf')) {
    return 'deep-re-inspect';
  }
  if (includeApprovalTier || lower.includes('kubernetes') || lower.includes('ci/cd') || lower.includes('microvm')) {
    return 'local-wasm-script';
  }
  if (lower.includes('search') || lower.includes('cve') || lower.includes('audit') || lower.includes('compliance')) {
    return 'search-crawl-verify';
  }
  return 'cache-first';
}

export function buildMissionTaskDag(
  missionId: string,
  prompt: string,
  strategyArm: StrategyArmId,
  requireApprovalGate: boolean
): MissionTask[] {
  const t1Id = `${missionId}-t1`;
  const t2Id = `${missionId}-t2`;
  const t3Id = `${missionId}-t3`;
  const t4Id = `${missionId}-t4`;
  const t5Id = `${missionId}-t5`;

  const tasks: MissionTask[] = [
    {
      id: t1Id,
      missionId,
      title: 'Policy Gate & Cache Lookup',
      capability: 'cache.lookup',
      tier: 0,
      network: 'none',
      filesystem: 'none',
      dependsOn: [],
      status: 'pending',
      durationMs: 0,
    },
    {
      id: t2Id,
      missionId,
      title: 'Hybrid BM25 + Vector Knowledge Retrieval',
      capability: 'knowledge.retrieve',
      tier: 0,
      network: 'internal-only',
      filesystem: 'readonly-workspace',
      dependsOn: [t1Id],
      status: 'pending',
      durationMs: 0,
    },
  ];

  if (strategyArm === 'search-crawl-verify') {
    tasks.push({
      id: t3Id,
      missionId,
      title: 'SearXNG Query & SSRF-Guarded Crawl',
      capability: 'web.crawl',
      tier: 1,
      network: 'egress-allowlist',
      filesystem: 'none',
      dependsOn: [t2Id],
      status: 'pending',
      durationMs: 0,
    });
  } else if (strategyArm === 'deep-re-inspect') {
    tasks.push({
      id: t3Id,
      missionId,
      title: 'Isolated T2 Static & Manifest Inspection',
      capability: 're.static',
      tier: 2,
      network: 'none',
      filesystem: 'isolated-vm',
      dependsOn: [t2Id],
      status: 'pending',
      durationMs: 0,
      requiresApproval: true,
    });
  } else {
    tasks.push({
      id: t3Id,
      missionId,
      title: 'T0 WASM Schema & Policy Verification',
      capability: 'sandbox.wasm',
      tier: 0,
      network: 'none',
      filesystem: 'ephemeral-opfs',
      dependsOn: [t2Id],
      status: 'pending',
      durationMs: 0,
    });
  }

  if (requireApprovalGate || strategyArm === 'local-wasm-script') {
    tasks.push({
      id: t4Id,
      missionId,
      title: 'T3 MicroVM Workflow Execution & Verification',
      capability: 'sandbox.microvm',
      tier: 3,
      network: 'egress-allowlist',
      filesystem: 'isolated-vm',
      dependsOn: [t3Id],
      status: 'pending',
      durationMs: 0,
      requiresApproval: true,
    });
  } else {
    tasks.push({
      id: t4Id,
      missionId,
      title: 'Evidence Span Alignment & Claim Check',
      capability: 'knowledge.retrieve',
      tier: 0,
      network: 'internal-only',
      filesystem: 'readonly-workspace',
      dependsOn: [t3Id],
      status: 'pending',
      durationMs: 0,
    });
  }

  tasks.push({
    id: t5Id,
    missionId,
    title: 'Synthesize & Ed25519-Sign Workflow Document',
    capability: 'report.sign',
    tier: 0,
    network: 'none',
    filesystem: 'readonly-workspace',
    dependsOn: [t4Id],
    status: 'pending',
    durationMs: 0,
  });

  // Ensure prompt is referenced cleanly for deterministic context tagging
  if (prompt.trim().length === 0) {
    return [];
  }

  return tasks;
}
