import test from 'node:test';
import assert from 'node:assert/strict';
import { StudioHttpError, StudioSqliteStore } from './studioStore.ts';

test('StudioSqliteStore blocks deleting a swarm-member agent with 409 Conflict', () => {
  const store = new StudioSqliteStore(':memory:');

  assert.throws(
    () => store.deleteAgent('tenant-redhat-sec', 'agt-planner'),
    (err: unknown) =>
      err instanceof StudioHttpError &&
      err.statusCode === 409 &&
      err.code === 'agent_in_swarm'
  );

  // Unassigned standby agent can be deleted cleanly
  store.deleteAgent('tenant-redhat-sec', 'agt-standby');
  const overview = store.getOverview('tenant-redhat-sec');
  assert.equal(
    overview.agents.some((a) => a.id === 'agt-standby'),
    false
  );
});

test('StudioSqliteStore blocks deleting a swarm with active sessions and project with swarms (409)', () => {
  const store = new StudioSqliteStore(':memory:');

  assert.throws(
    () => store.deleteSwarm('tenant-redhat-sec', 'swm-doc-alpha'),
    (err: unknown) =>
      err instanceof StudioHttpError &&
      err.statusCode === 409 &&
      err.code === 'swarm_has_active_sessions'
  );

  assert.throws(
    () => store.deleteProject('tenant-redhat-sec', 'proj-zero-trust'),
    (err: unknown) =>
      err instanceof StudioHttpError &&
      err.statusCode === 409 &&
      err.code === 'project_has_swarms'
  );
});

test('StudioSqliteStore enforces tenant scoping on grounding sources and sweeps expired sessions', () => {
  const store = new StudioSqliteStore(':memory:');

  const sources = store.resolveProjectGrounding('tenant-redhat-sec', 'proj-zero-trust');
  assert.equal(sources.length, 2);

  assert.throws(
    () => store.resolveProjectGrounding('tenant-pavel-lab', 'proj-zero-trust'),
    (err: unknown) => err instanceof StudioHttpError && err.statusCode === 404
  );

  // getOverview sweeps ses-sec-stale automatically
  const overview = store.getOverview('tenant-redhat-sec');
  const stale = overview.sessions.find((s) => s.id === 'ses-sec-stale');
  assert.equal(stale?.status, 'expired');
});

test('StudioSqliteStore runs multi-agent handoff workflow with checkpoint recovery and reward_share attribution', () => {
  const store = new StudioSqliteStore(':memory:');
  const run = store.runSwarmHandoffWorkflow('tenant-redhat-sec', {
    swarmId: 'swm-doc-alpha',
    objective: 'Automate mTLS Certificate Rotation Documentation',
    simulateFailure: true,
  });

  assert.equal(run.status, 'completed');
  assert.equal(run.steps.length, 3);
  assert.equal(run.steps[1].attempts, 2);
  assert.ok(run.steps[0].reward_share > run.steps[1].reward_share);
  assert.match(run.artifact_markdown, /Automate mTLS Certificate Rotation Documentation/);
});

test('StudioSqliteStore persists tenant-scoped idempotency responses and blocks deleting swarms with completed sessions', () => {
  const store = new StudioSqliteStore(':memory:');
  store.saveIdempotentResponse('tenant-redhat-sec', 'idem-001', '/api/studio/handoff', 201, {
    runId: 'run-cached',
  });

  const hit = store.getIdempotentResponse<{ runId: string }>('tenant-redhat-sec', 'idem-001');
  assert.equal(hit?.endpoint, '/api/studio/handoff');
  assert.equal(hit?.body.runId, 'run-cached');
  assert.equal(store.getIdempotentResponse('tenant-pavel-lab', 'idem-001'), null);

  // Transition active session to completed and verify swarm deletion still raises 409 instead of SQLITE 500
  store.transitionSession('tenant-redhat-sec', 'ses-sec-live', 'completed');
  assert.throws(
    () => store.deleteSwarm('tenant-redhat-sec', 'swm-doc-alpha'),
    (err: unknown) => err instanceof StudioHttpError && err.statusCode === 409
  );
});

test('StudioSqliteStore manages commercial plans, SHA-256 hashed API keys with timingSafeEqual, and revocations', () => {
  const store = new StudioSqliteStore(':memory:');
  const updatedPlan = store.updateTenantPlan('tenant-pavel-lab', 'enterprise');
  assert.equal(updatedPlan.plan_tier, 'enterprise');
  assert.equal(updatedPlan.rpm_limit, 1200);

  const issued = store.createApiKey('tenant-redhat-sec', 'OpenAnt Pipeline Key', ['read', 'openant']);
  assert.ok(issued.plainTextKey.startsWith('pvl_live_'));

  // Plaintext token verifies cleanly and updates last_used_at
  const verified = store.verifyApiKey(issued.plainTextKey);
  assert.ok(verified);
  assert.equal(verified?.tenantId, 'tenant-redhat-sec');
  assert.equal(verified?.keyPrefix, issued.record.key_prefix);

  // Backup snapshot & overview never leak key_hash or raw secret
  const backup = store.exportBackupSnapshot();
  const serializedBackup = JSON.stringify(backup);
  assert.equal(serializedBackup.includes(issued.plainTextKey), false);
  assert.equal(serializedBackup.includes('key_hash'), false);

  // Revocation blocks subsequent verification immediately
  store.revokeApiKey('tenant-redhat-sec', issued.record.id);
  assert.equal(store.verifyApiKey(issued.plainTextKey), null);
});

test('StudioSqliteStore persists Ed25519 keypair and RL episodes across restarts while redacting private keys in backups', async () => {
  const os = await import('node:os');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pavelai-store-'));
  const dbFile = path.join(tmpDir, 'nested', 'studio.sqlite');

  try {
    const first = new StudioSqliteStore(dbFile);
    const kp1 = first.getOrCreateEd25519Keypair();
    first.saveRlEpisode(
      {
        id: 'ep-persist-01',
        missionId: 'mis-persist-1',
        missionTitle: 'Durable Restart Test',
        strategyArm: 'cache-first',
        stateHash: 'st:deadbeef',
        reward: 0.89,
        components: {
          groundingScore: 0.45,
          determinismBonus: 0.2,
          latencyPenalty: -0.05,
          costPenalty: -0.02,
          humanApprovalBonus: 0.1,
        },
        latencyMs: 1200,
        tokenCount: 1500,
        outcome: 'verified',
        createdAt: '2026-12-05T00:00:00Z',
      },
      'tenant-pavel-lab'
    );

    const backup = first.exportBackupSnapshot();
    const serialized = JSON.stringify(backup);
    assert.equal(serialized.includes('BEGIN PRIVATE KEY'), false);
    assert.equal(serialized.includes(kp1.privateKeyPem), false);

    // Reopen second instance pointing at the same SQLite file
    const second = new StudioSqliteStore(dbFile);
    const kp2 = second.getOrCreateEd25519Keypair();
    assert.equal(kp2.publicKeyFingerprint, kp1.publicKeyFingerprint);
    assert.equal(kp2.publicKeyPem, kp1.publicKeyPem);

    const restoredEpisodes = second.hydrateRlEpisodes([]);
    assert.equal(restoredEpisodes.length, 1);
    assert.equal(restoredEpisodes[0].id, 'ep-persist-01');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

