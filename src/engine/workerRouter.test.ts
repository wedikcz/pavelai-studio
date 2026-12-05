import test from 'node:test';
import assert from 'node:assert/strict';
import { StudioSqliteStore } from '../db/studioStore.ts';
import {
  buildCanonicalServiceUrls,
  buildPairingCommand,
  resolveTrustedPublicBaseUrl,
} from './trustedUrl.ts';
import { classifyWorkerIntent, FRONTIER_OMNI_MODELS } from './frontierModels.ts';
import { API_VERSION_CATALOG, buildOpenApiSpec } from './apiCatalog.ts';
import { dispatchWorkerTask, handleMcpJsonRpc, MCP_TOOLS } from './workerRouter.ts';

test('resolveTrustedPublicBaseUrl prioritizes PUBLIC_BASE_URL over APP_URL and ignores untrusted schemes', () => {
  const res1 = resolveTrustedPublicBaseUrl({
    PUBLIC_BASE_URL: 'https://user:secret@studio.pavelai.dev:8443/prefix/?foo=bar#hash',
    APP_URL: 'https://cloudrun.example.app',
    PORT: 3000,
  });
  assert.equal(res1.baseUrl, 'https://studio.pavelai.dev:8443/prefix');
  assert.equal(res1.source, 'PUBLIC_BASE_URL');
  assert.equal(res1.trusted, true);
  assert.equal(res1.isHttps, true);

  const res2 = resolveTrustedPublicBaseUrl({
    PUBLIC_BASE_URL: 'javascript:alert(1)',
    APP_URL: 'https://ais-dev.run.app/',
    PORT: 3000,
  });
  assert.equal(res2.baseUrl, 'https://ais-dev.run.app');
  assert.equal(res2.source, 'APP_URL');
  assert.ok(res2.warnings.length >= 1);

  const res3 = resolveTrustedPublicBaseUrl({
    PUBLIC_BASE_URL: 'MY_PUBLIC_BASE_URL',
    APP_URL: 'MY_APP_URL',
    PORT: 3000,
  });
  assert.equal(res3.baseUrl, 'http://localhost:3000');
  assert.equal(res3.source, 'loopback-default');
  assert.equal(res3.trusted, false);

  const urls = buildCanonicalServiceUrls(res1.baseUrl);
  assert.equal(urls.mcpUrl, 'https://studio.pavelai.dev:8443/prefix/mcp');
  assert.equal(urls.wsUrl, 'wss://studio.pavelai.dev:8443/prefix/ws');

  const pairing = buildPairingCommand(res1.baseUrl, 'tenant-sec');
  assert.ok(pairing.curlCommand.includes('https://studio.pavelai.dev:8443/prefix/api/v6/meta'));
  assert.ok(pairing.mcpConfigJson.includes('https://studio.pavelai.dev:8443/prefix/mcp'));
});

test('FRONTIER_OMNI_MODELS exposes all 6 requested models with shared NetITHackAIOps + MCP capabilities', () => {
  const ids = FRONTIER_OMNI_MODELS.map((m) => m.id);
  assert.deepEqual(ids, [
    'deepseek-r1-moe-hackops',
    'kimi-k3-code',
    'gemini-4-hydrogen',
    'gemini-4-neon',
    'manus-2.0-max',
    'muse-amber',
  ]);

  for (const model of FRONTIER_OMNI_MODELS) {
    assert.equal(model.universalCapabilities.mcpNativeCalling, true);
    assert.equal(model.universalCapabilities.workerAlwaysRouted, true);
    assert.equal(model.universalCapabilities.netItHackAiOpsThinking, true);
    assert.deepEqual(model.universalCapabilities.supportedApiVersions, [
      'v1',
      'v2',
      'v3',
      'v4',
      'v5',
      'v6',
      'v7',
      'v8',
      'v9',
      'v10',
    ]);
  }

  assert.equal(
    classifyWorkerIntent('Audit SSRF RFC1918 egress firewall rules').recommendedModel.id,
    'deepseek-r1-moe-hackops'
  );
  assert.equal(
    classifyWorkerIntent('Refactor SQLite TypeScript migration AST').recommendedModel.id,
    'kimi-k3-code'
  );
  assert.equal(
    classifyWorkerIntent('Coordinate multi-agent swarm handoff DAG').recommendedModel.id,
    'manus-2.0-max'
  );
});

test('API catalog spans v1 through v10 and builds valid OpenAPI 3.1.0 spec bound to canonical origin', () => {
  const versions = API_VERSION_CATALOG.map((v) => v.version);
  assert.deepEqual(versions, ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9', 'v10']);

  const trusted = resolveTrustedPublicBaseUrl({
    PUBLIC_BASE_URL: 'https://api.pavelai.org',
  });
  const spec = buildOpenApiSpec(trusted) as {
    openapi: string;
    servers: Array<{ url: string }>;
    paths: Record<string, unknown>;
  };
  assert.equal(spec.openapi, '3.1.0');
  assert.equal(spec.servers[0].url, 'https://api.pavelai.org');
  assert.ok('/api/v6/meta' in spec.paths);
  assert.ok('/api/v10/manifest' in spec.paths);
  assert.ok('/v1/chat/completions' in spec.paths);
  assert.ok('/mcp' in spec.paths);
});

test('Universal Worker and MCP Server route tool calls cleanly and block SSRF attempts before execution', () => {
  const store = new StudioSqliteStore(':memory:');
  const ctx = {
    studioStore: store,
    env: { PUBLIC_BASE_URL: 'https://trusted.oci.example.com' },
    publicKeyFingerprint: 'fp:ed25519:testkey',
  };

  // 1. Initialize & list tools via MCP JSON-RPC 2.0
  const initRes = handleMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' }, 'tenant-redhat-sec', ctx);
  assert.equal(initRes.status, 200);
  assert.equal(
    (initRes.payload.result as { serverInfo: { trustedBaseUrl: string } }).serverInfo.trustedBaseUrl,
    'https://trusted.oci.example.com'
  );

  const listRes = handleMcpJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, 'tenant-redhat-sec', ctx);
  assert.equal((listRes.payload.result as { tools: unknown[] }).tools.length, MCP_TOOLS.length);

  // 2. SSRF block via Worker dispatch
  const ssrfBlocked = dispatchWorkerTask(
    {
      objective: 'Fetch cloud metadata endpoint',
      arguments: { targetUrl: 'http://169.254.169.254/latest/meta-data' },
      tenantId: 'tenant-redhat-sec',
      source: 'mcp',
    },
    ctx
  );
  assert.equal(ssrfBlocked.allowed, false);
  assert.equal(ssrfBlocked.statusCode, 400);

  // 3. Valid MCP tools/call routes through Worker -> Studio Handoff DAG
  const mcpHandoff = handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'studio_handoff',
        arguments: { swarmId: 'swm-doc-alpha', objective: 'Generate hardened egress SOP' },
      },
    },
    'tenant-redhat-sec',
    ctx
  );
  assert.equal(mcpHandoff.status, 200);
  const structured = (mcpHandoff.payload.result as { structuredContent: { allowed: boolean; statusCode: number } })
    .structuredContent;
  assert.equal(structured.allowed, true);
  assert.equal(structured.statusCode, 201);

  // 4. MCP resource read returns trusted origin info
  const resourceRead = handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'pavelai://origin/trusted' },
    },
    'tenant-redhat-sec',
    ctx
  );
  assert.equal(resourceRead.status, 200);
  const text = (resourceRead.payload.result as { contents: Array<{ text: string }> }).contents[0].text;
  assert.ok(text.includes('https://trusted.oci.example.com'));
});
