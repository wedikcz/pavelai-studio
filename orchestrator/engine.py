from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable

from .store import NotFoundError, StudioStore, utc_now


@dataclass
class StepDefinition:
    step_name: str
    agent_id: str
    handler: Callable[[dict[str, Any]], dict[str, Any]]
    fallback_agent_id: str | None = None
    max_retries: int = 2


@dataclass
class WorkflowRunResult:
    run_id: str
    status: str
    handoff_trace: list[dict[str, Any]] = field(default_factory=list)
    artifact_markdown: str = ""
    recovered_errors: int = 0


class WorkflowOrchestrator:
    """
    Scalable Python workflow orchestration engine supporting:
    - Ordered agent-to-agent task handoffs
    - Persistent SQLite state checkpoints after every step
    - Automatic retry + fallback agent error recovery for complex documentation generation
    """

    def __init__(self, store: StudioStore) -> None:
        self.store = store

    def execute_handoff_workflow(
        self,
        tenant_id: str,
        project_id: str,
        swarm_id: str,
        objective: str,
        steps: list[StepDefinition],
        session_id: str | None = None,
    ) -> WorkflowRunResult:
        run_id = f"run-{uuid.uuid4().hex[:8]}"
        now = utc_now()

        with self.store.session() as conn:
            swarm = conn.execute(
                "SELECT id FROM swarms WHERE id = ? AND tenant_id = ? AND project_id = ?",
                (swarm_id, tenant_id, project_id),
            ).fetchone()
            if not swarm:
                raise NotFoundError(
                    f"Swarm '{swarm_id}' not found for project '{project_id}' in tenant '{tenant_id}'."
                )

            conn.execute(
                """INSERT INTO workflow_runs
                   (id, tenant_id, project_id, swarm_id, session_id, objective, status, current_step, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, 'running', 0, ?, ?)""",
                (run_id, tenant_id, project_id, swarm_id, session_id, objective, now, now),
            )

        state: dict[str, Any] = {
            "run_id": run_id,
            "tenant_id": tenant_id,
            "project_id": project_id,
            "objective": objective,
            "sections": [],
        }
        handoff_trace: list[dict[str, Any]] = []
        recovered_errors = 0

        for idx, step in enumerate(steps):
            step_id = f"{run_id}-s{idx + 1}"
            attempts = 0
            last_error: str | None = None
            active_agent = step.agent_id
            succeeded = False

            while attempts <= step.max_retries:
                attempts += 1
                try:
                    output = step.handler(dict(state))
                    state.update(output)
                    succeeded = True
                    break
                except Exception as exc:
                    last_error = str(exc)
                    if attempts <= step.max_retries:
                        recovered_errors += 1
                        if step.fallback_agent_id:
                            active_agent = step.fallback_agent_id

            step_status = "completed" if succeeded else "failed"
            checkpoint_json = json.dumps(state)

            # Step-level credit assignment: baseline split adjusted for retry penalties
            base_share = 1.0 / max(1, len(steps))
            penalty = 0.15 if attempts > 1 else 0.0
            fail_penalty = 0.5 if not succeeded else 0.0
            reward_share = max(0.0, round(base_share - penalty - fail_penalty, 3))

            with self.store.session() as conn:
                conn.execute(
                    """INSERT OR REPLACE INTO workflow_steps
                       (id, run_id, tenant_id, step_index, agent_id, step_name, status, attempts, reward_share, checkpoint_json, error_message, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        step_id,
                        run_id,
                        tenant_id,
                        idx + 1,
                        active_agent,
                        step.step_name,
                        step_status,
                        attempts,
                        reward_share,
                        checkpoint_json,
                        None if succeeded else last_error,
                        utc_now(),
                    ),
                )
                conn.execute(
                    "UPDATE workflow_runs SET current_step = ?, updated_at = ? WHERE id = ?",
                    (idx + 1, utc_now(), run_id),
                )

            handoff_trace.append(
                {
                    "step_index": idx + 1,
                    "step_name": step.step_name,
                    "agent_id": active_agent,
                    "attempts": attempts,
                    "reward_share": reward_share,
                    "status": step_status,
                    "recovered": attempts > 1,
                }
            )

            if not succeeded:
                with self.store.session() as conn:
                    conn.execute(
                        "UPDATE workflow_runs SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?",
                        (last_error, utc_now(), run_id),
                    )
                self.store.log_audit(
                    tenant_id,
                    active_agent,
                    "error",
                    "workflow.failed",
                    f"Run {run_id} halted at step {step.step_name}: {last_error}",
                )
                return WorkflowRunResult(
                    run_id=run_id,
                    status="failed",
                    handoff_trace=handoff_trace,
                    recovered_errors=recovered_errors,
                )

        sections = state.get("sections", [])
        artifact_markdown = f"# {objective}\n\n" + "\n\n".join(sections)

        with self.store.session() as conn:
            conn.execute(
                """UPDATE workflow_runs
                   SET status = 'completed', artifact_markdown = ?, updated_at = ?
                   WHERE id = ?""",
                (artifact_markdown, utc_now(), run_id),
            )

        self.store.log_audit(
            tenant_id,
            "orchestrator",
            "info",
            "workflow.completed",
            f"Run {run_id} completed ({len(steps)} steps, {recovered_errors} recoveries).",
        )

        return WorkflowRunResult(
            run_id=run_id,
            status="completed",
            handoff_trace=handoff_trace,
            artifact_markdown=artifact_markdown,
            recovered_errors=recovered_errors,
        )
