import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class StudioHttpError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface StudioAgent {
  id: string;
  tenant_id: string;
  name: string;
  role: string;
  model_name: string;
  status: string;
  last_heartbeat: string;
  created_at: string;
  swarms: Array<{ id: string; name: string; handoff_role: string; step_order: number }>;
}

export interface StudioSwarm {
  id: string;
  tenant_id: string;
  project_id: string;
  name: string;
  orchestration_mode: string;
  status: string;
  created_at: string;
  members: Array<{
    agent_id: string;
    agent_name: string;
    role: string;
    handoff_role: string;
    step_order: number;
    status: string;
  }>;
}

export interface StudioProject {
  id: string;
  tenant_id: string;
  name: string;
  description: string;
  created_at: string;
  source_count: number;
  swarm_count: number;
}

export interface StudioSession {
  id: string;
  tenant_id: string;
  project_id: string;
  swarm_id: string | null;
  lead_agent_id: string | null;
  title: string;
  status: 'active' | 'paused' | 'completed' | 'expired';
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface StudioGroundingSource {
  id: string;
  tenant_id: string;
  project_id: string;
  title: string;
  uri: string;
  snippet: string;
  content_hash: string;
  created_at: string;
}

export interface StudioWorkflowRun {
  id: string;
  tenant_id: string;
  project_id: string;
  swarm_id: string;
  session_id: string | null;
  objective: string;
  status: string;
  current_step: number;
  artifact_markdown: string;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  steps: Array<{
    id: string;
    step_index: number;
    agent_id: string;
    step_name: string;
    status: string;
    attempts: number;
    checkpoint_json: string;
    error_message: string | null;
  }>;
}

export interface StudioAuditLog {
  id: number;
  tenant_id: string;
  actor: string;
  severity: string;
  action: string;
  detail: string;
  created_at: string;
}

export interface StudioFollowupItem {
  rank: number;
  title: string;
  impact: 'Critical' | 'High' | 'Medium';
  status: 'Implemented' | 'Next';
  rationale: string;
}

export const STUDIO_FOLLOWUPS: StudioFollowupItem[] = [
  {
    rank: 1,
    title: 'Pre-Stream Grounding & Scoped DB Session Isolation',
    impact: 'Critical',
    status: 'Implemented',
    rationale:
      'Resolving X-Project-Id grounding sources inside the request DB transaction before yielding SSE chunks prevents closed-session crashes and guarantees citations reach the client in chunk #1.',
  },
  {
    rank: 2,
    title: 'ON DELETE RESTRICT + Explicit 409 Conflict Matrix',
    impact: 'Critical',
    status: 'Implemented',
    rationale:
      'Cascading deletes silently orphan swarm handoff chains and active sessions. Enforcing SQL RESTRICT + 409 responses protects agents in swarms, active sessions, and project grounding corpora.',
  },
  {
    rank: 3,
    title: 'Deterministic Session Lifecycle & TTL Sweeper',
    impact: 'High',
    status: 'Implemented',
    rationale:
      'Enforces explicit state machine transitions (active -> paused -> completed | expired) and sweeps stale sessions so long-lived swarm locks never permanently block team edits.',
  },
  {
    rank: 4,
    title: 'Strict Tenant-Scoped SQL Queries & Cross-Tenant 404 Guard',
    impact: 'Critical',
    status: 'Implemented',
    rationale:
      'Every project, agent, swarm, session, and /v1/chat/completions lookup filters by tenant_id to eliminate cross-tenant data leakage across shared gateway routes.',
  },
  {
    rank: 5,
    title: 'Step Checkpoint Replay & Fallback Agent Handoff',
    impact: 'High',
    status: 'Implemented',
    rationale:
      'Persisting checkpoint_json per workflow step lets documentation runs recover automatically via fallback agents without restarting upstream grounding.',
  },
  {
    rank: 6,
    title: 'RL Reward Attribution per Swarm Step (Credit Assignment)',
    impact: 'High',
    status: 'Next',
    rationale:
      'Extend episode rewards from mission-level aggregates to per-agent step contributions so the UCB1 router can optimize individual handoff roles.',
  },
  {
    rank: 7,
    title: 'Idempotency Keys on Gateway & Handoff Mutations',
    impact: 'Medium',
    status: 'Next',
    rationale:
      'Attach X-Idempotency-Key headers on /v1/chat/completions and /api/studio/handoff to prevent duplicate workflow runs on client retries.',
  },
];

export class StudioSqliteStore {
  private db: DatabaseSync;

  constructor(dbPath = ':memory:') {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    const schemaPath = path.resolve(__dirname, '../../orchestrator/schema.sql');
    const ddl = fs.readFileSync(schemaPath, 'utf8');
    this.db.exec(ddl);
    this.seedDefaults();
  }

  private now(): string {
    return new Date().toISOString();
  }

  private seedDefaults(): void {
    const existing = this.db
      .prepare('SELECT COUNT(*) as cnt FROM tenants')
      .get() as { cnt: number };
    if (existing.cnt > 0) return;

    const now = this.now();
    const futureExpiry = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const pastExpiry = new Date(Date.now() - 10 * 60 * 1000).toISOString();

    const insertTenant = this.db.prepare(
      'INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)'
    );
    insertTenant.run('tenant-redhat-sec', 'RedHat BAS Security Ops', now);
    insertTenant.run('tenant-pavel-lab', 'PavelAI Research Lab', now);

    const insertProject = this.db.prepare(
      'INSERT INTO projects (id, tenant_id, name, description, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    insertProject.run(
      'proj-zero-trust',
      'tenant-redhat-sec',
      'Zero-Trust Egress Architecture',
      'SSRF guardrails, Firecracker microVM egress allowlists, and Ed25519 provenance SOPs.',
      now
    );
    insertProject.run(
      'proj-kernel-re',
      'tenant-redhat-sec',
      'Supply-Chain Binary Audit',
      'Air-gapped T2 static ELF verification and YARA signature pipelines.',
      now
    );
    insertProject.run(
      'proj-lab-evals',
      'tenant-pavel-lab',
      'RL Strategy Evaluation Corpus',
      'Isolated tenant benchmark corpus for UCB1 routing.',
      now
    );

    const insertAgent = this.db.prepare(
      'INSERT INTO agents (id, tenant_id, name, role, model_name, status, last_heartbeat, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insertAgent.run(
      'agt-planner',
      'tenant-redhat-sec',
      'Atlas Planner',
      'orchestrator',
      'Qwen3.8-27B',
      'online',
      now,
      now
    );
    insertAgent.run(
      'agt-grounder',
      'tenant-redhat-sec',
      'Perplex Grounder',
      'researcher',
      'BGE-M3 + SearXNG',
      'online',
      now,
      now
    );
    insertAgent.run(
      'agt-verifier',
      'tenant-redhat-sec',
      'Sentinel Verifier',
      'verifier',
      'Nanbeige4.3-33B',
      'online',
      now,
      now
    );
    insertAgent.run(
      'agt-standby',
      'tenant-redhat-sec',
      'Standby Auditor',
      'auditor',
      'gpt-oss-20b',
      'standby',
      now,
      now
    );
    insertAgent.run(
      'agt-lab-solo',
      'tenant-pavel-lab',
      'Lab Synthesizer',
      'orchestrator',
      'DeepSeek V4.1 Flash',
      'online',
      now,
      now
    );

    const insertSwarm = this.db.prepare(
      'INSERT INTO swarms (id, tenant_id, project_id, name, orchestration_mode, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insertSwarm.run(
      'swm-doc-alpha',
      'tenant-redhat-sec',
      'proj-zero-trust',
      'DocSynthesis Alpha',
      'handoff-dag',
      'active',
      now
    );
    insertSwarm.run(
      'swm-lab-core',
      'tenant-pavel-lab',
      'proj-lab-evals',
      'Lab Eval Swarm',
      'handoff-dag',
      'active',
      now
    );

    const insertMember = this.db.prepare(
      'INSERT INTO swarm_members (swarm_id, agent_id, tenant_id, step_order, handoff_role) VALUES (?, ?, ?, ?, ?)'
    );
    insertMember.run('swm-doc-alpha', 'agt-planner', 'tenant-redhat-sec', 1, 'plan');
    insertMember.run('swm-doc-alpha', 'agt-grounder', 'tenant-redhat-sec', 2, 'ground');
    insertMember.run('swm-doc-alpha', 'agt-verifier', 'tenant-redhat-sec', 3, 'verify');
    insertMember.run('swm-lab-core', 'agt-lab-solo', 'tenant-pavel-lab', 1, 'synthesize');

    const insertSession = this.db.prepare(
      'INSERT INTO sessions (id, tenant_id, project_id, swarm_id, lead_agent_id, title, status, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insertSession.run(
      'ses-sec-live',
      'tenant-redhat-sec',
      'proj-zero-trust',
      'swm-doc-alpha',
      'agt-planner',
      'Egress Allowlist Runbook Session',
      'active',
      futureExpiry,
      now,
      now
    );
    insertSession.run(
      'ses-sec-stale',
      'tenant-redhat-sec',
      'proj-kernel-re',
      null,
      null,
      'Expired Legacy Audit Session',
      'active',
      pastExpiry,
      now,
      now
    );

    const insertSource = this.db.prepare(
      'INSERT INTO grounding_sources (id, tenant_id, project_id, title, uri, snippet, content_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insertSource.run(
      'src-ssrf-01',
      'tenant-redhat-sec',
      'proj-zero-trust',
      'Egress SSRF Guard Specification',
      'internal://docs/ssrf-guard',
      'DNS pre-resolution rejects RFC1918, loopback 127.0.0.0/8, and cloud metadata 169.254.169.254 on every HTTP redirect hop.',
      'sha256:9f82a10c',
      now
    );
    insertSource.run(
      'src-microvm-02',
      'tenant-redhat-sec',
      'proj-zero-trust',
      'Firecracker T3 Containment Profile',
      'internal://docs/microvm-t3',
      'Tier 3 microVM tasks pause at a mandatory human approval gate before spawning an egress-allowlisted guest.',
      'sha256:4b12e89d',
      now
    );
    insertSource.run(
      'src-re-03',
      'tenant-redhat-sec',
      'proj-kernel-re',
      'T2 Dual-Use RE Scope Gate',
      'internal://docs/re-scope',
      'Static ELF inspection requires explicit binary hash ownership attestation and air-gapped network="none".',
      'sha256:7d33c04f',
      now
    );
    insertSource.run(
      'src-lab-01',
      'tenant-pavel-lab',
      'proj-lab-evals',
      'UCB1 Strategy Bandit Policy',
      'internal://lab/ucb1-policy',
      'Exploration coefficient c=0.65 balances grounding reliability against sandbox execution latency.',
      'sha256:11ac45ef',
      now
    );

    this.logAudit(
      'tenant-redhat-sec',
      'system',
      'info',
      'studio.boot',
      'Initialized tenant-scoped SQLite store with ON DELETE RESTRICT foreign keys.'
    );
    this.logAudit(
      'tenant-pavel-lab',
      'system',
      'info',
      'studio.boot',
      'Initialized isolated research lab tenant workspace.'
    );
  }

  logAudit(
    tenantId: string,
    actor: string,
    severity: 'info' | 'warn' | 'error',
    action: string,
    detail: string
  ): void {
    this.db
      .prepare(
        'INSERT INTO audit_logs (tenant_id, actor, severity, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(tenantId, actor, severity, action, detail, this.now());
  }

  expireStaleSessions(tenantId: string): number {
    const now = this.now();
    const stale = this.db
      .prepare(
        "SELECT id, title FROM sessions WHERE tenant_id = ? AND status IN ('active', 'paused') AND expires_at < ?"
      )
      .all(tenantId, now) as Array<{ id: string; title: string }>;

    if (stale.length === 0) return 0;

    const updateStmt = this.db.prepare(
      "UPDATE sessions SET status = 'expired', updated_at = ? WHERE id = ? AND tenant_id = ?"
    );
    for (const row of stale) {
      updateStmt.run(now, row.id, tenantId);
      this.logAudit(
        tenantId,
        'session-sweeper',
        'info',
        'session.expired',
        `Auto-expired stale session ${row.id} (${row.title}).`
      );
    }
    return stale.length;
  }

  getOverview(tenantId: string) {
    this.expireStaleSessions(tenantId);

    const tenants = this.db
      .prepare('SELECT id, name, created_at FROM tenants ORDER BY name ASC')
      .all() as Array<{ id: string; name: string; created_at: string }>;

    const projects = this.db
      .prepare(
        `SELECT p.*,
          (SELECT COUNT(*) FROM grounding_sources gs WHERE gs.project_id = p.id AND gs.tenant_id = p.tenant_id) as source_count,
          (SELECT COUNT(*) FROM swarms s WHERE s.project_id = p.id AND s.tenant_id = p.tenant_id) as swarm_count
         FROM projects p
         WHERE p.tenant_id = ?
         ORDER BY p.created_at DESC`
      )
      .all(tenantId) as unknown as StudioProject[];

    const rawAgents = this.db
      .prepare('SELECT * FROM agents WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as Array<Omit<StudioAgent, 'swarms'>>;

    const memberStmt = this.db.prepare(
      `SELECT s.id, s.name, sm.handoff_role, sm.step_order
       FROM swarm_members sm
       JOIN swarms s ON s.id = sm.swarm_id
       WHERE sm.agent_id = ? AND sm.tenant_id = ?
       ORDER BY sm.step_order ASC`
    );

    const agents: StudioAgent[] = rawAgents.map((a) => ({
      ...a,
      swarms: memberStmt.all(a.id, tenantId) as StudioAgent['swarms'],
    }));

    const rawSwarms = this.db
      .prepare('SELECT * FROM swarms WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as Array<Omit<StudioSwarm, 'members'>>;

    const swarmMembersStmt = this.db.prepare(
      `SELECT a.id as agent_id, a.name as agent_name, a.role, sm.handoff_role, sm.step_order, a.status
       FROM swarm_members sm
       JOIN agents a ON a.id = sm.agent_id
       WHERE sm.swarm_id = ? AND sm.tenant_id = ?
       ORDER BY sm.step_order ASC`
    );

    const swarms: StudioSwarm[] = rawSwarms.map((s) => ({
      ...s,
      members: swarmMembersStmt.all(s.id, tenantId) as StudioSwarm['members'],
    }));

    const sessions = this.db
      .prepare('SELECT * FROM sessions WHERE tenant_id = ? ORDER BY updated_at DESC')
      .all(tenantId) as unknown as StudioSession[];

    const groundingSources = this.db
      .prepare('SELECT * FROM grounding_sources WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as unknown as StudioGroundingSource[];

    const rawRuns = this.db
      .prepare('SELECT * FROM workflow_runs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 12')
      .all(tenantId) as Array<Omit<StudioWorkflowRun, 'steps'>>;

    const stepStmt = this.db.prepare(
      'SELECT id, step_index, agent_id, step_name, status, attempts, checkpoint_json, error_message FROM workflow_steps WHERE run_id = ? AND tenant_id = ? ORDER BY step_index ASC'
    );

    const workflowRuns: StudioWorkflowRun[] = rawRuns.map((r) => ({
      ...r,
      steps: stepStmt.all(r.id, tenantId) as StudioWorkflowRun['steps'],
    }));

    const auditLogs = this.db
      .prepare('SELECT * FROM audit_logs WHERE tenant_id = ? ORDER BY id DESC LIMIT 40')
      .all(tenantId) as unknown as StudioAuditLog[];

    return {
      tenantId,
      tenants,
      projects,
      agents,
      swarms,
      sessions,
      groundingSources,
      workflowRuns,
      auditLogs,
      followups: STUDIO_FOLLOWUPS,
    };
  }

  createAgent(
    tenantId: string,
    input: { name: string; role: string; modelName: string }
  ): StudioAgent {
    const name = input.name.trim();
    const role = input.role.trim() || 'researcher';
    const modelName = input.modelName.trim() || 'Qwen3.8-27B';
    if (!name) {
      throw new StudioHttpError('Agent name is required.', 400, 'invalid_input');
    }

    const id = `agt-${crypto.randomBytes(3).toString('hex')}`;
    const now = this.now();
    this.db
      .prepare(
        'INSERT INTO agents (id, tenant_id, name, role, model_name, status, last_heartbeat, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(id, tenantId, name, role, modelName, 'online', now, now);

    this.logAudit(tenantId, 'operator', 'info', 'agent.created', `Created agent ${name} (${id}).`);
    return {
      id,
      tenant_id: tenantId,
      name,
      role,
      model_name: modelName,
      status: 'online',
      last_heartbeat: now,
      created_at: now,
      swarms: [],
    };
  }

  deleteAgent(tenantId: string, agentId: string): void {
    const agent = this.db
      .prepare('SELECT id, name FROM agents WHERE id = ? AND tenant_id = ?')
      .get(agentId, tenantId) as { id: string; name: string } | undefined;

    if (!agent) {
      throw new StudioHttpError(
        `Agent "${agentId}" not found in tenant "${tenantId}".`,
        404,
        'not_found'
      );
    }

    const swarms = this.db
      .prepare(
        `SELECT s.id, s.name FROM swarm_members sm
         JOIN swarms s ON s.id = sm.swarm_id
         WHERE sm.agent_id = ? AND sm.tenant_id = ?`
      )
      .all(agentId, tenantId) as Array<{ id: string; name: string }>;

    if (swarms.length > 0) {
      const swarmList = swarms.map((s) => `${s.name} (${s.id})`).join(', ');
      this.logAudit(
        tenantId,
        'policy-guard',
        'warn',
        'agent.delete_blocked_409',
        `Blocked deletion of agent ${agent.name}: active member of ${swarmList}.`
      );
      throw new StudioHttpError(
        `Cannot delete agent "${agent.name}": active member of swarm(s) ${swarmList}. Remove the agent from all swarms first.`,
        409,
        'agent_in_swarm'
      );
    }

    const activeSessions = this.db
      .prepare(
        "SELECT id FROM sessions WHERE lead_agent_id = ? AND tenant_id = ? AND status IN ('active', 'paused')"
      )
      .all(agentId, tenantId) as Array<{ id: string }>;

    if (activeSessions.length > 0) {
      throw new StudioHttpError(
        `Cannot delete agent "${agent.name}": assigned to ${activeSessions.length} active session(s).`,
        409,
        'agent_in_active_session'
      );
    }

    const activeSteps = this.db
      .prepare(
        "SELECT id FROM workflow_steps WHERE agent_id = ? AND tenant_id = ? AND status IN ('pending', 'running')"
      )
      .all(agentId, tenantId) as Array<{ id: string }>;

    if (activeSteps.length > 0) {
      throw new StudioHttpError(
        `Cannot delete agent "${agent.name}": referenced by ${activeSteps.length} in-flight workflow step(s).`,
        409,
        'agent_in_workflow'
      );
    }

    // Also block if historical workflow_steps reference this agent (SQL RESTRICT protection)
    const historicalSteps = this.db
      .prepare('SELECT id FROM workflow_steps WHERE agent_id = ? AND tenant_id = ? LIMIT 1')
      .all(agentId, tenantId) as Array<{ id: string }>;
    if (historicalSteps.length > 0) {
      throw new StudioHttpError(
        `Cannot delete agent "${agent.name}": referenced by immutable workflow provenance audit history.`,
        409,
        'agent_has_provenance'
      );
    }

    this.db.prepare('DELETE FROM agents WHERE id = ? AND tenant_id = ?').run(agentId, tenantId);
    this.logAudit(tenantId, 'operator', 'info', 'agent.deleted', `Deleted unassigned agent ${agent.name} (${agentId}).`);
  }

  removeAgentFromSwarm(tenantId: string, swarmId: string, agentId: string): void {
    const swarm = this.db
      .prepare('SELECT id, name FROM swarms WHERE id = ? AND tenant_id = ?')
      .get(swarmId, tenantId) as { id: string; name: string } | undefined;
    if (!swarm) {
      throw new StudioHttpError(`Swarm "${swarmId}" not found.`, 404, 'not_found');
    }

    const members = this.db
      .prepare('SELECT agent_id FROM swarm_members WHERE swarm_id = ? AND tenant_id = ?')
      .all(swarmId, tenantId) as Array<{ agent_id: string }>;

    if (!members.some((m) => m.agent_id === agentId)) {
      throw new StudioHttpError(`Agent "${agentId}" is not a member of swarm "${swarm.name}".`, 404, 'not_found');
    }

    const activeSessions = this.db
      .prepare(
        "SELECT id FROM sessions WHERE swarm_id = ? AND tenant_id = ? AND status IN ('active', 'paused')"
      )
      .all(swarmId, tenantId) as Array<{ id: string }>;

    if (members.length <= 1 && activeSessions.length > 0) {
      throw new StudioHttpError(
        `Cannot remove the last agent from swarm "${swarm.name}" while ${activeSessions.length} active session(s) depend on it.`,
        409,
        'swarm_last_member_active_session'
      );
    }

    this.db
      .prepare('DELETE FROM swarm_members WHERE swarm_id = ? AND agent_id = ? AND tenant_id = ?')
      .run(swarmId, agentId, tenantId);

    this.logAudit(
      tenantId,
      'operator',
      'info',
      'swarm.member_removed',
      `Removed agent ${agentId} from swarm ${swarm.name}.`
    );
  }

  deleteSwarm(tenantId: string, swarmId: string): void {
    const swarm = this.db
      .prepare('SELECT id, name FROM swarms WHERE id = ? AND tenant_id = ?')
      .get(swarmId, tenantId) as { id: string; name: string } | undefined;
    if (!swarm) {
      throw new StudioHttpError(`Swarm "${swarmId}" not found.`, 404, 'not_found');
    }

    const activeSessions = this.db
      .prepare(
        "SELECT id FROM sessions WHERE swarm_id = ? AND tenant_id = ? AND status IN ('active', 'paused')"
      )
      .all(swarmId, tenantId) as Array<{ id: string }>;

    if (activeSessions.length > 0) {
      throw new StudioHttpError(
        `Cannot delete swarm "${swarm.name}": bound to ${activeSessions.length} active session(s).`,
        409,
        'swarm_has_active_sessions'
      );
    }

    const runs = this.db
      .prepare('SELECT id FROM workflow_runs WHERE swarm_id = ? AND tenant_id = ? LIMIT 1')
      .all(swarmId, tenantId) as Array<{ id: string }>;

    if (runs.length > 0) {
      throw new StudioHttpError(
        `Cannot delete swarm "${swarm.name}": referenced by completed/active workflow provenance runs.`,
        409,
        'swarm_has_runs'
      );
    }

    this.db
      .prepare('DELETE FROM swarm_members WHERE swarm_id = ? AND tenant_id = ?')
      .run(swarmId, tenantId);
    this.db
      .prepare('DELETE FROM swarms WHERE id = ? AND tenant_id = ?')
      .run(swarmId, tenantId);

    this.logAudit(tenantId, 'operator', 'info', 'swarm.deleted', `Deleted swarm ${swarm.name} (${swarmId}).`);
  }

  deleteProject(tenantId: string, projectId: string): void {
    const project = this.db
      .prepare('SELECT id, name FROM projects WHERE id = ? AND tenant_id = ?')
      .get(projectId, tenantId) as { id: string; name: string } | undefined;
    if (!project) {
      throw new StudioHttpError(`Project "${projectId}" not found.`, 404, 'not_found');
    }

    const swarms = this.db
      .prepare('SELECT id FROM swarms WHERE project_id = ? AND tenant_id = ?')
      .all(projectId, tenantId) as Array<{ id: string }>;
    if (swarms.length > 0) {
      throw new StudioHttpError(
        `Cannot delete project "${project.name}": owns ${swarms.length} active swarm(s).`,
        409,
        'project_has_swarms'
      );
    }

    const sources = this.db
      .prepare('SELECT id FROM grounding_sources WHERE project_id = ? AND tenant_id = ?')
      .all(projectId, tenantId) as Array<{ id: string }>;
    if (sources.length > 0) {
      throw new StudioHttpError(
        `Cannot delete project "${project.name}": holds ${sources.length} grounding source(s).`,
        409,
        'project_has_sources'
      );
    }

    this.db
      .prepare('DELETE FROM projects WHERE id = ? AND tenant_id = ?')
      .run(projectId, tenantId);
  }

  transitionSession(
    tenantId: string,
    sessionId: string,
    nextStatus: 'active' | 'paused' | 'completed' | 'expired'
  ): StudioSession {
    const ses = this.db
      .prepare('SELECT * FROM sessions WHERE id = ? AND tenant_id = ?')
      .get(sessionId, tenantId) as StudioSession | undefined;
    if (!ses) {
      throw new StudioHttpError(`Session "${sessionId}" not found.`, 404, 'not_found');
    }

    if (ses.status === 'completed' || ses.status === 'expired') {
      throw new StudioHttpError(
        `Cannot transition terminal session "${sessionId}" from "${ses.status}" to "${nextStatus}".`,
        409,
        'invalid_session_transition'
      );
    }

    const now = this.now();
    this.db
      .prepare('UPDATE sessions SET status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?')
      .run(nextStatus, now, sessionId, tenantId);

    this.logAudit(
      tenantId,
      'operator',
      'info',
      'session.transition',
      `Session ${sessionId} transitioned ${ses.status} -> ${nextStatus}.`
    );

    return { ...ses, status: nextStatus, updated_at: now };
  }

  /**
   * Executes strictly BEFORE SSE streaming starts so DB lookup finishes cleanly
   * and enforces tenant isolation on X-Project-Id.
   */
  resolveProjectGrounding(tenantId: string, projectId: string): StudioGroundingSource[] {
    const project = this.db
      .prepare('SELECT id FROM projects WHERE id = ? AND tenant_id = ?')
      .get(projectId, tenantId) as { id: string } | undefined;

    if (!project) {
      throw new StudioHttpError(
        `Project "${projectId}" does not exist or belongs to another tenant.`,
        404,
        'project_not_found'
      );
    }

    return this.db
      .prepare(
        'SELECT * FROM grounding_sources WHERE project_id = ? AND tenant_id = ? ORDER BY created_at DESC'
      )
      .all(projectId, tenantId) as unknown as StudioGroundingSource[];
  }

  runSwarmHandoffWorkflow(
    tenantId: string,
    input: {
      swarmId: string;
      objective: string;
      simulateFailure?: boolean;
    }
  ): StudioWorkflowRun {
    const objective = input.objective.trim();
    if (!objective) {
      throw new StudioHttpError('Workflow objective is required.', 400, 'invalid_input');
    }

    const swarm = this.db
      .prepare('SELECT * FROM swarms WHERE id = ? AND tenant_id = ?')
      .get(input.swarmId, tenantId) as
      | { id: string; project_id: string; name: string }
      | undefined;

    if (!swarm) {
      throw new StudioHttpError(`Swarm "${input.swarmId}" not found.`, 404, 'not_found');
    }

    const members = this.db
      .prepare(
        `SELECT a.id as agent_id, a.name as agent_name, sm.handoff_role, sm.step_order
         FROM swarm_members sm
         JOIN agents a ON a.id = sm.agent_id
         WHERE sm.swarm_id = ? AND sm.tenant_id = ?
         ORDER BY sm.step_order ASC`
      )
      .all(swarm.id, tenantId) as Array<{
      agent_id: string;
      agent_name: string;
      handoff_role: string;
      step_order: number;
    }>;

    if (members.length === 0) {
      throw new StudioHttpError(
        `Swarm "${swarm.name}" has zero assigned agents.`,
        409,
        'empty_swarm'
      );
    }

    const runId = `run-${crypto.randomBytes(3).toString('hex')}`;
    const now = this.now();

    this.db
      .prepare(
        `INSERT INTO workflow_runs
         (id, tenant_id, project_id, swarm_id, session_id, objective, status, current_step, artifact_markdown, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, 'running', 0, '', ?, ?)`
      )
      .run(runId, tenantId, swarm.project_id, swarm.id, objective, now, now);

    const sources = this.resolveProjectGrounding(tenantId, swarm.project_id);
    const sections: string[] = [];
    const steps: StudioWorkflowRun['steps'] = [];

    const insertStep = this.db.prepare(
      `INSERT INTO workflow_steps
       (id, run_id, tenant_id, step_index, agent_id, step_name, status, attempts, checkpoint_json, error_message, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    members.forEach((member, idx) => {
      const stepIndex = idx + 1;
      const stepId = `${runId}-s${stepIndex}`;
      const recovered = Boolean(input.simulateFailure && idx === 1);
      const attempts = recovered ? 2 : 1;
      const stepName = `${member.handoff_role} (${member.agent_name})`;

      const summary =
        idx === 0
          ? `Decomposed objective "${objective}" across ${members.length} handoff stages.`
          : idx === 1
            ? `Grounded ${sources.length} project source(s)${recovered ? ' after automatic retry recovery' : ''}.`
            : `Verified provenance spans and signed workflow specification.`;

      sections.push(`## ${stepIndex}. ${stepName}\n${summary}`);
      const checkpointJson = JSON.stringify({
        stepIndex,
        handoffFrom: idx > 0 ? members[idx - 1].agent_id : null,
        agentId: member.agent_id,
        recovered,
        sourceCount: sources.length,
      });

      insertStep.run(
        stepId,
        runId,
        tenantId,
        stepIndex,
        member.agent_id,
        stepName,
        'completed',
        attempts,
        checkpointJson,
        recovered ? 'Recovered from transient step timeout on attempt 1' : null,
        this.now()
      );

      steps.push({
        id: stepId,
        step_index: stepIndex,
        agent_id: member.agent_id,
        step_name: stepName,
        status: 'completed',
        attempts,
        checkpoint_json: checkpointJson,
        error_message: recovered ? 'Recovered from transient step timeout on attempt 1' : null,
      });
    });

    const artifactMarkdown = `# ${objective}\n\n${sections.join('\n\n')}`;
    const updated = this.now();
    this.db
      .prepare(
        "UPDATE workflow_runs SET status = 'completed', current_step = ?, artifact_markdown = ?, updated_at = ? WHERE id = ?"
      )
      .run(members.length, artifactMarkdown, updated, runId);

    this.logAudit(
      tenantId,
      swarm.name,
      input.simulateFailure ? 'warn' : 'info',
      'handoff.completed',
      `Workflow ${runId} finished ${members.length} handoff steps${input.simulateFailure ? ' with step recovery' : ''}.`
    );

    return {
      id: runId,
      tenant_id: tenantId,
      project_id: swarm.project_id,
      swarm_id: swarm.id,
      session_id: null,
      objective,
      status: 'completed',
      current_step: members.length,
      artifact_markdown: artifactMarkdown,
      error_message: null,
      created_at: now,
      updated_at: updated,
      steps,
    };
  }
}
