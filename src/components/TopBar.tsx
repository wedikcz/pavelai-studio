import React from 'react';
import { Menu, Plus } from 'lucide-react';
import type { WorkspaceTab } from './Sidebar.tsx';

interface TopBarProps {
  activeTab: WorkspaceTab;
  wsConnected: boolean;
  seqCounter: number;
  activeModelName: string;
  onOpenMobileMenu: () => void;
  onNewMissionClick: () => void;
}

const TAB_TITLES: Record<WorkspaceTab, string> = {
  missions: 'Mission Control',
  studio: 'Studio & Swarm',
  'copilot-sdk': 'Auto-RL Copilot & Open Calling SDKs',
  'policy-audit': 'Policy Audit & Routing Tree',
  'rl-harness': 'RL Harness',
  'model-plane': 'Model Plane',
  'frontier-omni': 'Frontier Omni, Worker & API v1–v10',
  'evidence-docs': 'Evidence & Docs',
  'sandbox-trust': 'Sandbox & Trust',
  'openant-commercial': 'OpenAnt Verifier & Commercial SaaS',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  wsConnected,
  seqCounter,
  activeModelName,
  onOpenMobileMenu,
  onNewMissionClick,
}) => {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#232B38] bg-[#0D1117] px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="rounded-lg border border-[#232B38] p-2 text-slate-300 hover:bg-[#161C26] hover:text-white lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden text-slate-400 sm:inline whitespace-nowrap shrink-0">
            Workspace
          </span>
          <span className="hidden text-slate-600 sm:inline" aria-hidden="true">
            /
          </span>
          <h1 className="font-display truncate text-sm font-semibold text-white sm:text-base">
            {TAB_TITLES[activeTab]}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-4 shrink-0">
        <div className="hidden items-center gap-3 text-xs text-slate-400 md:flex">
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                wsConnected ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
              aria-hidden="true"
            />
            <span>{wsConnected ? 'Stream Live' : 'Reconnecting'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-300">
              seq #{seqCounter}
            </span>
          </span>
          <span aria-hidden="true" className="text-slate-600">
            /
          </span>
          <span className="max-w-[180px] truncate text-slate-300">
            {activeModelName}
          </span>
        </div>

        <button
          type="button"
          onClick={onNewMissionClick}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#BE123C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E11D48] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Mission</span>
        </button>
      </div>
    </header>
  );
};
