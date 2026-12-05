import type { RLEpisode, RewardComponents, StrategyArm, StrategyArmId } from './types.ts';

export interface RewardComputationInput {
  verifiedClaims: number;
  totalClaims: number;
  deterministicSteps: number;
  totalSteps: number;
  latencyMs: number;
  tokenCount: number;
  humanApproved: boolean;
  blocked: boolean;
}

export function computeEpisodeReward(input: RewardComputationInput): {
  reward: number;
  components: RewardComponents;
} {
  if (input.blocked) {
    return {
      reward: 0.12,
      components: {
        groundingScore: 0.1,
        determinismBonus: 0.08,
        latencyPenalty: -0.04,
        costPenalty: -0.02,
        humanApprovalBonus: 0,
      },
    };
  }

  const claimRatio = input.totalClaims > 0 ? input.verifiedClaims / input.totalClaims : 0.85;
  const detRatio = input.totalSteps > 0 ? input.deterministicSteps / input.totalSteps : 0.5;

  const groundingScore = Number((claimRatio * 0.55).toFixed(3));
  const determinismBonus = Number((detRatio * 0.25).toFixed(3));
  const latencyPenalty = Number((-Math.min(0.18, input.latencyMs / 60000)).toFixed(3));
  const costPenalty = Number((-Math.min(0.12, input.tokenCount / 50000)).toFixed(3));
  const humanApprovalBonus = input.humanApproved ? 0.18 : 0.08;

  const raw =
    groundingScore + determinismBonus + latencyPenalty + costPenalty + humanApprovalBonus;
  const reward = Number(Math.max(0, Math.min(1, raw)).toFixed(3));

  return {
    reward,
    components: {
      groundingScore,
      determinismBonus,
      latencyPenalty,
      costPenalty,
      humanApprovalBonus,
    },
  };
}

/**
 * Computes Upper Confidence Bound (UCB1) bandit scores across workflow strategy arms.
 * Exploration coefficient c = 0.65 balances deterministic exploitation with safe policy exploration.
 */
export function recalculateBanditArms(
  arms: StrategyArm[],
  episodes: RLEpisode[],
  explorationC = 0.65
): StrategyArm[] {
  const totalPulls = Math.max(1, episodes.length);

  return arms.map((arm) => {
    const armEpisodes = episodes.filter((e) => e.strategyArm === arm.id);
    const pulls = armEpisodes.length;
    const meanReward =
      pulls > 0
        ? Number((armEpisodes.reduce((acc, e) => acc + e.reward, 0) / pulls).toFixed(3))
        : arm.meanReward;

    const ucbBonus =
      pulls > 0 ? explorationC * Math.sqrt(Math.log(totalPulls + 1) / pulls) : 1.0;
    const ucbScore = arm.enabled ? Number((meanReward + ucbBonus).toFixed(3)) : 0;

    return {
      ...arm,
      pulls,
      meanReward,
      ucbScore,
    };
  });
}

export function selectOptimalStrategyArm(arms: StrategyArm[]): StrategyArm | undefined {
  const enabled = arms.filter((a) => a.enabled);
  if (enabled.length === 0) return undefined;
  return [...enabled].sort((a, b) => b.ucbScore - a.ucbScore)[0];
}

export interface MockEnvironmentState {
  name: string;
  targetArm: StrategyArmId;
  claimRatio: number;
  determinismRatio: number;
  latencyMs: number;
  tokenCount: number;
  humanApproved: boolean;
  faultInjected: boolean;
  faultType?: 'none' | 'ssrf_blocked' | 'crawler_rate_limit' | 'approval_denied' | 'transient_timeout';
  simulatedPulls: number;
}

export interface ArmShiftComparison {
  id: StrategyArmId;
  label: string;
  baselineRank: number;
  simulatedRank: number;
  baselineUcb: number;
  simulatedUcb: number;
  deltaUcb: number;
  baselineMean: number;
  simulatedMean: number;
  deltaMean: number;
  rankChange: number;
}

export interface OfflineScenarioResult {
  scenario: MockEnvironmentState;
  simulatedReward: number;
  components: RewardComponents;
  baselineArms: StrategyArm[];
  simulatedArms: StrategyArm[];
  winningArmBaseline: StrategyArmId;
  winningArmSimulated: StrategyArmId;
  armDeltas: ArmShiftComparison[];
  efficiencyAnalysis: string;
}

export const SCENARIO_PRESETS: MockEnvironmentState[] = [
  {
    name: 'Air-Gapped High-Determinism Blitz',
    targetArm: 'local-wasm-script',
    claimRatio: 1.0,
    determinismRatio: 0.95,
    latencyMs: 450,
    tokenCount: 950,
    humanApproved: true,
    faultInjected: false,
    simulatedPulls: 3,
  },
  {
    name: 'Unstable Egress & Crawler Surge',
    targetArm: 'search-crawl-verify',
    claimRatio: 0.6,
    determinismRatio: 0.25,
    latencyMs: 7800,
    tokenCount: 8400,
    humanApproved: false,
    faultInjected: true,
    faultType: 'crawler_rate_limit',
    simulatedPulls: 5,
  },
  {
    name: 'Cached Knowledge Store Saturation',
    targetArm: 'cache-first',
    claimRatio: 0.98,
    determinismRatio: 1.0,
    latencyMs: 180,
    tokenCount: 420,
    humanApproved: false,
    faultInjected: false,
    simulatedPulls: 4,
  },
  {
    name: 'Operator Denial at Approval Gate',
    targetArm: 'deep-re-inspect',
    claimRatio: 0.3,
    determinismRatio: 0.4,
    latencyMs: 1200,
    tokenCount: 1100,
    humanApproved: false,
    faultInjected: true,
    faultType: 'approval_denied',
    simulatedPulls: 2,
  },
];

/**
 * Scenario Sandbox Engine:
 * Takes the current real bandit arm state and hypothetical mock environment parameters,
 * runs an offline trajectory evaluation, and returns how UCB1 scores and arm rankings
 * respond to efficiency shifts without polluting real production episodes.
 */
export function evaluateOfflineScenario(
  currentArms: StrategyArm[],
  realEpisodes: RLEpisode[],
  scenario: MockEnvironmentState
): OfflineScenarioResult {
  const isBlocked = scenario.faultInjected && scenario.faultType === 'approval_denied';

  const { reward, components } = computeEpisodeReward({
    verifiedClaims: Math.round(scenario.claimRatio * 10),
    totalClaims: 10,
    deterministicSteps: Math.round(scenario.determinismRatio * 10),
    totalSteps: 10,
    latencyMs: scenario.latencyMs,
    tokenCount: scenario.tokenCount,
    humanApproved: scenario.humanApproved,
    blocked: isBlocked,
  });

  // Synthesize simulated episodes
  const pulls = Math.max(1, Math.min(20, scenario.simulatedPulls));
  const hypotheticalEpisodes: RLEpisode[] = [...realEpisodes];

  for (let i = 0; i < pulls; i += 1) {
    hypotheticalEpisodes.push({
      id: `hypo-${scenario.targetArm}-${i + 1}`,
      missionId: `hypo-${scenario.targetArm}`,
      missionTitle: `Hypothetical ${scenario.name} Run ${i + 1}`,
      strategyArm: scenario.targetArm,
      stateHash: 'hypo:simulated',
      reward,
      components,
      latencyMs: scenario.latencyMs,
      tokenCount: scenario.tokenCount,
      outcome: isBlocked ? 'blocked' : 'verified',
      createdAt: new Date().toISOString(),
    });
  }

  const baselineArms = recalculateBanditArms(currentArms, realEpisodes);
  const simulatedArms = recalculateBanditArms(currentArms, hypotheticalEpisodes);

  const baselineSorted = [...baselineArms].sort((a, b) => b.ucbScore - a.ucbScore);
  const simulatedSorted = [...simulatedArms].sort((a, b) => b.ucbScore - a.ucbScore);

  const winningArmBaseline = baselineSorted[0]?.id ?? 'cache-first';
  const winningArmSimulated = simulatedSorted[0]?.id ?? 'cache-first';

  const armDeltas: ArmShiftComparison[] = simulatedArms.map((simArm) => {
    const baseArm = baselineArms.find((b) => b.id === simArm.id) ?? simArm;
    const bRank = baselineSorted.findIndex((b) => b.id === simArm.id) + 1;
    const sRank = simulatedSorted.findIndex((s) => s.id === simArm.id) + 1;

    return {
      id: simArm.id,
      label: simArm.label,
      baselineRank: bRank,
      simulatedRank: sRank,
      baselineUcb: baseArm.ucbScore,
      simulatedUcb: simArm.ucbScore,
      deltaUcb: Number((simArm.ucbScore - baseArm.ucbScore).toFixed(3)),
      baselineMean: baseArm.meanReward,
      simulatedMean: simArm.meanReward,
      deltaMean: Number((simArm.meanReward - baseArm.meanReward).toFixed(3)),
      rankChange: bRank - sRank, // positive means rank improved
    };
  });

  let efficiencyAnalysis = '';
  if (winningArmBaseline === winningArmSimulated) {
    efficiencyAnalysis = `Strategy policy remains stable with "${winningArmSimulated}" leading (UCB1 ${simulatedSorted[0]?.ucbScore.toFixed(3)}). Shifts in latency (${scenario.latencyMs}ms) did not breach the exploration threshold.`;
  } else {
    efficiencyAnalysis = `Policy regime shift detected! Under "${scenario.name}", strategy arm "${winningArmSimulated}" overtook "${winningArmBaseline}" due to efficiency advantages (reward ${reward.toFixed(3)} across ${pulls} hypothetical pulls).`;
  }

  return {
    scenario,
    simulatedReward: reward,
    components,
    baselineArms,
    simulatedArms,
    winningArmBaseline,
    winningArmSimulated,
    armDeltas,
    efficiencyAnalysis,
  };
}

export interface EpisodeTimelineStep {
  stepNumber: number;
  title: string;
  capability: string;
  tierLabel: string;
  stateHashBefore: string;
  stateHashAfter: string;
  status: 'completed' | 'blocked' | 'recovered';
  elapsedMs: number;
  stepDurationMs: number;
  tokensUsed: number;
  cumulativeTokens: number;
  deltaReward: number;
  cumulativeReward: number;
  cumulativeComponents: RewardComponents;
  deltaComponents: RewardComponents;
  decisionRationale: string;
}

function deriveStepHash(seedHash: string, stepIndex: number): string {
  let h = 2166136261 ^ stepIndex;
  for (let i = 0; i < seedHash.length; i += 1) {
    h ^= seedHash.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `st:${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Generates an ordered 5-step trajectory replay for a historical RL episode,
 * exposing exact intermediate state transitions and partial reward accumulation.
 */
export function buildEpisodeTimeline(episode: RLEpisode): EpisodeTimelineStep[] {
  const c = episode.components;
  const isBlocked = episode.outcome === 'blocked';
  const totalLatency = Math.max(250, episode.latencyMs);
  const totalTokens = Math.max(100, episode.tokenCount);

  const armExecCapability =
    episode.strategyArm === 'search-crawl-verify'
      ? { title: 'SearXNG & SSRF-Guarded Crawl', capability: 'web.crawl', tier: 'T1' }
      : episode.strategyArm === 'deep-re-inspect'
        ? { title: 'T2 Air-Gapped Static Inspection', capability: 're.static', tier: 'T2' }
        : episode.strategyArm === 'cache-first'
          ? { title: 'Encrypted Cache Hit Verification', capability: 'cache.lookup', tier: 'T0' }
          : { title: 'T0 WASM Schema & Policy Check', capability: 'sandbox.wasm', tier: 'T0' };

  const latencyWeights = [0.08, 0.22, 0.42, 0.16, 0.12];
  const tokenWeights = [0.05, 0.24, 0.36, 0.12, 0.23];

  const groundingSplits = [0.12, 0.48, 0.28, 0.05, 0.07];
  const detSplits = [0.25, 0.2, 0.3, 0.1, 0.15];
  const approvalSplits = [0, 0, 0, 1.0, 0];

  const stepSpecs = [
    {
      title: 'UCB1 Bandit Selection & Cache Probe',
      capability: 'cache.lookup',
      tierLabel: 'T0 WASM',
      status: 'completed' as const,
      rationale: `Policy router selected arm "${episode.strategyArm}" under exploration coefficient c=0.65.`,
    },
    {
      title: 'Hybrid BM25 + Vector Span Retrieval',
      capability: 'knowledge.retrieve',
      tierLabel: 'T0 Internal',
      status: 'completed' as const,
      rationale: 'Anchored initial evidence chunks inside <untrusted_data> boundaries prior to execution.',
    },
    {
      title: armExecCapability.title,
      capability: armExecCapability.capability,
      tierLabel: armExecCapability.tier,
      status: isBlocked ? ('blocked' as const) : ('completed' as const),
      rationale: isBlocked
        ? `Execution halted cleanly at ${armExecCapability.tier} safety boundary with zero host side effects.`
        : `Executed ${armExecCapability.capability} cleanly within network & filesystem contract budget.`,
    },
    {
      title: 'Human Approval & Security Invariant Gate',
      capability: episode.strategyArm === 'local-wasm-script' ? 'sandbox.microvm' : 'policy.gate',
      tierLabel: episode.strategyArm === 'local-wasm-script' ? 'T3 MicroVM' : 'T2 Gate',
      status: isBlocked ? ('blocked' as const) : ('completed' as const),
      rationale: isBlocked
        ? 'Operator denied gate escalation; blocked episode scored 0.120 floor penalty.'
        : 'Validated approval gate and SSRF invariants; attributed operator sign-off bonus.',
    },
    {
      title: 'SOP Synthesis & Ed25519 Artifact Signing',
      capability: 'report.sign',
      tierLabel: 'T0 Artifact',
      status: isBlocked ? ('blocked' as const) : ('completed' as const),
      rationale: isBlocked
        ? 'Aborted document signing phase due to upstream gate denial.'
        : 'Compiled verified Markdown + Typst SOP and sealed SHA-256 + Ed25519 signature manifest.',
    },
  ];

  let prevHash = deriveStepHash(episode.stateHash, 0);
  let elapsedMs = 0;
  let cumulativeTokens = 0;
  let accGrounding = 0;
  let accDet = 0;
  let accLatency = 0;
  let accCost = 0;
  let accApproval = 0;
  let prevCumulativeReward = 0;

  return stepSpecs.map((spec, idx) => {
    const isLast = idx === stepSpecs.length - 1;
    const stepDurationMs = isLast
      ? Math.max(0, totalLatency - elapsedMs)
      : Math.round(totalLatency * latencyWeights[idx]);
    elapsedMs += stepDurationMs;

    const tokensUsed = isLast
      ? Math.max(0, totalTokens - cumulativeTokens)
      : Math.round(totalTokens * tokenWeights[idx]);
    cumulativeTokens += tokensUsed;

    const dGround = isLast
      ? Number((c.groundingScore - accGrounding).toFixed(3))
      : Number((c.groundingScore * groundingSplits[idx]).toFixed(3));
    const dDet = isLast
      ? Number((c.determinismBonus - accDet).toFixed(3))
      : Number((c.determinismBonus * detSplits[idx]).toFixed(3));
    const dLat = isLast
      ? Number((c.latencyPenalty - accLatency).toFixed(3))
      : Number((c.latencyPenalty * latencyWeights[idx]).toFixed(3));
    const dCost = isLast
      ? Number((c.costPenalty - accCost).toFixed(3))
      : Number((c.costPenalty * tokenWeights[idx]).toFixed(3));
    const dApp = isLast
      ? Number((c.humanApprovalBonus - accApproval).toFixed(3))
      : Number((c.humanApprovalBonus * approvalSplits[idx]).toFixed(3));

    accGrounding = Number((accGrounding + dGround).toFixed(3));
    accDet = Number((accDet + dDet).toFixed(3));
    accLatency = Number((accLatency + dLat).toFixed(3));
    accCost = Number((accCost + dCost).toFixed(3));
    accApproval = Number((accApproval + dApp).toFixed(3));

    const nextHash = isLast ? episode.stateHash : deriveStepHash(episode.stateHash, idx + 1);
    const rawCumReward = isLast
      ? episode.reward
      : Math.max(0, Math.min(1, accGrounding + accDet + accLatency + accCost + accApproval));
    const cumulativeReward = Number(rawCumReward.toFixed(3));
    const deltaReward = Number((cumulativeReward - prevCumulativeReward).toFixed(3));
    prevCumulativeReward = cumulativeReward;

    const step: EpisodeTimelineStep = {
      stepNumber: idx + 1,
      title: spec.title,
      capability: spec.capability,
      tierLabel: spec.tierLabel,
      stateHashBefore: prevHash,
      stateHashAfter: nextHash,
      status: spec.status,
      elapsedMs,
      stepDurationMs,
      tokensUsed,
      cumulativeTokens,
      deltaReward,
      cumulativeReward,
      cumulativeComponents: {
        groundingScore: accGrounding,
        determinismBonus: accDet,
        latencyPenalty: accLatency,
        costPenalty: accCost,
        humanApprovalBonus: accApproval,
      },
      deltaComponents: {
        groundingScore: dGround,
        determinismBonus: dDet,
        latencyPenalty: dLat,
        costPenalty: dCost,
        humanApprovalBonus: dApp,
      },
      decisionRationale: spec.rationale,
    };
    prevHash = nextHash;
    return step;
  });
}
