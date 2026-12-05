from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator


class StudioError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "bad_request"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


class ConflictError(StudioError):
    def __init__(self, message: str, code: str = "conflict"):
        super().__init__(message, status_code=409, code=code)


class NotFoundError(StudioError):
    def __init__(self, message: str = "Resource not found"):
        super().__init__(message, status_code=404, code="not_found")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class StudioStore:
    def __init__(self, db_path: str = ":memory:") -> None:
        self.db_path = db_path
        if db_path != ":memory:":
            Path(db_path).resolve().parent.mkdir(parents=True, exist_ok=True)
        self._persistent_conn: sqlite3.Connection | None = None
        if db_path == ":memory:":
            self._persistent_conn = sqlite3.connect(":memory:", check_same_thread=False)
            self._persistent_conn.row_factory = sqlite3.Row
            self._persistent_conn.execute("PRAGMA foreign_keys = ON;")
        self._init_schema()

    def _init_schema(self) -> None:
        schema_path = Path(__file__).with_name("schema.sql")
        ddl = schema_path.read_text(encoding="utf-8")
        with self.session() as conn:
            conn.executescript(ddl)
            cols = [row["name"] for row in conn.execute("PRAGMA table_info(workflow_steps)").fetchall()]
            if "reward_share" not in cols:
                conn.execute("ALTER TABLE workflow_steps ADD COLUMN reward_share REAL NOT NULL DEFAULT 0.0;")

    @contextmanager
    def session(self) -> Iterator[sqlite3.Connection]:
        if self._persistent_conn is not None:
            conn = self._persistent_conn
            try:
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            return

        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def seed_tenant_workspace(self, tenant_id: str = "tenant-redhat-sec") -> None:
        now = utc_now()
        with self.session() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, ?, ?)",
                (tenant_id, "RedHat BAS Security Ops", now),
            )
            conn.execute(
                "INSERT OR IGNORE INTO projects (id, tenant_id, name, description, created_at) VALUES (?, ?, ?, ?, ?)",
                (
                    "proj-zero-trust",
                    tenant_id,
                    "Zero-Trust Egress Architecture",
                    "SSRF containment and MicroVM documentation corpus",
                    now,
                ),
            )
            agents = [
                ("agt-planner", tenant_id, "Atlas Planner", "orchestrator", "Qwen3.8-27B", "online"),
                ("agt-grounder", tenant_id, "Perplex Grounder", "researcher", "BGE-M3 + SearXNG", "online"),
                ("agt-verifier", tenant_id, "Sentinel Verifier", "verifier", "Nanbeige4.3-33B", "online"),
                ("agt-unassigned", tenant_id, "Standby Auditor", "auditor", "gpt-oss-20b", "standby"),
            ]
            for aid, tid, name, role, model, status in agents:
                conn.execute(
                    """INSERT OR IGNORE INTO agents
                       (id, tenant_id, name, role, model_name, status, last_heartbeat, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                    (aid, tid, name, role, model, status, now, now),
                )

            conn.execute(
                """INSERT OR IGNORE INTO swarms
                   (id, tenant_id, project_id, name, orchestration_mode, status, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                ("swm-doc-core", tenant_id, "proj-zero-trust", "DocSynthesis Alpha", "handoff-dag", "active", now),
            )
            members = [
                ("swm-doc-core", "agt-planner", tenant_id, 1, "plan"),
                ("swm-doc-core", "agt-grounder", tenant_id, 2, "ground"),
                ("swm-doc-core", "agt-verifier", tenant_id, 3, "verify"),
            ]
            for sid, aid, tid, order, hrole in members:
                conn.execute(
                    """INSERT OR IGNORE INTO swarm_members
                       (swarm_id, agent_id, tenant_id, step_order, handoff_role)
                       VALUES (?, ?, ?, ?, ?)""",
                    (sid, aid, tid, order, hrole),
                )

            conn.execute(
                """INSERT OR IGNORE INTO grounding_sources
                   (id, tenant_id, project_id, title, uri, snippet, content_hash, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    "src-ssrf-01",
                    tenant_id,
                    "proj-zero-trust",
                    "Egress SSRF Guard Specification",
                    "internal://docs/ssrf-guard",
                    "Pre-connect DNS validation rejects RFC1918, loopback, and 169.254.169.254 metadata endpoints.",
                    "sha256:9f82a10c",
                    now,
                ),
            )
            tier = "enterprise" if tenant_id == "tenant-redhat-sec" else "starter"
            quota = 1000000 if tier == "enterprise" else 25000
            rpm = 1200 if tier == "enterprise" else 60
            sla = 99.95 if tier == "enterprise" else 99.5
            max_swarms = 100 if tier == "enterprise" else 3
            conn.execute(
                """INSERT OR IGNORE INTO tenant_plans
                   (tenant_id, plan_tier, monthly_quota_requests, rpm_limit, sla_target_pct, max_swarms, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (tenant_id, tier, quota, rpm, sla, max_swarms, now),
            )

    def delete_agent(self, tenant_id: str, agent_id: str) -> None:
        with self.session() as conn:
            agent = conn.execute(
                "SELECT id, name FROM agents WHERE id = ? AND tenant_id = ?",
                (agent_id, tenant_id),
            ).fetchone()
            if not agent:
                raise NotFoundError(f"Agent '{agent_id}' not found in tenant '{tenant_id}'.")

            swarms = conn.execute(
                """SELECT s.id, s.name FROM swarm_members sm
                   JOIN swarms s ON s.id = sm.swarm_id
                   WHERE sm.agent_id = ? AND sm.tenant_id = ?""",
                (agent_id, tenant_id),
            ).fetchall()
            if swarms:
                names = ", ".join(f"{r['name']} ({r['id']})" for r in swarms)
                raise ConflictError(
                    f"Cannot delete agent '{agent['name']}': active member of swarm(s): {names}. Remove from swarm first.",
                    code="agent_in_swarm",
                )

            sessions = conn.execute(
                """SELECT id, status FROM sessions
                   WHERE lead_agent_id = ? AND tenant_id = ?""",
                (agent_id, tenant_id),
            ).fetchall()
            if sessions:
                raise ConflictError(
                    f"Cannot delete agent '{agent['name']}': referenced by {len(sessions)} session(s).",
                    code="agent_in_session",
                )

            steps = conn.execute(
                """SELECT id, status FROM workflow_steps
                   WHERE agent_id = ? AND tenant_id = ?""",
                (agent_id, tenant_id),
            ).fetchall()
            if steps:
                raise ConflictError(
                    f"Cannot delete agent '{agent['name']}': referenced by {len(steps)} workflow step provenance record(s).",
                    code="agent_has_provenance",
                )

            try:
                conn.execute(
                    "DELETE FROM agents WHERE id = ? AND tenant_id = ?",
                    (agent_id, tenant_id),
                )
            except sqlite3.IntegrityError as exc:
                raise ConflictError(
                    f"Cannot delete agent '{agent['name']}': relational constraint enforced ({exc}).",
                    code="relational_restrict",
                ) from exc

    def delete_swarm(self, tenant_id: str, swarm_id: str) -> None:
        with self.session() as conn:
            swarm = conn.execute(
                "SELECT id, name FROM swarms WHERE id = ? AND tenant_id = ?",
                (swarm_id, tenant_id),
            ).fetchone()
            if not swarm:
                raise NotFoundError(f"Swarm '{swarm_id}' not found in tenant '{tenant_id}'.")

            sessions = conn.execute(
                """SELECT id, status FROM sessions
                   WHERE swarm_id = ? AND tenant_id = ?""",
                (swarm_id, tenant_id),
            ).fetchall()
            if sessions:
                raise ConflictError(
                    f"Cannot delete swarm '{swarm['name']}': bound to {len(sessions)} session(s).",
                    code="swarm_has_sessions",
                )

            runs = conn.execute(
                "SELECT id FROM workflow_runs WHERE swarm_id = ? AND tenant_id = ?",
                (swarm_id, tenant_id),
            ).fetchall()
            if runs:
                raise ConflictError(
                    f"Cannot delete swarm '{swarm['name']}': referenced by {len(runs)} workflow run(s).",
                    code="swarm_has_runs",
                )

            try:
                conn.execute(
                    "DELETE FROM swarm_members WHERE swarm_id = ? AND tenant_id = ?",
                    (swarm_id, tenant_id),
                )
                conn.execute(
                    "DELETE FROM swarms WHERE id = ? AND tenant_id = ?",
                    (swarm_id, tenant_id),
                )
            except sqlite3.IntegrityError as exc:
                raise ConflictError(
                    f"Cannot delete swarm '{swarm['name']}': relational constraint enforced ({exc}).",
                    code="relational_restrict",
                ) from exc

    def delete_project(self, tenant_id: str, project_id: str) -> None:
        with self.session() as conn:
            proj = conn.execute(
                "SELECT id, name FROM projects WHERE id = ? AND tenant_id = ?",
                (project_id, tenant_id),
            ).fetchone()
            if not proj:
                raise NotFoundError(f"Project '{project_id}' not found in tenant '{tenant_id}'.")

            swarms = conn.execute(
                "SELECT id FROM swarms WHERE project_id = ? AND tenant_id = ?",
                (project_id, tenant_id),
            ).fetchall()
            if swarms:
                raise ConflictError(
                    f"Cannot delete project '{proj['name']}': owns {len(swarms)} swarm(s).",
                    code="project_has_swarms",
                )

            sessions = conn.execute(
                "SELECT id FROM sessions WHERE project_id = ? AND tenant_id = ?",
                (project_id, tenant_id),
            ).fetchall()
            if sessions:
                raise ConflictError(
                    f"Cannot delete project '{proj['name']}': owns {len(sessions)} session(s).",
                    code="project_has_sessions",
                )

            runs = conn.execute(
                "SELECT id FROM workflow_runs WHERE project_id = ? AND tenant_id = ?",
                (project_id, tenant_id),
            ).fetchall()
            if runs:
                raise ConflictError(
                    f"Cannot delete project '{proj['name']}': owns {len(runs)} workflow run(s).",
                    code="project_has_runs",
                )

            sources = conn.execute(
                "SELECT id FROM grounding_sources WHERE project_id = ? AND tenant_id = ?",
                (project_id, tenant_id),
            ).fetchall()
            if sources:
                raise ConflictError(
                    f"Cannot delete project '{proj['name']}': contains {len(sources)} grounding source(s).",
                    code="project_has_sources",
                )

            try:
                conn.execute(
                    "DELETE FROM projects WHERE id = ? AND tenant_id = ?",
                    (project_id, tenant_id),
                )
            except sqlite3.IntegrityError as exc:
                raise ConflictError(
                    f"Cannot delete project '{proj['name']}': relational constraint enforced ({exc}).",
                    code="relational_restrict",
                ) from exc

    def get_project_grounding(self, tenant_id: str, project_id: str) -> list[dict[str, Any]]:
        with self.session() as conn:
            proj = conn.execute(
                "SELECT id FROM projects WHERE id = ? AND tenant_id = ?",
                (project_id, tenant_id),
            ).fetchone()
            if not proj:
                raise NotFoundError(
                    f"Project '{project_id}' not found or outside tenant '{tenant_id}'."
                )
            rows = conn.execute(
                """SELECT id, title, uri, snippet, content_hash
                   FROM grounding_sources
                   WHERE project_id = ? AND tenant_id = ?
                   ORDER BY created_at DESC""",
                (project_id, tenant_id),
            ).fetchall()
            return [dict(r) for r in rows]

    def log_audit(
        self, tenant_id: str, actor: str, severity: str, action: str, detail: str
    ) -> None:
        with self.session() as conn:
            conn.execute(
                """INSERT INTO audit_logs (tenant_id, actor, severity, action, detail, created_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (tenant_id, actor, severity, action, detail, utc_now()),
            )

    def get_idempotent_response(
        self, tenant_id: str, idempotency_key: str
    ) -> dict[str, Any] | None:
        with self.session() as conn:
            row = conn.execute(
                """SELECT endpoint, status_code, response_body, created_at
                   FROM idempotency_keys
                   WHERE tenant_id = ? AND idempotency_key = ?""",
                (tenant_id, idempotency_key),
            ).fetchone()
            if not row:
                return None
            return {
                "endpoint": row["endpoint"],
                "status_code": row["status_code"],
                "response_body": json.loads(row["response_body"]),
                "created_at": row["created_at"],
            }

    def save_idempotent_response(
        self,
        tenant_id: str,
        idempotency_key: str,
        endpoint: str,
        status_code: int,
        response_body: dict[str, Any] | str,
    ) -> None:
        body_str = (
            json.dumps(response_body) if isinstance(response_body, (dict, list)) else str(response_body)
        )
        with self.session() as conn:
            conn.execute(
                """INSERT OR REPLACE INTO idempotency_keys
                   (tenant_id, idempotency_key, endpoint, status_code, response_body, created_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (tenant_id, idempotency_key, endpoint, status_code, body_str, utc_now()),
            )

    def get_system_kv(self, key: str) -> Any | None:
        with self.session() as conn:
            row = conn.execute("SELECT value_json FROM system_kv WHERE key = ?", (key,)).fetchone()
            if not row:
                return None
            return json.loads(row["value_json"])

    def set_system_kv(self, key: str, value: Any) -> None:
        with self.session() as conn:
            conn.execute(
                """INSERT INTO system_kv (key, value_json, updated_at)
                   VALUES (?, ?, ?)
                   ON CONFLICT(key) DO UPDATE SET
                     value_json = excluded.value_json,
                     updated_at = excluded.updated_at""",
                (key, json.dumps(value), utc_now()),
            )

    def save_rl_episode(self, tenant_id: str, episode: dict[str, Any]) -> None:
        with self.session() as conn:
            conn.execute(
                """INSERT OR REPLACE INTO rl_episodes
                   (id, tenant_id, mission_id, strategy_arm, reward, outcome, episode_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    str(episode["id"]),
                    tenant_id,
                    str(episode.get("missionId", "eval-golden")),
                    str(episode.get("strategyArm", "local-fast")),
                    float(episode.get("reward", 0.0)),
                    str(episode.get("outcome", "verified")),
                    json.dumps(episode),
                    str(episode.get("createdAt", utc_now())),
                ),
            )

    def list_rl_episodes(self, tenant_id: str) -> list[dict[str, Any]]:
        with self.session() as conn:
            rows = conn.execute(
                "SELECT episode_json FROM rl_episodes WHERE tenant_id = ? ORDER BY created_at ASC, id ASC",
                (tenant_id,),
            ).fetchall()
            return [json.loads(r["episode_json"]) for r in rows]
