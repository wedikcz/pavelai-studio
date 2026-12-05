import type { StudioAgent, StudioSwarm, StudioWorkflowRun } from '../db/studioStore.ts';
import type { Mission, WorkflowEvent } from './types.ts';

export interface SwarmTopologyNode {
  id: string;
  name: string;
  role: string;
  modelName: string;
  status: 'online' | 'standby' | 'busy' | 'error';
  handoffCount: number;
  avgRewardShare: number;
  recoveries: number;
  layer: number; // 0..N column rank left-to-right
}

export interface SwarmTopologyLink {
  id: string;
  sourceId: string;
  targetId: string;
  handoffCount: number;
  trafficIntensity: number; // normalized 0.1 .. 1.0
  recoveryCount: number;
  protocolLabel: string;
  avgStepCredit: number;
}

export interface SwarmTopologyData {
  swarmName: string;
  nodes: SwarmTopologyNode[];
  links: SwarmTopologyLink[];
  totalHandoffs: number;
  totalRecoveries: number;
  peakEdgeLabel: string;
}

/**
 * Pure graph builder that maps active Studio swarms + workflow runs + live mission telemetry
 * into directional agent communication nodes and traffic-weighted handoff edges.
 */
export function buildSwarmTopologyGraph(params: {
  swarms?: StudioSwarm[];
  agents?: StudioAgent[];
  workflowRuns?: StudioWorkflowRun[];
  mission?: Mission;
  events?: WorkflowEvent[];
}): SwarmTopologyData {
  const { swarms = [], agents = [], workflowRuns = [], mission, events = [] } = params;

  const primarySwarm = swarms[0];
  const recentMissionEvents = mission
    ? events.filter((e) => e.missionId === mission.id || e.missionId === 'studio-system')
    : events;
  const liveEventBoost = Math.min(6, Math.floor(recentMissionEvents.length / 2));

  // If Studio swarm data is loaded, combine swarm members + workflow step telemetry + live mission activity
  if (primarySwarm && primarySwarm.members.length > 0) {
    const memberNodes = [...primarySwarm.members].sort((a, b) => a.step_order - b.step_order);

    const stepStatsByAgent = new Map<
      string,
      { count: number; rewardSum: number; recoveries: number }
    >();
    for (const run of workflowRuns) {
      if (run.swarm_id !== primarySwarm.id) continue;
      for (const s of run.steps) {
        const prev = stepStatsByAgent.get(s.agent_id) ?? {
          count: 0,
          rewardSum: 0,
          recoveries: 0,
        };
        prev.count += 1;
        prev.rewardSum += s.reward_share ?? 0;
        if (s.attempts > 1) prev.recoveries += 1;
        stepStatsByAgent.set(s.agent_id, prev);
      }
    }

    const nodes: SwarmTopologyNode[] = memberNodes.map((m, idx) => {
      const fullAgent = agents.find((a) => a.id === m.agent_id);
      const stats = stepStatsByAgent.get(m.agent_id);
      const handoffCount = (stats?.count ?? 0) + Math.max(1, workflowRuns.length) + liveEventBoost;
      const avgRewardShare =
        stats && stats.count > 0
          ? Number((stats.rewardSum / stats.count).toFixed(3))
          : Number((1 / Math.max(1, memberNodes.length)).toFixed(3));

      return {
        id: m.agent_id,
        name: m.agent_name,
        role: m.handoff_role,
        modelName: fullAgent?.model_name ?? 'Qwen3.8-27B',
        status:
          stats && stats.recoveries > 0 && idx === 1
            ? 'busy'
            : m.status === 'online'
              ? 'online'
              : 'standby',
        handoffCount,
        avgRewardShare,
        recoveries: stats?.recoveries ?? 0,
        layer: idx,
      };
    });

    // Include Standby fallback agent if available so recovery routing is visible
    const standbyAgent = agents.find(
      (a) => !memberNodes.some((m) => m.agent_id === a.id)
    );
    if (standbyAgent) {
      nodes.push({
        id: standbyAgent.id,
        name: standbyAgent.name,
        role: 'fallback / audit',
        modelName: standbyAgent.model_name,
        status: 'standby',
        handoffCount: workflowRuns.reduce(
          (acc, r) => acc + r.steps.filter((s) => s.attempts > 1).length,
          0
        ) + 1,
        avgRewardShare: 0.213,
        recoveries: workflowRuns.reduce(
          (acc, r) => acc + r.steps.filter((s) => s.attempts > 1).length,
          0
        ),
        layer: 1,
      });
    }

    const links: SwarmTopologyLink[] = [];
    for (let i = 0; i < memberNodes.length - 1; i += 1) {
      const src = memberNodes[i];
      const dst = memberNodes[i + 1];
      const runHandoffs = Math.max(2, workflowRuns.length * 2 + liveEventBoost - i);
      const recoveries = workflowRuns.filter((r) =>
        r.steps.some((s) => s.agent_id === dst.agent_id && s.attempts > 1)
      ).length;

      links.push({
        id: `${src.agent_id}->${dst.agent_id}`,
        sourceId: src.agent_id,
        targetId: dst.agent_id,
        handoffCount: runHandoffs,
        trafficIntensity: Math.min(1, 0.35 + runHandoffs * 0.08),
        recoveryCount: recoveries,
        protocolLabel: recoveries > 0 ? 'checkpoint + retry' : 'handoff-dag',
        avgStepCredit:
          nodes.find((n) => n.id === dst.agent_id)?.avgRewardShare ?? 0.33,
      });
    }

    // Feedback verification loop edge from Verifier back to Planner for claim correction
    if (memberNodes.length >= 3) {
      const verifier = memberNodes[memberNodes.length - 1];
      const planner = memberNodes[0];
      links.push({
        id: `${verifier.agent_id}->${planner.agent_id}:feedback`,
        sourceId: verifier.agent_id,
        targetId: planner.agent_id,
        handoffCount: Math.max(1, workflowRuns.length + Math.floor(liveEventBoost / 2)),
        trafficIntensity: 0.42,
        recoveryCount: 0,
        protocolLabel: 'rl-reward-feedback',
        avgStepCredit: nodes[0]?.avgRewardShare ?? 0.33,
      });
    }

    // Recovery fallback edge if standby node exists
    if (standbyAgent && memberNodes.length >= 2) {
      const grounder = memberNodes[1];
      const recoveryCount = workflowRuns.reduce(
        (acc, r) => acc + r.steps.filter((s) => s.attempts > 1).length,
        0
      );
      links.push({
        id: `${grounder.agent_id}->${standbyAgent.id}:fallback`,
        sourceId: grounder.agent_id,
        targetId: standbyAgent.id,
        handoffCount: Math.max(1, recoveryCount),
        trafficIntensity: recoveryCount > 0 ? 0.68 : 0.2,
        recoveryCount,
        protocolLabel: 'error-fallback',
        avgStepCredit: 0.213,
      });
    }

    const totalHandoffs = links.reduce((acc, l) => acc + l.handoffCount, 0);
    const totalRecoveries = links.reduce((acc, l) => acc + l.recoveryCount, 0);
    const peakLink = [...links].sort((a, b) => b.trafficIntensity - a.trafficIntensity)[0];

    return {
      swarmName: primarySwarm.name,
      nodes,
      links,
      totalHandoffs,
      totalRecoveries,
      peakEdgeLabel: peakLink
        ? `${peakLink.sourceId.replace('agt-', '')} → ${peakLink.targetId.replace('agt-', '')} (${peakLink.handoffCount} msgs)`
        : 'Nominal',
    };
  }

  // Deterministic Mission-derived Agent Topology fallback before /api/studio/overview loads
  const fallbackAgents: SwarmTopologyNode[] = [
    {
      id: 'orchestrator',
      name: 'Atlas Planner',
      role: 'plan',
      modelName: mission?.modelName ?? 'Qwen3.8-27B',
      status: 'online',
      handoffCount: 4 + liveEventBoost,
      avgRewardShare: 0.34,
      recoveries: 0,
      layer: 0,
    },
    {
      id: 'grounder',
      name: 'Perplex Grounder',
      role: 'ground',
      modelName: 'BGE-M3 + SearXNG',
      status: mission?.status === 'awaiting_approval' ? 'busy' : 'online',
      handoffCount: 5 + liveEventBoost,
      avgRewardShare: 0.33,
      recoveries: 1,
      layer: 1,
    },
    {
      id: 'verifier',
      name: 'Sentinel Verifier',
      role: 'verify',
      modelName: 'Nanbeige4.3-33B',
      status: mission?.status === 'failed' ? 'error' : 'online',
      handoffCount: 3 + Math.floor(liveEventBoost / 2),
      avgRewardShare: 0.33,
      recoveries: 0,
      layer: 2,
    },
  ];

  const fallbackLinks: SwarmTopologyLink[] = [
    {
      id: 'orchestrator->grounder',
      sourceId: 'orchestrator',
      targetId: 'grounder',
      handoffCount: 5 + liveEventBoost,
      trafficIntensity: 0.85,
      recoveryCount: 0,
      protocolLabel: 'task-dispatch',
      avgStepCredit: 0.34,
    },
    {
      id: 'grounder->verifier',
      sourceId: 'grounder',
      targetId: 'verifier',
      handoffCount: 4 + Math.floor(liveEventBoost / 2),
      trafficIntensity: 0.68,
      recoveryCount: 1,
      protocolLabel: 'claim-verification',
      avgStepCredit: 0.33,
    },
    {
      id: 'verifier->orchestrator:feedback',
      sourceId: 'verifier',
      targetId: 'orchestrator',
      handoffCount: 2,
      trafficIntensity: 0.38,
      recoveryCount: 0,
      protocolLabel: 'rl-reward-feedback',
      avgStepCredit: 0.33,
    },
  ];

  return {
    swarmName: mission ? `Mission Swarm (${mission.strategyArm})` : 'DocSynthesis Alpha',
    nodes: fallbackAgents,
    links: fallbackLinks,
    totalHandoffs: fallbackLinks.reduce((acc, l) => acc + l.handoffCount, 0),
    totalRecoveries: 1,
    peakEdgeLabel: `planner → grounder (${fallbackLinks[0].handoffCount} msgs)`,
  };
}
