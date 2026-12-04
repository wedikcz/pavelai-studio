import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Info,
  Maximize2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildPolicyDecisionTree,
  type PolicyNodeStatus,
  type PolicyTreeData,
  type PolicyTreeNode,
} from '../engine/policyTree.ts';
import type { CapabilityName } from '../engine/types.ts';

interface D3HierarchyNode extends d3.HierarchyNode<PolicyTreeNode> {
  _children?: d3.HierarchyNode<PolicyTreeNode>['children'];
  x0?: number;
  y0?: number;
}

export const PolicyAuditView: React.FC = () => {
  // Policy evaluation inputs
  const [capability, setCapability] = useState<CapabilityName>('web.crawl');
  const [targetUrl, setTargetUrl] = useState('https://docs.kernel.org/admin-guide/');
  const [hasScopeAuthorization, setHasScopeAuthorization] = useState(false);
  const [promptComplexity, setPromptComplexity] = useState<'low' | 'medium' | 'high'>('medium');

  // Selected node for deep inspection
  const [selectedNode, setSelectedNode] = useState<PolicyTreeNode | null>(null);

  // D3 container ref
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  // Compute live policy tree data
  const treeData: PolicyTreeData = useMemo(() => {
    return buildPolicyDecisionTree({
      capability,
      targetUrl: targetUrl.trim() || undefined,
      hasScopeAuthorization,
      promptComplexity,
    });
  }, [capability, targetUrl, hasScopeAuthorization, promptComplexity]);

  // Set default selected node
  useEffect(() => {
    setSelectedNode(treeData.root);
  }, [treeData]);

  // D3 Tree Rendering with Zoom, Pan, and Collapsible Branches
  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const width = 1040;
    const height = 540;
    const margin = { top: 30, right: 180, bottom: 30, left: 160 };

    const g = svg
      .append('g')
      .attr('class', 'tree-viewport')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Zoom and pan setup
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.5, 2.5])
      .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        g.attr('transform', event.transform.toString());
      });

    svg.call(zoom);
    zoomBehaviorRef.current = zoom;

    // Build hierarchy
    const root = d3.hierarchy<PolicyTreeNode>(treeData.root) as D3HierarchyNode;

    const dx = 36;
    const dy = 230;
    const treeLayout = d3.tree<PolicyTreeNode>().nodeSize([dx, dy]);
    treeLayout(root);

    let x0 = Infinity;
    let x1 = -Infinity;
    root.each((d) => {
      const x = d.x ?? 0;
      if (x > x1) x1 = x;
      if (x < x0) x0 = x;
    });

    const initialScale = 0.82;
    const midX = (x0 + x1) / 2;
    const initialY = 40;
    const initialX = 240 - midX * initialScale;

    g.attr('transform', `translate(${initialY},${initialX}) scale(${initialScale})`);
    svg.call(zoom.transform, d3.zoomIdentity.translate(initialY, initialX).scale(initialScale));

    // Color mapper for node/link statuses
    const getStatusColor = (status: PolicyNodeStatus) => {
      switch (status) {
        case 'passed':
          return '#22C55E'; // Emerald
        case 'blocked':
          return '#EF4444'; // Rose
        case 'approval_required':
          return '#F59E0B'; // Amber
        default:
          return '#64748B'; // Slate
      }
    };

    // Draw smooth box-to-box cubic bezier links
    g.selectAll<SVGPathElement, d3.HierarchyPointLink<PolicyTreeNode>>('path.link')
      .data(root.links())
      .join('path')
      .attr('class', 'link')
      .attr('d', (d) => {
        const sourceX = (d.source.y ?? 0) + 172;
        const sourceY = d.source.x ?? 0;
        const targetX = (d.target.y ?? 0) + 8;
        const targetY = d.target.x ?? 0;
        const midX = (sourceX + targetX) / 2;
        return `M ${sourceX} ${sourceY} C ${midX} ${sourceY}, ${midX} ${targetY}, ${targetX} ${targetY}`;
      })
      .attr('fill', 'none')
      .attr('stroke', (d) => getStatusColor(d.target.data.status))
      .attr('stroke-width', (d) => (d.target.data.probability ? Math.max(1.8, d.target.data.probability * 5.5) : 2))
      .attr('stroke-opacity', 0.65);

    // Draw nodes
    const node = g
      .selectAll<SVGGElement, D3HierarchyNode>('g.node')
      .data(root.descendants())
      .join('g')
      .attr('class', 'node cursor-pointer')
      .attr('transform', (d) => `translate(${d.y},${d.x})`)
      .on('click', (_event, d) => {
        setSelectedNode(d.data);
      });

    // Node outer container badge (all consistent left-to-right boxes)
    node
      .append('rect')
      .attr('x', 8)
      .attr('y', -16)
      .attr('width', 164)
      .attr('height', 32)
      .attr('rx', 6)
      .attr('fill', '#11161E')
      .attr('stroke', (d) => getStatusColor(d.data.status))
      .attr('stroke-width', (d) => (selectedNode?.id === d.data.id ? 2 : 1))
      .attr('stroke-opacity', 0.9);

    // Node status dot
    node
      .append('circle')
      .attr('cx', 19)
      .attr('cy', 0)
      .attr('r', 5)
      .attr('fill', (d) => getStatusColor(d.data.status))
      .attr('stroke', '#090C10')
      .attr('stroke-width', 1.5);

    // Node Title Text
    node
      .append('text')
      .attr('x', 30)
      .attr('y', -2)
      .attr('fill', '#F1F5F9')
      .attr('font-size', '10.5px')
      .attr('font-weight', '500')
      .attr('font-family', 'Plus Jakarta Sans, sans-serif')
      .text((d) => {
        const text = d.data.name;
        return text.length > 18 ? `${text.slice(0, 17)}…` : text;
      });

    // Probability / Metric Subtext
    node
      .append('text')
      .attr('x', 30)
      .attr('y', 9.5)
      .attr('fill', (d) => (d.data.status === 'blocked' ? '#F87171' : '#94A3B8'))
      .attr('font-size', '9px')
      .attr('font-family', 'JetBrains Mono, monospace')
      .attr('font-variant-numeric', 'tabular-nums')
      .text((d) => {
        if (d.data.metricLabel) return d.data.metricLabel;
        if (d.data.probability !== undefined) {
          return `P=${(d.data.probability * 100).toFixed(0)}% · U=${(d.data.utility ?? 0).toFixed(2)}`;
        }
        return d.data.status.toUpperCase();
      });
  }, [treeData, selectedNode]);

  const handleResetZoom = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(400)
      .call(zoomBehaviorRef.current.transform, d3.zoomIdentity.translate(40, 240).scale(0.82));
  };

  const handleZoom = (scaleDelta: number) => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current).transition().duration(250).call(zoomBehaviorRef.current.scaleBy, scaleDelta);
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Top Header & Simulation Controls */}
      <section
        aria-label="Policy Engine Simulation Controls"
        className="rounded-xl border border-[#232B38] bg-[#11161E] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-[#FB7185]" />
              <h2 className="font-display text-base font-semibold text-white">
                Deterministic Policy Audit & Decision Tree
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Interactive D3 visualization of the hard safety gates, candidate capability utilities,
              and branch probabilities governing autonomous workflow dispatch.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Presets:</span>
            <button
              type="button"
              onClick={() => {
                setCapability('web.crawl');
                setTargetUrl('https://docs.kernel.org/admin-guide/');
                setHasScopeAuthorization(false);
                setPromptComplexity('medium');
              }}
              className="rounded-md border border-[#334155] bg-[#0D1117] px-2.5 py-1 text-xs text-slate-300 hover:text-white"
            >
              Public Egress
            </button>
            <button
              type="button"
              onClick={() => {
                setCapability('web.crawl');
                setTargetUrl('http://169.254.169.254/latest/meta-data');
                setHasScopeAuthorization(false);
              }}
              className="rounded-md border border-rose-500/40 bg-rose-950/20 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-950/40"
            >
              Metadata SSRF
            </button>
            <button
              type="button"
              onClick={() => {
                setCapability('re.static');
                setTargetUrl('');
                setHasScopeAuthorization(true);
                setPromptComplexity('high');
              }}
              className="rounded-md border border-amber-500/40 bg-amber-950/20 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-950/40"
            >
              T2 RE Scope
            </button>
            <button
              type="button"
              onClick={() => {
                setCapability('sandbox.microvm');
                setTargetUrl('');
                setHasScopeAuthorization(false);
                setPromptComplexity('high');
              }}
              className="rounded-md border border-sky-500/40 bg-sky-950/20 px-2.5 py-1 text-xs text-sky-300 hover:bg-sky-950/40"
            >
              T3 MicroVM
            </button>
          </div>
        </div>

        {/* Live Input Controls */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="policy-audit-cap" className="block text-xs font-medium text-slate-300">
              Target Capability
            </label>
            <select
              id="policy-audit-cap"
              value={capability}
              onChange={(e) => setCapability(e.target.value as CapabilityName)}
              className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none font-mono"
            >
              <option value="web.crawl">web.crawl (T1)</option>
              <option value="web.search">web.search (T1)</option>
              <option value="sandbox.wasm">sandbox.wasm (T0)</option>
              <option value="sandbox.microvm">sandbox.microvm (T3)</option>
              <option value="re.static">re.static (T2)</option>
              <option value="cache.lookup">cache.lookup (T0)</option>
              <option value="knowledge.retrieve">knowledge.retrieve (T0)</option>
              <option value="report.sign">report.sign (T0)</option>
            </select>
          </div>

          <div>
            <label htmlFor="policy-audit-url" className="block text-xs font-medium text-slate-300">
              Target Scope URL
            </label>
            <input
              id="policy-audit-url"
              type="text"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="e.g. https://docs.kernel.org"
              className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none font-mono"
            />
          </div>

          <div>
            <label htmlFor="policy-audit-complexity" className="block text-xs font-medium text-slate-300">
              Prompt Complexity Weight
            </label>
            <select
              id="policy-audit-complexity"
              value={promptComplexity}
              onChange={(e) => setPromptComplexity(e.target.value as 'low' | 'medium' | 'high')}
              className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="low">Low (weight: 0.45)</option>
              <option value="medium">Medium (weight: 0.72)</option>
              <option value="high">High (weight: 1.00)</option>
            </select>
          </div>

          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={hasScopeAuthorization}
                onChange={(e) => setHasScopeAuthorization(e.target.checked)}
                className="h-4 w-4 rounded border-[#334155] bg-[#0D1117] accent-[#E11D48]"
              />
              <span>T2 Scope Hash Authorized</span>
            </label>
          </div>
        </div>

        {/* Tree Evaluation Banner */}
        <div
          role="status"
          className={`mt-4 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            treeData.overallStatus === 'passed'
              ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
              : treeData.overallStatus === 'approval_required'
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-rose-500/40 bg-rose-950/25 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {treeData.overallStatus === 'passed' ? (
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            ) : treeData.overallStatus === 'approval_required' ? (
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            )}
            <span className="font-semibold">
              {treeData.overallStatus === 'passed'
                ? 'ALL SAFETY INVARIANTS SATISFIED'
                : treeData.overallStatus === 'approval_required'
                  ? 'HUMAN APPROVAL GATE REQUIRED'
                  : 'HARD SAFETY CONSTRAINT VIOLATION'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{treeData.summary}</span>
          </div>

          <div className="font-mono text-xs tabular-nums text-slate-300">
            Strategy: {treeData.selectedArm}
          </div>
        </div>
      </section>

      {/* Main D3 Tree Viewport + Node Inspector */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* D3 Canvas Card */}
        <section
          aria-label="Interactive Decision Tree Canvas"
          className="relative flex flex-col rounded-xl border border-[#232B38] bg-[#090C10] p-4 xl:col-span-8"
        >
          <div className="flex items-center justify-between border-b border-[#232B38] pb-3 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <span className="font-medium text-slate-200">Hierarchical Routing Tree</span>
              <span aria-hidden="true">·</span>
              <span>Click any node to inspect constraints and branch probabilities</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleZoom(1.2)}
                aria-label="Zoom in"
                className="rounded border border-[#334155] bg-[#11161E] p-1.5 text-slate-300 hover:text-white"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoom(0.8)}
                aria-label="Zoom out"
                className="rounded border border-[#334155] bg-[#11161E] p-1.5 text-slate-300 hover:text-white"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                aria-label="Reset zoom"
                className="rounded border border-[#334155] bg-[#11161E] p-1.5 text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="relative mt-2 h-[480px] w-full overflow-hidden">
            <svg
              ref={svgRef}
              className="h-full w-full select-none"
              aria-label="Policy decision tree D3 visualization"
            />
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#1E2633] pt-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Passed / Permitted
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Approval Required
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-500" /> Blocked / Violated
              </span>
            </div>
            <span>Branch stroke width encodes transition probability P(c)</span>
          </div>
        </section>

        {/* Node Inspector Sidebar */}
        <section
          aria-label="Policy Node Inspector"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-4"
        >
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-[#FB7185]" />
            <h3 className="font-display text-sm font-semibold text-white">
              Selected Node Inspector
            </h3>
          </div>

          {selectedNode ? (
            <div className="mt-4 space-y-4">
              <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4">
                <div className="text-xs uppercase tracking-wide text-slate-500">
                  {selectedNode.category} Node
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {selectedNode.name}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-400">
                  ID: {selectedNode.id}
                </div>
                <div className="mt-2 text-xs leading-relaxed text-slate-300">
                  {selectedNode.description}
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-[#1E2633] pb-2">
                  <span className="text-slate-400">Constraint Outcome</span>
                  <span
                    className={`font-semibold capitalize ${
                      selectedNode.status === 'passed'
                        ? 'text-emerald-400'
                        : selectedNode.status === 'approval_required'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                    }`}
                  >
                    {selectedNode.status.replace('_', ' ')}
                  </span>
                </div>

                {selectedNode.probability !== undefined && (
                  <div className="flex items-center justify-between border-b border-[#1E2633] pb-2">
                    <span className="text-slate-400">Softmax Branch Probability</span>
                    <span className="font-mono tabular-nums font-semibold text-white">
                      {(selectedNode.probability * 100).toFixed(1)}%
                    </span>
                  </div>
                )}

                {selectedNode.utility !== undefined && (
                  <div className="flex items-center justify-between border-b border-[#1E2633] pb-2">
                    <span className="text-slate-400">Calculated Utility</span>
                    <span className="font-mono tabular-nums font-semibold text-white">
                      {selectedNode.utility.toFixed(3)}
                    </span>
                  </div>
                )}

                {selectedNode.tier !== undefined && (
                  <div className="flex items-center justify-between border-b border-[#1E2633] pb-2">
                    <span className="text-slate-400">Containment Tier</span>
                    <span className="font-mono font-semibold text-slate-200">
                      Tier {selectedNode.tier}
                    </span>
                  </div>
                )}

                {selectedNode.constraintDetails && (
                  <div className="pt-1">
                    <div className="text-slate-400">Rule Details</div>
                    <p className="mt-1 rounded bg-[#0D1117] p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                      {selectedNode.constraintDetails}
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-lg border border-[#232B38] bg-[#0D1117] p-6 text-center text-xs text-slate-400">
              Click any node in the D3 diagram to view detailed invariant proofs.
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
