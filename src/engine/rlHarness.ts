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
