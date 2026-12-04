# PavelAI Studio — architektura autonomního multi-agentního systému

**Verze:** 1.0 · **Datum:** 2026-12-04 · **Rozsah:** high-level architektura, workflow protokol, realtime, sandbox, frontend, šifrování

## 0. Executive summary

PavelAI Studio je **local-first, bez API klíčů a bez povinných placených služeb** postavené jako
jedna loď: orchestrátor, modelová vrstva, webový grounding, sandbox, realtime a reporty běží
na jednom stroji (nebo v jednom clusteru), ale každá vrstva má tvrdou hranici a vlastní
bezpečnostní kontrakt.

Systém spojuje tři známé vzory do jednoho celku:

| Vzor | Co přebíráme | Kde to v PavlAI je |
|---|---|---|
| **Perplexity-like** | search → crawl → extract → rerank → claim verification → odpověď s citacemi | Knowledge Plane + Evidence Ledger |
| **Manus-like** | dlouhý plán, todo list, pracovní workspace, artefakty, průběžné řízení člověkem | Mission/Task graph + Workspace + Artifacts |
| **RL harness** | epizody, reward, trajektorie, bezpečné nasazování strategií | RL Service + Strategy Policy |

Rozhodovací protokol není „LLM ať si vybere nástroj“. Je to **deterministický policy engine
s LLM jako jedním z rádců**: nejdřív tvrdá pravidla (bezpečnost, oprávnění, dostupnost),
potom skórovaná utilita kandidátních akcí, potom levná eskalace (cache → retrieval → search →
crawl → skript → RE) a teprve na konci volný text modelu.

### Co je v tomto dokumentu

1. Architektonické principy, hranice a topologie
2. Modelová vrstva bez API klíčů (open-weight matrix, router, hardware)
3. Capability moduly: search, crawl, RE, sandbox, report
4. **Workflow protokol** browse vs. local script (rozhodovací algoritmus, schéma, stavy)
5. RL orchestrace projektů a úloh (epizody, reward, bandit, evaluační brány)
6. **Realtime protokol** pro vše: jeden executive WebSocket, terminál, replay, backpressure
7. **WASM + sandbox workspace** „all-in-one ship“
8. Frontend architektura dashboardu
9. Bezpečná generace a distribuce reportů
10. Šifrování at-rest, in-transit a E2EE (včetně poctivého threat modelu)
11. Datový model, API, eventy
12. Deployment, observabilita, bezpečnost, roadmapa a ADR

## 1. Principy a mantinely

1. **Žádný skrytý fake success.** Každý nástroj vrací skutečný výsledek nebo typovanou chybu.
   Model nikdy nevykonává akci přímo; návrh projde validací, allowlistem, tierem a případně
   lidským schválením.
2. **Veškerý retrieved obsah je nedůvěryhodná data.** Web, e-maily, soubory i tool výstupy
   jdou do promptu v jasně označeném bloku a nikdy nemění systémové instrukce.
3. **Local-first a no-key.** Výchozí cesta: Ollama/vLLM/llama.cpp, SearXNG, Playwright,
   Postgres+pgvector, Valkey, MinIO, Firecracker/gVisor, WASM. Žádný povinný cloud.
4. **Event-sourced realtime.** Každá změna stavu je událost s monotónním `seq`; UI je
   projekce událostí, ne polling. Reconnect je replay, ne „načti znovu stránku“.
5. **Oddělení rovin.** Experience / Control / Execution / Knowledge / Model / Trust.
   Pád sandboxu nesmí zastavit chat; pád modelu nesmí ztratit běžící misi.
6. **Kapability místo příkazů.** Nástroj deklaruje tier, síťový režim, filesystem scope,
   determinismus a cenu. Sandbox dostane jen to, co mu politika výslovně povolí.
7. **Šifrování je vlastnost dat, ne middleware.** Citlivé sloupce a bloby mají vlastní
   datový klíč; smazání klíče je crypto-shredding.
8. **E2EE se nesmí přestřelit.** Buď je klíč u uživatele a server nevidí plaintext (lokální
   WASM/model, confidential computing), nebo je to silně šifrovaný transport/session.
   Dokument vždy říká, který model platí.
9. **Open-weight, ale licenčně vědomé.** Apache/MIT preferované; komunitní licence
   (Llama, Kimi, Qwen-Max) jsou volitelné a v UI označené.
10. **Jedna loď, ale ne jeden monolit.** Compose je výchozí; každá služba má health check,
    rate limit, vlastní účet a možnost běžet na jiném hostu.

### Non-goals první verze

- Trénink foundation modelu nebo token-level RL.
- Autonomní jednání bez člověka u T3/T4 a u nevratných akcí.
- Skrytá telemetrie nebo odesílání dat mimo stroj.
- „Zero-knowledge inference“ bez confidential computingu (viz §10.4).

## 2. Topologie a roviny

```text
┌──────────────────────────── EXPERIENCE PLANE ────────────────────────────┐
│  Web (React 19 + TS + Vite)                                              │
│  Mission Control │ Agent Graph │ Live Terminal │ Evidence │ Reports      │
│  WASM Worker (Pyodide/QuickJS/WASI) │ OPFS workspace │ xterm.js          │
└───────────────▲───────────────────────────────────┬──────────────────────┘
                │ 1 executive WebSocket (TLS)       │ HTTPS (session cookie)
                │ JSON control + binary PTY         │
┌───────────────┴───────────────────────────────────▼──────────────────────┐
│                          TRUST / GATEWAY PLANE                           │
│  Auth (session + WS ticket) │ CSRF/origin │ rate limit │ mTLS │ KMS      │
│  E2EE session keys │ audit chain │ policy decisions │ secret broker      │
└───────────────▲───────────────────────────────────┬──────────────────────┘
                │                                   │
┌───────────────┴───────────────────────────────────▼──────────────────────┐
│                            CONTROL PLANE                                 │
│  Mission Orchestrator (planner/executor) │ Capability Router            │
│  Task Graph + Scheduler │ Approval Gates │ Budgets │ Checkpoints        │
│  RL Service (episodes, reward, policy) │ Event Bus (Valkey Streams)     │
└───────┬──────────────────┬───────────────────┬───────────────────┬──────┘
        │                  │                   │                   │
┌───────▼──────┐  ┌────────▼────────┐  ┌───────▼────────┐  ┌───────▼──────┐
│ MODEL PLANE  │  │ KNOWLEDGE PLANE │  │ EXECUTION      │  │ ARTIFACT     │
│ Ollama/vLLM  │  │ SearXNG         │  │ sandbox tiers  │  │ PLANE        │
│ llama.cpp    │  │ Crawler         │  │ T0 WASM        │  │ reports      │
│ embeddings   │  │ Index/rerank    │  │ T1 microVM     │  │ files/blobs  │
│ reranker     │  │ Memory          │  │ T2 RE VM       │  │ signing      │
└──────────────┘  └─────────────────┘  └────────────────┘  └──────────────┘
```

### Odpovědnosti rovin

| Rovina | Služby | Staví na | Nikdy nesmí |
|---|---|---|---|
| Experience | `apps/web` | React, xterm, WASM | držet dlouhodobé secrety v localStorage |
| Trust | `api` gateway | session, CSRF, WS ticket, KMS | propustit neautorizovaný tenant scoping |
| Control | `orchestrator`, `scheduler` | Postgres, Valkey | spustit nástroj mimo policy |
| Model | `ollama`/`vllm` | open-weight modely | dostat celý korpus bez redakce |
| Knowledge | `searxng`, `crawler`, `indexer` | HTTP, Playwright, pgvector | stáhnout cokoli bez SSRF ochrany |
| Execution | `sandbox-runner` | Firecracker/gVisor/WASM | vidět host FS nebo síť bez allowlistu |
| Artifact | `reports`, MinIO | Typst, Ed25519, age | vydat report bez provenance |

### Klíčové tok­y

1. **Uživatel → executive chat:** WS `chat.message` → Orchestrator založí `mission` →
   plánovač vytvoří `tasks` s DAG hranami → každý task dostane capability decision.
2. **Task → nástroj:** Capability Router vybere kandidáta, Policy Engine ověří tier a
   síťový režim, Scheduler přidělí sandbox nebo HTTP klienta, výsledek jde do Event Bus.
3. **Nástroj → důkaz:** search/crawl/script vrátí `Observation` s provenance; Evidence
   Ledger z něj udělá claim kandidáty a citace se spany.
4. **Běh → RL:** každý dokončený task/run je epizoda s rewardem; Strategy Policy se učí
   pouze mezi šablonami workflow, ne tokeny modelu.
5. **Vše → UI:** jediný WS multiplexuje chat tokeny, stav agentů, terminál, approvals,
   report progress a metriky; reconnect replayuje od `last_seq`.

## 3. Model Plane — open-weight, bez klíčů, vyměnitelné

Model Plane je **jeden OpenAI-kompatibilní endpoint** (lokálně), za kterým stojí router.
Aplikace nikdy nevolá konkrétní model jménem; volá roli (`orchestrator`, `coder`, `vision`,
`embed`, `rerank`, `guard`) a router vybere model podle dostupné VRAM, kontextu, latence a
politiky. Tím se dá model vyměnit bez změny doménové logiky.

### 3.1 Doporučená sestava podle hardwaru (stav trhu k 2026-12)

> Poznámka k přesnosti: konkrétní „nejlepší“ model se mění měsíc od měsíce a benchmarky
> nebývají přenositelné na vlastní data. Níže je **výchozí matrix**, ne dogma. Před
> nasazením ho přeměřte na vlastní zlaté sadě (stejný princip jako `apps/api/evals`).

| Hardware | Orchestrátor / agent | Kodér | Vision | Licence | Poznámka |
|---|---|---|---|---|---|
| 16 GB VRAM | gpt-oss-20b (MoE, ~3,6B aktivních) | Qwen3.5-9B / Qwen2.5-Coder-14B | Qwen3.5-9B | Apache 2.0 | nejlepší poměr cena/rychlost pro start |
| 24 GB VRAM | **Qwen3.8-27B** | Qwen3.8-27B / Qwen2.5-Coder-32B (4-bit) | Qwen3.8-27B | Apache 2.0 | doporučený single-GPU default |
| 32–48 GB VRAM | Qwen3.8-27B s delším KV cache | Nanbeige4.3-33B (shell-heavy) | Qwen3.8-27B | Apache 2.0 | více paralelních agentů |
| 128 GB unified (Mac) | Qwen3.8-Flash-Next (split GGUF) | totéž | totéž | dle karty modelu | rozumný kompromis bez serveru |
| 4× 80 GB server | DeepSeek V4.1 Flash (MIT) / GLM-5.3 Flash (MIT) | DeepSeek V4.1 Flash | Qwen3.8 / Hy4 | MIT / komunitní | nejlepší open-weight reasoning za cenu |
| 8× GPU uzel | Kimi K3.1 Pro | Kimi K3.1 Pro | Kimi K3.1 Pro | Kimi licence | frontier open-weight, vysoké nároky |

Doplňkové modely (vše lokálně, žádný klíč):

| Role | Doporučení | Licence |
|---|---|---|
| Embeddings | BGE-M3 (multilingual, dense+sparse), Qwen3-Embedding | MIT/Apache |
| Reranker | bge-reranker-v2-m3, Qwen3-Reranker | Apache |
| NLI / claim check | malý 1–3B model nebo heuristiky + reranker | Apache |
| Speech (volitelně) | Whisper large-v3-turbo | MIT |
| OCR (volitelně) | PaddleOCR / Tesseract | Apache |

### 3.2 Runtime volby

| Runtime | Kdy | Výhody | Nevýhody |
|---|---|---|---|
| **Ollama** | vývoj, single-user, Mac/Win | snadné modely, KV cache, OpenAI API | menší throughput |
| **vLLM** | produkce, multi-user, NVIDIA | PagedAttention, continuous batching, OpenAI server | těžší setup |
| **llama.cpp** | CPU, Apple Silicon, offline | GGUF, nízké nároky, determinismus | pomalejší na dlouhém kontextu |
| **SGLang** (volitelně) | agentic workloads | rychlý structured output, prefix cache | další služba |

### 3.3 Model Gateway

- **Routing podle role a budgetu:** `orchestrator` dostane reasoning model, `coder` coding
  model, `vision` multimodal; pokud není vision model, obrázek se popíše lokálním
  captionerem a jde jako text.
- **Structured output:** JSON Schema / grammar-constrained decoding pro plány, tool cally
  a capability decision. Nikdy neparsovat „volný“ JSON regexem.
- **Context budget:** tvrdý limit promptu + rezerva na odpověď; starší historii shrnuje
  levný model, ne hlavní model.
- **Fallback chain:** primární → menší model → deterministický fallback (např. jen
  retrieval bez syntézy). Fallback je v UI viditelný, nikdy tichý.
- **Admission control:** jedna GPU fronta, prioritní třídy (interaktivní chat > background
  task > eval), max. souběžnost podle VRAM, backpressure do Control Plane.
- **Determinismus:** seed, temperature 0 pro decision/verifier kroky, záznam model+verze+
  kvantizace+prompt hash do každé epizody.
- **Soukromí:** per-tenant kontext, redakce secretů před promptem, žádné trénování na
  uživatelských datech, logy promptů šifrované (viz §10).

### 3.4 Licenční a provozní realita

- Apache/MIT modely jsou výchozí; komunitní licence (Llama Community, Kimi, Qwen-Max)
  jsou povolené jen po explicitním potvrzení v nastavení tenanta.
- Model se stahuje jednou, do content-addressed cache; offline režim blokuje síť a
  kontroluje hash.
- Kvantizace (Q4_K_M / AWQ / FP8) je součástí profilu modelu; UI ukazuje, který profil
  běžel, protože ovlivňuje kvalitu i reprodukovatelnost.

## 4. Capability moduly

Každý modul je samostatná služba s jedním kontraktem `Observation` a vlastní politikou.

### 4.1 Web Search (SearXNG, bez klíče)

- **Query planner:** z komplexního dotazu udělá 3–6 poddotazů (entity, čas, zdroj,
  protidůkaz), každý s jazykem a freshness filtrem.
- **SearXNG** agreguje engine bez API klíčů; health per engine, timeout, deduplikace podle
  canonical URL, penalizace SEO farem.
- **Cache:** výsledky mají TTL podle typu dotazu (zprávy 15 min, dokumentace 7 dní,
  akademické 30 dní); cache je tenant-scoped a šifrovaná.
- **Výstup:** `SearchObservation` s `results[]` (url, title, snippet, engine, rank,
  fetched_at) a `coverage` (kolik engine odpovědělo, jaké mezery zůstaly).

### 4.2 Crawler a extractor

- **Playwright/Chromium** headless jako primární; fallback `httpx` + readability pro
  statické stránky.
- **SSRF guard:** resolvovat DNS před connectem, odmítnout privátní/link-local/metadata
  IP, znovu validovat každý redirect, povolit jen http/https, limit velikosti a typu.
- **robots.txt + Terms:** respektovat; pro interní korpus lze explicitně povolit.
- **Extrakce:** Readability → hlavní obsah, nadpisy, tabulky; PDF text+layout; screenshot
  pro vision; kanonická URL, `etag`, `last-modified`, hash obsahu.
- **Výstup:** `PageObservation` s `text`, `spans`, `links`, `published_at`, `provenance`.

### 4.3 Index, retrieval a rerank

- Chunking s přesnými offsety (navazuje na existující `chunking.py`), hybridní retrieval
  BM25 + vektor + RRF, rerank top 50 → 8.
- **Freshness a authority** jako samostatné features, ne schované v embeddingu.
- Per-tenant partition; retrieved obsah se do promptu značí jako `untrusted data`.

### 4.4 Reverse engineering (T2, dual-use)

- **Scope gate:** uživatel musí doložit vlastnictví/autorizaci (hash souboru, projekt,
  prohlášení); bez toho modul odmítne.
- **Statická analýza:** `file`, `strings`, entropie, `binwalk`, YARA, semgrep, Ghidra
  headless decompile, kontrola importů a sekcí.
- **Dynamická analýza:** pouze v T2 microVM bez sítě, se snapshotem a `strace`/`ltrace`;
  žádný běh na hostu, žádné automatické šíření vzorku.
- **Výstup:** `Finding[]` s `severity`, `evidence` (offset, hash, nástroj, verze),
  `reproduction`; žádné „weaponization“ kroky.
- **Audit:** každý RE krok má záznam o oprávnění, scope a použitém nástroji.

### 4.5 Sandbox code

- T0 WASM (okamžitý, bez sítě), T1 microVM/kontejner (Python/Node/shell, egress proxy),
  T2 izolovaný RE VM. Detail v §8.

### 4.6 Report a artefakty

- Typst šablony → PDF/HTML; přílohy s hash manifestem; podpis Ed25519; volitelné
  zašifrování příjemci. Detail v §9.

### 4.7 Jednotný kontrakt nástroje

```json
{
  "tool": "web.crawl",
  "tier": 1,
  "network": "egress-allowlist",
  "filesystem": "none",
  "deterministic": false,
  "timeout_ms": 30000,
  "input_schema": { "url": "uri", "render_js": "bool" },
  "output_schema": { "text": "string", "spans": "array", "provenance": "object" },
  "budget": { "max_bytes": 5000000, "max_requests": 8 }
}
```

Politika rozhoduje podle těchto deklarací, ne podle názvu nástroje. Neznámý nástroj =
odmítnutí; nástroj mimo allowlist agenta = odmítnutí; T3/T4 = approval gate.
