import React, { useState } from 'react';
import { KeyRound, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { CAPABILITY_REGISTRY } from '../engine/policyEngine.ts';
import type { CapabilityName, Mission, PolicyDecision } from '../engine/types.ts';

interface SandboxTrustViewProps {
  missions: Mission[];
  onSimulatePolicy: (payload: {
    capability: CapabilityName;
    targetUrl?: string;
    hasScopeAuthorization: boolean;
  }) => Promise<PolicyDecision>;
  onShredMission: (missionId: string) => Promise<void>;
}

export const SandboxTrustView: React.FC<SandboxTrustViewProps> = ({
  missions,
  onSimulatePolicy,
  onShredMission,
}) => {
  const [simCapability, setSimCapability] = useState<CapabilityName>('web.crawl');
  const [simUrl, setSimUrl] = useState('http://169.254.169.254/latest/meta-data');
  const [simAuthorized, setSimAuthorized] = useState(false);
  const [simDecision, setSimDecision] = useState<PolicyDecision | null>(null);

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onSimulatePolicy({
      capability: simCapability,
      targetUrl: simUrl.trim() || undefined,
      hasScopeAuthorization: simAuthorized,
    });
    setSimDecision(res);
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Capability Contract Registry */}
      <section
        aria-label="Capability Containment Contracts"
        className="rounded-xl border border-[#232B38] bg-[#11161E]"
      >
        <div className="border-b border-[#232B38] px-5 py-4">
          <h2 className="font-display text-sm font-semibold text-white">
            Capability Containment Contracts (T0 – T3)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Policy enforces explicit tier, network mode, and filesystem scope per capability
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#232B38] bg-[#0D1117] text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Capability</th>
                <th className="px-4 py-3 font-medium">Tier</th>
                <th className="px-4 py-3 font-medium">Network</th>
                <th className="px-4 py-3 font-medium">Filesystem</th>
                <th className="px-4 py-3 font-medium">Deterministic</th>
                <th className="px-4 py-3 font-medium text-right">Timeout</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2633]">
              {Object.values(CAPABILITY_REGISTRY).map((cap) => (
                <tr key={cap.tool} className="hover:bg-[#161C26]/70">
                  <td className="px-4 py-3 font-mono font-medium text-white">
                    {cap.tool}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-300">Tier {cap.tier}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">{cap.network}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">{cap.filesystem}</td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        cap.deterministic ? 'text-emerald-400' : 'text-amber-400'
                      }
                    >
                      {cap.deterministic ? 'Deterministic' : 'Non-deterministic'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-400">
                    {cap.timeoutMs}ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Interactive SSRF & Policy Simulator */}
        <section
          aria-label="Policy and SSRF Guard Simulator"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6"
        >
          <h2 className="font-display text-sm font-semibold text-white">
            Deterministic Policy & SSRF Guard Simulator
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Test capability proposals against DNS/CIDR deny rules and dual-use scope gates
          </p>

          <form onSubmit={handleSimulate} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="sim-cap-select"
                  className="block text-xs font-medium text-slate-300"
                >
                  Capability
                </label>
                <select
                  id="sim-cap-select"
                  value={simCapability}
                  onChange={(e) => setSimCapability(e.target.value as CapabilityName)}
                  className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 text-xs text-white focus:border-[#E11D48] focus:outline-none"
                >
                  {Object.keys(CAPABILITY_REGISTRY).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="sim-url-input"
                  className="block text-xs font-medium text-slate-300"
                >
                  Target URL (for web.crawl / web.search)
                </label>
                <input
                  id="sim-url-input"
                  type="text"
                  value={simUrl}
                  onChange={(e) => setSimUrl(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-2 font-mono text-xs text-white focus:border-[#E11D48] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simAuthorized}
                  onChange={(e) => setSimAuthorized(e.target.checked)}
                  className="h-4 w-4 rounded border-[#334155] bg-[#0D1117] accent-[#E11D48]"
                />
                <span>Provide T2 Ownership Scope Authorization</span>
              </label>

              <button
                type="submit"
                className="rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] whitespace-nowrap shrink-0"
              >
                Evaluate Policy
              </button>
            </div>
          </form>

          {simDecision && (
            <div
              role="status"
              className={`mt-4 rounded-lg border p-4 text-xs ${
                simDecision.allowed
                  ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/20 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {simDecision.allowed ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                )}
                <span>
                  {simDecision.allowed ? 'ALLOWED' : 'BLOCKED'} · Tier {simDecision.tier} ·
                  Utility {simDecision.utilityScore.toFixed(3)}
                </span>
              </div>
              <p className="mt-1.5 text-slate-300">{simDecision.reason}</p>
            </div>
          )}
        </section>

        {/* Per-Mission DEK & Crypto-Shredding */}
        <section
          aria-label="Encryption and Crypto-Shredding"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#FB7185]" />
            <h2 className="font-display text-sm font-semibold text-white">
              Per-Mission Data Keys & Crypto-Shredding
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Sensitive prompts and traces carry dedicated DEKs; destroying a key renders
            stored ciphertext permanently unrecoverable.
          </p>

          <div className="mt-4 space-y-2.5">
            {missions.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#232B38] bg-[#0D1117] px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-white">{m.title}</div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    {m.dekFingerprint} · {m.shredded ? 'Key Destroyed' : 'AES-256-GCM Active'}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={Boolean(m.shredded)}
                  onClick={() => onShredMission(m.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    m.shredded
                      ? 'border-[#232B38] text-slate-500 cursor-not-allowed'
                      : 'border-rose-500/40 bg-rose-950/20 text-rose-300 hover:bg-rose-950/40'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{m.shredded ? 'Shredded' : 'Shred DEK'}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
