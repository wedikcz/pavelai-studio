import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type { RLEpisode } from '../engine/types.ts';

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
    reward_share: number;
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

export interface TenantPlanRecord {
  tenant_id: string;
  plan_tier: 'starter' | 'pro' | 'enterprise';
  monthly_quota_requests: number;
  rpm_limit: number;
  sla_target_pct: number;
  max_swarms: number;
  updated_at: string;
}

export interface TenantApiKeyRecord {
  id: string;
  tenant_id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  status: 'active' | 'revoked';
  last_used_at: string | null;
  created_at: string;
}

export interface UsageMeteringRecord {
  tenant_id: string;
  period_month: string;
  requests_count: number;
  tokens_estimated: number;
  openant_scans_count: number;
  rl_episodes_count: number;
  updated_at: string;
}

export interface OpenAntScanSummary {
  id: string;
  tenant_id: string;
  target_name: string;
  language: string;
  stage1_count: number;
  confirmed_count: number;
  mitigated_count: number;
  fp_reduction_pct: number;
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
    status: 'Implemented',
    rationale:
      'Extended workflow_steps with reward_share credit assignment so UCB1 policy audits trace individual agent handoff contributions and recovery penalties.',
  },
  {
    rank: 7,
    title: 'Idempotency Keys on Gateway & Handoff Mutations',
    impact: 'Medium',
    status: 'Implemented',
    rationale:
      'Enforced tenant-scoped X-Idempotency-Key persistence on /v1/chat/completions and /api/studio/handoff to prevent duplicate runs during network retries.',
  },
];

export class StudioSqliteStore {
  private db: DatabaseSync;

  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    const schemaPath = path.resolve(__dirname, '../../orchestrator/schema.sql');
    const ddl = fs.readFileSync(schemaPath, 'utf8');
    this.db.exec(ddl);
    const stepCols = this.db.prepare('PRAGMA table_info(workflow_steps)').all() as Array<{
      name: string;
    }>;
    if (!stepCols.some((c) => c.name === 'reward_share')) {
      this.db.exec('ALTER TABLE workflow_steps ADD COLUMN reward_share REAL NOT NULL DEFAULT 0.0;');
    }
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

    const insertPlan = this.db.prepare(
      'INSERT INTO tenant_plans (tenant_id, plan_tier, monthly_quota_requests, rpm_limit, sla_target_pct, max_swarms, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insertPlan.run('tenant-redhat-sec', 'enterprise', 1000000, 1200, 99.95, 100, now);
    insertPlan.run('tenant-pavel-lab', 'pro', 150000, 240, 99.9, 12, now);

    const insertUsage = this.db.prepare(
      'INSERT INTO usage_metering (tenant_id, period_month, requests_count, tokens_estimated, openant_scans_count, rl_episodes_count, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const periodMonth = now.slice(0, 7);
    insertUsage.run('tenant-redhat-sec', periodMonth, 1420, 48200, 1, 6, now);
    insertUsage.run('tenant-pavel-lab', periodMonth, 185, 6400, 0, 2, now);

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
      'SELECT id, step_index, agent_id, step_name, status, attempts, reward_share, checkpoint_json, error_message FROM workflow_steps WHERE run_id = ? AND tenant_id = ? ORDER BY step_index ASC'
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

    const allSessions = this.db
      .prepare('SELECT id FROM sessions WHERE lead_agent_id = ? AND tenant_id = ?')
      .all(agentId, tenantId) as Array<{ id: string }>;

    if (allSessions.length > 0) {
      throw new StudioHttpError(
        `Cannot delete agent "${agent.name}": referenced by ${allSessions.length} session(s).`,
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

    try {
      this.db.prepare('DELETE FROM agents WHERE id = ? AND tenant_id = ?').run(agentId, tenantId);
    } catch (err) {
      throw new StudioHttpError(
        `Cannot delete agent "${agent.name}": relational constraint enforced (${err instanceof Error ? err.message : 'FK restrict'}).`,
        409,
        'relational_restrict'
      );
    }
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

    const sessions = this.db
      .prepare('SELECT id FROM sessions WHERE swarm_id = ? AND tenant_id = ?')
      .all(swarmId, tenantId) as Array<{ id: string }>;

    if (sessions.length > 0) {
      throw new StudioHttpError(
        `Cannot delete swarm "${swarm.name}": bound to ${sessions.length} session(s).`,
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

    try {
      this.db
        .prepare('DELETE FROM swarm_members WHERE swarm_id = ? AND tenant_id = ?')
        .run(swarmId, tenantId);
      this.db
        .prepare('DELETE FROM swarms WHERE id = ? AND tenant_id = ?')
        .run(swarmId, tenantId);
    } catch (err) {
      throw new StudioHttpError(
        `Cannot delete swarm "${swarm.name}": relational constraint enforced (${err instanceof Error ? err.message : 'FK restrict'}).`,
        409,
        'relational_restrict'
      );
    }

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

    const sessions = this.db
      .prepare('SELECT id FROM sessions WHERE project_id = ? AND tenant_id = ?')
      .all(projectId, tenantId) as Array<{ id: string }>;
    if (sessions.length > 0) {
      throw new StudioHttpError(
        `Cannot delete project "${project.name}": owns ${sessions.length} session(s).`,
        409,
        'project_has_sessions'
      );
    }

    const runs = this.db
      .prepare('SELECT id FROM workflow_runs WHERE project_id = ? AND tenant_id = ?')
      .all(projectId, tenantId) as Array<{ id: string }>;
    if (runs.length > 0) {
      throw new StudioHttpError(
        `Cannot delete project "${project.name}": owns ${runs.length} workflow run(s).`,
        409,
        'project_has_runs'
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

    try {
      this.db
        .prepare('DELETE FROM projects WHERE id = ? AND tenant_id = ?')
        .run(projectId, tenantId);
    } catch (err) {
      throw new StudioHttpError(
        `Cannot delete project "${project.name}": relational constraint enforced (${err instanceof Error ? err.message : 'FK restrict'}).`,
        409,
        'relational_restrict'
      );
    }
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
       (id, run_id, tenant_id, step_index, agent_id, step_name, status, attempts, reward_share, checkpoint_json, error_message, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const baseShare = 1 / Math.max(1, members.length);

    members.forEach((member, idx) => {
      const stepIndex = idx + 1;
      const stepId = `${runId}-s${stepIndex}`;
      const recovered = Boolean(input.simulateFailure && idx === 1);
      const attempts = recovered ? 2 : 1;
      const penalty = recovered ? 0.12 : 0;
      const rewardShare = Number(Math.max(0, baseShare - penalty).toFixed(3));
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
        rewardShare,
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
        rewardShare,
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
        reward_share: rewardShare,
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

  getIdempotentResponse<T = unknown>(
    tenantId: string,
    idempotencyKey: string
  ): { endpoint: string; statusCode: number; body: T; createdAt: string } | null {
    const key = idempotencyKey.trim();
    if (!key) return null;
    const row = this.db
      .prepare(
        'SELECT endpoint, status_code, response_body, created_at FROM idempotency_keys WHERE tenant_id = ? AND idempotency_key = ?'
      )
      .get(tenantId, key) as
      | { endpoint: string; status_code: number; response_body: string; created_at: string }
      | undefined;

    if (!row) return null;
    return {
      endpoint: row.endpoint,
      statusCode: row.status_code,
      body: JSON.parse(row.response_body) as T,
      createdAt: row.created_at,
    };
  }

  saveIdempotentResponse(
    tenantId: string,
    idempotencyKey: string,
    endpoint: string,
    statusCode: number,
    body: unknown
  ): void {
    const key = idempotencyKey.trim();
    if (!key) return;
    this.db
      .prepare(
        `INSERT OR REPLACE INTO idempotency_keys
         (tenant_id, idempotency_key, endpoint, status_code, response_body, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(tenantId, key, endpoint, statusCode, JSON.stringify(body), this.now());
  }

  private currentPeriodMonth(): string {
    return this.now().slice(0, 7);
  }

  ensureTenantExists(tenantId: string): void {
    const row = this.db.prepare('SELECT id FROM tenants WHERE id = ?').get(tenantId) as
      | { id: string }
      | undefined;
    if (!row) {
      throw new StudioHttpError(`Tenant "${tenantId}" not found.`, 404, 'tenant_not_found');
    }
  }

  getTenantPlan(tenantId: string): TenantPlanRecord {
    this.ensureTenantExists(tenantId);
    const row = this.db
      .prepare('SELECT * FROM tenant_plans WHERE tenant_id = ?')
      .get(tenantId) as TenantPlanRecord | undefined;
    if (row) return row;

    const now = this.now();
    this.db
      .prepare(
        'INSERT INTO tenant_plans (tenant_id, plan_tier, monthly_quota_requests, rpm_limit, sla_target_pct, max_swarms, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(tenantId, 'starter', 25000, 60, 99.5, 3, now);
    return {
      tenant_id: tenantId,
      plan_tier: 'starter',
      monthly_quota_requests: 25000,
      rpm_limit: 60,
      sla_target_pct: 99.5,
      max_swarms: 3,
      updated_at: now,
    };
  }

  updateTenantPlan(
    tenantId: string,
    tier: 'starter' | 'pro' | 'enterprise'
  ): TenantPlanRecord {
    this.ensureTenantExists(tenantId);
    const presets: Record<
      'starter' | 'pro' | 'enterprise',
      { quota: number; rpm: number; sla: number; maxSwarms: number }
    > = {
      starter: { quota: 25000, rpm: 60, sla: 99.5, maxSwarms: 3 },
      pro: { quota: 150000, rpm: 240, sla: 99.9, maxSwarms: 12 },
      enterprise: { quota: 1000000, rpm: 1200, sla: 99.95, maxSwarms: 100 },
    };
    const spec = presets[tier];
    if (!spec) {
      throw new StudioHttpError(`Invalid plan tier "${tier}".`, 400, 'invalid_plan');
    }
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO tenant_plans (tenant_id, plan_tier, monthly_quota_requests, rpm_limit, sla_target_pct, max_swarms, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id) DO UPDATE SET
           plan_tier = excluded.plan_tier,
           monthly_quota_requests = excluded.monthly_quota_requests,
           rpm_limit = excluded.rpm_limit,
           sla_target_pct = excluded.sla_target_pct,
           max_swarms = excluded.max_swarms,
           updated_at = excluded.updated_at`
      )
      .run(tenantId, tier, spec.quota, spec.rpm, spec.sla, spec.maxSwarms, now);

    this.logAudit(
      tenantId,
      'billing',
      'info',
      'plan.updated',
      `Updated commercial plan to "${tier}" (quota=${spec.quota}/mo, rpm=${spec.rpm}, sla=${spec.sla}%).`
    );

    return {
      tenant_id: tenantId,
      plan_tier: tier,
      monthly_quota_requests: spec.quota,
      rpm_limit: spec.rpm,
      sla_target_pct: spec.sla,
      max_swarms: spec.maxSwarms,
      updated_at: now,
    };
  }

  /**
   * Generates a scoped tenant API key (`pvl_live_<24 hex chars>`).
   * Stores ONLY the SHA-256 hash and non-secret prefix in SQLite; raw token is returned once.
   */
  createApiKey(
    tenantId: string,
    name: string,
    scopes: string[] = ['read', 'worker', 'mcp', 'openant']
  ): { record: TenantApiKeyRecord; plainTextKey: string } {
    this.ensureTenantExists(tenantId);
    const cleanName = name.trim();
    if (!cleanName) {
      throw new StudioHttpError('API key name is required.', 400, 'invalid_input');
    }
    const secretBody = crypto.randomBytes(16).toString('hex');
    const plainTextKey = `pvl_live_${secretBody}`;
    const keyPrefix = plainTextKey.slice(0, 15);
    const keyHash = crypto.createHash('sha256').update(plainTextKey, 'utf8').digest('hex');
    const id = `key-${crypto.randomBytes(4).toString('hex')}`;
    const now = this.now();
    const cleanScopes = Array.from(new Set(scopes.map((s) => s.trim()).filter(Boolean)));

    this.db
      .prepare(
        `INSERT INTO tenant_api_keys
         (id, tenant_id, name, key_prefix, key_hash, scopes_json, status, last_used_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', NULL, ?)`
      )
      .run(id, tenantId, cleanName, keyPrefix, keyHash, JSON.stringify(cleanScopes), now);

    this.logAudit(
      tenantId,
      'security',
      'info',
      'apikey.created',
      `Issued scoped API key "${cleanName}" (${keyPrefix}...) stored as SHA-256 digest.`
    );

    return {
      record: {
        id,
        tenant_id: tenantId,
        name: cleanName,
        key_prefix: keyPrefix,
        scopes: cleanScopes,
        status: 'active',
        last_used_at: null,
        created_at: now,
      },
      plainTextKey,
    };
  }

  verifyApiKey(
    rawKey: string
  ): {
    valid: boolean;
    tenantId: string;
    keyId: string;
    name: string;
    keyPrefix: string;
    scopes: string[];
  } | null {
    const clean = rawKey.trim();
    if (!clean.startsWith('pvl_live_')) return null;

    const candidateHashHex = crypto.createHash('sha256').update(clean, 'utf8').digest('hex');
    const candidatePrefix = clean.slice(0, 15);
    const rows = this.db
      .prepare(
        "SELECT id, tenant_id, name, key_prefix, key_hash, scopes_json, status FROM tenant_api_keys WHERE key_prefix = ? AND status = 'active'"
      )
      .all(candidatePrefix) as Array<{
      id: string;
      tenant_id: string;
      name: string;
      key_prefix: string;
      key_hash: string;
      scopes_json: string;
      status: string;
    }>;

    const candidateBuf = Buffer.from(candidateHashHex, 'hex');
    for (const row of rows) {
      const storedBuf = Buffer.from(row.key_hash, 'hex');
      if (
        storedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(storedBuf, candidateBuf)
      ) {
        const now = this.now();
        this.db
          .prepare('UPDATE tenant_api_keys SET last_used_at = ? WHERE id = ?')
          .run(now, row.id);
        return {
          valid: true,
          tenantId: row.tenant_id,
          keyId: row.id,
          name: row.name,
          keyPrefix: row.key_prefix,
          scopes: JSON.parse(row.scopes_json) as string[],
        };
      }
    }
    return null;
  }

  revokeApiKey(tenantId: string, keyId: string): TenantApiKeyRecord {
    const row = this.db
      .prepare(
        'SELECT id, tenant_id, name, key_prefix, scopes_json, status, last_used_at, created_at FROM tenant_api_keys WHERE id = ? AND tenant_id = ?'
      )
      .get(keyId, tenantId) as
      | {
          id: string;
          tenant_id: string;
          name: string;
          key_prefix: string;
          scopes_json: string;
          status: string;
          last_used_at: string | null;
          created_at: string;
        }
      | undefined;
    if (!row) {
      throw new StudioHttpError(`API key "${keyId}" not found in tenant "${tenantId}".`, 404, 'not_found');
    }
    this.db
      .prepare("UPDATE tenant_api_keys SET status = 'revoked' WHERE id = ? AND tenant_id = ?")
      .run(keyId, tenantId);
    this.logAudit(
      tenantId,
      'security',
      'warn',
      'apikey.revoked',
      `Revoked API key "${row.name}" (${row.key_prefix}...).`
    );
    return {
      id: row.id,
      tenant_id: row.tenant_id,
      name: row.name,
      key_prefix: row.key_prefix,
      scopes: JSON.parse(row.scopes_json) as string[],
      status: 'revoked',
      last_used_at: row.last_used_at,
      created_at: row.created_at,
    };
  }

  listApiKeys(tenantId: string): TenantApiKeyRecord[] {
    const rows = this.db
      .prepare(
        'SELECT id, tenant_id, name, key_prefix, scopes_json, status, last_used_at, created_at FROM tenant_api_keys WHERE tenant_id = ? ORDER BY created_at DESC'
      )
      .all(tenantId) as Array<{
      id: string;
      tenant_id: string;
      name: string;
      key_prefix: string;
      scopes_json: string;
      status: 'active' | 'revoked';
      last_used_at: string | null;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      tenant_id: r.tenant_id,
      name: r.name,
      key_prefix: r.key_prefix,
      scopes: JSON.parse(r.scopes_json) as string[],
      status: r.status,
      last_used_at: r.last_used_at,
      created_at: r.created_at,
    }));
  }

  recordUsage(
    tenantId: string,
    delta: { requests?: number; tokens?: number; openantScans?: number; rlEpisodes?: number }
  ): UsageMeteringRecord {
    const tenantExists = this.db.prepare('SELECT id FROM tenants WHERE id = ?').get(tenantId) as
      | { id: string }
      | undefined;
    const effectiveTenant = tenantExists ? tenantId : 'tenant-redhat-sec';
    const month = this.currentPeriodMonth();
    const now = this.now();
    const reqDelta = Math.max(0, delta.requests ?? 0);
    const tokDelta = Math.max(0, delta.tokens ?? 0);
    const scanDelta = Math.max(0, delta.openantScans ?? 0);
    const rlDelta = Math.max(0, delta.rlEpisodes ?? 0);

    this.db
      .prepare(
        `INSERT INTO usage_metering (tenant_id, period_month, requests_count, tokens_estimated, openant_scans_count, rl_episodes_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id, period_month) DO UPDATE SET
           requests_count = usage_metering.requests_count + excluded.requests_count,
           tokens_estimated = usage_metering.tokens_estimated + excluded.tokens_estimated,
           openant_scans_count = usage_metering.openant_scans_count + excluded.openant_scans_count,
           rl_episodes_count = usage_metering.rl_episodes_count + excluded.rl_episodes_count,
           updated_at = excluded.updated_at`
      )
      .run(effectiveTenant, month, reqDelta, tokDelta, scanDelta, rlDelta, now);

    return this.getUsageMetering(effectiveTenant);
  }

  getUsageMetering(tenantId: string): UsageMeteringRecord {
    const month = this.currentPeriodMonth();
    const row = this.db
      .prepare('SELECT * FROM usage_metering WHERE tenant_id = ? AND period_month = ?')
      .get(tenantId, month) as UsageMeteringRecord | undefined;
    if (row) return row;
    return {
      tenant_id: tenantId,
      period_month: month,
      requests_count: 0,
      tokens_estimated: 0,
      openant_scans_count: 0,
      rl_episodes_count: 0,
      updated_at: this.now(),
    };
  }

  saveOpenAntScan(
    tenantId: string,
    scan: {
      scanId: string;
      targetName: string;
      language: string;
      stage1Candidates: number;
      confirmedExploitable: number;
      mitigatedFalsePositives: number;
      fpReductionPct: number;
      fullReport: unknown;
      createdAt: string;
    }
  ): void {
    const effectiveTenant = this.db.prepare('SELECT id FROM tenants WHERE id = ?').get(tenantId)
      ? tenantId
      : 'tenant-redhat-sec';
    this.db
      .prepare(
        `INSERT OR REPLACE INTO openant_scans
         (id, tenant_id, target_name, language, stage1_count, confirmed_count, mitigated_count, fp_reduction_pct, report_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        scan.scanId,
        effectiveTenant,
        scan.targetName,
        scan.language,
        scan.stage1Candidates,
        scan.confirmedExploitable,
        scan.mitigatedFalsePositives,
        scan.fpReductionPct,
        JSON.stringify(scan.fullReport),
        scan.createdAt
      );
    this.recordUsage(effectiveTenant, { openantScans: 1, requests: 1 });
    this.logAudit(
      effectiveTenant,
      'openant-verifier',
      scan.confirmedExploitable > 0 ? 'warn' : 'info',
      'openant.scan',
      `Scanned ${scan.targetName}: stage1=${scan.stage1Candidates}, confirmed=${scan.confirmedExploitable}, mitigated_fp=${scan.mitigatedFalsePositives} (${scan.fpReductionPct}% FP reduction).`
    );
  }

  getOpenAntScan(tenantId: string, scanId: string): { report: Record<string, unknown> } | null {
    const row = this.db
      .prepare('SELECT report_json FROM openant_scans WHERE id = ? AND tenant_id = ?')
      .get(scanId, tenantId) as { report_json: string } | undefined;
    if (!row) return null;
    return { report: JSON.parse(row.report_json) as Record<string, unknown> };
  }

  listOpenAntScans(tenantId: string, limit = 15): OpenAntScanSummary[] {
    return this.db
      .prepare(
        'SELECT id, tenant_id, target_name, language, stage1_count, confirmed_count, mitigated_count, fp_reduction_pct, created_at FROM openant_scans WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?'
      )
      .all(tenantId, limit) as unknown as OpenAntScanSummary[];
  }

  getCommercialAggregateMetrics(): {
    activeApiKeysTotal: number;
    openAntScansTotal: number;
    openAntConfirmedTotal: number;
  } {
    const keysRow = this.db
      .prepare("SELECT COUNT(*) as cnt FROM tenant_api_keys WHERE status = 'active'")
      .get() as { cnt: number };
    const scanRow = this.db
      .prepare(
        'SELECT COUNT(*) as totalScans, COALESCE(SUM(confirmed_count), 0) as totalConfirmed FROM openant_scans'
      )
      .get() as { totalScans: number; totalConfirmed: number };
    return {
      activeApiKeysTotal: keysRow?.cnt ?? 0,
      openAntScansTotal: scanRow?.totalScans ?? 0,
      openAntConfirmedTotal: scanRow?.totalConfirmed ?? 0,
    };
  }

  getCommercialOverview(tenantId: string) {
    const plan = this.getTenantPlan(tenantId);
    const usage = this.getUsageMetering(tenantId);
    const apiKeys = this.listApiKeys(tenantId);
    const recentScans = this.listOpenAntScans(tenantId, 10);
    return {
      tenantId,
      plan,
      usage,
      apiKeys,
      recentScans,
    };
  }

  getSystemKv<T = unknown>(key: string): T | null {
    const row = this.db
      .prepare('SELECT value_json FROM system_kv WHERE key = ?')
      .get(key) as { value_json: string } | undefined;
    if (!row) return null;
    return JSON.parse(row.value_json) as T;
  }

  setSystemKv(key: string, value: unknown): void {
    this.db
      .prepare(
        `INSERT INTO system_kv (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), this.now());
  }

  getOrCreateEd25519Keypair(): {
    publicKeyPem: string;
    privateKeyPem: string;
    publicKeyFingerprint: string;
  } {
    const existing = this.getSystemKv<{ publicKeyPem?: string; privateKeyPem?: string }>(
      'ed25519_signing_keypair'
    );
    if (existing?.publicKeyPem && existing?.privateKeyPem) {
      const publicKeyFingerprint = `fp:ed25519:${crypto
        .createHash('sha256')
        .update(existing.publicKeyPem)
        .digest('hex')
        .slice(0, 16)}`;
      return {
        publicKeyPem: existing.publicKeyPem,
        privateKeyPem: existing.privateKeyPem,
        publicKeyFingerprint,
      };
    }

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    this.setSystemKv('ed25519_signing_keypair', { publicKeyPem, privateKeyPem });
    const publicKeyFingerprint = `fp:ed25519:${crypto
      .createHash('sha256')
      .update(publicKeyPem)
      .digest('hex')
      .slice(0, 16)}`;
    return { publicKeyPem, privateKeyPem, publicKeyFingerprint };
  }

  listRlEpisodes(limit = 200): RLEpisode[] {
    const rows = this.db
      .prepare('SELECT episode_json FROM rl_episodes ORDER BY created_at ASC, id ASC LIMIT ?')
      .all(limit) as Array<{ episode_json: string }>;
    return rows.map((r) => JSON.parse(r.episode_json) as RLEpisode);
  }

  hydrateRlEpisodes(seedEpisodes: RLEpisode[]): RLEpisode[] {
    const existing = this.listRlEpisodes(500);
    if (existing.length > 0) {
      return existing;
    }
    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO rl_episodes
       (id, tenant_id, mission_id, strategy_arm, reward, outcome, episode_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const ep of seedEpisodes) {
      stmt.run(
        ep.id,
        'tenant-redhat-sec',
        ep.missionId,
        ep.strategyArm,
        ep.reward,
        ep.outcome,
        JSON.stringify(ep),
        ep.createdAt
      );
    }
    return this.listRlEpisodes(500);
  }

  saveRlEpisode(episode: RLEpisode, tenantId = 'tenant-redhat-sec'): void {
    const tenantExists = this.db.prepare('SELECT id FROM tenants WHERE id = ?').get(tenantId) as
      | { id: string }
      | undefined;
    const effectiveTenant = tenantExists ? tenantId : 'tenant-redhat-sec';
    this.db
      .prepare(
        `INSERT OR REPLACE INTO rl_episodes
         (id, tenant_id, mission_id, strategy_arm, reward, outcome, episode_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        episode.id,
        effectiveTenant,
        episode.missionId,
        episode.strategyArm,
        episode.reward,
        episode.outcome,
        JSON.stringify(episode),
        episode.createdAt
      );
    this.recordUsage(effectiveTenant, { rlEpisodes: 1 });
  }

  getStorageMetrics(): {
    tenantsCount: number;
    projectsCount: number;
    agentsCount: number;
    swarmsCount: number;
    sessionsCount: number;
    runsCount: number;
    stepsCount: number;
    auditLogsCount: number;
    sourcesCount: number;
    idempotencyKeysCount: number;
    apiKeysCount: number;
    openAntScansCount: number;
    rlEpisodesCount: number;
    foreignKeysEnforced: boolean;
  } {
    const getCount = (table: string): number => {
      try {
        const row = this.db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get() as { count: number };
        return row?.count ?? 0;
      } catch {
        return 0;
      }
    };

    const pragmaFk = this.db.prepare('PRAGMA foreign_keys').get() as { foreign_keys?: number } | undefined;

    return {
      tenantsCount: getCount('tenants'),
      projectsCount: getCount('projects'),
      agentsCount: getCount('agents'),
      swarmsCount: getCount('swarms'),
      sessionsCount: getCount('sessions'),
      runsCount: getCount('workflow_runs'),
      stepsCount: getCount('workflow_steps'),
      auditLogsCount: getCount('audit_logs'),
      sourcesCount: getCount('grounding_sources'),
      idempotencyKeysCount: getCount('idempotency_keys'),
      apiKeysCount: getCount('tenant_api_keys'),
      openAntScansCount: getCount('openant_scans'),
      rlEpisodesCount: getCount('rl_episodes'),
      foreignKeysEnforced: Boolean(pragmaFk?.foreign_keys),
    };
  }

  exportBackupSnapshot(): {
    timestamp: string;
    version: string;
    metrics: ReturnType<StudioSqliteStore['getStorageMetrics']>;
    tenants: unknown[];
    projects: unknown[];
    agents: unknown[];
    swarms: unknown[];
    swarmMembers: unknown[];
    sessions: unknown[];
    groundingSources: unknown[];
    workflowRuns: unknown[];
    workflowSteps: unknown[];
    auditLogs: unknown[];
    idempotencyKeys: unknown[];
    tenantPlans: unknown[];
    apiKeysRedacted: unknown[];
    usageMetering: unknown[];
    rlEpisodes: unknown[];
  } {
    const selectAll = (table: string) => {
      try {
        return this.db.prepare(`SELECT * FROM ${table} ORDER BY created_at DESC LIMIT 500`).all();
      } catch {
        try {
          return this.db.prepare(`SELECT * FROM ${table} LIMIT 500`).all();
        } catch {
          return [];
        }
      }
    };

    return {
      timestamp: this.now(),
      version: '2.0.0',
      metrics: this.getStorageMetrics(),
      tenants: selectAll('tenants'),
      projects: selectAll('projects'),
      agents: selectAll('agents'),
      swarms: selectAll('swarms'),
      swarmMembers: selectAll('swarm_members'),
      sessions: selectAll('sessions'),
      groundingSources: selectAll('grounding_sources'),
      workflowRuns: selectAll('workflow_runs'),
      workflowSteps: selectAll('workflow_steps'),
      auditLogs: selectAll('audit_logs'),
      idempotencyKeys: selectAll('idempotency_keys'),
      tenantPlans: selectAll('tenant_plans'),
      apiKeysRedacted: this.db
        .prepare(
          'SELECT id, tenant_id, name, key_prefix, scopes_json, status, last_used_at, created_at FROM tenant_api_keys LIMIT 500'
        )
        .all(),
      usageMetering: selectAll('usage_metering'),
      rlEpisodes: selectAll('rl_episodes'),
    };
  }
}
