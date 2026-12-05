import test from 'node:test';
import assert from 'node:assert/strict';
import { StudioSqliteStore } from '../db/studioStore.ts';
import { recalculateBanditArms } from './rlHarness.ts';
import { INITIAL_BANDIT_ARMS, INITIAL_RL_EPISODES } from './seedData.ts';
import {
  buildSdkCodeSnippet,
  COPILOT_TOOL_REGISTRY,
  executeAutoRlCopilotCycle,
  OPEN_CALLING_SDKS,
  selectAutoRlCopilotPlan,
} from './copilotSdk.ts';

test('OPEN_CALLING_SDKS and COPILOT_TOOL_REGISTRY expose full Open Generative Calling SDKs and tool schemas', () => {
  assert.equal(OPEN_CALLING_SDKS.length, 5);
  assert.ok(OPEN_CALLING_SDKS.some((s) => s.id === 'google-genai-ts'));
  assert.ok(OPEN_CALLING_SDKS.some((s) => s.id === 'openai-ts'));
  assert.ok(OPEN_CALLING_SDKS.some((s) => s.id === 'openai-python'));
  assert.ok(OPEN_CALLING_SDKS.some((s) => s.id === 'mcp-streamable-sdk'));
  assert.ok(OPEN_CALLING_SDKS.some((s) => s.id === 'pavelai-fetch-v10'));

  assert.ok(COPILOT_TOOL_REGISTRY.length >= 6);
  for (const tool of COPILOT_TOOL_REGISTRY) {
    assert.equal(tool.parameters.type, 'object');
  }
});

test('selectAutoRlCopilotPlan respects UCB1, explore-uncertain, exploit-best, and deterministic-strict modes', () => {
  const arms = recalculateBanditArms(INITIAL_BANDIT_ARMS, INITIAL_RL_EPISODES);

  const strictPlan = selectAutoRlCopilotPlan({
    prompt: 'Audit kubernetes egress',
    policyMode: 'deterministic-strict',
    banditArms: arms,
  });
  assert.equal(strictPlan.strategyArm, 'cache-first');

  const explorePlan = selectAutoRlCopilotPlan({
    prompt: 'Inspect binary manifest',
    policyMode: 'explore-uncertain',
    banditArms: arms,
  });
  const minPulls = Math.min(...arms.filter((a) => a.enabled).map((a) => a.pulls));
  const chosenArmPulls = arms.find((a) => a.id === explorePlan.strategyArm)?.pulls;
  assert.equal(chosenArmPulls, minPulls);
});

test('buildSdkCodeSnippet pins canonical trusted baseUrl across all 5 SDK generators', () => {
  const trustedBase = 'https://studio.pavelai.oci.example';
  for (const sdk of OPEN_CALLING_SDKS) {
    const code = buildSdkCodeSnippet({
      sdkId: sdk.id,
      baseUrl: `${trustedBase}/`,
      tenantId: 'tenant-redhat-sec',
      projectId: 'proj-zero-trust',
      modelId: 'kimi-k3-code',
      prompt: 'Verify SSRF rules',
      enabledTools: ['ssrf_validate', 'policy_audit'],
      includeToolSchemas: true,
      includeIdempotencyKey: true,
      stream: false,
    });
    assert.ok(code.includes(trustedBase), `SDK ${sdk.id} must embed canonical baseUrl`);
    assert.ok(!code.includes('localhost:3000'), `SDK ${sdk.id} must not hardcode localhost when trustedBase provided`);
  }
});

test('executeAutoRlCopilotCycle executes tool calls via Worker, updates bandit arms, and blocks SSRF targets', () => {
  const store = new StudioSqliteStore(':memory:');
  const baseEpisodes = structuredClone(INITIAL_RL_EPISODES);
  const baseArms = recalculateBanditArms(INITIAL_BANDIT_ARMS, baseEpisodes);

  const run = executeAutoRlCopilotCycle(
    {
      prompt: 'Validate kernel docs URL and audit policy tree',
      sdkId: 'openai-ts',
      policyMode: 'auto-ucb1',
      preferredModelId: 'deepseek-r1-moe-hackops',
      enabledTools: ['ssrf_validate', 'policy_audit'],
      targetUrl: 'https://docs.kernel.org',
      tenantId: 'tenant-redhat-sec',
    },
    {
      studioStore: store,
      rlEpisodes: baseEpisodes,
      banditArms: baseArms,
      env: { PUBLIC_BASE_URL: 'https://copilot.pavelai.example' },
      publicKeyFingerprint: 'fp:ed25519:copilot',
    }
  );

  assert.equal(run.toolCalls.length, 2);
  assert.equal(run.toolCalls[0].ok, true);
  assert.equal(run.toolCalls[1].ok, true);
  assert.ok(run.autoRl.episode.reward > 0.7);
  assert.equal(run.autoRl.armPullsAfter, run.autoRl.armPullsBefore + 1);
  assert.equal(run.trustedBaseUrl, 'https://copilot.pavelai.example');
  assert.ok(run.generatedSdkCode.includes('https://copilot.pavelai.example/v1'));

  // Private metadata SSRF input must be blocked inside tool execution trace cleanly
  const blockedRun = executeAutoRlCopilotCycle(
    {
      prompt: 'Check cloud metadata endpoint',
      sdkId: 'pavelai-fetch-v10',
      policyMode: 'deterministic-strict',
      enabledTools: ['ssrf_validate'],
      targetUrl: 'http://169.254.169.254/latest/meta-data',
      tenantId: 'tenant-redhat-sec',
    },
    {
      studioStore: store,
      rlEpisodes: baseEpisodes,
      banditArms: baseArms,
      env: { PUBLIC_BASE_URL: 'https://copilot.pavelai.example' },
    }
  );
  assert.equal(blockedRun.toolCalls[0].ok, false);
  assert.equal(blockedRun.autoRl.episode.outcome, 'blocked');
  assert.equal(blockedRun.autoRl.episode.reward, 0.12);
});
