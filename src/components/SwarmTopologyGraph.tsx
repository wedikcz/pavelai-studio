import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Activity, Network, RefreshCw } from 'lucide-react';
import type { StudioAgent, StudioSwarm, StudioWorkflowRun } from '../db/studioStore.ts';
import type { Mission, WorkflowEvent } from '../engine/types.ts';
import {
  buildSwarmTopologyGraph,
  type SwarmTopologyLink,
  type SwarmTopologyNode,
} from '../engine/swarmTopology.ts';

interface SwarmTopologyGraphProps {
  mission?: Mission;
  events: WorkflowEvent[];
}

interface StudioTopologyPayload {
  swarms: StudioSwarm[];
  agents: StudioAgent[];
  workflowRuns: StudioWorkflowRun[];
}

export const SwarmTopologyGraph: React.FC<SwarmTopologyGraphProps> = ({
  mission,
  events,
}) => {
  const [studioData, setStudioData] = useState<StudioTopologyPayload>({
    swarms: [],
    agents: [],
    workflowRuns: [],
  });
  const [refreshing, setRefreshing] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const fetchTopologyOverview = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/studio/overview', {
        headers: { 'x-tenant-id': 'tenant-redhat-sec' },
      });
      if (res.ok) {
        const json = (await res.json()) as StudioTopologyPayload;
        setStudioData({
          swarms: json.swarms ?? [],
          agents: json.agents ?? [],
          workflowRuns: json.workflowRuns ?? [],
        });
      }
    } catch {
      // Fall back smoothly to Mission-derived topology
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchTopologyOverview();
  }, [fetchTopologyOverview, mission?.id, mission?.status, events.length]);

  const topology = useMemo(() => {
    return buildSwarmTopologyGraph({
      swarms: studioData.swarms,
      agents: studioData.agents,
      workflowRuns: studioData.workflowRuns,
      mission,
      events,
    });
  }, [studioData, mission, events]);

  const selectedNode: SwarmTopologyNode | undefined = useMemo(() => {
    return topology.nodes.find((n) => n.id === selectedNodeId) ?? topology.nodes[0];
  }, [topology.nodes, selectedNodeId]);

  const selectedLink: SwarmTopologyLink | undefined = useMemo(() => {
    return selectedLinkId
      ? topology.links.find((l) => l.id === selectedLinkId)
      : undefined;
  }, [topology.links, selectedLinkId]);

  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const width = 640;
    const height = 285;

    // Position nodes deterministically by layer & row offset so edges/labels never collide
    const layerGroups = new Map<number, SwarmTopologyNode[]>();
    for (const node of topology.nodes) {
      const arr = layerGroups.get(node.layer) ?? [];
      arr.push(node);
      layerGroups.set(node.layer, arr);
    }

    const positions = new Map<string, { x: number; y: number }>();
    const maxLayer = Math.max(1, ...Array.from(layerGroups.keys()));
    const xMargin = 104;
    const usableW = width - xMargin * 2;

    for (const [layer, group] of layerGroups.entries()) {
      const cx = xMargin + (layer / maxLayer) * usableW;
      group.forEach((n, idx) => {
        // Keep main pipeline aligned along y = 122 and place fallback nodes cleanly below at y = 228
        const yOffset = idx === 0 ? 122 : Math.min(238, 122 + idx * 106);
        positions.set(n.id, { x: cx, y: yOffset });
      });
    }

    const defs = svg.append('defs');
    const markerSpecs = [
      { id: 'arrow-nominal', color: '#38BDF8' },
      { id: 'arrow-recovery', color: '#F59E0B' },
      { id: 'arrow-feedback', color: '#22C55E' },
    ];
    for (const m of markerSpecs) {
      defs
        .append('marker')
        .attr('id', m.id)
        .attr('viewBox', '0 -4 8 8')
        .attr('refX', 7)
        .attr('refY', 0)
        .attr('markerWidth', 6)
        .attr('markerHeight', 6)
        .attr('orient', 'auto')
        .append('path')
        .attr('d', 'M0,-4L8,0L0,4')
        .attr('fill', m.color);
    }

    // Subtle background coordinate grid
    const gridGroup = svg.append('g').attr('opacity', 0.25);
    for (let gx = 40; gx < width; gx += 48) {
      gridGroup
        .append('line')
        .attr('x1', gx)
        .attr('y1', 12)
        .attr('x2', gx)
        .attr('y2', height - 12)
        .attr('stroke', '#1E2633')
        .attr('stroke-dasharray', '2 4');
    }

    const edgeColor = (l: SwarmTopologyLink) => {
      if (l.protocolLabel === 'error-fallback' || l.recoveryCount > 0) return '#F59E0B';
      if (l.protocolLabel === 'rl-reward-feedback') return '#22C55E';
      return '#38BDF8';
    };

    const edgeMarker = (l: SwarmTopologyLink) => {
      if (l.protocolLabel === 'error-fallback' || l.recoveryCount > 0) return 'url(#arrow-recovery)';
      if (l.protocolLabel === 'rl-reward-feedback') return 'url(#arrow-feedback)';
      return 'url(#arrow-nominal)';
    };

    const linkGroup = svg.append('g').attr('class', 'topology-links');
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    topology.links.forEach((link) => {
      const s = positions.get(link.sourceId);
      const t = positions.get(link.targetId);
      if (!s || !t) return;

      const isFeedback = link.protocolLabel === 'rl-reward-feedback';
      const isFallbackVertical = Math.abs(t.x - s.x) < 10 && Math.abs(t.y - s.y) > 20;

      let startX: number;
      let startY: number;
      let endX: number;
      let endY: number;
      let midX: number;
      let midY: number;

      if (isFeedback) {
        startX = s.x;
        startY = s.y - 26;
        endX = t.x;
        endY = t.y - 28;
        midX = (startX + endX) / 2;
        midY = 20;
      } else if (isFallbackVertical) {
        startX = s.x + 12;
        startY = s.y + 26;
        endX = t.x + 12;
        endY = t.y - 28;
        midX = startX + 46;
        midY = (startY + endY) / 2;
      } else {
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / dist;
        const uy = dy / dist;
        startX = s.x + ux * 66;
        startY = s.y + uy * 24;
        endX = t.x - ux * 68;
        endY = t.y - uy * 24;
        midX = (startX + endX) / 2;
        midY = (startY + endY) / 2 + (link.protocolLabel === 'error-fallback' ? 24 : -14);
      }

      const pathD = `M ${startX} ${startY} Q ${midX} ${midY}, ${endX} ${endY}`;
      const color = edgeColor(link);
      const strokeW = 1.5 + link.trafficIntensity * 3.4;
      const isSelected = selectedLink?.id === link.id;

      const pathId = `edge-path-${link.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

      linkGroup
        .append('path')
        .attr('id', pathId)
        .attr('d', pathD)
        .attr('fill', 'none')
        .attr('stroke', color)
        .attr('stroke-width', isSelected ? strokeW + 1.5 : strokeW)
        .attr('stroke-opacity', isSelected ? 0.95 : 0.68)
        .attr('stroke-dasharray', link.protocolLabel === 'error-fallback' ? '5 3' : 'none')
        .attr('marker-end', edgeMarker(link))
        .attr('class', 'cursor-pointer')
        .on('click', () => {
          setSelectedLinkId(link.id);
          setSelectedNodeId(null);
        });

      // Traffic pulse packet along edge
      if (!prefersReducedMotion) {
        const dot = linkGroup
          .append('circle')
          .attr('r', 3)
          .attr('fill', color);
        dot
          .append('animateMotion')
          .attr('dur', `${Math.max(1.4, 3.6 - link.trafficIntensity * 1.8).toFixed(2)}s`)
          .attr('repeatCount', 'indefinite')
          .append('mpath')
          .attr('href', `#${pathId}`);
      }

      // Edge metric badge midpoint along quadratic curve
      const labelX = 0.25 * startX + 0.5 * midX + 0.25 * endX;
      const labelY = 0.25 * startY + 0.5 * midY + 0.25 * endY;

      const labelG = linkGroup
        .append('g')
        .attr('class', 'cursor-pointer')
        .on('click', () => {
          setSelectedLinkId(link.id);
          setSelectedNodeId(null);
        });

      labelG
        .append('rect')
        .attr('x', labelX - 30)
        .attr('y', labelY - 9)
        .attr('width', 60)
        .attr('height', 16)
        .attr('rx', 4)
        .attr('fill', '#090C10')
        .attr('stroke', isSelected ? color : '#232B38')
        .attr('stroke-width', 1);

      labelG
        .append('text')
        .attr('x', labelX)
        .attr('y', labelY + 2)
        .attr('text-anchor', 'middle')
        .attr('fill', color)
        .attr('font-size', '8.5px')
        .attr('font-family', 'JetBrains Mono, monospace')
        .text(`${link.handoffCount}tx · ${(link.trafficIntensity * 100).toFixed(0)}%`);
    });

    // Render agent nodes
    const nodeGroup = svg.append('g').attr('class', 'topology-nodes');
    topology.nodes.forEach((n) => {
      const pos = positions.get(n.id);
      if (!pos) return;
      const isSelected = !selectedLink && selectedNode?.id === n.id;

      const statusStroke =
        n.status === 'busy'
          ? '#F59E0B'
          : n.status === 'error'
            ? '#EF4444'
            : n.status === 'standby'
              ? '#64748B'
              : '#22C55E';

      const g = nodeGroup
        .append('g')
        .attr('transform', `translate(${pos.x - 66}, ${pos.y - 26})`)
        .attr('class', 'cursor-pointer')
        .on('click', () => {
          setSelectedLinkId(null);
          setSelectedNodeId(n.id);
        });

      g.append('rect')
        .attr('width', 132)
        .attr('height', 52)
        .attr('rx', 7)
        .attr('fill', '#11161E')
        .attr('stroke', isSelected ? '#E11D48' : statusStroke)
        .attr('stroke-width', isSelected ? 2 : 1.4);

      g.append('circle')
        .attr('cx', 13)
        .attr('cy', 16)
        .attr('r', 4)
        .attr('fill', statusStroke);

      g.append('text')
        .attr('x', 22)
        .attr('y', 19)
        .attr('fill', '#F1F5F9')
        .attr('font-size', '10.5px')
        .attr('font-weight', '600')
        .attr('font-family', 'Plus Jakarta Sans, sans-serif')
        .text(n.name.length > 16 ? `${n.name.slice(0, 15)}…` : n.name);

      const shortRole = n.role.length > 10 ? n.role.slice(0, 8) : n.role;
      g.append('text')
        .attr('x', 10)
        .attr('y', 33)
        .attr('fill', '#94A3B8')
        .attr('font-size', '9px')
        .attr('font-family', 'JetBrains Mono, monospace')
        .text(`${shortRole} · ${n.handoffCount}tx`);

      g.append('text')
        .attr('x', 10)
        .attr('y', 44)
        .attr('fill', '#38BDF8')
        .attr('font-size', '8.5px')
        .attr('font-family', 'JetBrains Mono, monospace')
        .text(`credit +${n.avgRewardShare.toFixed(2)}`);
    });
  }, [topology, selectedNode, selectedLink]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#232B38] bg-[#0D1117] px-3.5 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <Network className="h-4 w-4 text-[#FB7185]" />
          <span className="font-semibold text-white">{topology.swarmName}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="font-mono tabular-nums text-slate-300">
            {topology.totalHandoffs} handoffs
          </span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="font-mono tabular-nums text-amber-400">
            {topology.totalRecoveries} recoveries
          </span>
        </div>

        <button
          type="button"
          onClick={() => void fetchTopologyOverview()}
          disabled={refreshing}
          aria-label="Refresh swarm topology telemetry"
          className="inline-flex items-center gap-1.5 rounded-md border border-[#334155] bg-[#161C26] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Sync Traffic</span>
        </button>
      </div>

      {/* D3 Topology Canvas */}
      <div className="rounded-lg border border-[#232B38] bg-[#090C10] p-3">
        <svg
          ref={svgRef}
          viewBox="0 0 640 285"
          className="h-auto w-full select-none"
          role="img"
          aria-label="D3 swarm agent communication topology graph"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#1E2633] pt-2 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-400" /> Handoff DAG
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> Checkpoint Retry / Fallback
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> RL Reward Feedback
            </span>
          </div>
          <span className="font-mono text-slate-300">Peak: {topology.peakEdgeLabel}</span>
        </div>
      </div>

      {/* Live Handoff Node / Edge Inspector */}
      <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3.5 text-xs">
        {selectedLink ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-white">
                <Activity className="h-3.5 w-3.5 text-sky-400" />
                Channel: {selectedLink.sourceId} → {selectedLink.targetId}
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                {selectedLink.protocolLabel}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums text-[11px]">
              <div className="rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                Handoffs: <span className="text-white font-semibold">{selectedLink.handoffCount}</span>
              </div>
              <div className="rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                Intensity:{' '}
                <span className="text-sky-400 font-semibold">
                  {(selectedLink.trafficIntensity * 100).toFixed(0)}%
                </span>
              </div>
              <div className="rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                Step Credit:{' '}
                <span className="text-emerald-400 font-semibold">
                  +{selectedLink.avgStepCredit.toFixed(3)}
                </span>
              </div>
            </div>
          </div>
        ) : selectedNode ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">
                Agent: {selectedNode.name}{' '}
                <span className="font-mono text-[11px] font-normal text-slate-400">
                  ({selectedNode.id})
                </span>
              </span>
              <span className="font-mono text-[11px] text-emerald-400">
                {selectedNode.modelName}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums text-[11px]">
              <div className="rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                Role: <span className="text-white font-semibold">{selectedNode.role}</span>
              </div>
              <div className="rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                Traffic: <span className="text-sky-400 font-semibold">{selectedNode.handoffCount} tx</span>
              </div>
              <div className="rounded bg-[#11161E] px-2.5 py-1.5 text-slate-300">
                Avg Credit:{' '}
                <span className="text-emerald-400 font-semibold">
                  +{selectedNode.avgRewardShare.toFixed(3)}
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
