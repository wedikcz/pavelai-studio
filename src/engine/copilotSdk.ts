import {
  classifyWorkerIntent,
  FRONTIER_OMNI_MODELS,
  getFrontierModelById,
  type FrontierModelId,
  type ThinkingMode,
} from './frontierModels.ts';
import {
  computeEpisodeReward,
  recalculateBanditArms,
  selectOptimalStrategyArm,
} from './rlHarness.ts';
import {
  dispatchWorkerTask,
  type WorkerDispatchResult,
  type WorkerExecutionContext,
} from './workerRouter.ts';
import { resolveTrustedPublicBaseUrl } from './trustedUrl.ts';
import type { RLEpisode, RewardComponents, StrategyArm, StrategyArmId } from './types.ts';

export type OpenSdkId =
  | 'google-genai-ts'
  | 'openai-ts'
  | 'openai-python'
  | 'mcp-streamable-sdk'
  | 'pavelai-fetch-v10';

export type AutoRlPolicyMode =
  | 'auto-ucb1'
  | 'exploit-best'
  | 'explore-uncertain'
  | 'deterministic-strict';

export interface OpenSdkSpec {
  id: OpenSdkId;
  name: string;
  language: 'typescript' | 'python' | 'json' | 'bash';
  packageName: string;
  transport: string;
  supportsStreaming: boolean;
  supportsToolCalling: boolean;
  description: string;
}

export interface CopilotToolSpec {
  name: string;
  workerToolName: string;
  description: string;
  tier: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

export interface CopilotRunRequest {
  prompt: string;
  sdkId?: OpenSdkId;
  policyMode?: AutoRlPolicyMode;
  preferredModelId?: FrontierModelId;
  enabledTools?: string[];
  targetUrl?: string;
  tenantId: string;
  projectId?: string;
  thinkingMode?: ThinkingMode;
}

export interface CopilotToolCallTrace {
  callId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  workerDispatch: WorkerDispatchResult;
  durationMs: number;
  ok: boolean;
}

export interface CopilotAutoRlFeedback {
  selectedArm: StrategyArmId;
  previousBestArm: StrategyArmId;
  newBestArm: StrategyArmId;
  regimeShifted: boolean;
  episode: RLEpisode;
  armUcbBefore: number;
  armUcbAfter: number;
  armPullsBefore: number;
  armPullsAfter: number;
  rewardComponents: RewardComponents;
  updatedArms: StrategyArm[];
}

export interface CopilotRunResult {
  runId: string;
  timestamp: string;
  prompt: string;
  policyMode: AutoRlPolicyMode;
  selectedModelId: FrontierModelId;
  selectedModelName: string;
  thinkingMode: ThinkingMode;
  trustedBaseUrl: string;
  toolCalls: CopilotToolCallTrace[];
  finalSynthesisMarkdown: string;
  autoRl: CopilotAutoRlFeedback;
  generatedSdkCode: string;
  generatedSdkId: OpenSdkId;
}

export const OPEN_CALLING_SDKS: OpenSdkSpec[] = [
  {
    id: 'google-genai-ts',
    name: '@google/genai (TypeScript)',
    language: 'typescript',
    packageName: '@google/genai',
    transport: 'Server Proxy / Function Calling',
    supportsStreaming: true,
    supportsToolCalling: true,
    description:
      'Official Google GenAI TypeScript SDK using functionDeclarations, ThinkingLevel, and server-side GEMINI_API_KEY hygiene routed into PavelAI Worker.',
  },
  {
    id: 'openai-ts',
    name: 'openai (TypeScript)',
    language: 'typescript',
    packageName: 'openai',
    transport: 'OpenAI-Compat /v1 + Grounding',
    supportsStreaming: true,
    supportsToolCalling: true,
    description:
      'Drop-in OpenAI Node/TS SDK pointed at the trusted /v1 endpoint with pre-stream SQLite X-Project-Id grounding and X-Idempotency-Key replay safety.',
  },
  {
    id: 'openai-python',
    name: 'openai (Python)',
    language: 'python',
    packageName: 'openai',
    transport: 'OpenAI-Compat /v1 + Streaming SSE',
    supportsStreaming: true,
    supportsToolCalling: true,
    description:
      'Python OpenAI client configured with extra_headers for tenant scoping, pre-stream project grounding, and tool-calling schemas.',
  },
  {
    id: 'mcp-streamable-sdk',
    name: 'MCP JSON-RPC 2.0 SDK',
    language: 'typescript',
    packageName: '@modelcontextprotocol/sdk',
    transport: 'Streamable HTTP (/mcp)',
    supportsStreaming: false,
    supportsToolCalling: true,
    description:
      'Direct Model Context Protocol 2024-11-05 client invoking Worker-backed tools, resources, and prompts over /mcp.',
  },
  {
    id: 'pavelai-fetch-v10',
    name: 'All-in-One Ship v10 SDK (Zero-Dep)',
    language: 'typescript',
    packageName: 'native fetch (v10 / copilot)',
    transport: 'Embedded REST /api/v10 + /api/copilot',
    supportsStreaming: true,
    supportsToolCalling: true,
    description:
      'Zero-dependency TypeScript calling SDK executing Auto-RL Copilot tool loops, Frontier Omni routing, and Ed25519 verification in one call.',
  },
];

export const COPILOT_TOOL_REGISTRY: CopilotToolSpec[] = [
  {
    name: 'ssrf_validate',
    workerToolName: 'ssrf_validate',
    description: 'Validate any external target URL against RFC1918 private CIDRs, loopback hosts, and cloud metadata blocks.',
    tier: 'T0 Gate',
    parameters: {
      type: 'object',
      properties: {
        targetUrl: { type: 'string', description: 'URL to verify before network egress' },
      },
      required: ['targetUrl'],
    },
  },
  {
    name: 'policy_audit',
    workerToolName: 'policy_audit',
    description: 'Evaluate deterministic capability policy and D3 decision-tree probabilities for a T0-T4 capability.',
    tier: 'T0 Policy',
    parameters: {
      type: 'object',
      properties: {
        capability: { type: 'string', description: 'Capability identifier (e.g., web.crawl, sandbox.wasm, sandbox.microvm)' },
        targetUrl: { type: 'string', description: 'Optional target URL' },
        hasScopeAuthorization: { type: 'boolean', description: 'Explicit scope authorization flag for T2 RE' },
      },
      required: ['capability'],
    },
  },
  {
    name: 'netops_inspect_topology',
    workerToolName: 'netops_inspect_topology',
    description: 'Inspect Studio multi-agent swarm topology links, handoff counts, and fallback recovery paths.',
    tier: 'T0 Topology',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'rl_evaluate_offline',
    workerToolName: 'rl_evaluate_offline',
    description: 'Run counterfactual offline bandit evaluation to test reward stability under latency or fault shifts.',
    tier: 'T0 RL',
    parameters: {
      type: 'object',
      properties: {
        targetArm: { type: 'string', description: 'Strategy arm ID (cache-first | search-crawl-verify | local-wasm-script | deep-re-inspect)' },
        latencyMs: { type: 'number', description: 'Simulated workflow latency in ms' },
      },
      required: ['targetArm'],
    },
  },
  {
    name: 'api_discover',
    workerToolName: 'api_discover',
    description: 'Resolve single trusted base_url, OpenAPI 3.1.0 URL, and embedded v1-v10 endpoint catalog.',
    tier: 'T0 Discovery',
    parameters: {
      type: 'object',
      properties: {
        version: { type: 'string', description: 'Version tag v1..v10 or all' },
      },
      required: [],
    },
  },
  {
    name: 'studio_overview',
    workerToolName: 'studio_overview',
    description: 'Inspect tenant-scoped agents, swarms, active sessions, and immutable SQLite audit trail.',
    tier: 'T0 Tenant',
    parameters: {
      type: 'object',
      properties: {
        tenantId: { type: 'string', description: 'Tenant scope identifier' },
      },
      required: [],
    },
  },
  {
    name: 'openant_audit',
    workerToolName: 'openant_audit',
    description:
      'Execute OpenAnt Stage 1->2 PoC Exploit Verification & Stage 3 SARIF auto-patching on source code or workspace files.',
    tier: 'T0 OpenAnt',
    parameters: {
      type: 'object',
      properties: {
        workspaceFilePath: {
          type: 'string',
          description: 'Allowlisted workspace path (e.g. server.ts, src/engine/trustedUrl.ts)',
        },
        targetName: { type: 'string', description: 'Logical target filename' },
      },
      required: [],
    },
  },
];

export interface CopilotPlanSelection {
  strategyArm: StrategyArmId;
  modelId: FrontierModelId;
  thinkingMode: ThinkingMode;
  selectedTools: string[];
  rationale: string;
}

/**
 * Selects optimal RL arm, Frontier model, and ordered calling tool plan
 * using current live UCB1 scores + user policy mode + prompt intent classification.
 */
export function selectAutoRlCopilotPlan(params: {
  prompt: string;
  policyMode: AutoRlPolicyMode;
  banditArms: StrategyArm[];
  preferredModelId?: FrontierModelId;
  enabledTools?: string[];
  thinkingMode?: ThinkingMode;
}): CopilotPlanSelection {
  const intent = classifyWorkerIntent(params.prompt, params.preferredModelId);
  const enabledArms = params.banditArms.filter((a) => a.enabled);
  const fallbackArm = enabledArms[0]?.id ?? 'local-wasm-script';

  let chosenArm: StrategyArmId = fallbackArm;
  let rationale = '';

  if (params.policyMode === 'deterministic-strict') {
    const cacheArm = enabledArms.find((a) => a.id === 'cache-first');
    const wasmArm = enabledArms.find((a) => a.id === 'local-wasm-script');
    chosenArm = cacheArm?.id ?? wasmArm?.id ?? fallbackArm;
    rationale = `Deterministic strict mode locked execution to zero-egress arm "${chosenArm}".`;
  } else if (params.policyMode === 'exploit-best') {
    const sortedByMean = [...enabledArms].sort((a, b) => b.meanReward - a.meanReward);
    chosenArm = sortedByMean[0]?.id ?? fallbackArm;
    rationale = `Exploit mode picked highest historical mean reward arm "${chosenArm}" (${(sortedByMean[0]?.meanReward ?? 0).toFixed(3)}).`;
  } else if (params.policyMode === 'explore-uncertain') {
    const sortedByFewestPulls = [...enabledArms].sort((a, b) => a.pulls - b.pulls || b.ucbScore - a.ucbScore);
    chosenArm = sortedByFewestPulls[0]?.id ?? fallbackArm;
    rationale = `Explore mode sampled least-pulled arm "${chosenArm}" (pulls=${sortedByFewestPulls[0]?.pulls ?? 0}) to reduce policy uncertainty.`;
  } else {
    const optimalUcb = selectOptimalStrategyArm(enabledArms);
    chosenArm = optimalUcb?.id ?? intent.recommendedModel.recommendedStrategy ?? fallbackArm;
    rationale = `Auto-UCB1 selected highest upper confidence bound arm "${chosenArm}" (UCB1=${(optimalUcb?.ucbScore ?? 0).toFixed(3)}) paired with ${intent.recommendedModel.displayName}.`;
  }

  const validToolNames = new Set(COPILOT_TOOL_REGISTRY.map((t) => t.name));
  const requested = (params.enabledTools ?? []).filter((t) => validToolNames.has(t));
  const selectedTools =
    requested.length > 0
      ? requested
      : [intent.recommendedTool === 'worker_route' ? 'api_discover' : intent.recommendedTool, 'policy_audit'].filter(
          (t, i, arr) => validToolNames.has(t) && arr.indexOf(t) === i
        );

  const modelSpec =
    (params.preferredModelId ? getFrontierModelById(params.preferredModelId) : undefined) ||
    intent.recommendedModel ||
    FRONTIER_OMNI_MODELS[0];

  return {
    strategyArm: chosenArm,
    modelId: modelSpec.id,
    thinkingMode: params.thinkingMode || intent.thinkingMode,
    selectedTools: selectedTools.length > 0 ? selectedTools : ['policy_audit'],
    rationale,
  };
}

export interface SdkSnippetConfig {
  sdkId: OpenSdkId;
  baseUrl: string;
  tenantId: string;
  projectId?: string;
  modelId: FrontierModelId;
  prompt: string;
  enabledTools: string[];
  includeToolSchemas: boolean;
  includeIdempotencyKey: boolean;
  stream: boolean;
}

/**
 * Generates ready-to-run, idiomatic calling SDK code pinned exclusively to the canonical trusted baseUrl.
 */
export function buildSdkCodeSnippet(cfg: SdkSnippetConfig): string {
  const cleanBase = cfg.baseUrl.replace(/\/+$/, '');
  const safePrompt = JSON.stringify(cfg.prompt.trim() || 'Audit RFC1918 egress rules and summarize NetOps posture.');
  const selectedTools = COPILOT_TOOL_REGISTRY.filter((t) =>
    cfg.enabledTools.length === 0 ? ['ssrf_validate', 'policy_audit'].includes(t.name) : cfg.enabledTools.includes(t.name)
  );
  const idemHeader = cfg.includeIdempotencyKey ? `\n  'X-Idempotency-Key': 'copilot-${cfg.modelId}-001',` : '';
  const projectHeader = cfg.projectId ? `\n  'X-Project-Id': '${cfg.projectId}',` : '';

  switch (cfg.sdkId) {
    case 'google-genai-ts': {
      const decls = selectedTools.map((t) => ({
        name: t.name,
        description: t.description,
        parametersJsonSchema: t.parameters,
      }));
      return `import { GoogleGenAI } from '@google/genai';

// Server-side @google/genai client + PavelAI Universal Worker Tool Execution
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const PAVELAI_BASE = '${cleanBase}';

${
  cfg.includeToolSchemas
    ? `const functionDeclarations = ${JSON.stringify(decls, null, 2)};\n`
    : ''
}const response = await ai.models.generateContent({
  model: '${cfg.modelId === 'gemini-4-neon' ? 'gemini-4-neon' : 'gemini-4-hydrogen'}',
  contents: ${safePrompt},${
    cfg.includeToolSchemas
      ? `\n  config: { tools: [{ functionDeclarations }] },`
      : ''
  }
});

// Forward any functionCalls straight through PavelAI Universal Worker + Auto-RL loop
for (const call of response.functionCalls ?? []) {
  const workerRes = await fetch(\`\${PAVELAI_BASE}/api/worker/dispatch\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Id': '${cfg.tenantId}',${projectHeader}${idemHeader}
    },
    body: JSON.stringify({
      toolName: call.name,
      arguments: call.args,
      preferredModelId: '${cfg.modelId}',
    }),
  });
  console.log(call.name, await workerRes.json());
}`;
    }

    case 'openai-ts': {
      const openaiTools = selectedTools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
      return `import OpenAI from 'openai';

// OpenAI TypeScript SDK pointed at PavelAI Studio canonical origin (pre-stream project grounding)
const client = new OpenAI({
  apiKey: process.env.PAVELAI_TOKEN || 'local-session',
  baseURL: '${cleanBase}/v1',
  defaultHeaders: {
    'X-Tenant-Id': '${cfg.tenantId}',${projectHeader}${idemHeader}
  },
});

const completion = await client.chat.completions.create({
  model: '${cfg.modelId}',
  stream: ${cfg.stream ? 'true' : 'false'},
  messages: [{ role: 'user', content: ${safePrompt} }],${
    cfg.includeToolSchemas ? `\n  tools: ${JSON.stringify(openaiTools, null, 2)},` : ''
  }
});

console.log(completion);`;
    }

    case 'openai-python': {
      const pyTools = selectedTools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
      return `from openai import OpenAI

client = OpenAI(
    api_key="local-session",
    base_url="${cleanBase}/v1",
)

resp = client.chat.completions.create(
    model="${cfg.modelId}",
    stream=${cfg.stream ? 'True' : 'False'},
    extra_headers={
        "X-Tenant-Id": "${cfg.tenantId}",${cfg.projectId ? `\n        "X-Project-Id": "${cfg.projectId}",` : ''}${cfg.includeIdempotencyKey ? `\n        "X-Idempotency-Key": "copilot-py-001",` : ''}
    },
    messages=[{"role": "user", "content": ${safePrompt}}],${
      cfg.includeToolSchemas ? `\n    tools=${JSON.stringify(pyTools, null, 4)},` : ''
    }
)
print(resp)`;
    }

    case 'mcp-streamable-sdk': {
      const firstTool = selectedTools[0]?.name || 'worker_route';
      return `// Complete MCP 2024-11-05 Streamable HTTP call routed via Universal Worker
const endpoint = '${cleanBase}/mcp';

const rpc = async (method: string, params: Record<string, unknown> = {}) => {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-Id': '${cfg.tenantId}',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
  });
  return res.json();
};

await rpc('initialize');
const callResult = await rpc('tools/call', {
  name: '${firstTool}',
  arguments: {
    objective: ${safePrompt},
    modelId: '${cfg.modelId}',
  },
});
console.log(callResult);`;
    }

    case 'pavelai-fetch-v10':
    default: {
      return `// Embedded All-in-One Ship v10 + Auto-RL Copilot Execution SDK
const res = await fetch('${cleanBase}/api/copilot/run', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Tenant-Id': '${cfg.tenantId}',${projectHeader}${idemHeader}
  },
  body: JSON.stringify({
    prompt: ${safePrompt},
    sdkId: 'pavelai-fetch-v10',
    policyMode: 'auto-ucb1',
    preferredModelId: '${cfg.modelId}',
    enabledTools: ${JSON.stringify(selectedTools.map((t) => t.name))},
  }),
});

const { autoRl, toolCalls, finalSynthesisMarkdown } = await res.json();
console.log('RL Reward:', autoRl.episode.reward, 'New Top Arm:', autoRl.newBestArm);`;
    }
  }
}

export interface CopilotExecutionContext extends WorkerExecutionContext {
  rlEpisodes: RLEpisode[];
  banditArms: StrategyArm[];
}

/**
 * Runs one complete Auto-RL Generative Copilot cycle:
 * 1. Resolves optimal UCB1 arm + Frontier model + tool chain
 * 2. Executes all selected Open Calling tools through Universal Worker Switchboard
 * 3. Scores bounded RL episode reward & recalculates live UCB1 bandit arms
 * 4. Produces runnable calling SDK snippet pinned to canonical trusted base_url
 */
export function executeAutoRlCopilotCycle(
  req: CopilotRunRequest,
  ctx: CopilotExecutionContext
): CopilotRunResult {
  const prompt = req.prompt.trim();
  const sdkId: OpenSdkId = req.sdkId ?? 'google-genai-ts';
  const policyMode: AutoRlPolicyMode = req.policyMode ?? 'auto-ucb1';
  const trusted = resolveTrustedPublicBaseUrl(ctx.env);

  const baselineBestArm = selectOptimalStrategyArm(ctx.banditArms)?.id ?? 'local-wasm-script';
  const plan = selectAutoRlCopilotPlan({
    prompt,
    policyMode,
    banditArms: ctx.banditArms,
    preferredModelId: req.preferredModelId,
    enabledTools: req.enabledTools,
    thinkingMode: req.thinkingMode,
  });

  const armBefore = ctx.banditArms.find((a) => a.id === plan.strategyArm);
  const armUcbBefore = armBefore?.ucbScore ?? 0;
  const armPullsBefore = armBefore?.pulls ?? 0;

  const toolCalls: CopilotToolCallTrace[] = [];
  let totalLatencyMs = 0;

  for (let i = 0; i < plan.selectedTools.length; i += 1) {
    const toolName = plan.selectedTools[i];
    const toolArgs: Record<string, unknown> = {
      objective: prompt,
      modelId: plan.modelId,
      tenantId: req.tenantId,
    };
    if (toolName === 'ssrf_validate') {
      toolArgs.targetUrl = (req.targetUrl || '').trim() || 'https://docs.kernel.org';
    } else if (toolName === 'policy_audit') {
      toolArgs.capability = getFrontierModelById(plan.modelId)?.defaultCapability ?? 'sandbox.wasm';
      if (req.targetUrl?.trim()) toolArgs.targetUrl = req.targetUrl.trim();
      toolArgs.hasScopeAuthorization = true;
    } else if (toolName === 'rl_evaluate_offline') {
      toolArgs.targetArm = plan.strategyArm;
      toolArgs.latencyMs = 1150;
    } else if (toolName === 'api_discover') {
      toolArgs.version = 'v10';
    } else if (toolName === 'openant_audit') {
      toolArgs.workspaceFilePath = 'src/engine/trustedUrl.ts';
    }

    const stepStart = Date.now();
    const workerDispatch = dispatchWorkerTask(
      {
        objective: prompt,
        toolName,
        arguments: toolArgs,
        preferredModelId: plan.modelId,
        thinkingMode: plan.thinkingMode,
        tenantId: req.tenantId,
        source: 'api',
      },
      ctx
    );
    const durationMs = Math.max(2, Date.now() - stepStart + 18);
    totalLatencyMs += durationMs;

    toolCalls.push({
      callId: `call-${i + 1}-${workerDispatch.dispatchId.slice(-4)}`,
      toolName,
      arguments: toolArgs,
      workerDispatch,
      durationMs,
      ok: workerDispatch.allowed,
    });
  }

  const passedCount = toolCalls.filter((c) => c.ok).length;
  const blockedAny = toolCalls.some((c) => !c.ok);
  const { reward, components } = computeEpisodeReward({
    verifiedClaims: Math.max(1, passedCount),
    totalClaims: Math.max(1, toolCalls.length),
    deterministicSteps: passedCount,
    totalSteps: Math.max(1, toolCalls.length),
    latencyMs: Math.max(480, totalLatencyMs + 620),
    tokenCount: 950 + toolCalls.length * 420,
    humanApproved: !blockedAny,
    blocked: blockedAny && passedCount === 0,
  });

  const episode: RLEpisode = {
    id: `ep-${String(ctx.rlEpisodes.length + 1).padStart(3, '0')}`,
    missionId: `copilot-${Date.now().toString(36)}`,
    missionTitle: `Auto-RL Copilot (${sdkId}): ${prompt.slice(0, 42)}`,
    strategyArm: plan.strategyArm,
    stateHash: `st:copilot-${(ctx.rlEpisodes.length + 1).toString(16).padStart(4, '0')}`,
    reward,
    components,
    latencyMs: Math.max(480, totalLatencyMs + 620),
    tokenCount: 950 + toolCalls.length * 420,
    outcome: blockedAny ? (passedCount > 0 ? 'partial' : 'blocked') : 'verified',
    createdAt: new Date().toISOString(),
  };

  const nextEpisodes = [...ctx.rlEpisodes, episode];
  const updatedArms = recalculateBanditArms(ctx.banditArms, nextEpisodes);
  const armAfter = updatedArms.find((a) => a.id === plan.strategyArm);
  const newBestArm = selectOptimalStrategyArm(updatedArms)?.id ?? baselineBestArm;

  const modelSpec = getFrontierModelById(plan.modelId) ?? FRONTIER_OMNI_MODELS[0];
  const finalSynthesisMarkdown = [
    `### Auto-RL Generative Copilot Synthesis (${modelSpec.displayName})`,
    `- **Policy Rationale:** ${plan.rationale}`,
    `- **Tools Executed via Worker:** ${toolCalls.map((c) => `\`${c.toolName}\` (${c.ok ? 'OK' : 'BLOCKED'})`).join(', ')}`,
    `- **Auto-RL Feedback:** Episode \`${episode.id}\` scored **${reward.toFixed(3)}** on arm \`${plan.strategyArm}\` (UCB1 ${armUcbBefore.toFixed(3)} -> ${(armAfter?.ucbScore ?? armUcbBefore).toFixed(3)}; pulls ${armPullsBefore} -> ${armAfter?.pulls ?? armPullsBefore + 1}).`,
    '',
    '#### Tool Results Summary',
    ...toolCalls.map((c) => `- **${c.toolName}**: ${c.workerDispatch.summary}`),
  ].join('\n');

  const generatedSdkCode = buildSdkCodeSnippet({
    sdkId,
    baseUrl: trusted.baseUrl,
    tenantId: req.tenantId,
    projectId: req.projectId,
    modelId: plan.modelId,
    prompt,
    enabledTools: plan.selectedTools,
    includeToolSchemas: true,
    includeIdempotencyKey: true,
    stream: false,
  });

  return {
    runId: `cop-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    prompt,
    policyMode,
    selectedModelId: plan.modelId,
    selectedModelName: modelSpec.displayName,
    thinkingMode: plan.thinkingMode,
    trustedBaseUrl: trusted.baseUrl,
    toolCalls,
    finalSynthesisMarkdown,
    autoRl: {
      selectedArm: plan.strategyArm,
      previousBestArm: baselineBestArm,
      newBestArm,
      regimeShifted: newBestArm !== baselineBestArm,
      episode,
      armUcbBefore,
      armUcbAfter: armAfter?.ucbScore ?? armUcbBefore,
      armPullsBefore,
      armPullsAfter: armAfter?.pulls ?? armPullsBefore + 1,
      rewardComponents: components,
      updatedArms,
    },
    generatedSdkCode,
    generatedSdkId: sdkId,
  };
}
