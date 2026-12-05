import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OPENANT_SAMPLE_TARGETS,
  runOpenAntPipeline,
} from './openAntSecurity.ts';
import { resolveSafeWorkspaceFile } from './workspaceFs.ts';
import { checkTenantRateLimit, COMPETITOR_BENCHMARK_ROWS, formatPrometheusMetrics } from './commercialEngine.ts';
import { StudioSqliteStore } from '../db/studioStore.ts';
import { handleMcpJsonRpc } from './workerRouter.ts';

test('OpenAnt 3-Stage verifier detects confirmed exploits in vulnerable Express API and exports valid SARIF 2.1.0', () => {
  const vulnPreset = OPENANT_SAMPLE_TARGETS.find((p) => p.id === 'vuln-express-webhook')!;
  const scan = runOpenAntPipeline({
    sourceCode: vulnPreset.sourceCode,
    targetName: vulnPreset.filename,
    language: vulnPreset.language,
  });

  assert.ok(scan.metrics.stage1Candidates >= 3);
  assert.ok(scan.metrics.confirmedExploitable >= 3);
  assert.equal(scan.metrics.mitigatedFalsePositives, 0);
  const runs = (scan.sarifReport.runs as Array<{ results: unknown[] }>);
  assert.equal(scan.sarifReport.version, '2.1.0');
  assert.ok(runs[0].results.length >= 3);
});

test('OpenAnt Stage 2 eliminates 100% false positives on hardened PavelAI guards', () => {
  const hardenedPreset = OPENANT_SAMPLE_TARGETS.find((p) => p.id === 'hardened-pavelai-defense')!;
  const scan = runOpenAntPipeline({
    sourceCode: hardenedPreset.sourceCode,
    targetName: hardenedPreset.filename,
    language: hardenedPreset.language,
  });

  assert.ok(scan.metrics.stage1Candidates >= 2);
  assert.equal(scan.metrics.confirmedExploitable, 0);
  assert.equal(scan.metrics.mitigatedFalsePositives, scan.metrics.stage1Candidates);
  assert.equal(scan.metrics.fpReductionPct, 100);
});

test('resolveSafeWorkspaceFile enforces allowlist and blocks path traversal or .env access', () => {
  const good = resolveSafeWorkspaceFile('src/engine/trustedUrl.ts');
  assert.equal(good.allowed, true);
  assert.ok((good.content || '').includes('resolveTrustedPublicBaseUrl'));

  const traversal = resolveSafeWorkspaceFile('../../.env');
  assert.equal(traversal.allowed, false);

  const envBypass = resolveSafeWorkspaceFile('.env');
  assert.equal(envBypass.allowed, false);
});

test('MCP tools/call openant_audit routes through Universal Worker and persists scan', () => {
  const store = new StudioSqliteStore(':memory:');
  const rpc = handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 77,
      method: 'tools/call',
      params: {
        name: 'openant_audit',
        arguments: { workspaceFilePath: 'src/engine/trustedUrl.ts' },
      },
    },
    'tenant-redhat-sec',
    { studioStore: store, resolveWorkspaceFile: resolveSafeWorkspaceFile }
  );

  assert.equal(rpc.status, 200);
  const resObj = rpc.payload.result as { isError: boolean; structuredContent: { executedTool: string } };
  assert.equal(resObj.isError, false);
  assert.equal(resObj.structuredContent.executedTool, 'openant_audit');

  const overview = store.getCommercialOverview('tenant-redhat-sec');
  assert.ok(overview.recentScans.length >= 1);
});

test('Commercial engine rate limiter, benchmark matrix, and Prometheus formatter work accurately', () => {
  const r1 = checkTenantRateLimit('tenant-test-burst', 2);
  const r2 = checkTenantRateLimit('tenant-test-burst', 2);
  const r3 = checkTenantRateLimit('tenant-test-burst', 2);
  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);

  assert.ok(COMPETITOR_BENCHMARK_ROWS.length >= 10);
  const prom = formatPrometheusMetrics({
    uptimeSeconds: 120,
    httpRequestsTotal: 42,
    workerDispatchesTotal: 15,
    rlEpisodesTotal: 8,
    missionsTotal: 4,
    documentsTotal: 3,
    openAntScansTotal: 2,
    openAntConfirmedTotal: 3,
    foreignKeysEnforced: true,
    apiKeysActiveTotal: 1,
  });
  assert.match(prom, /pavelai_http_requests_total 42/);
  assert.match(prom, /pavelai_sqlite_foreign_keys_enforced 1/);
});

test('OpenAPI 3.1.0 spec documents BearerApiKey, ApiKeyHeader, and 401/403/429 status codes', async () => {
  const { buildOpenApiSpec } = await import('./apiCatalog.ts');
  const spec = buildOpenApiSpec({
    baseUrl: 'https://studio.pavelai.example',
    origin: 'https://studio.pavelai.example',
    source: 'PUBLIC_BASE_URL',
    trusted: true,
    isHttps: true,
    warnings: [],
  });
  const components = spec.components as { securitySchemes: Record<string, unknown> };
  assert.ok(components.securitySchemes.BearerApiKey);
  assert.ok(components.securitySchemes.ApiKeyHeader);
  const paths = spec.paths as Record<string, { post?: { responses: Record<string, unknown> } }>;
  const openAntOp = paths['/api/v10/openant/scan']?.post;
  assert.ok(openAntOp?.responses['401']);
  assert.ok(openAntOp?.responses['403']);
  assert.ok(openAntOp?.responses['429']);
});
