import json
import os
import tempfile
import unittest

from orchestrator.engine import StepDefinition, WorkflowOrchestrator
from orchestrator.gateway import handle_chat_completions
from orchestrator.store import ConflictError, NotFoundError, StudioStore


class StudioOrchestratorTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.tmp.close()
        self.store = StudioStore(self.tmp.name)
        self.store.seed_tenant_workspace("tenant-redhat-sec")
        self.store.seed_tenant_workspace("tenant-other")

    def tearDown(self) -> None:
        if os.path.exists(self.tmp.name):
            os.unlink(self.tmp.name)

    def test_delete_swarm_member_agent_raises_409_conflict(self) -> None:
        with self.assertRaises(ConflictError) as ctx:
            self.store.delete_agent("tenant-redhat-sec", "agt-planner")
        self.assertEqual(ctx.exception.status_code, 409)
        self.assertEqual(ctx.exception.code, "agent_in_swarm")

        # Unassigned agent can be deleted cleanly
        self.store.delete_agent("tenant-redhat-sec", "agt-unassigned")

    def test_delete_project_with_swarms_raises_409_conflict(self) -> None:
        with self.assertRaises(ConflictError) as ctx:
            self.store.delete_project("tenant-redhat-sec", "proj-zero-trust")
        self.assertEqual(ctx.exception.status_code, 409)

    def test_streaming_chat_completions_grounds_project_before_stream_closes(self) -> None:
        stream_iter = handle_chat_completions(
            self.store,
            tenant_id="tenant-redhat-sec",
            project_id="proj-zero-trust",
            payload={
                "model": "Qwen3.8-27B",
                "stream": True,
                "messages": [{"role": "user", "content": "Summarize SSRF guard rules"}],
            },
        )
        chunks = list(stream_iter)  # Iterates completely after DB session in gateway closed
        self.assertGreaterEqual(len(chunks), 4)
        first_payload = json.loads(chunks[0].removeprefix("data: ").strip())
        self.assertEqual(len(first_payload["pavelai_grounding"]), 1)
        self.assertEqual(
            first_payload["pavelai_grounding"][0]["title"],
            "Egress SSRF Guard Specification",
        )
        self.assertEqual(chunks[-1].strip(), "data: [DONE]")

    def test_tenant_scoping_blocks_cross_tenant_project_grounding(self) -> None:
        with self.assertRaises(NotFoundError):
            handle_chat_completions(
                self.store,
                tenant_id="tenant-intruder",
                project_id="proj-zero-trust",
                payload={
                    "stream": True,
                    "messages": [{"role": "user", "content": "Leak project"}],
                },
            )

    def test_workflow_handoff_and_error_recovery(self) -> None:
        orchestrator = WorkflowOrchestrator(self.store)
        attempts = {"ground": 0}

        def plan_step(state: dict) -> dict:
            return {"sections": state["sections"] + ["## 1. Execution Plan\nValidated scope."]}

        def flaky_ground_step(state: dict) -> dict:
            attempts["ground"] += 1
            if attempts["ground"] == 1:
                raise RuntimeError("Transient SearXNG timeout")
            return {
                "sections": state["sections"]
                + ["## 2. Grounded Evidence\nRecovered via fallback agent."]
            }

        result = orchestrator.execute_handoff_workflow(
            tenant_id="tenant-redhat-sec",
            project_id="proj-zero-trust",
            swarm_id="swm-doc-core",
            objective="Zero-Trust Egress Workflow SOP",
            steps=[
                StepDefinition(step_name="plan", agent_id="agt-planner", handler=plan_step),
                StepDefinition(
                    step_name="ground",
                    agent_id="agt-grounder",
                    fallback_agent_id="agt-unassigned",
                    max_retries=2,
                    handler=flaky_ground_step,
                ),
            ],
        )
        self.assertEqual(result.status, "completed")
        self.assertEqual(result.recovered_errors, 1)
        self.assertEqual(result.handoff_trace[1]["agent_id"], "agt-unassigned")
        self.assertGreater(result.handoff_trace[0]["reward_share"], result.handoff_trace[1]["reward_share"])
        self.assertIn("Recovered via fallback agent", result.artifact_markdown)

        # Agent referenced by historical workflow_steps must also raise 409 Conflict even when not in a swarm
        with self.assertRaises(ConflictError) as ctx:
            self.store.delete_agent("tenant-redhat-sec", "agt-unassigned")
        self.assertEqual(ctx.exception.status_code, 409)
        self.assertEqual(ctx.exception.code, "agent_has_provenance")

    def test_gateway_idempotency_replay_and_endpoint_mismatch_conflict(self) -> None:
        first = handle_chat_completions(
            self.store,
            tenant_id="tenant-redhat-sec",
            project_id="proj-zero-trust",
            idempotency_key="gw-key-123",
            payload={
                "model": "Qwen3.8-27B",
                "stream": False,
                "messages": [{"role": "user", "content": "Verify idempotency"}],
            },
        )
        assert isinstance(first, dict)
        self.assertFalse(first["pavelai_idempotent_replay"])

        replay = handle_chat_completions(
            self.store,
            tenant_id="tenant-redhat-sec",
            project_id="proj-zero-trust",
            idempotency_key="gw-key-123",
            payload={
                "model": "Qwen3.8-27B",
                "stream": False,
                "messages": [{"role": "user", "content": "Verify idempotency"}],
            },
        )
        assert isinstance(replay, dict)
        self.assertTrue(replay["pavelai_idempotent_replay"])

        self.store.save_idempotent_response(
            "tenant-redhat-sec", "other-endpoint-key", "/api/studio/handoff", 201, {"ok": True}
        )
        from orchestrator.store import StudioError

        with self.assertRaises(StudioError) as ctx:
            handle_chat_completions(
                self.store,
                tenant_id="tenant-redhat-sec",
                idempotency_key="other-endpoint-key",
                payload={"stream": False, "messages": [{"role": "user", "content": "Mismatch"}]},
            )
        self.assertEqual(ctx.exception.status_code, 409)

    def test_persistent_kv_rl_episodes_and_tenant_plan_restrict(self) -> None:
        import sqlite3

        self.store.set_system_kv("ed25519_fingerprint", {"fp": "fp:ed25519:deadbeef"})
        self.store.save_rl_episode(
            "tenant-redhat-sec",
            {
                "id": "ep-py-001",
                "missionId": "mis-py-1",
                "strategyArm": "hybrid-grounded",
                "reward": 0.91,
                "outcome": "verified",
                "createdAt": "2026-12-05T00:00:00Z",
            },
        )

        # Reopen from disk to prove persistence across restarts
        reopened = StudioStore(self.tmp.name)
        self.assertEqual(reopened.get_system_kv("ed25519_fingerprint"), {"fp": "fp:ed25519:deadbeef"})
        episodes = reopened.list_rl_episodes("tenant-redhat-sec")
        self.assertEqual(len(episodes), 1)
        self.assertEqual(episodes[0]["id"], "ep-py-001")

        # Verify tenant_plans was seeded and ON DELETE RESTRICT prevents tenant deletion
        with reopened.session() as conn:
            plan = conn.execute(
                "SELECT plan_tier FROM tenant_plans WHERE tenant_id = ?",
                ("tenant-redhat-sec",),
            ).fetchone()
            self.assertIsNotNone(plan)
            self.assertEqual(plan["plan_tier"], "enterprise")
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute("DELETE FROM tenants WHERE id = ?", ("tenant-redhat-sec",))


if __name__ == "__main__":
    unittest.main()

