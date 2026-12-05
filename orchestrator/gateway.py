from __future__ import annotations

import json
from typing import Any, Iterator

from .store import StudioError, StudioStore


def handle_chat_completions(
    store: StudioStore,
    tenant_id: str,
    payload: dict[str, Any],
    project_id: str | None = None,
    idempotency_key: str | None = None,
) -> dict[str, Any] | Iterator[str]:
    """
    OpenAI-compatible /v1/chat/completions handler.

    CRITICAL LIFECYCLE FIX:
    When `stream=True` and `X-Project-Id` header is provided, project grounding MUST be
    resolved inside an active DB session *before* returning the SSE generator.
    Otherwise, the request-scoped DB session closes before the streaming generator iterates.
    """
    messages = payload.get("messages") or []
    if not isinstance(messages, list) or len(messages) == 0:
        raise StudioError("Field 'messages' must be a non-empty list.", status_code=400)

    model = str(payload.get("model") or "Qwen3.8-27B")
    stream = bool(payload.get("stream", False))

    if not stream and idempotency_key:
        cached = store.get_idempotent_response(tenant_id, idempotency_key)
        if cached:
            if cached.get("endpoint") != "/v1/chat/completions":
                raise StudioError(
                    f"Idempotency key '{idempotency_key}' was already bound to endpoint '{cached.get('endpoint')}'.",
                    status_code=409,
                    code="idempotency_endpoint_mismatch",
                )
            body = dict(cached["response_body"])
            body["pavelai_idempotent_replay"] = True
            return body

    # 1. Pre-stream tenant-scoped grounding (executes and closes DB session cleanly BEFORE streaming)
    grounding_sources: list[dict[str, Any]] = []
    if project_id:
        grounding_sources = store.get_project_grounding(tenant_id, project_id)

    last_user_msg = ""
    for msg in reversed(messages):
        if isinstance(msg, dict) and msg.get("role") == "user":
            last_user_msg = str(msg.get("content") or "")
            break

    citation_summary = (
        f"Grounded across {len(grounding_sources)} project source(s): "
        + ", ".join(s["title"] for s in grounding_sources)
        if grounding_sources
        else "No external project grounding attached."
    )
    response_text = (
        f"[{model}] Verified workflow analysis for: {last_user_msg}. {citation_summary}"
    )

    if not stream:
        response_payload = {
            "id": "chatcmpl-pavelai-sync",
            "object": "chat.completion",
            "model": model,
            "pavelai_grounding": grounding_sources,
            "pavelai_idempotent_replay": False,
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": response_text},
                    "finish_reason": "stop",
                }
            ],
        }
        if idempotency_key:
            store.save_idempotent_response(
                tenant_id,
                idempotency_key,
                "/v1/chat/completions",
                200,
                response_payload,
            )
        return response_payload

    # 2. Pure generator — NO open DB session needed inside the streaming loop
    def sse_generator() -> Iterator[str]:
        grounding_event = {
            "id": "chatcmpl-pavelai-stream",
            "object": "chat.completion.chunk",
            "model": model,
            "pavelai_grounding": grounding_sources,
            "choices": [{"index": 0, "delta": {"role": "assistant"}, "finish_reason": None}],
        }
        yield f"data: {json.dumps(grounding_event)}\n\n"

        words = response_text.split(" ")
        for idx, word in enumerate(words):
            token = word if idx == 0 else f" {word}"
            chunk = {
                "id": "chatcmpl-pavelai-stream",
                "object": "chat.completion.chunk",
                "model": model,
                "choices": [{"index": 0, "delta": {"content": token}, "finish_reason": None}],
            }
            yield f"data: {json.dumps(chunk)}\n\n"

        done_chunk = {
            "id": "chatcmpl-pavelai-stream",
            "object": "chat.completion.chunk",
            "model": model,
            "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
        }
        yield f"data: {json.dumps(done_chunk)}\n\n"
        yield "data: [DONE]\n\n"

    return sse_generator()
