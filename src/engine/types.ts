export type ExecutionTier = 0 | 1 | 2 | 3 | 4;

export type NetworkMode = 'none' | 'egress-allowlist' | 'internal-only';

export type FilesystemScope = 'none' | 'ephemeral-opfs' | 'readonly-workspace' | 'isolated-vm';

export type CapabilityName =
  | 'cache.lookup'
  | 'knowledge.retrieve'
  | 'web.search'
  | 'web.crawl'
  | 'sandbox.wasm'
  | 'sandbox.microvm'
  | 're.static'
  | 'report.sign';

export interface CapabilityContract {
  tool: CapabilityName;
  tier: ExecutionTier;
  network: NetworkMode;
  filesystem: FilesystemScope;
  deterministic: boolean;
  timeoutMs: number;
  baseCost: number;
  description: string;
}

export type TaskStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'blocked'
  | 'failed';

export interface MissionTask {
  id: string;
  missionId: string;
  title: string;
  capability: CapabilityName;
  tier: ExecutionTier;
  network: NetworkMode;
  filesystem: FilesystemScope;
  dependsOn: string[];
  status: TaskStatus;
  durationMs: number;
  outputSummary?: string;
  requiresApproval?: boolean;
}

export type MissionStatus =
  | 'planning'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed';

export type StrategyArmId =
  | 'cache-first'
  | 'search-crawl-verify'
  | 'local-wasm-script'
  | 'deep-re-inspect';

export interface ChatTurn {
  id: string;
  role: 'user' | 'orchestrator' | 'policy' | 'verifier';
  title: string;
  content: string;
  timestamp: string;
  seq: number;
  meta?: string;
}

export interface ApprovalGate {
  id: string;
  missionId: string;
  taskId: string;
  capability: CapabilityName;
  tier: ExecutionTier;
  reason: string;
  targetResource: string;
  status: 'pending' | 'approved' | 'denied';
  requestedAt: string;
  resolvedAt?: string;
}

export interface Mission {
  id: string;
  title: string;
  prompt: string;
  status: MissionStatus;
  strategyArm: StrategyArmId;
  modelRole: 'orchestrator' | 'coder' | 'vision';
  modelName: string;
  createdAt: string;
  updatedAt: string;
  dekFingerprint: string;
  shredded?: boolean;
  turns: ChatTurn[];
  tasks: MissionTask[];
  approvalGate?: ApprovalGate;
  errorMessage?: string;
}

export interface EvidenceClaim {
  id: string;
  missionId: string;
  claim: string;
  sourceUrl: string;
  sourceTitle: string;
  spanOffset: number;
  spanLength: number;
  confidence: number;
  verified: boolean;
  untrustedOrigin: true;
  retrievedAt: string;
}

export interface WorkflowDocSection {
  heading: string;
  body: string;
  claimIds: string[];
}

export interface WorkflowDocument {
  id: string;
  missionId: string;
  title: string;
  version: string;
  markdown: string;
  typstSource: string;
  sections: WorkflowDocSection[];
  claimIds: string[];
  artifactHash: string;
  signatureEd25519: string;
  publicKeyFingerprint: string;
  signedAt: string;
  modelProfile: string;
}

export interface RewardComponents {
  groundingScore: number;
  determinismBonus: number;
  latencyPenalty: number;
  costPenalty: number;
  humanApprovalBonus: number;
}

export interface RLEpisode {
  id: string;
  missionId: string;
  missionTitle: string;
  strategyArm: StrategyArmId;
  stateHash: string;
  reward: number;
  components: RewardComponents;
  latencyMs: number;
  tokenCount: number;
  outcome: 'verified' | 'partial' | 'blocked';
  createdAt: string;
}

export interface StrategyArm {
  id: StrategyArmId;
  label: string;
  escalationOrder: CapabilityName[];
  pulls: number;
  meanReward: number;
  ucbScore: number;
  enabled: boolean;
  description: string;
}

export type ModelRuntime =
  | 'ollama'
  | 'vllm'
  | 'llama.cpp'
  | 'gemini-server'
  | 'deterministic-local';

export interface ModelProfile {
  id: string;
  role: 'orchestrator' | 'coder' | 'vision' | 'embed' | 'rerank';
  modelName: string;
  hardwareTier: string;
  vramGb: number;
  quantization: string;
  license: string;
  licenseType: 'permissive' | 'community';
  communityConsentGranted: boolean;
  runtime: ModelRuntime;
  contextWindow: number;
  active: boolean;
}

export type WorkflowEventType =
  | 'mission.created'
  | 'task.updated'
  | 'chat.turn'
  | 'pty.line'
  | 'approval.required'
  | 'approval.resolved'
  | 'evidence.recorded'
  | 'rl.episode'
  | 'doc.signed'
  | 'error';

export interface WorkflowEvent {
  seq: number;
  missionId: string;
  timestamp: string;
  type: WorkflowEventType;
  summary: string;
  payload?: Record<string, unknown>;
}

export interface CandidateScore {
  capability: CapabilityName;
  utility: number;
  allowed: boolean;
  reason: string;
}

export interface PolicyDecision {
  allowed: boolean;
  tier: ExecutionTier;
  requiresApproval: boolean;
  reason: string;
  selectedCapability: CapabilityName;
  utilityScore: number;
  candidateScores: CandidateScore[];
}
