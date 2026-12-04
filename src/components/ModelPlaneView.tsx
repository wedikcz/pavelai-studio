import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cpu } from 'lucide-react';
import type { ModelProfile } from '../engine/types.ts';

interface ModelPlaneViewProps {
  models: ModelProfile[];
  hasGeminiKey: boolean;
  onSelectModel: (
    modelId: string,
    grantCommunityConsent?: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
}

export const ModelPlaneView: React.FC<ModelPlaneViewProps> = ({
  models,
  hasGeminiKey,
  onSelectModel,
}) => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [consentPromptModel, setConsentPromptModel] = useState<ModelProfile | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredModels = useMemo(() => {
    if (roleFilter === 'all') return models;
    return models.filter((m) => m.role === roleFilter);
  }, [models, roleFilter]);

  const handleActivate = async (model: ModelProfile) => {
    setErrorMsg(null);
    if (model.licenseType === 'community' && !model.communityConsentGranted) {
      setConsentPromptModel(model);
      return;
    }
    const res = await onSelectModel(model.id, false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Failed to activate model.');
    }
  };

  const handleConfirmConsent = async () => {
    if (!consentPromptModel) return;
    const res = await onSelectModel(consentPromptModel.id, true);
    if (!res.ok) {
      setErrorMsg(res.error || 'Consent activation failed.');
    }
    setConsentPromptModel(null);
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#232B38] bg-[#11161E] p-5">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Open-Weight Model Router & Hardware Matrix
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Role-based routing decouples mission workflows from specific weights. Apache 2.0
            and MIT models run without external keys; community licenses require explicit
            tenant consent.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0D1117] p-1">
          {(['all', 'orchestrator', 'coder', 'vision', 'embed', 'rerank'] as const).map(
            (role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                  roleFilter === role
                    ? 'bg-[#1E2633] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {role === 'all' ? 'All Roles' : role}
              </button>
            )
          )}
        </div>
      </div>

      {consentPromptModel && (
        <div
          role="dialog"
          aria-label="Community License Consent"
          className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-5"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-amber-200">
                Explicit Community License Confirmation Required
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {consentPromptModel.modelName} is distributed under{' '}
                <span className="font-semibold">{consentPromptModel.license}</span> rather
                than Apache 2.0 / MIT. Confirm tenant policy approval before activating it
                for role <span className="font-mono">{consentPromptModel.role}</span>.
              </p>
              <div className="mt-3 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleConfirmConsent}
                  className="rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500 whitespace-nowrap shrink-0"
                >
                  Confirm & Activate
                </button>
                <button
                  type="button"
                  onClick={() => setConsentPromptModel(null)}
                  className="rounded-lg border border-[#334155] bg-[#161C26] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filteredModels.map((model) => {
          const isGeminiMissingKey =
            model.runtime === 'gemini-server' && !hasGeminiKey;
          return (
            <div
              key={model.id}
              className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
                model.active
                  ? 'border-emerald-500/40 bg-[#161C26]'
                  : 'border-[#232B38] bg-[#11161E]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      {model.role}
                    </span>
                  </div>
                  {model.active ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Active
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">Standby</span>
                  )}
                </div>

                <h3 className="mt-2.5 font-display text-base font-semibold text-white">
                  {model.modelName}
                </h3>

                <div className="mt-2 space-y-1.5 text-xs text-slate-400">
                  <div>
                    Hardware:{' '}
                    <span className="text-slate-200">{model.hardwareTier}</span>
                  </div>
                  <div className="font-mono tabular-nums">
                    Runtime: {model.runtime} · Quant: {model.quantization} · Ctx:{' '}
                    {model.contextWindow.toLocaleString()}
                  </div>
                  <div>
                    License:{' '}
                    <span
                      className={
                        model.licenseType === 'permissive'
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }
                    >
                      {model.license}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#232B38] pt-3.5">
                <span className="font-mono tabular-nums text-xs text-slate-400">
                  {model.vramGb > 0 ? `${model.vramGb} GB VRAM` : 'Server Proxy'}
                </span>

                <button
                  type="button"
                  disabled={model.active || isGeminiMissingKey}
                  onClick={() => handleActivate(model)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    model.active
                      ? 'bg-[#232B38] text-slate-400 cursor-default'
                      : isGeminiMissingKey
                        ? 'border border-[#232B38] text-slate-500 cursor-not-allowed'
                        : 'bg-[#E11D48] text-white hover:bg-[#BE123C]'
                  }`}
                >
                  {model.active
                    ? 'Selected'
                    : isGeminiMissingKey
                      ? 'Key Not Configured'
                      : 'Route Role Here'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
