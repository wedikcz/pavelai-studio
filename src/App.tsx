import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CapabilityName,
  EvidenceClaim,
  Mission,
  ModelProfile,
  PolicyDecision,
  RLEpisode,
  StrategyArm,
  StrategyArmId,
  WorkflowDocument,
  WorkflowEvent,
} from './engine/types.ts';
import { Sidebar, type WorkspaceTab } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { MissionControlView } from './components/MissionControlView.tsx';
import { StudioConsoleView } from './components/StudioConsoleView.tsx';
import { CopilotSdkStudioView } from './components/CopilotSdkStudioView.tsx';
import { PolicyAuditView } from './components/PolicyAuditView.tsx';
import { RLHarnessView } from './components/RLHarnessView.tsx';
import { ModelPlaneView } from './components/ModelPlaneView.tsx';
import { FrontierOmniView } from './components/FrontierOmniView.tsx';
import { EvidenceDocsView } from './components/EvidenceDocsView.tsx';
import { SandboxTrustView } from './components/SandboxTrustView.tsx';
import { OpenAntCommercialView } from './components/OpenAntCommercialView.tsx';

interface StudioStatePayload {
  missions: Mission[];
  evidenceClaims: EvidenceClaim[];
  documents: WorkflowDocument[];
  rlEpisodes: RLEpisode[];
  banditArms: StrategyArm[];
  modelProfiles: ModelProfile[];
  events: WorkflowEvent[];
  seqCounter: number;
  hasGeminiKey: boolean;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('missions');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [missions, setMissions] = useState<Mission[]>([]);
  const [selectedMissionId, setSelectedMissionId] = useState<string>('');
  const [claims, setClaims] = useState<EvidenceClaim[]>([]);
  const [documents, setDocuments] = useState<WorkflowDocument[]>([]);
  const [episodes, setEpisodes] = useState<RLEpisode[]>([]);
  const [banditArms, setBanditArms] = useState<StrategyArm[]>([]);
  const [models, setModels] = useState<ModelProfile[]>([]);
  const [events, setEvents] = useState<WorkflowEvent[]>([]);
  const [seqCounter, setSeqCounter] = useState(0);
  const [hasGeminiKey, setHasGeminiKey] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  const lastSeqRef = useRef(0);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading studio state`);
      }
      const data = (await res.json()) as StudioStatePayload;
      setMissions(data.missions);
      setClaims(data.evidenceClaims);
      setDocuments(data.documents);
      setEpisodes(data.rlEpisodes);
      setBanditArms(data.banditArms);
      setModels(data.modelProfiles);
      setEvents(data.events);
      setSeqCounter(data.seqCounter);
      lastSeqRef.current = data.seqCounter;
      setHasGeminiKey(data.hasGeminiKey);
      setSelectedMissionId((prev) =>
        prev && data.missions.some((m) => m.id === prev)
          ? prev
          : data.missions[0]?.id || ''
      );
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach studio server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?last_seq=${lastSeqRef.current}`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!unmounted) setWsConnected(true);
      };

      ws.onmessage = (msg) => {
        try {
          const ev = JSON.parse(msg.data as string) as WorkflowEvent;
          if (ev.seq <= lastSeqRef.current) return;
          lastSeqRef.current = ev.seq;
          setSeqCounter(ev.seq);
          setEvents((prev) => [...prev.slice(-150), ev]);

          const payload = ev.payload as
            | {
                mission?: Mission;
                doc?: WorkflowDocument;
                claim?: EvidenceClaim;
                episode?: RLEpisode;
                banditArms?: StrategyArm[];
              }
            | undefined;

          if (payload?.mission) {
            const updatedMission = payload.mission;
            setMissions((prev) => {
              const exists = prev.some((m) => m.id === updatedMission.id);
              if (exists) {
                return prev.map((m) =>
                  m.id === updatedMission.id ? updatedMission : m
                );
              }
              return [updatedMission, ...prev];
            });
          }

          if (payload?.claim) {
            const newClaim = payload.claim;
            setClaims((prev) =>
              prev.some((c) => c.id === newClaim.id) ? prev : [newClaim, ...prev]
            );
          }

          if (payload?.doc) {
            const newDoc = payload.doc;
            setDocuments((prev) =>
              prev.some((d) => d.id === newDoc.id) ? prev : [newDoc, ...prev]
            );
          }

          if (payload?.episode) {
            const newEp = payload.episode;
            setEpisodes((prev) =>
              prev.some((e) => e.id === newEp.id) ? prev : [...prev, newEp]
            );
          }

          if (payload?.banditArms) {
            setBanditArms(payload.banditArms);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setWsConnected(false);
        reconnectTimer = setTimeout(connect, 2000);
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, []);

  const activeMission = useMemo(
    () => missions.find((m) => m.id === selectedMissionId) ?? missions[0],
    [missions, selectedMissionId]
  );

  const activeMissionClaims = useMemo(
    () => (activeMission ? claims.filter((c) => c.missionId === activeMission.id) : []),
    [claims, activeMission]
  );

  const activeMissionDoc = useMemo(
    () =>
      activeMission
        ? documents.find((d) => d.missionId === activeMission.id)
        : undefined,
    [documents, activeMission]
  );

  const activeOrchestratorName = useMemo(() => {
    const active = models.find((m) => m.role === 'orchestrator' && m.active);
    return active?.modelName ?? 'Qwen3.8-27B';
  }, [models]);

  const handleLaunchMission = async (payload: {
    prompt: string;
    targetUrl?: string;
    strategyArm: StrategyArmId | 'auto';
    engineMode: 'deterministic-local' | 'gemini-server' | 'ollama';
    requireApprovalGate: boolean;
    hasScopeAuthorization: boolean;
  }): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch('/api/missions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { mission?: Mission; error?: string };
    if (!res.ok) {
      if (data.mission) {
        setSelectedMissionId(data.mission.id);
      }
      return { ok: false, error: data.error || 'Failed to launch mission.' };
    }
    if (data.mission) {
      setMissions((prev) => {
        const exists = prev.some((m) => m.id === data.mission!.id);
        return exists
          ? prev.map((m) => (m.id === data.mission!.id ? data.mission! : m))
          : [data.mission!, ...prev];
      });
      setSelectedMissionId(data.mission.id);
    }
    return { ok: true };
  };

  const handleResolveApproval = async (
    missionId: string,
    decision: 'approved' | 'denied'
  ) => {
    const res = await fetch(`/api/missions/${missionId}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    const data = (await res.json()) as { mission?: Mission };
    if (data.mission) {
      setMissions((prev) =>
        prev.map((m) => (m.id === data.mission!.id ? data.mission! : m))
      );
    }
    await fetchState();
  };

  const handleRunTerminalCommand = async (missionId: string, command: string) => {
    await fetch(`/api/missions/${missionId}/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
  };

  const handleVerifyDocument = async (docId: string) => {
    const res = await fetch(`/api/docs/${docId}/verify`, { method: 'POST' });
    return (await res.json()) as {
      verified: boolean;
      artifactHash: string;
      publicKeyFingerprint: string;
    };
  };

  const handleToggleArm = async (armId: StrategyArmId) => {
    const res = await fetch(`/api/rl/arms/${armId}/toggle`, { method: 'POST' });
    const data = (await res.json()) as { banditArms?: StrategyArm[] };
    if (data.banditArms) setBanditArms(data.banditArms);
  };

  const handleRunEval = async () => {
    const res = await fetch('/api/rl/evaluate', { method: 'POST' });
    const data = (await res.json()) as {
      episode?: RLEpisode;
      banditArms?: StrategyArm[];
    };
    if (data.episode) {
      setEpisodes((prev) =>
        prev.some((e) => e.id === data.episode!.id) ? prev : [...prev, data.episode!]
      );
    }
    if (data.banditArms) setBanditArms(data.banditArms);
  };

  const handleSelectModel = async (
    modelId: string,
    grantCommunityConsent?: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch('/api/models/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId, grantCommunityConsent }),
    });
    const data = (await res.json()) as {
      modelProfiles?: ModelProfile[];
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error };
    }
    if (data.modelProfiles) setModels(data.modelProfiles);
    return { ok: true };
  };

  const handleSimulatePolicy = async (payload: {
    capability: CapabilityName;
    targetUrl?: string;
    hasScopeAuthorization: boolean;
  }): Promise<PolicyDecision> => {
    const res = await fetch('/api/policy/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { decision: PolicyDecision };
    return data.decision;
  };

  const handleShredMission = async (missionId: string) => {
    const res = await fetch(`/api/missions/${missionId}/shred`, { method: 'POST' });
    const data = (await res.json()) as { mission?: Mission };
    if (data.mission) {
      setMissions((prev) =>
        prev.map((m) => (m.id === data.mission!.id ? data.mission! : m))
      );
    }
  };

  return (
    <div className="flex h-screen overflow-hidden bg-[#090C10] text-[#F1F5F9]">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        missions={missions}
        selectedMissionId={activeMission?.id ?? ''}
        onSelectMission={setSelectedMissionId}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          activeTab={activeTab}
          wsConnected={wsConnected}
          seqCounter={seqCounter}
          activeModelName={activeOrchestratorName}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNewMissionClick={() => {
            setActiveTab('missions');
            setComposerOpen(true);
          }}
        />

        <main className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-6 space-y-4">
              <div className="h-24 animate-pulse rounded-xl bg-[#11161E]" />
              <div className="h-64 animate-pulse rounded-xl bg-[#11161E]" />
            </div>
          ) : loadError ? (
            <div className="p-6">
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-5 text-sm text-rose-200"
              >
                {loadError}
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'missions' && (
                <MissionControlView
                  mission={activeMission}
                  claims={activeMissionClaims}
                  document={activeMissionDoc}
                  events={events}
                  hasGeminiKey={hasGeminiKey}
                  composerOpen={composerOpen}
                  onToggleComposer={setComposerOpen}
                  onLaunchMission={handleLaunchMission}
                  onResolveApproval={handleResolveApproval}
                  onRunTerminalCommand={handleRunTerminalCommand}
                  onVerifyDocument={handleVerifyDocument}
                />
              )}
              {activeTab === 'studio' && <StudioConsoleView />}
              {activeTab === 'copilot-sdk' && (
                <CopilotSdkStudioView
                  hasGeminiKey={hasGeminiKey}
                  onEpisodeRecorded={(episode, updatedArms) => {
                    setEpisodes((prev) =>
                      prev.some((e) => e.id === episode.id) ? prev : [...prev, episode]
                    );
                    setBanditArms(updatedArms);
                  }}
                />
              )}
              {activeTab === 'policy-audit' && <PolicyAuditView />}
              {activeTab === 'rl-harness' && (
                <RLHarnessView
                  episodes={episodes}
                  banditArms={banditArms}
                  onToggleArm={handleToggleArm}
                  onRunEval={handleRunEval}
                />
              )}
              {activeTab === 'model-plane' && (
                <ModelPlaneView
                  models={models}
                  hasGeminiKey={hasGeminiKey}
                  onSelectModel={handleSelectModel}
                />
              )}
              {activeTab === 'frontier-omni' && (
                <FrontierOmniView hasGeminiKey={hasGeminiKey} />
              )}
              {activeTab === 'evidence-docs' && (
                <EvidenceDocsView
                  documents={documents}
                  claims={claims}
                  onVerifyDocument={handleVerifyDocument}
                />
              )}
              {activeTab === 'sandbox-trust' && (
                <SandboxTrustView
                  missions={missions}
                  onSimulatePolicy={handleSimulatePolicy}
                  onShredMission={handleShredMission}
                />
              )}
              {activeTab === 'openant-commercial' && <OpenAntCommercialView />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
