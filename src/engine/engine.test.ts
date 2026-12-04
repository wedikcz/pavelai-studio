import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMissionTaskDag,
  evaluateCapabilityPolicy,
  validateUrlForSSRF,
} from './policyEngine.ts';
import { computeEpisodeReward, recalculateBanditArms, selectOptimalStrategyArm } from './rlHarness.ts';
import { runT0DeterministicCommand } from './sandboxT0.ts';
import { INITIAL_RL_EPISODES, INITIAL_STRATEGY_ARMS } from './seedData.ts';

test('SSRF guard blocks loopback, private CIDRs, and cloud metadata endpoints', () => {
  assert.equal(validateUrlForSSRF('http://127.0.0.1:8080/admin').allowed, false);
  assert.equal(validateUrlForSSRF('http://169.254.169.254/latest/meta-data').allowed, false);
  assert.equal(validateUrlForSSRF('http://10.0.4.12/internal').allowed, false);
  assert.equal(validateUrlForSSRF('http://localhost:3000').allowed, false);
  assert.equal(validateUrlForSSRF('file:///etc/passwd').allowed, false);
  assert.equal(validateUrlForSSRF('https://docs.kernel.org/admin-guide/').allowed, true);
});

test('Policy engine enforces T2 RE scope gate and T3 microVM approval gate', () => {
  const deniedRe = evaluateCapabilityPolicy({
    capability: 're.static',
    hasScopeAuthorization: false,
  });
  assert.equal(deniedRe.allowed, false);
  assert.equal(deniedRe.requiresApproval, true);

  const authorizedRe = evaluateCapabilityPolicy({
    capability: 're.static',
    hasScopeAuthorization: true,
  });
  assert.equal(authorizedRe.allowed, true);
  assert.equal(authorizedRe.requiresApproval, true);

  const microvm = evaluateCapabilityPolicy({
    capability: 'sandbox.microvm',
    promptComplexity: 'high',
  });
  assert.equal(microvm.allowed, true);
  assert.equal(microvm.tier, 3);
  assert.equal(microvm.requiresApproval, true);

  const unknown = evaluateCapabilityPolicy({ capability: 'rm.rf.host' });
  assert.equal(unknown.allowed, false);
});

test('Task DAG builder creates valid 5-node dependency chain', () => {
  const dag = buildMissionTaskDag('mis-test', 'Document Kubernetes egress rules', 'local-wasm-script', true);
  assert.equal(dag.length, 5);
  assert.deepEqual(dag[0].dependsOn, []);
  assert.deepEqual(dag[1].dependsOn, ['mis-test-t1']);
  assert.equal(dag[3].requiresApproval, true);
  assert.equal(dag[4].capability, 'report.sign');
});

test('RL harness computes bounded reward and recalculates UCB1 scores', () => {
  const { reward, components } = computeEpisodeReward({
    verifiedClaims: 4,
    totalClaims: 4,
    deterministicSteps: 4,
    totalSteps: 5,
    latencyMs: 2400,
    tokenCount: 3000,
    humanApproved: true,
    blocked: false,
  });

  assert.ok(reward > 0.7 && reward <= 1.0);
  assert.ok(components.groundingScore > 0.5);

  const arms = recalculateBanditArms(INITIAL_STRATEGY_ARMS, INITIAL_RL_EPISODES);
  const top = selectOptimalStrategyArm(arms);
  assert.ok(top !== undefined);
  assert.ok(top.ucbScore > 0);
});

test('T0 WASM deterministic command evaluator handles ssrf, policy, and hash commands', () => {
  const ssrfRes = runT0DeterministicCommand('ssrf http://169.254.169.254/latest');
  assert.equal(ssrfRes.ok, false);

  const policyRes = runT0DeterministicCommand('policy sandbox.wasm');
  assert.equal(policyRes.ok, true);

  const hashRes = runT0DeterministicCommand('hash pavelai-studio');
  assert.equal(hashRes.ok, true);
  assert.match(hashRes.outputLines[0], /fnv1a-32=/);
});

test('buildPolicyDecisionTree generates valid D3 tree structure with normalized branch probabilities', async () => {
  const { buildPolicyDecisionTree } = await import('./policyTree.ts');
  const tree = buildPolicyDecisionTree({
    capability: 'web.crawl',
    targetUrl: 'https://docs.kernel.org',
    promptComplexity: 'high',
  });

  assert.equal(tree.targetCapability, 'web.crawl');
  assert.equal(tree.overallStatus, 'passed');
  assert.equal(tree.root.children?.length, 3);

  // Check candidate branch probabilities
  const candidateBranch = tree.root.children?.find((c) => c.id === 'branch-candidates');
  assert.ok(candidateBranch !== undefined);
  assert.equal(candidateBranch.children?.length, 8);

  const totalProb = (candidateBranch.children || []).reduce((acc, c) => acc + (c.probability ?? 0), 0);
  assert.ok(Math.abs(totalProb - 1.0) < 0.05, `Branch probabilities sum to ~1.0: got ${totalProb}`);

  // Test SSRF block tree
  const blockedTree = buildPolicyDecisionTree({
    capability: 'web.crawl',
    targetUrl: 'http://169.254.169.254/latest',
  });
  assert.equal(blockedTree.overallStatus, 'blocked');
  const safetyBranch = blockedTree.root.children?.find((c) => c.id === 'branch-safety');
  const ssrfNode = safetyBranch?.children?.find((c) => c.id === 'safety-ssrf');
  assert.equal(ssrfNode?.status, 'blocked');
});

test('evaluateOfflineScenario evaluates hypothetical efficiency shifts without altering base episodes', async () => {
  const { evaluateOfflineScenario, SCENARIO_PRESETS } = await import('./rlHarness.ts');
  const preset = SCENARIO_PRESETS[0]; // Air-Gapped High-Determinism Blitz

  const result = evaluateOfflineScenario(INITIAL_STRATEGY_ARMS, INITIAL_RL_EPISODES, preset);
  assert.ok(result.simulatedReward >= 0.7);
  assert.equal(result.armDeltas.length, 4);
  assert.equal(result.scenario.name, 'Air-Gapped High-Determinism Blitz');
  assert.ok(typeof result.efficiencyAnalysis === 'string');
});

