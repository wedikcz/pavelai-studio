import type { TrustedBaseUrlResult } from './trustedUrl.ts';

export type ApiVersionTag =
  | 'v1'
  | 'v2'
  | 'v3'
  | 'v4'
  | 'v5'
  | 'v6'
  | 'v7'
  | 'v8'
  | 'v9'
  | 'v10';

export interface ApiEndpointSpec {
  version: ApiVersionTag;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  access: 'read-only' | 'read-write';
  summary: string;
  routedViaWorker: boolean;
  statusCodes: number[];
  samplePayload?: Record<string, unknown>;
}

export interface ApiVersionSummary {
  version: ApiVersionTag;
  codename: string;
  stability: 'stable' | 'preview' | 'autonomous-ship';
  description: string;
  endpoints: ApiEndpointSpec[];
}

export const API_VERSION_CATALOG: ApiVersionSummary[] = [
  {
    version: 'v1',
    codename: 'OpenAI Compat & Core Gateway',
    stability: 'stable',
    description:
      'Preserves untouched POST /v1/chat/completions (with pre-stream grounding & idempotency) plus v1 read-only health & model checks.',
    endpoints: [
      {
        version: 'v1',
        method: 'POST',
        path: '/v1/chat/completions',
        access: 'read-write',
        summary: 'OpenAI-compatible sync/SSE completions with pre-stream SQLite project grounding.',
        routedViaWorker: false,
        statusCodes: [200, 400, 404, 409, 502],
        samplePayload: { model: 'Qwen3.8-27B', stream: false, messages: [{ role: 'user', content: 'Audit SSRF controls' }] },
      },
      {
        version: 'v1',
        method: 'GET',
        path: '/api/v1/health',
        access: 'read-only',
        summary: 'Versioned liveness probe and Ed25519 key fingerprint.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v1',
        method: 'GET',
        path: '/api/v1/models',
        access: 'read-only',
        summary: 'List open-weight and server-proxy model profiles.',
        routedViaWorker: true,
        statusCodes: [200],
      },
    ],
  },
  {
    version: 'v2',
    codename: 'Policy & SSRF Containment',
    stability: 'stable',
    description: 'Read-only policy decision trees, T0-T4 contracts, and deterministic SSRF CIDR evaluation.',
    endpoints: [
      {
        version: 'v2',
        method: 'GET',
        path: '/api/v2/policy/contracts',
        access: 'read-only',
        summary: 'Inspect T0-T4 capability containment contracts.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v2',
        method: 'GET',
        path: '/api/v2/policy/tree',
        access: 'read-only',
        summary: 'Inspect deterministic D3 decision tree and branch probabilities for capability & target.',
        routedViaWorker: true,
        statusCodes: [200, 400],
      },
      {
        version: 'v2',
        method: 'POST',
        path: '/api/v2/ssrf/validate',
        access: 'read-write',
        summary: 'Validate external URL against RFC1918, loopback, and metadata SSRF rules via Worker.',
        routedViaWorker: true,
        statusCodes: [200, 400],
        samplePayload: { targetUrl: 'https://docs.kernel.org' },
      },
    ],
  },
  {
    version: 'v3',
    codename: 'RL Harness & Timeline Replay',
    stability: 'stable',
    description: 'UCB1 bandit arms, reward episodes, step-by-step Timeline Replay, and offline counterfactual sandbox.',
    endpoints: [
      {
        version: 'v3',
        method: 'GET',
        path: '/api/v3/rl/arms',
        access: 'read-only',
        summary: 'List UCB1 strategy arms with pull counts and mean rewards.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v3',
        method: 'GET',
        path: '/api/v3/rl/episodes',
        access: 'read-only',
        summary: 'List recorded RL episodes with bounded reward components.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v3',
        method: 'GET',
        path: '/api/v3/rl/episodes/:id/timeline',
        access: 'read-only',
        summary: 'Reconstruct 5-step causal transition trace & cumulative reward telemetry for an episode.',
        routedViaWorker: true,
        statusCodes: [200, 404],
      },
      {
        version: 'v3',
        method: 'POST',
        path: '/api/v3/rl/sandbox',
        access: 'read-write',
        summary: 'Evaluate hypothetical environment shift offline via Worker without mutating production episodes.',
        routedViaWorker: true,
        statusCodes: [200, 400],
        samplePayload: { verifiedClaims: 4, totalClaims: 4, latencyMs: 1400, tokenCount: 1600 },
      },
    ],
  },
  {
    version: 'v4',
    codename: 'Studio Swarms & 409 Integrity Matrix',
    stability: 'stable',
    description: 'Multi-tenant SQLite swarm graph, agent registry, topology metrics, and ON DELETE RESTRICT 409 enforcement.',
    endpoints: [
      {
        version: 'v4',
        method: 'GET',
        path: '/api/v4/studio/overview',
        access: 'read-only',
        summary: 'Tenant-scoped projects, agents, swarms, sessions, workflow runs, and audit logs.',
        routedViaWorker: true,
        statusCodes: [200, 400],
      },
      {
        version: 'v4',
        method: 'GET',
        path: '/api/v4/studio/topology',
        access: 'read-only',
        summary: 'Compute live swarm communication topology graph nodes, links, and recovery metrics.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v4',
        method: 'POST',
        path: '/api/v4/studio/handoff',
        access: 'read-write',
        summary: 'Execute idempotent multi-agent handoff DAG via Universal Worker.',
        routedViaWorker: true,
        statusCodes: [201, 400, 404, 409],
        samplePayload: { swarmId: 'swm-doc-alpha', objective: 'Synthesize hardened Kubernetes SOP' },
      },
    ],
  },
  {
    version: 'v5',
    codename: 'Sessions, Grounding & Provenance',
    stability: 'stable',
    description: 'Tenant-scoped session lifecycle checks, SQLite project grounding context, and Ed25519 signed workflow documents.',
    endpoints: [
      {
        version: 'v5',
        method: 'GET',
        path: '/api/v5/docs',
        access: 'read-only',
        summary: 'List all Ed25519-signed Markdown/Typst workflow documents and evidence claims.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v5',
        method: 'GET',
        path: '/api/v5/missions',
        access: 'read-only',
        summary: 'List missions, approval gates, and execution turns.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v5',
        method: 'POST',
        path: '/api/v5/sessions/:id/transition',
        access: 'read-write',
        summary: 'Transition a tenant session state (active -> paused/completed/expired) via Worker.',
        routedViaWorker: true,
        statusCodes: [200, 400, 404, 409],
        samplePayload: { status: 'paused' },
      },
    ],
  },
  {
    version: 'v6',
    codename: 'Embedded Read-Only, OpenAPI 3.1 & Trusted Origin Hub',
    stability: 'stable',
    description:
      'Canonical read-only discovery plane, live OpenAPI 3.1 schema, and anti-Host-spoofing pairing endpoints per docs/API_V6.md.',
    endpoints: [
      {
        version: 'v6',
        method: 'GET',
        path: '/api/v6/meta',
        access: 'read-only',
        summary: 'Canonical API v1-v10 metadata, trusted base_url, MCP endpoints, and feature flags.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v6',
        method: 'GET',
        path: '/api/v6/health',
        access: 'read-only',
        summary: 'Comprehensive read-only health check across SQLite, Ed25519 keys, and Worker Router.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v6',
        method: 'GET',
        path: '/api/v6/pair',
        access: 'read-only',
        summary: 'Returns pairing curl, MCP JSON, and env snippet bound strictly to trusted PUBLIC_BASE_URL/APP_URL.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v6',
        method: 'GET',
        path: '/api/v6/spec',
        access: 'read-only',
        summary: 'Returns full OpenAPI 3.1.0 specification (aliased at /api/openapi.json and /openapi.json).',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v6',
        method: 'GET',
        path: '/api/v6/state',
        access: 'read-only',
        summary: 'Unified read-only state snapshot combining Missions, Studio, Frontier, and Trusted Origin.',
        routedViaWorker: true,
        statusCodes: [200],
      },
    ],
  },
  {
    version: 'v7',
    codename: 'Universal Intelligent Worker Router',
    stability: 'stable',
    description: 'Every autonomous request, tool invocation, and routing operation executes through the Universal Worker Switchboard.',
    endpoints: [
      {
        version: 'v7',
        method: 'GET',
        path: '/api/v7/worker/routes',
        access: 'read-only',
        summary: 'Inspect available Worker execution planes, intent rules, and recent dispatch ledger.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v7',
        method: 'POST',
        path: '/api/v7/worker/dispatch',
        access: 'read-write',
        summary: 'Dispatch any natural-language task or explicit tool call through the Universal Worker.',
        routedViaWorker: true,
        statusCodes: [200, 400, 403],
        samplePayload: {
          objective: 'Validate egress policy for https://docs.kernel.org and summarize NetSec posture',
          preferredModelId: 'deepseek-r1-moe-hackops',
        },
      },
    ],
  },
  {
    version: 'v8',
    codename: 'Frontier Omni-Intelligent Model Plane',
    stability: 'stable',
    description:
      'Unified abstraction over DeepSeek R1 MoE HackOps, Kimi-K3-Code, Gemini 4 Hydrogen/Neon, Manus 2.0 Max, and Muse Amber.',
    endpoints: [
      {
        version: 'v8',
        method: 'GET',
        path: '/api/v8/frontier/models',
        access: 'read-only',
        summary: 'List all Frontier Omni-Intelligent models with shared capabilities & thinking modes.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v8',
        method: 'POST',
        path: '/api/v8/frontier/invoke',
        access: 'read-write',
        summary: 'Invoke a Frontier Omni profile via the Universal Worker (and live Gemini API when requested & configured).',
        routedViaWorker: true,
        statusCodes: [200, 400, 403, 404, 502],
        samplePayload: {
          modelId: 'kimi-k3-code',
          thinkingMode: 'XHIGH',
          prompt: 'Design an idempotent SQLite checkpoint migration for swarm workers.',
          executionMode: 'worker-deterministic',
        },
      },
    ],
  },
  {
    version: 'v9',
    codename: 'OCI Cluster Ops & MCP Server Surface',
    stability: 'stable',
    description: 'Always-Free OCI Ampere runtime telemetry, SQLite snapshot export, and complete MCP JSON-RPC 2.0 server.',
    endpoints: [
      {
        version: 'v9',
        method: 'GET',
        path: '/api/v9/ops/status',
        access: 'read-only',
        summary: 'Inspect Node heap telemetry, SQLite FK health, trusted base URL, and OCI Ampere sizing.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v9',
        method: 'GET',
        path: '/api/v9/mcp/tools',
        access: 'read-only',
        summary: 'List all MCP 2024-11-05 tools, resources, and prompts bound to the Universal Worker.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v9',
        method: 'POST',
        path: '/mcp',
        access: 'read-write',
        summary: 'Complete MCP JSON-RPC 2.0 endpoint (initialize, tools/list, tools/call, resources/list, resources/read, prompts/list).',
        routedViaWorker: true,
        statusCodes: [200, 400],
        samplePayload: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'worker_route',
            arguments: { objective: 'Audit RFC1918 egress block and suggest UCB1 bandit arm' },
          },
        },
      },
    ],
  },
  {
    version: 'v10',
    codename: 'All-in-One Autonomous Ship Orchestration',
    stability: 'autonomous-ship',
    description:
      'Single-ship unified facade combining API v1-v9, NetITHackAIOps-RL-Thinking, MCP tool execution, and Frontier Omni routing.',
    endpoints: [
      {
        version: 'v10',
        method: 'GET',
        path: '/api/v10/manifest',
        access: 'read-only',
        summary: 'Full All-in-One Ship capability manifest covering v1-v10, Frontier models, MCP tools, and Worker planes.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v10',
        method: 'POST',
        path: '/api/v10/ship/execute',
        access: 'read-write',
        summary: 'Execute an autonomous multi-plane request routed end-to-end by the Universal Worker + Frontier Model.',
        routedViaWorker: true,
        statusCodes: [200, 400, 403],
        samplePayload: {
          objective: 'Verify Kubernetes egress posture and generate swarm topology assessment',
          modelId: 'manus-2.0-max',
          thinkingMode: 'NetITHackAIOps',
        },
      },
      {
        version: 'v10',
        method: 'GET',
        path: '/api/copilot/state',
        access: 'read-only',
        summary: 'Retrieve Open Generative Calling SDK catalog, tool schemas, UCB1 arms, and Auto-RL Copilot runs.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v10',
        method: 'POST',
        path: '/api/v10/copilot/run',
        access: 'read-write',
        summary: 'Run closed-loop Auto-RL Copilot tool-calling execution and recalculate UCB1 bandit arms.',
        routedViaWorker: true,
        statusCodes: [200, 400, 404, 502],
        samplePayload: {
          prompt: 'Verify RFC1918 egress guardrails and evaluate bandit arms',
          sdkId: 'google-genai-ts',
          policyMode: 'auto-ucb1',
          enabledTools: ['ssrf_validate', 'policy_audit'],
        },
      },
      {
        version: 'v10',
        method: 'POST',
        path: '/api/v10/openant/scan',
        access: 'read-write',
        summary: 'Run OpenAnt Stage 1->2 PoC Exploit Verification & Stage 3 SARIF 2.1.0 + auto-patch generator.',
        routedViaWorker: true,
        statusCodes: [200, 400, 403],
        samplePayload: { workspaceFilePath: 'src/engine/trustedUrl.ts' },
      },
      {
        version: 'v10',
        method: 'GET',
        path: '/api/v10/commercial/overview',
        access: 'read-only',
        summary: 'Tenant plan tier, monthly quota usage, RPM sliding-window state, and SHA-256 hashed API key metadata.',
        routedViaWorker: true,
        statusCodes: [200, 404],
      },
      {
        version: 'v10',
        method: 'GET',
        path: '/api/v10/benchmark',
        access: 'read-only',
        summary: 'Competitive parity benchmark matrix vs Knostic OpenAnt, Manus 2.0, Perplexity Enterprise, and LangGraph.',
        routedViaWorker: true,
        statusCodes: [200],
      },
      {
        version: 'v10',
        method: 'GET',
        path: '/metrics',
        access: 'read-only',
        summary: 'Prometheus text/plain 0.0.4 metrics endpoint for production SaaS scraping.',
        routedViaWorker: false,
        statusCodes: [200],
      },
    ],
  },
];

export function getAllApiEndpoints(versionFilter?: ApiVersionTag | 'all'): ApiEndpointSpec[] {
  if (!versionFilter || versionFilter === 'all') {
    return API_VERSION_CATALOG.flatMap((v) => v.endpoints);
  }
  return API_VERSION_CATALOG.find((v) => v.version === versionFilter)?.endpoints ?? [];
}

export function buildOpenApiSpec(trustedUrl: TrustedBaseUrlResult): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const versionEntry of API_VERSION_CATALOG) {
    for (const ep of versionEntry.endpoints) {
      const openApiPath = ep.path.replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
      if (!paths[openApiPath]) {
        paths[openApiPath] = {};
      }
      const methodKey = ep.method.toLowerCase();
      const responses: Record<string, unknown> = {};
      for (const code of ep.statusCodes) {
        responses[String(code)] = {
          description:
            code === 200
              ? 'Successful operation'
              : code === 201
                ? 'Resource created / dispatched'
                : code === 400
                  ? 'Validation or SSRF rejection error'
                  : code === 401
                    ? 'Invalid or revoked PavelAI API key (invalid_api_key)'
                    : code === 403
                      ? 'Policy gate, community license, or insufficient API key scope (insufficient_scope)'
                      : code === 404
                        ? 'Resource not found in tenant scope'
                        : code === 409
                          ? 'Integrity conflict (ON DELETE RESTRICT, transition guard, or idempotency mismatch)'
                          : code === 429
                            ? 'Commercial plan RPM rate limit exceeded'
                            : 'Upstream execution error',
        };
      }
      if (!responses['401']) {
        responses['401'] = { description: 'Invalid or revoked PavelAI API key when credentials are supplied' };
      }
      if (!responses['403']) {
        responses['403'] = { description: 'Insufficient API key scope (insufficient_scope) or policy denial' };
      }
      if (!responses['429']) {
        responses['429'] = { description: 'Tenant RPM sliding-window rate limit exceeded (rate_limit_exceeded)' };
      }

      const op: Record<string, unknown> = {
        tags: [`${versionEntry.version} - ${versionEntry.codename}`],
        summary: ep.summary,
        operationId: `${ep.version}_${methodKey}_${ep.path.replace(/[^a-zA-Z0-9]+/g, '_')}`,
        'x-pavelai-access': ep.access,
        'x-pavelai-worker-routed': ep.routedViaWorker,
        responses,
      };

      if (ep.method !== 'GET' && ep.samplePayload) {
        op.requestBody = {
          required: true,
          content: {
            'application/json': {
              example: ep.samplePayload,
            },
          },
        };
      }

      paths[openApiPath][methodKey] = op;
    }
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'PavelAI Studio All-in-One Embedded API (v1-v10) & MCP Worker Gateway',
      version: '10.0.0',
      description:
        'Unified RESTful + MCP 2024-11-05 specification per docs/API_V6.md. Uses single canonical trusted origin resolution without Host header trust.',
      license: { name: 'Apache-2.0' },
    },
    servers: [
      {
        url: trustedUrl.baseUrl,
        description: `Canonical trusted origin (${trustedUrl.source})`,
      },
    ],
    components: {
      securitySchemes: {
        BearerApiKey: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'pvl_live_...',
          description: 'Scoped commercial tenant API key (SHA-256 verified with timingSafeEqual; pins tenant scope automatically)',
        },
        ApiKeyHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Api-Key',
          description: 'Alternative header for scoped pvl_live_... tenant API key',
        },
        TenantHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Tenant-Id',
          description: 'Tenant isolation scope identifier for internal console sessions (pinned automatically when API key is used)',
        },
        IdempotencyHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Idempotency-Key',
          description: 'Optional idempotency key for deterministic replay protection',
        },
      },
    },
    security: [{ BearerApiKey: [] }, { ApiKeyHeader: [] }, { TenantHeader: [] }],
    paths,
  };
}
