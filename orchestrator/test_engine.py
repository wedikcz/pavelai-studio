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
                    fallback_agent_id="agt-verifier",
                    max_retries=2,
                    handler=flaky_ground_step,
                ),
            ],
        )
        self.assertEqual(result.status, "completed")
        self.assertEqual(result.recovered_errors, 1)
        self.assertEqual(result.handoff_trace[1]["agent_id"], "agt-verifier")
        self.assertIn("Recovered via fallback agent", result.artifact_markdown)


if __name__ == "__main__":
    unittest.main()
