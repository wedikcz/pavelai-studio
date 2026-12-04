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

test('StudioSqliteStore runs multi-agent handoff workflow with checkpoint recovery', () => {
  const store = new StudioSqliteStore(':memory:');
  const run = store.runSwarmHandoffWorkflow('tenant-redhat-sec', {
    swarmId: 'swm-doc-alpha',
    objective: 'Automate mTLS Certificate Rotation Documentation',
    simulateFailure: true,
  });

  assert.equal(run.status, 'completed');
  assert.equal(run.steps.length, 3);
  assert.equal(run.steps[1].attempts, 2);
  assert.match(run.artifact_markdown, /Automate mTLS Certificate Rotation Documentation/);
});
