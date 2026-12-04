import {
  CAPABILITY_REGISTRY,
  validateUrlForSSRF,
  type PolicyEvaluationInput,
} from './policyEngine.ts';
import type { CapabilityName, StrategyArmId } from './types.ts';

export type PolicyNodeStatus = 'passed' | 'blocked' | 'approval_required' | 'neutral';

export interface PolicyTreeNode {
  id: string;
  name: string;
  category: 'root' | 'safety' | 'candidate' | 'routing' | 'outcome';
  status: PolicyNodeStatus;
  probability?: number;
  utility?: number;
  tier?: number;
  description: string;
  constraintDetails?: string;
  metricLabel?: string;
  children?: PolicyTreeNode[];
}

export interface PolicyTreeData {
  root: PolicyTreeNode;
  targetCapability: CapabilityName;
  selectedArm: StrategyArmId;
  totalCandidates: number;
  allowedCandidates: number;
  overallStatus: PolicyNodeStatus;
  summary: string;
}

/**
 * Builds an interactive hierarchical decision tree for D3.js visualization.
 * Nodes contain branch transition probabilities, safety constraint evaluations,
 * candidate utilities, and final execution routing status.
 */
export function buildPolicyDecisionTree(input: PolicyEvaluationInput): PolicyTreeData {
  const targetCap = (input.capability || 'web.crawl') as CapabilityName;
  const contract = CAPABILITY_REGISTRY[targetCap];

  // 1. Safety Constraint Nodes
  // Registry check
  const registryPassed = Boolean(contract);
  const registryNode: PolicyTreeNode = {
    id: 'safety-registry',
    name: 'Allowlist Registry Gate',
    category: 'safety',
    status: registryPassed ? 'passed' : 'blocked',
    description: registryPassed
      ? `Capability "${targetCap}" is certified in the T0-T3 schema allowlist.`
      : `Capability "${input.capability}" is rejected as an uncertified unknown tool.`,
    constraintDetails: registryPassed
      ? `Tier ${contract.tier} · Network: ${contract.network} · FS: ${contract.filesystem}`
      : 'Deny by default for any capability outside the registry.',
  };

  // SSRF guard check
  let ssrfPassed = true;
  let ssrfDetails = 'Target uses local workspace or verified zero-network isolation.';
  if (input.targetUrl) {
    const ssrfRes = validateUrlForSSRF(input.targetUrl);
    ssrfPassed = ssrfRes.allowed;
    ssrfDetails = ssrfRes.reason;
  }
  const ssrfNode: PolicyTreeNode = {
    id: 'safety-ssrf',
    name: 'SSRF & Private CIDR Guard',
    category: 'safety',
    status: ssrfPassed ? 'passed' : 'blocked',
    description: ssrfPassed
      ? 'Pre-connect DNS validation cleared target against RFC1918 and cloud metadata.'
      : 'SSRF deny rule triggered: blocked internal or metadata hostname.',
    constraintDetails: ssrfDetails,
  };

  // Dual-use scope gate
  let scopePassed = true;
  let scopeStatus: PolicyNodeStatus = 'passed';
  let scopeDetails = 'Standard non-dual-use capability.';
  if (targetCap === 're.static') {
    if (input.hasScopeAuthorization) {
      scopeStatus = 'approval_required';
      scopeDetails = 'Binary hash ownership attestation provided; pauses for operator sign-off.';
    } else {
      scopePassed = false;
      scopeStatus = 'blocked';
      scopeDetails = 'Missing verified ownership scope hash or legal authorization token.';
    }
  }
  const scopeNode: PolicyTreeNode = {
    id: 'safety-scope',
    name: 'Dual-Use Scope Authorization',
    category: 'safety',
    status: scopeStatus,
    description: scopePassed
      ? 'Scope verified or non-dual-use tool.'
      : 'Blocked at Dual-Use Gate (requires explicit scope attestation).',
    constraintDetails: scopeDetails,
  };

  // Containment tier & approval gate
  const tier = contract?.tier ?? 4;
  let tierStatus: PolicyNodeStatus = 'passed';
  let tierDetails = `Tier ${tier} execution within policy limits.`;
  if (!registryPassed || !ssrfPassed || !scopePassed) {
    tierStatus = 'blocked';
    tierDetails = 'Blocked by preceding hard safety constraints.';
  } else if (tier >= 3 || targetCap === 're.static') {
    tierStatus = 'approval_required';
    tierDetails = `Tier ${tier} sandbox requires explicit human approval before socket/VM spawn.`;
  }
  const tierNode: PolicyTreeNode = {
    id: 'safety-tier',
    name: 'Containment Tier Gate',
    category: 'safety',
    tier,
    status: tierStatus,
    description:
      tierStatus === 'approval_required'
        ? `T${tier} requires operator approval gate.`
        : tierStatus === 'blocked'
          ? 'Execution halted.'
          : `T${tier} auto-approved for execution.`,
    constraintDetails: tierDetails,
  };

  // 2. Candidate Capability Branch & Softmax Probabilities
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

  const candidateNodes: PolicyTreeNode[] = candidates.map((cap) => {
    const spec = CAPABILITY_REGISTRY[cap];
    let allowed = true;
    let failReason = '';

    if (cap === 're.static' && !input.hasScopeAuthorization) {
      allowed = false;
      failReason = 'Missing T2 scope authorization';
    } else if ((cap === 'web.crawl' || cap === 'web.search') && input.targetUrl && !ssrfPassed) {
      allowed = false;
      failReason = 'SSRF target blocked';
    }

    const detBonus = spec.deterministic ? 0.24 : 0.05;
    const matchBonus = cap === targetCap ? 0.42 : 0;
    const rawUtility = allowed
      ? Number(Math.max(0.05, complexityWeight + detBonus + matchBonus - spec.baseCost).toFixed(3))
      : 0;

    const nodeStatus: PolicyNodeStatus = !allowed
      ? 'blocked'
      : spec.tier >= 3 || cap === 're.static'
        ? 'approval_required'
        : 'passed';

    return {
      id: `candidate-${cap}`,
      name: cap,
      category: 'candidate',
      status: nodeStatus,
      utility: rawUtility,
      tier: spec.tier,
      description: spec.description,
      constraintDetails: allowed
        ? `Tier ${spec.tier} · baseCost ${spec.baseCost} · det: ${spec.deterministic ? 'yes' : 'no'}`
        : failReason,
    };
  });

  // Calculate Softmax-style branch probabilities across allowed candidates
  const temperature = 0.35;
  const allowedNodes = candidateNodes.filter((n) => n.status !== 'blocked');
  const expScores = allowedNodes.map((n) => Math.exp((n.utility ?? 0.1) / temperature));
  const sumExp = expScores.reduce((acc, s) => acc + s, 0);

  candidateNodes.forEach((node) => {
    if (node.status === 'blocked') {
      node.probability = 0;
    } else {
      const idx = allowedNodes.findIndex((a) => a.id === node.id);
      const prob = sumExp > 0 ? expScores[idx] / sumExp : 1 / allowedNodes.length;
      node.probability = Number(prob.toFixed(3));
      node.metricLabel = `P=${(prob * 100).toFixed(1)}% · U=${(node.utility ?? 0).toFixed(3)}`;
    }
  });

  // 3. Routing & Outcome Nodes
  let overallStatus: PolicyNodeStatus = 'passed';
  if (!registryPassed || !ssrfPassed || !scopePassed) {
    overallStatus = 'blocked';
  } else if (tierStatus === 'approval_required') {
    overallStatus = 'approval_required';
  }

  let selectedArm: StrategyArmId = 'cache-first';
  if (targetCap === 'web.crawl' || targetCap === 'web.search') {
    selectedArm = 'search-crawl-verify';
  } else if (targetCap === 'sandbox.microvm') {
    selectedArm = 'local-wasm-script';
  } else if (targetCap === 're.static') {
    selectedArm = 'deep-re-inspect';
  }

  const outcomeNode: PolicyTreeNode = {
    id: 'policy-outcome',
    name:
      overallStatus === 'blocked'
        ? 'Execution Halted (Constraint Violation)'
        : overallStatus === 'approval_required'
          ? 'Execution Paused (Approval Gate)'
          : 'Execution Approved (Auto-Permitted)',
    category: 'outcome',
    status: overallStatus,
    description:
      overallStatus === 'blocked'
        ? 'Policy engine rejected execution to prevent unauthorized egress or safety violation.'
        : overallStatus === 'approval_required'
          ? 'Policy engine permitted candidate pending operator confirmation in UI.'
          : 'Deterministic rules verified all invariants; ready for immediate execution.',
    constraintDetails: `Selected strategy: ${selectedArm} · Target: ${targetCap}`,
    metricLabel: overallStatus.toUpperCase(),
  };

  const hardSafetyBranch: PolicyTreeNode = {
    id: 'branch-safety',
    name: '1. Hard Safety Constraints',
    category: 'routing',
    status: registryPassed && ssrfPassed && scopePassed ? 'passed' : 'blocked',
    description: 'Deterministic gates that must pass unconditionally before utility scoring.',
    children: [registryNode, ssrfNode, scopeNode, tierNode],
  };

  const candidateBranch: PolicyTreeNode = {
    id: 'branch-candidates',
    name: '2. Candidate Capability Utilities',
    category: 'routing',
    status: allowedNodes.length > 0 ? 'passed' : 'blocked',
    description: `Evaluated ${candidates.length} capability candidates (${allowedNodes.length} permitted).`,
    children: candidateNodes.sort((a, b) => (b.utility ?? 0) - (a.utility ?? 0)),
  };

  const routingBranch: PolicyTreeNode = {
    id: 'branch-decision',
    name: '3. Execution Routing Decision',
    category: 'routing',
    status: overallStatus,
    description: `Strategy pipeline: ${selectedArm}`,
    children: [outcomeNode],
  };

  const rootNode: PolicyTreeNode = {
    id: 'root-policy-eval',
    name: `Policy Evaluation: ${targetCap}`,
    category: 'root',
    status: overallStatus,
    description: `Target: ${targetCap} | Complexity: ${input.promptComplexity ?? 'medium'}`,
    children: [hardSafetyBranch, candidateBranch, routingBranch],
  };

  return {
    root: rootNode,
    targetCapability: targetCap,
    selectedArm,
    totalCandidates: candidates.length,
    allowedCandidates: allowedNodes.length,
    overallStatus,
    summary:
      overallStatus === 'blocked'
        ? `Blocked: ${registryPassed ? (ssrfPassed ? scopeDetails : ssrfDetails) : 'Uncertified capability'}`
        : overallStatus === 'approval_required'
          ? `Permitted under Tier ${tier} pending human approval gate.`
          : `Approved under Tier ${tier} (${contract?.network}, ${contract?.filesystem}).`,
  };
}
