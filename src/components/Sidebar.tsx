import React from 'react';
import {
  Activity,
  Bot,
  Cpu,
  FileCheck2,
  GitBranch,
  Network,
  Scale,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  X,
} from 'lucide-react';
import type { Mission } from '../engine/types.ts';

export type WorkspaceTab =
  | 'missions'
  | 'studio'
  | 'copilot-sdk'
  | 'policy-audit'
  | 'rl-harness'
  | 'model-plane'
  | 'frontier-omni'
  | 'evidence-docs'
  | 'sandbox-trust'
  | 'openant-commercial';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  missions: Mission[];
  selectedMissionId: string;
  onSelectMission: (id: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'missions', label: 'Mission Control', icon: TerminalSquare },
  { id: 'studio', label: 'Studio & Swarm', icon: Network },
  { id: 'copilot-sdk', label: 'Copilot & SDKs', icon: Bot },
  { id: 'policy-audit', label: 'Policy Audit', icon: GitBranch },
  { id: 'rl-harness', label: 'RL Harness', icon: Activity },
  { id: 'model-plane', label: 'Model Plane', icon: Cpu },
  { id: 'frontier-omni', label: 'Frontier & MCP', icon: Sparkles },
  { id: 'evidence-docs', label: 'Evidence & Docs', icon: FileCheck2 },
  { id: 'sandbox-trust', label: 'Sandbox & Trust', icon: ShieldCheck },
  { id: 'openant-commercial', label: 'OpenAnt & SaaS', icon: Scale },
];

function formatMissionStatus(status: Mission['status']): {
  label: string;
  colorClass: string;
} {
  switch (status) {
    case 'completed':
      return { label: 'Verified', colorClass: 'text-emerald-400' };
    case 'awaiting_approval':
      return { label: 'Approval Gate', colorClass: 'text-amber-400' };
    case 'running':
    case 'planning':
      return { label: 'Running', colorClass: 'text-sky-400' };
    case 'failed':
      return { label: 'Halted', colorClass: 'text-rose-400' };
  }
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  missions,
  selectedMissionId,
  onSelectMission,
  mobileOpen,
  onCloseMobile,
}) => {
  const content = (
    <aside
      aria-label="Workspace Navigation"
      className="flex h-full w-64 flex-col border-r border-[#232B38] bg-[#0D1117]"
    >
      <div className="flex h-14 items-center justify-between border-b border-[#232B38] px-5">
        <span className="font-display text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
          PavelAI Studio
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-slate-400 hover:bg-[#161C26] hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="space-y-1 p-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[#E11D48]/15 text-white border border-[#E11D48]/40'
                  : 'text-slate-400 border border-transparent hover:bg-[#161C26] hover:text-slate-100'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive ? 'text-[#FB7185]' : 'text-slate-400'
                }`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="mt-2 flex-1 overflow-y-auto border-t border-[#232B38] px-3 py-4">
        <div className="mb-2.5 px-2 text-xs font-medium text-slate-400">
          Recent Missions
        </div>
        <div className="space-y-1.5">
          {missions.map((m) => {
            const selected = m.id === selectedMissionId && activeTab === 'missions';
            const st = formatMissionStatus(m.status);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  onSelectMission(m.id);
                  onSelectTab('missions');
                  onCloseMobile();
                }}
                className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  selected
                    ? 'border-[#334155] bg-[#161C26] text-white'
                    : 'border-transparent bg-transparent text-slate-300 hover:border-[#232B38] hover:bg-[#11161E]'
                }`}
              >
                <div className="truncate text-xs font-medium leading-snug text-slate-100">
                  {m.title}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span className={st.colorClass}>{st.label}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate font-mono">{m.strategyArm}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-[#232B38] px-4 py-3 text-xs text-slate-400">
        <div className="font-medium text-slate-300">Single-Ship Local Engine</div>
        <div className="mt-0.5 text-[11px] text-slate-500">
          Ed25519 Provenance · Zero Telemetry
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block lg:shrink-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full">{content}</div>
        </div>
      )}
    </>
  );
};
