# PavelAI Studio — All-in-One Embedded RESTful API (v1–v10) & MCP Worker Specification

> **Canonical Design Guarantees**
> 1. **Trusted Public Origin Only**: Canonical `base_url`, OpenAPI `servers[]`, MCP endpoints, and pairing commands resolve strictly from `PUBLIC_BASE_URL` (or `APP_URL`, fallback `http://localhost:3000`). Untrusted `Host` and `X-Forwarded-Host` headers are never used.
> 2. **Universal Worker Routing**: Every tool call, MCP `tools/call`, and API `v7`–`v10` dispatch executes deterministically through `dispatchWorkerTask`.
> 3. **Read-Only Discovery First**: `/api/v6/meta`, `/api/v6/health`, `/api/v6/pair`, `/api/v6/spec`, `/api/openapi.json`, and `/api/v10/manifest` are pure side-effect-free `GET` routes.
> 4. **Zero Regression on Existing `/v1/chat/completions`**: The existing OpenAI-compatible gateway with pre-stream SQLite project grounding and idempotency remains untouched.

---

## Common Request Headers

| Header | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `X-Tenant-Id` | Optional | `tenant-redhat-sec` | Enforces SQLite row-level tenant isolation across Studio agents, swarms, sessions, and audit logs. |
| `X-Project-Id` | Optional | — | Scopes `/v1/chat/completions` project grounding before SSE streaming starts. |
| `X-Idempotency-Key` | Optional | — | Prevents duplicate execution on `POST /v1/chat/completions` and `POST /api/v4/studio/handoff` (returns `409` on endpoint mismatch). |
| `Content-Type` | For `POST` | `application/json` | JSON payload encoding. |

---

## Standard Error & Integrity Status Codes

| Code | Meaning | Common Triggers |
| :--- | :--- | :--- |
| `200 OK` | Read / compute succeeded | All `GET` endpoints, `POST /mcp`, policy/SSRF/RL checks |
| `201 Created` | Resource or workflow run created | `POST /api/v4/studio/handoff`, `POST /api/missions` |
| `400 Bad Request` | Malformed input or SSRF blocked | Empty prompt, private CIDR (`10.0.0.0/8`), loopback (`127.0.0.1`), metadata (`169.254.169.254`) |
| `403 Forbidden` | Policy / license / scope violation | T2 RE tool without authorization, unconsented community license |
| `404 Not Found` | Unknown ID or cross-tenant ID | Cross-tenant access deliberately returns `404` |
| `409 Conflict` | Integrity & lifecycle violation | `ON DELETE RESTRICT` when deleting agent assigned to swarm, active project in handoff, invalid session state transition, or idempotency key bound to another endpoint |
| `502 Bad Gateway` | Upstream model error | Unconfigured `GEMINI_API_KEY` or upstream Gemini failure |

---

## Version Matrix (`v1` → `v10`)

### `v1` — OpenAI Compatibility & Core Health
- `POST /v1/chat/completions` — Sync & SSE completions with pre-stream grounding (`200, 400, 404, 409, 502`)
- `GET /api/v1/health` — Versioned service heartbeat + Ed25519 fingerprint (`200`)
- `GET /api/v1/models` — Open-weight & Gemini server model inventory (`200`)

### `v2` — Deterministic Policy & SSRF Guard
- `GET /api/v2/policy/contracts` — T0–T4 capability contracts (`200`)
- `GET /api/v2/policy/tree?capability=web.crawl&targetUrl=...` — D3 decision tree with normalized branch probabilities (`200, 400`)
- `POST /api/v2/ssrf/validate` — Worker-routed URL & CIDR check (`200, 400`)

### `v3` — RL Harness, Bandits & Episode Timeline Replay
- `GET /api/v3/rl/arms` — UCB1 strategy arms (`200`)
- `GET /api/v3/rl/episodes` — Bounded reward episodes (`200`)
- `GET /api/v3/rl/episodes/:id/timeline` — 5-step causal transition trace (`200, 404`)
- `POST /api/v3/rl/sandbox` — Counterfactual offline episode evaluation (`200, 400`)

### `v4` — Studio Swarms, Topology & 409 Integrity Matrix
- `GET /api/v4/studio/overview` — Tenant-scoped Studio snapshot (`200`)
- `GET /api/v4/studio/topology` — Live D3 swarm handoff & recovery topology (`200`)
- `POST /api/v4/studio/handoff` — Idempotent checkpointed handoff DAG (`201, 400, 404, 409`)

### `v5` — Sessions, Grounding & Provenance
- `GET /api/v5/docs` — Ed25519-signed Markdown/Typst documents & verified claims (`200`)
- `GET /api/v5/missions` — Missions, tasks, and pending T3/T2 approval gates (`200`)
- `POST /api/v5/sessions/:id/transition` — Enforced session state transition (`200, 400, 404, 409`)

### `v6` — Embedded Read-Only Hub, OpenAPI 3.1 & Trusted Pairing
- `GET /api/v6/meta` — Canonical metadata, trusted `base_url`, MCP URL, and supported versions (`200`)
- `GET /api/v6/health` — Full subsystem readiness check (`200`)
- `GET /api/v6/pair` — Pairing `curl` command & MCP client JSON resolved from `PUBLIC_BASE_URL`/`APP_URL` (`200`)
- `GET /api/v6/spec` (alias `/api/openapi.json`, `/openapi.json`) — Live OpenAPI 3.1.0 document (`200`)
- `GET /api/v6/state` — Unified read-only platform state (`200`)

### `v7` — Universal Intelligent Worker Switchboard
- `GET /api/v7/worker/routes` — Intent routing rules & live Worker dispatch history (`200`)
- `POST /api/v7/worker/dispatch` — Execute any objective or tool call through the Universal Worker (`200, 400, 403`)

### `v8` — Frontier Omni-Intelligent Model Hub
- `GET /api/v8/frontier/models` — Returns shared capabilities & specs for `DeepSeek R1 MoE HackOps`, `Kimi-K3-Code`, `Gemini 4 Hydrogen`, `Gemini 4 Neon`, `Manus 2.0 Model Max`, and `Muse Amber` (`200`)
- `POST /api/v8/frontier/invoke` — Executes Worker-routed Frontier reasoning or live Gemini server synthesis (`200, 400, 403, 404, 502`)

### `v9` — OCI Cluster Ops & Complete MCP 2024-11-05 Server
- `GET /api/v9/ops/status` — Node heap, SQLite FK enforcement, trusted origin, and OCI Ampere metrics (`200`)
- `GET /api/v9/mcp/tools` — Available MCP tools, resources, and prompts (`200`)
- `POST /mcp` — Full MCP JSON-RPC 2.0 server (`initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, `prompts/list`) (`200, 400`)

### `v10` — All-in-One Autonomous Ship, OpenAnt Verifier & Commercial SaaS
- `GET /api/v10/manifest` — Complete platform capability & endpoint manifest (`200`)
- `POST /api/v10/ship/execute` — Single-entry autonomous execution routed via Universal Worker + Frontier Omni model (`200, 400, 403`)
- `GET /api/copilot/state` — Open Generative Calling SDK specs, tool schemas, UCB1 bandit arms, and recent Copilot runs (`200`)
- `POST /api/copilot/snippet` — Generate canonical Calling SDK snippet pinned to trusted `base_url` (`200`)
- `POST /api/v10/copilot/run` (alias `/api/copilot/run`) — Closed-loop Auto-RL multi-tool execution & UCB1 arm recalculation (`200, 400, 404, 502`)
- `POST /api/v10/openant/scan` (alias `/api/openant/scan`) — OpenAnt Stage 1→2 PoC Exploit Verification & Stage 3 Patch/SARIF engine (`200, 400, 403`)
- `GET /api/openant/scans/:id/sarif` — Export SARIF 2.1.0 security report (`200, 404`)
- `GET /api/v10/commercial/overview` — Tenant plan tier, usage metering, RPM rate-limit headroom, and API keys (`200, 404`)
- `POST /api/commercial/plan` / `POST /api/commercial/keys` / `DELETE /api/commercial/keys/:id` — Commercial plans & SHA-256 hashed API keys (`200, 201, 400, 404`)
- `GET /api/v10/benchmark` — Competitive parity matrix vs Knostic OpenAnt, Manus 2.0, Perplexity Enterprise, and LangGraph (`200`)
- `GET /metrics` — Prometheus 0.0.4 metrics exposition (`200`)


