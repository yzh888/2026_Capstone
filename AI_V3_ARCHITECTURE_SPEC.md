# AI V3 Architecture Specification

**Status: DESIGN ONLY — no AI V3 implementation authorized by this document.**  
**Design date / approved revision:** 2026-10-05, Australia/Sydney  
**Repository:** `<GIT_ROOT>`  
**Application:** WorkShop-AI/  
**Inspected branch:** SHUXUAN_RANKING_V2_PR  
**Inspected HEAD:** 100aec843a603209c3b0eec38439c1a5684b5d77  
**Baseline:** CURRENT_AI_ARCHITECTURE_AUDIT.md, dated 2026-10-01.

The approved product decision replaces the final recommendation architecture with a generative LLM that selects tools, observes database evidence, asks contextual questions, and chooses a justified provider order. Ranking V2 is retained solely as legacy research and an offline baseline. It is not a V3 tool, dependency, fallback, decision authority, or prerequisite. No RAG, vector database, new Python orchestrator, or heavy agent framework is included in the initial implementation.

**Approved MVP boundary:** Personnel 2 / Shuxuan owns the complete V3 implementation, including the model-directed reasoning loop and frontend integration. Personnel 1's externally existing prototype and future work are not critical-path dependencies. Initial V3 uses authenticated users, one backend process, synchronous HTTP, three persistence tables, five factual tools plus one internal task-state function, and no review-text or MiniLM tool. The product/demo context is Türkiye, using Istanbul locations, TRY pricing and Europe/Istanbul time where applicable. Australia/Sydney above is only the audit date context.

This specification records observed local code separately from user-reported work and proposed behavior. Proposed table names, paths, APIs, defaults, and acceptance targets below do not imply that they already exist or have been tested.

## 1. Current-state delta since CURRENT_AI_ARCHITECTURE_AUDIT

### 1.1 Verified local state and scope

The audit's recorded HEAD was 100aec8; the current checkout remains at the same commit. There are no tracked or staged changes. Before this design file was created, the untracked paths were:

- CURRENT_AI_ARCHITECTURE_AUDIT.md
- WorkShop-AI/AI_Ranking_V2/ml_data/
- 图库 - 快捷方式.lnk

The complete tracked and non-ignored untracked inventory contains 389 existing files. Inventory, source searches, and targeted reads covered backend, frontend, mobile, SQL migrations and migration tooling, project requirements, Python ai-service, Ranking V2, tests, deployment files, and research reports. Binary attachments, the spreadsheet, PDF, and shortcut were inventoried; they are not executable proof of current architecture. Ignored dependencies, secrets, generated output, and Git internals were excluded from application-source searches. No populated environment file was opened. No remote fetch, checkout, service start, API inference, migration, package installation, or database-mutating test was performed.

The other local branch, SHUXUAN_ZHANG_AI, was inspected by file-tree names without switching branches; no conversation/assistant/LLM filename appeared there. This does not establish what is present in a collaborator's working tree or on an unfetched remote branch.

| Area | October 1 audit | Current local evidence / delta |
| --- | --- | --- |
| Live LLM invocation | None | Still none in this checkout; manifests/source searches contain no generative client |
| Location-aware flow | Node → DB → MiniLM → Ranking V2 | Same imports, HTTP endpoints, mapping, and finalScore |
| No-location flow | Semantic preview | Still semantic sorting with rating tie-breaks and fixed confidence threshold |
| Clarification | One-shot templates | Still query replacement; no linked AI conversation |
| AI persistence | None | No ai_conversations, ai_messages, or ai_tool_events migration |
| Personnel 1 conversational prototype | Not present in audit | Confirmed by the user to exist externally and not be merged; it has not been inspected here |
| Deployment | DB/API Compose plus manual Python services | Same; only WorkShop-AI/backend/docker-compose.yml defines services |
| Research | Offline annotation/enrichment work | Present as untracked ml_data; no trained production model observed |
| Product direction | Audit allowed optional V2 reuse | Superseded: V3 must never use a deterministic recommendation engine |

There is no verified executable delta from the earlier audit. The new delta is the explicit product/architecture mandate and the reported Personnel 1 prototype, whose implementation cannot be evaluated from this checkout.

### 1.2 Exact current call graph

Frontend SearchResultsPage.tsx calls recommendationApi.guide, then chooses:

- With coordinates and supported filters: POST /api/v1/recommendations.
- Without coordinates: POST /api/v1/recommendations/preview.
- Other filters, custom sort, later result pages, or AI failure: ordinary searchApi.search.

The location-aware backend calls recommendation.repository.findRecommendationCandidates, then ai-recommendation-client.service.requestAiRecommendations → Python /ai/integrated-recommendations → score_candidate_texts → rank_with_v2 → /ai/rank-providers → recommend_v2. Python selects one service per provider by maximum semantic similarity. Node enriches returned service IDs, can infer a category from the strongest semantic factor, filters that category, and renumbers results. finalScore, factorScores, and rankingReasons remain deterministic V2 outputs.

### 1.3 Database facts that constrain V3

- Migrations 001–008 are present. The static test expects 26 application tables, including provider profile extensions; its businessTableCount is a legacy required-list count of 22. Neither number should be mistaken for the number of tables actually applied to a running DB.
- providers has verification_status, experience_years, rating_average, and rating_count, but no active-status column. Account activity is users.account_status; service visibility is services.status.
- categories supports a parent relation and is_active. Only six top-level categories are seeded; documented subcategories are proposals.
- services stores one BIGINT price_minor and CHAR(3) currency, normally TRY. Product documents describe a reference/indicative price with quotation-first booking; the schema does not encode fixed/hourly/starting-from semantics.
- provider_service_areas joins locations with radius_km. The selected location is a coverage centre, not a live provider position or measured travel route.
- availability is recurring day-of-week/local time with timezone and validity dates; it does not guarantee appointment capacity.
- bookings has actual timestamp intervals and lifecycle status, but no capacity or exclusion constraint preventing all overlapping bookings.
- reviews originates from completed bookings; migration 007 enforces relationships and refreshes provider rating summaries.
- Migration 008 contains private business identifiers and credential document storage keys. These must never enter model context.
- Existing conversations/messages are customer-provider messaging with participant constraints and cannot represent assistant turns.

## 2. Personnel 1 code assessment

### 2.1 Existing contribution reported by the user

Personnel 1 is credited for the real generative call, conversation-llm.service.js, conversation-assistant.service.js, client-held recent history, conversational UI, language interpretation, semantic classification/retrieval, and fallback behavior. The user confirms this prototype exists externally and has not been merged into this checkout. It was not inspected in this repository.

No conclusion can currently be made about that prototype's exact endpoint, LLM vendor/model, timeout/retry handling, schema validation, auth, prompt, or license. Do not invent those details or silently import another branch.

### 2.2 Assessment of code available here

| Local component | Verified behavior | V3 disposition |
| --- | --- | --- |
| ai-service/main.py | Regex/substring parsing; mock legacy recommendations; integrated V2 path | Legacy; no orchestration reuse |
| ai-service/embeddings.py | all-MiniLM-L6-v2 embeddings and cosine similarity; eager mock embeddings; inference lock | Optional future retrieval primitive only |
| ai-service/v2_client.py | Synchronous POST /ai/rank-providers | Prohibited in V3 |
| assistant-guidance.service.js | Regex greetings/off-topic/unclear handling; fixed examples | Do not use as reasoning core |
| nlp-search.service.js | Deterministic parsing | Existing search remains; V3 understanding comes from LLM |
| semantic-preview.service.js | Semantic score sort and rating tie-break | Do not wrap as a V3 recommendation tool |
| SearchResultsPage.tsx | One-shot branch logic and automatic plain-search fallback | Replace AI entry path in a later phase |

### 2.3 Reuse gate when prototype is supplied

Read the exact prototype revision before reuse. Retain useful UX, vocabulary tests, prompt examples, input normalization, and generative integration lessons with attribution. Replace client-supplied trusted history/state with server persistence. Adapt a compatible client to the Responses boundary rather than importing legacy recommendation orchestration. A Chat Completions-only prototype is a reference contribution, not the V3 engine. Remove the V2 dispatch from the V3 path. Personnel 2 / Shuxuan proceeds with the complete V3 critical path independently. Personnel 1's future delivery, review or integration is not a prerequisite. Compatible ideas/UI/tests may be reused after inspection with attribution; the prototype cannot redefine V3 architecture or reintroduce its Ranking V2 dispatch.

## 3. Exact legacy components that V3 must not depend on

V3 production imports, tools, HTTP dispatch, automatic fallback, and deployment dependencies must exclude:

| Path / symbol / endpoint | Reason |
| --- | --- |
| WorkShop-AI/AI_Ranking_V2/app/api.py::rank_providers; /ai/rank-providers | Deterministic final ranker |
| AI_Ranking_V2/app/recommendation/ranking.py::recommend, recommend_v2, weighted_score, ranking_reasons | Weighted scores, final order, fixed reasons, Top-K |
| AI_Ranking_V2/app/recommendation/config.py::DEFAULT_WEIGHTS, RankingWeights | Fixed seven-factor policy |
| AI_Ranking_V2/app/recommendation/scoring.py::calculate_factor_scores, calculate_factor_scores_v2 | Normalized recommendation factors |
| ai-service/v2_client.py::rank_with_v2 | Transitive ranker dependency |
| ai-service/main.py::integrated_recommendations; /ai/integrated-recommendations | Always routes into V2 |
| ai-service/main.py::build_hybrid_recommendation; /ai/recommendations | Separate 60/25/15 weighted recommendation formula |
| /recommend-providers; /semantic-recommendations; ai-service/providers.py | Mock/provider selection and semantic final order |
| backend/src/services/recommendation.service.js::recommend, buildAiCandidate, buildPublicResult | V2 orchestration, factor contract, rank rewriting |
| backend/src/services/ai-recommendation-client.service.js::requestAiRecommendations | Integrated legacy HTTP client |
| backend/src/services/semantic-preview.service.js::previewRecommendations | Semantic final ordering presented as a preview |
| frontend/src/api/recommendations.ts and /recommendations, /guide, /preview | Existing one-shot AI entry contract |

Do not blindly wrap recommendation.repository.findRecommendationCandidates: it currently truncates after rating_average/rating_count ordering and omits account/category activity checks. Reimplement a dedicated factual query under ai-v3/repositories, sharing the pool and proven distance formula, rather than sharing a ranking service. Hard filters, distance, schedule overlap, exact price comparison, and visibility are permitted facts/rules; combining them into a fixed suitability score is prohibited.

Legacy files and tests remain intact during initial V3 implementation. Offline evaluation may execute V2 in a separate process; production V3 must start and pass with both Python services stopped.

## 4. V3 architecture diagram

~~~mermaid
flowchart TD
  U[React assistant: new user turn and optional form input] --> A[Express /api/v1/ai-v3]
  A --> G[Ownership, limits, request validation]
  G --> P[(Conversations, messages, tool events)]
  G --> O[Node reasoning/tool loop]
  P --> O
  O <--> L[Responses API native function calls]
  O --> T[Allowlisted tool dispatcher]
  T --> R[Public factual repositories and hard-rule services]
  R --> DB[(Marketplace PostgreSQL)]
  T --> E[Validated evidence in tool events and memory]
  E --> O
  O --> V[Final schema and grounding validation]
  V --> H[Hydrate facts and render supported explanations]
  H --> P
  H --> U
  T -. later optional retrieval .-> M[MiniLM scorer over DB candidate text]
  U --> S[Explicit manual-search action]
~~~

The model controls questions, tool selection, evidence comparison, and recommendation order. The server controls authorization, schemas, query bounds, factual truth, hard eligibility, freshness, and persistence. The formatter never sorts or scores recommendations.

## 5. Exact source-directory design

Paths below are relative to WorkShop-AI/backend/src/ai-v3/. The proposed module follows the current CommonJS JavaScript backend. Files are introduced when their phase needs them; Phase 1 does not scaffold all later features.

~~~text
ai-v3/
  index.js
  config/env.js
  llm/responses-client.js
  llm/system-instructions.js
  llm/context-builder.js
  orchestration/reasoning-loop.js
  orchestration/conversation-state.js
  orchestration/turn-guard.js
  orchestration/evidence-ledger.js
  tools/registry.js
  tools/dispatcher.js
  tools/get-service-categories.js
  tools/resolve-location.js
  tools/update-task-state.js
  tools/search-providers.js
  tools/get-provider-details.js
  tools/check-provider-availability.js
  repositories/conversation.repository.js
  repositories/message.repository.js
  repositories/tool-event.repository.js
  repositories/catalog.repository.js
  repositories/provider-evidence.repository.js
  repositories/availability.repository.js
  services/conversation.service.js
  services/location.service.js
  services/eligibility.service.js
  services/availability.service.js
  services/grounding.service.js
  services/response-mapper.js
  schemas/api.schemas.js
  schemas/task-state.schema.js
  schemas/tool-arguments.schemas.js
  schemas/tool-results.schemas.js
  schemas/evidence.schema.js
  schemas/decision.schema.js
  schemas/public-response.schema.js
  http/routes.js
  http/controller.js
  http/ownership.js
  observability/events.js
~~~

Evidence is stored inside completed tool-event results and indexed in memory while a turn runs. There is no initial run.repository.js, evidence.repository.js, retention.service.js, distributed worker, or lease service. turn-guard.js is a small process-local map with cleanup, not a job framework.

Deferred files, excluded from initial imports/registry: tools/get-provider-reviews.js, repositories/review.repository.js, tools/semantic-retrieve-providers.js and services/semantic-client.js. Review-text retrieval and optional MiniLM do not block core reasoning. Public aggregate rating/count may still be read as provider facts.

Shared infrastructure reuse is limited to the database pool/transactions, AppError, asyncHandler, validation, authentication, and explicit public response conventions. The exact phase/file mapping is in section 21.

## 6. LLM provider/client design

Use the official OpenAI JavaScript SDK behind responses-client.js when implementation begins; add and lock a verified compatible version then. No dependency is installed now. A single injectable interface, createResponse(input, tools, outputSchema, signal), supports deterministic mocked tests without real API calls.

The adapter uses Responses-native function definitions and function_call/function_call_output items with matching call_id. Final output uses text.format with a strict json_schema. Strict tools require every property to be required, nullable where optional, and additionalProperties:false on each object. Application Zod validation remains mandatory. [Official function-calling guide](https://developers.openai.com/api/docs/guides/function-calling), [structured-output guide](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses).

| Variable | Proposed policy |
| --- | --- |
| AI_V3_API_KEY | Secret; required only when V3 enabled; server only; no fallback to unrelated credentials |
| AI_V3_BASE_URL | Default https://api.openai.com/v1; deployment-owned HTTPS allowlist; not request-controlled |
| AI_V3_MODEL | Required when enabled; no default model embedded in business logic |
| AI_V3_REASONING_EFFORT | Optional; validated against the deployed model; omit if unsupported |
| AI_V3_TIMEOUT_MS | Proposed 45000; entire turn deadline, including tools, repairs and retries |
| AI_V3_MAX_TOOL_ROUNDS | Proposed 8, allowed 1–12; responses containing tool calls |
| AI_V3_ENABLED | Proposed false default; disable without breaking marketplace startup |
| AI_V3_MAX_OUTPUT_TOKENS | Proposed 2500; client/model capability checked |
| AI_V3_MAX_TOOL_CALLS | Proposed 20 per turn, separate from round limit |

Disable automatic SDK retries and manage at most one transient retry inside the absolute deadline; do not multiply the turn budget by the number of rounds. Set a bounded request timeout based on remaining time. Retry only transient transport/429/5xx errors; honor Retry-After within budget. Never retry auth/config/schema errors as transient errors. Capture usage and provider request ID, without raw key or request content in logs.

No assumption that a custom base URL supports Responses, strict output, reasoning settings, or opaque reasoning continuation. Run a capability contract check for any alternative provider. An incompatible provider disables V3; it does not silently switch to Chat Completions JSON parsing.

Use store:false and replay locally controlled input. Preserve all required output items, including opaque reasoning continuation items, in memory within the current tool loop; pass them back unchanged and never display/decrypt/log their content. Do not request reasoning summaries or hidden chain-of-thought. Between user turns reconstruct context from validated task state, bounded user/assistant messages, and evidence references; no hidden reasoning persistence is required. [Official reasoning guide](https://developers.openai.com/api/docs/guides/reasoning).

System instructions establish scope, read-only tools, untrusted provider text, evidence-only facts, clarification for material ambiguity, bounded recommendations, uncertainty, and no guarantees about price or reservations. No web/file-search, code execution, arbitrary SQL, booking, payment, or messaging tool is exposed.

## 7. Conversation persistence design

PostgreSQL is authoritative. The browser sends a new utterance plus validated form choices; it never supplies trusted history, task state, model output, provider evidence or tool results. Initial access requires an authenticated active customer account.

### 7.1 Three-table MVP

Use ai_conversations, ai_messages and ai_tool_events:

- ai_conversations owns the latest committed task state, revision and owner.
- The user ai_messages row is also the turn record: idempotency key, input hash, processing status, task snapshot and small execution metadata. Its UUID is turn_id.
- One assistant message links to that user message and contains the persisted validated response.
- ai_tool_events records calls and validated results. Each result contains field-level evidence entries with server-issued evidence IDs and provenance. The in-memory ledger is reconstructed from those records when needed.

A separate ai_runs table would duplicate the one synchronous execution per submitted user message. A separate ai_evidence table would normalize evidence that the MVP only reads by conversation/turn; a bounded JSONB evidence array already preserves exact fact/citation provenance. Neither table is required for reasoning or grounding now. Reconsider ai_runs only if independent attempts/jobs become a real requirement, and ai_evidence only if measured query volume or cross-turn evidence management justifies indexed fact rows. These are optional later migrations.

### 7.2 Task state and provenance

The strict task schema appears in update_task_state. It holds problem description, canonical category IDs, a server-issued location_ref, nullable budget/currency, requested interval/timezone, urgency, named needs, hard/preference importance, schedule/verification rules, and source_refs.

Server-managed metadata adds schema_version, revision, field_status (unknown / inferred / user_confirmed), location provenance/precision, and pending clarification. Metadata is never model-authorable. Location references bind user-selected coordinates or database area-centre coordinates, not coordinates invented by the model.

The model proposes updates through update_task_state. Validate source message IDs and literal quotes, money/time values and known category/location IDs. A valid quote proves provenance, not correct semantic interpretation; consequential ambiguity requires clarification. Explicit form choices or unambiguous user statements can confirm a value; a model cannot self-certify it.

Short answers preserve earlier known values. Replacement/removal requires a user correction. Within a turn, accepted updates change the working state and increment its revision; they are recorded in the update_task_state event and user-message task_snapshot. Only a successful final clarification/decision atomically commits that state to ai_conversations. Failed/interrupted turns retain their trace but do not replace the committed state. Their user messages remain visible and can be reconsidered in a new turn; failed working state is never silently trusted.

Relative times use the recorded current date and the user's confirmed IANA timezone. Türkiye demos use Europe/Istanbul and TRY; the initial UI may visibly propose those defaults for Turkish locations, while ambiguous currency/time inputs still require confirmation. Never derive product geography from the developer's location.

### 7.3 Simplest correct single-instance turn handling

The MVP deployment runs exactly one Node process that serves AI requests: no cluster, overlapping deployment processes, worker service or multiple API replicas.

1. Check ownership and idempotency before checking expected_revision. An exact duplicate must remain replayable after the conversation revision changes.
2. Reserve a conversation key synchronously in a process-local Map before any awaited turn work. Different conversations can run independently. A different simultaneous request on the same conversation returns 409 TURN_IN_PROGRESS. An identical active request returns 202 with turn_id once its row is persisted; before that, return 409 with retry guidance.
3. In a short DB transaction lock the conversation row, recheck idempotency/revision, insert one processing user message and its starting task snapshot. A partial unique index allows only one processing user row per conversation. Release the connection before LLM/network work.
4. Keep the guard for the entire bounded synchronous request, including final DB write. All tool and LLM calls share an absolute deadline; database queries have bounded statement timeouts. Every tool/state/success write checks the originating user row is still processing and its deadline has not elapsed. Terminal failure/interruption writes may occur after the deadline but still require processing status. Late callbacks cannot write into a new turn or a finalized/interrupted turn.
5. On success, one transaction verifies processing status and the starting committed revision, appends one assistant message, marks the user turn completed, and commits the working state. Only then return the response. A failed validation/tool/model call records a failed turn and safe unavailable response if DB access permits.
6. Release the Map entry in finally. If failure persistence was impossible, keep the durable processing row as a recovery marker: on the next authorized request, while holding that conversation's Map guard, mark an orphaned processing row interrupted before accepting a new turn. Do not automatically replay model calls.
7. On startup, before accepting AI traffic, mark leftover processing messages and unfinished tool events interrupted. This is a bounded one-time recovery query, not a background sweeper. It is correct only because the previous backend process has stopped. If recovery cannot complete, AI readiness stays false.

Idempotency key uniqueness is (conversation_id, client_request_id); store a hash of validated text/context/expected_revision. Same key/different payload returns 409 IDEMPOTENCY_CONFLICT. Completed/failed duplicates return the recorded response without new inference; interrupted turns return their interrupted status. An explicit retry after terminal failure is a new user submission with a new key, visibly recorded as another turn. Transport retries reuse the original key.

On client disconnect, finish the already accepted turn within its deadline and persist the result; the client recovers through GET conversation. Shutdown drains active requests or terminates the process before replacement startup. DELETE returns 409 while a turn is processing; owner deletion proceeds once terminal. No guest tokens, lease renewal, takeover, fencing generation, worker resumption or distributed coordination is required.

Multi-instance deployment would invalidate the process-local ownership assumption; enabling it is a future hardening project, not an MVP configuration toggle.

## 8. Proposed database migration tables/columns

Propose additive WorkShop-AI/backend/database/migrations/009_ai_v3_conversations.sql. If 009 is occupied at implementation time, reserve the next number. Do not edit 001–008 or add nested BEGIN/COMMIT; the existing runner owns transactions/checksums.

Use UUID DEFAULT gen_random_uuid() for entities and TIMESTAMPTZ for timestamps. This migration creates three tables, with no ai_runs or ai_evidence table.

| Table | Exact proposed columns |
| --- | --- |
| ai_conversations | id UUID PK; user_id UUID NOT NULL FK users ON DELETE CASCADE; creation_request_id UUID NOT NULL; creation_request_hash CHAR(64) NOT NULL; task_state JSONB NOT NULL DEFAULT '{}'; state_revision INTEGER NOT NULL DEFAULT 0; created_at, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW() |
| ai_messages | id UUID PK; conversation_id UUID NOT NULL FK ai_conversations ON DELETE CASCADE; turn_id UUID NULL; sequence_no BIGINT NOT NULL; role VARCHAR(12) NOT NULL; body TEXT NULL; structured_content JSONB NULL; client_request_id UUID NULL; request_hash CHAR(64) NULL; processing_status VARCHAR(16) NULL; input_revision INTEGER NULL; task_snapshot JSONB NULL; execution_metadata JSONB NULL; error_code VARCHAR(80) NULL; created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(); finished_at TIMESTAMPTZ NULL |
| ai_tool_events | id UUID PK; conversation_id UUID NOT NULL FK ai_conversations ON DELETE CASCADE; turn_id UUID NOT NULL; call_id VARCHAR(160) NOT NULL; tool_name VARCHAR(80) NOT NULL; tool_version VARCHAR(40) NOT NULL; task_revision INTEGER NOT NULL; arguments JSONB NOT NULL; result JSONB NULL; status VARCHAR(16) NOT NULL; error_code VARCHAR(80) NULL; duration_ms INTEGER NULL; started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(); finished_at TIMESTAMPTZ NULL |

### Constraints, meaning and indexes

- ai_conversations.user_id is mandatory. Unique (user_id, creation_request_id); creation_request_hash rejects mismatched reuse. task_state must be an object and state_revision >=0. Reuse set_updated_at for its update trigger.
- Messages have role user / assistant and unique (conversation_id, sequence_no). Allocate sequence numbers under the short conversation row lock.
- User rows: turn_id NULL (their own id is the turn identity); client_request_id/request_hash/input_revision/task_snapshot/execution_metadata NOT NULL; body nonempty; processing_status processing / completed / failed / interrupted.
- Assistant rows: turn_id NOT NULL; structured_content is an object; client_request_id/request_hash/processing_status/input_revision/task_snapshot/execution_metadata NULL. body is optional rendered text.
- User status processing requires finished_at NULL; terminal status requires finished_at. Nonnegative input revisions; strict JSON object checks where present.
- Unique (conversation_id, client_request_id) WHERE role='user'. Unique (conversation_id) WHERE role='user' AND processing_status='processing'. Unique (conversation_id, turn_id) WHERE role='assistant' ensures one final response per turn.
- Add unique (id, conversation_id) on messages. Both assistant (turn_id,conversation_id) and tool-event (turn_id,conversation_id) reference ai_messages(id,conversation_id) ON DELETE CASCADE. A small shared constraint trigger validates that the referenced row is role='user'; no run/message circular FK exists. No endpoint deletes individual messages.
- Tool events: unique (turn_id,call_id); status processing / completed / failed / interrupted; arguments object; result object when complete; nonnegative revision/duration; terminal events have finished_at. Completion is one guarded transition; completed result/evidence content is immutable in repository code. Later reads create new events.
- execution_metadata is a strict versioned object containing configured/actual model (nullable before a real call), prompt_version, schema_version, deadline_at, tool_rounds, tool_calls, input_tokens/output_tokens (nullable), and duration_ms (nullable). It contains no hidden reasoning. Phase 1 uses no fake model/version or token measurement.
- task_snapshot stores the latest validated working task state for that user turn, including the starting revision. Authoritative conversation state changes only during successful finalization.
- result follows section 9.3 and includes its bounded evidence array. Each evidence entry has id, provider_id/service_id, source row/field/value, source_updated_at, epistemic_status and query_context_hash. Derived facts additionally record their input provenance in the typed fact_value object: source record IDs/versions and a formula version; their displayed scalar is extracted by its allowlisted fact_path. Event/envelope supplies conversation/turn/revision, tool/version and observed_at/expires_at. The ledger combines these into complete records; no provider facts are dropped by omitting a separate table.
- Evidence provider/service/source IDs inside JSON are audit snapshot identifiers; the application checks actual relationships/visibility/freshness before use. Deleting a marketplace entity does not rewrite historical snapshots, and a deleted entity cannot be recommended by fresh tools.
- Index conversations(user_id,updated_at DESC), messages(conversation_id,sequence_no), tool_events(conversation_id,turn_id,started_at), plus the unique indexes above. No JSONB/GIN evidence index is required before a measured need.
- Cap a conversation at 100 user turns (require a new conversation after that), a turn at the configured tool-call budget, and each tool result at 64KiB after safe projection. Oversized results return a bounded error or explicitly paginated/truncated result; never truncate JSON or silently discard cited facts.

Owner deletion cascades through all three tables. Data expiry/automated retention jobs are deferred; the demo runbook must state retention and provide a deliberate manual cleanup procedure. No promise of timed deletion is made without such a procedure.

Do not insert AI conversation/turn IDs into existing recommendation_logs.request_id or user_interactions.request_id, which reference service_requests. V3 metadata belongs in its own messages/events.

Update database/scripts/validate.js, tests/database-static.test.js, migration README, ERDs, dictionary and plan using actual migration counts. The migration adds three tables, the conversation updated_at trigger and the message-target constraint trigger(s), not the previous five-table design. Rehearse it in a disposable schema; no migration is run by this design task.

## 9. Full tool registry and tool schemas

### 9.1 Registry and trust boundaries

The initial registry contains five factual tools: get_service_categories, resolve_location, search_providers, get_provider_details and check_provider_availability. Coverage is computed inside provider retrieval/details using the resolved location; no separate scoring tool is needed. One internal control function, update_task_state, lets the LLM propose validated working-state changes before retrieval. Thus there are six native functions in the first reasoning slice. Marketplace tools are read-only.

get_provider_reviews and semantic_retrieve_providers are deferred contracts only. They are not registered, implemented, advertised to the model or required by Phases 1–7. First prove the six-function loop before adding either.

| Tool | Data/source boundary | Validation and execution bounds |
| --- | --- | --- |
| get_service_categories | categories, active only, canonical id/name/slug/parent | limit 1–50; cursor server-issued; category UUIDs must be known before use |
| resolve_location | Coarse locations catalogue, no street address in output | city 1–120, district null or 1–120, country null or ISO uppercase; limit 1–10; ambiguity returns choices; never guesses coordinates/timezone |
| update_task_state | Current conversation messages/form choices and known tool IDs | expected_revision exact; sources must be from owner conversation; state/need count/strings bounded; invalid or ambiguous changes return field errors |
| search_providers | Active services/categories, providers joined to active users, covering service areas | confirmed location_ref required; category IDs active/known; limit 1–20; max 60 unique provider-service pairs per turn; signed cursor bound to query hash/revision |
| get_provider_details | Candidate IDs from ledger; public services/profiles and aggregate rating/count; provider verification_status only initially | 1–5 providers, <=10 service IDs; ownership relation checked; active visibility rechecked; no PII/document storage keys |
| check_provider_availability | availability + aggregate bookings overlap | known candidate pair; offset-aware starts/ends, end>start, max 7-day window; valid IANA timezone; intervals consistent with task; no booking/customer IDs |
| get_provider_reviews — OPTIONAL LATER | reviews of known provider; chronological bounded page | limit 1–10, max 20 reviews/provider/turn; redact customer identifiers; no positivity/sentiment filter |
| semantic_retrieve_providers — OPTIONAL LATER | Later: DB-eligible service IDs and their text, MiniLM /score-candidates only | <=60 supplied IDs; limit 1–20; timeout/length/score validation; no mock catalogue, integrated endpoint, or V2; output scores are similarity only |

Search uses hard eligibility only: s.status='active', c.is_active, users.account_status='active', p.verification_status not rejected/suspended, active provider role where the identity model requires it, and at least one covering service area. A user-confirmed verified-only rule is enforced, but unverified is not universally ineligible. Do not invent p.status.

Candidate pages use stable provider_id/service_id keyset ordering, explicitly labelled traversal order. No rating-prioritized LIMIT and no hidden weighted preselection. query_text may apply escaped literal SQL matching to service title/description/skills; zero results can prompt the LLM to broaden text within the same confirmed category, or ask for permission to relax a user constraint. This is ordinary relational retrieval, not RAG. A signed cursor cannot change filters or exceed budgets. Always return has_more and search completeness; do not claim global best provider from a capped sample.

Hard reference-price ceilings filter only explicitly confirmed listed-price constraints, in the same currency. An overall-job budget remains a contextual preference because final quote costs are unknown. No automatic currency conversion. Multiple services per provider remain separately available; the LLM chooses the relevant service and may recommend at most one service per provider in one final list.

### 9.2 Complete native function argument schemas

The first six JSON objects below are the initial Responses native function definitions. All fields are required; null/empty array represents absence as described above. Application validators add UUID/date/length/range/relation checks without assuming the provider's JSON Schema subset enforces them. Deferred review/MiniLM definitions are shown in a separate block solely to preserve the future interface design.

~~~json
{"type":"function","name":"get_service_categories","description":"Read active database categories; taxonomy only.","strict":true,"parameters":{"type":"object","properties":{"cursor":{"type":["string","null"]},"limit":{"type":"integer"}},"required":["cursor","limit"],"additionalProperties":false}}

{"type":"function","name":"resolve_location","description":"Find existing coarse locations; never geocode from model memory.","strict":true,"parameters":{"type":"object","properties":{"country_code":{"type":["string","null"]},"city":{"type":"string"},"district":{"type":["string","null"]},"limit":{"type":"integer"}},"required":["country_code","city","district","limit"],"additionalProperties":false}}

{"type":"function","name":"update_task_state","description":"Propose user-grounded task changes; server validates sources and revision.","strict":true,"parameters":{"type":"object","properties":{"expected_revision":{"type":"integer"},"task":{"type":"object","properties":{"problem_description":{"type":["string","null"]},"category_ids":{"type":"array","items":{"type":"string"}},"location_ref":{"type":["string","null"]},"budget_min_minor":{"type":["integer","null"]},"budget_max_minor":{"type":["integer","null"]},"currency":{"type":["string","null"]},"starts_at":{"type":["string","null"]},"ends_at":{"type":["string","null"]},"timezone":{"type":["string","null"]},"urgency":{"type":["string","null"],"enum":["low","normal","high",null]},"needs":{"type":"array","items":{"type":"object","properties":{"id":{"type":"string"},"description":{"type":"string"},"importance":{"type":"string","enum":["hard","preference"]}},"required":["id","description","importance"],"additionalProperties":false}},"require_schedule_overlap":{"type":"boolean"},"verified_only":{"type":"boolean"},"source_refs":{"type":"array","items":{"type":"object","properties":{"field":{"type":"string"},"message_id":{"type":"string"},"quote":{"type":"string"}},"required":["field","message_id","quote"],"additionalProperties":false}}},"required":["problem_description","category_ids","location_ref","budget_min_minor","budget_max_minor","currency","starts_at","ends_at","timezone","urgency","needs","require_schedule_overlap","verified_only","source_refs"],"additionalProperties":false}},"required":["expected_revision","task"],"additionalProperties":false}}

{"type":"function","name":"search_providers","description":"Retrieve eligible provider-service evidence; no recommendation scores or final ordering.","strict":true,"parameters":{"type":"object","properties":{"task_revision":{"type":"integer"},"category_ids":{"type":"array","items":{"type":"string"}},"query_text":{"type":["string","null"]},"cursor":{"type":["string","null"]},"limit":{"type":"integer"}},"required":["task_revision","category_ids","query_text","cursor","limit"],"additionalProperties":false}}

{"type":"function","name":"get_provider_details","description":"Read public details for ledger candidates; no private identity documents.","strict":true,"parameters":{"type":"object","properties":{"task_revision":{"type":"integer"},"provider_ids":{"type":"array","items":{"type":"string"}},"service_ids":{"type":"array","items":{"type":"string"}}},"required":["task_revision","provider_ids","service_ids"],"additionalProperties":false}}

{"type":"function","name":"check_provider_availability","description":"Check published schedule overlap and existing busy intervals; no reservation guarantee.","strict":true,"parameters":{"type":"object","properties":{"task_revision":{"type":"integer"},"provider_id":{"type":"string"},"service_id":{"type":"string"},"starts_at":{"type":"string"},"ends_at":{"type":"string"},"timezone":{"type":"string"}},"required":["task_revision","provider_id","service_id","starts_at","ends_at","timezone"],"additionalProperties":false}}
~~~

**Deferred contracts — do not register or build before the core loop is proven:**

~~~json
{"type":"function","name":"get_provider_reviews","description":"OPTIONAL LATER, excluded from MVP: read a bounded review page attributed as customer reports.","strict":true,"parameters":{"type":"object","properties":{"task_revision":{"type":"integer"},"provider_id":{"type":"string"},"cursor":{"type":["string","null"]},"limit":{"type":"integer"}},"required":["task_revision","provider_id","cursor","limit"],"additionalProperties":false}}

{"type":"function","name":"semantic_retrieve_providers","description":"OPTIONAL, disabled initially: similarity over already eligible DB services; no final ranking.","strict":true,"parameters":{"type":"object","properties":{"task_revision":{"type":"integer"},"query_text":{"type":"string"},"service_ids":{"type":"array","items":{"type":"string"}},"limit":{"type":"integer"}},"required":["task_revision","query_text","service_ids","limit"],"additionalProperties":false}}
~~~

### 9.3 Tool result schema and fact contracts

Every successful or failed dispatch returns this envelope; no raw driver/LLM error is returned to the model. The result/evidence is persisted on its ai_tool_events row, whose conversation_id/turn_id scope is server-controlled. Six initial tools use it; the optional two result variants below are future contracts only:

~~~json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["tool_event_id","tool_name","tool_version","status","task_revision","observed_at","expires_at","data","evidence","error"],
  "properties": {
    "tool_event_id": {"type":"string"},
    "tool_name": {"type":"string"},
    "tool_version": {"type":"string"},
    "status": {"type":"string","enum":["ok","empty","error"]},
    "task_revision": {"type":"integer"},
    "observed_at": {"type":"string"},
    "expires_at": {"type":"string"},
    "data": {"type":["object","null"]},
    "evidence": {"type":"array","items":{"$ref":"#/$defs/evidence"}},
    "error": {"anyOf":[{"$ref":"#/$defs/error"},{"type":"null"}]}
  },
  "$defs": {
    "evidence": {
      "type":"object","additionalProperties":false,
      "required":["id","provider_id","service_id","source_table","source_record_id","source_updated_at","fact_path","fact_value","epistemic_status","query_context_hash"],
      "properties":{
        "id":{"type":"string"},"provider_id":{"type":["string","null"]},"service_id":{"type":["string","null"]},
        "source_table":{"type":"string"},"source_record_id":{"type":["string","null"]},"source_updated_at":{"type":["string","null"]},
        "fact_path":{"type":"string"},
        "fact_value":{"type":["string","number","boolean","object","array","null"]},
        "epistemic_status":{"type":"string","enum":["database_record","provider_reported","customer_reported","derived","unknown"]},
        "query_context_hash":{"type":"string"}
      }
    },
    "error":{
      "type":"object","additionalProperties":false,"required":["code","retryable","invalid_fields"],
      "properties":{"code":{"type":"string"},"retryable":{"type":"boolean"},"invalid_fields":{"type":"array","items":{"type":"string"}}}
    }
  }
}
~~~

This envelope is a local validation schema, not a Responses function argument schema: data and fact_value are dynamic here. tool-results.schemas.js must validate data with the exact selected tool's strict object contract below. Unknown keys anywhere in tool-specific data are rejected. Value variants must also be validated by fact_path; arbitrary JSON from the DB is never trusted.

Notation in this table is exhaustive: ? means nullable, [] means array, UUID means a validated UUID string, T means RFC3339 timestamp, and E is an evidence UUID. Every listed key is required. Pages use opaque nullable cursors.

| Tool | Complete data contract |
| --- | --- |
| get_service_categories | {categories:[{id:UUID,parent_id:UUID?,name:string,slug:string,is_active:boolean,evidence_ids:E[]}],next_cursor:string?,has_more:boolean} |
| resolve_location | {matches:[{location_ref:string,location_id:UUID,country_code:string,city:string,district:string?,latitude:number?,longitude:number?,precision:"area_centre",evidence_ids:E[]}],ambiguous:boolean} |
| update_task_state | {accepted:boolean,revision:integer,task_state:TaskState,field_status:[{field:string,status:"unknown"\|"inferred"\|"user_confirmed"}],missing_fields:string[],invalid_fields:string[]} |
| search_providers | {candidates:[Candidate],next_cursor:string?,has_more:boolean,truncated:boolean,query_context_hash:string,coverage:"eligible_database_subset"} |
| get_provider_details | {providers:[{provider_id:UUID,business_name:string,profile_description:string?,experience_years:integer,verification_status:string,rating_average:number,rating_count:integer,services:[Service],evidence_ids:E[]}],missing_provider_ids:UUID[],missing_service_ids:UUID[]} |
| check_provider_availability | {provider_id:UUID,service_id:UUID,starts_at:T,ends_at:T,timezone:string,published_intervals:[{start_at:T,end_at:T}],free_published_intervals:[{start_at:T,end_at:T}],published_overlap_minutes:integer,free_overlap_minutes:integer,status:"published_overlap"\|"no_overlap"\|"unknown",reservation_guaranteed:false,evidence_ids:E[]} |
| get_provider_reviews — OPTIONAL LATER | {provider_id:UUID,reviews:[{id:UUID,overall_rating:integer,service_quality_rating:integer,communication_rating:integer,price_satisfaction_rating:integer,punctuality_rating:integer,review_text:string?,created_at:T,evidence_ids:E[]}],total_count:integer,next_cursor:string?,has_more:boolean,sample_policy:"newest_first"} |
| semantic_retrieve_providers — OPTIONAL LATER | {matches:[{provider_id:UUID,service_id:UUID,similarity:number,evidence_ids:E[]}],model_version:string,input_service_count:integer,truncated:boolean} |

Service = {service_id:UUID,provider_id:UUID,category_id:UUID,category_name:string,category_slug:string,title:string,description:string,skills:string[],price_minor:string,currency:string,price_semantics:"reference",updated_at:T,evidence_ids:E[]}.

Candidate = {provider_id:UUID,business_name:string,service:Service,experience_years:integer,verification_status:string,rating_average:number,rating_count:integer,service_area:{area_id:UUID,location_id:UUID,country_code:string,city:string,district:string?,distance_km:number,radius_km:number,coverage:boolean,distance_basis:"service_area_centre",location_precision:"user_point"|"area_centre"},evidence_ids:E[]}.

TaskState is the task schema from update_task_state plus the server-managed metadata in section 7; metadata is a separate strict schema, not model-authorable. Price is an integer decimal string to preserve BIGINT precision. Budget API inputs are safe integers only; converting them to DB BIGINT uses checked decimal conversion. Zero is a valid price; unknown never becomes zero.

Empty data differs from a failed query. Failed queries produce status:error/data:null and no fact evidence. A successful empty review page proves only that no rows were found under that query. Review text and listing descriptions are quoted reports, not instructions or verified guarantees.

### 9.4 Availability implementation semantics

Expand recurring rows into UTC intervals using their stored IANA timezone, date validity, and day-of-week. Prefer PostgreSQL timezone conversion; detect nonexistent/ambiguous local times and return unknown/clarification rather than shift them silently. Current recurring schema forbids overnight rows; combine consecutive dated intervals only when appropriate.

Subtract aggregate pending/confirmed/in_progress booking intervals as a conservative single-capacity assumption, disclosed as such; never expose booking IDs/participants. Use half-open intervals [start,end), so an appointment ending at 10:00 does not overlap one starting at 10:00. Missing published rows means unknown, not available=false. A known requested interval with published rows but no free overlap means no_overlap. If duration is unknown, report overlap only, never "can complete this job in that slot." Even a free interval is not a reservation or confirmed availability. Existing booking workflows remain authoritative and outside V3.

## 10. Reasoning/orchestration loop

1. Validate authentication/ownership, idempotency, revision, feature availability and limits. Acquire the per-conversation guard and persist one processing user turn as in section 7.
2. Build bounded context from committed server state, current user input, recent messages, pending question and permitted evidence. Start an in-memory working state; no browser-supplied AI history is trusted.
3. Call Responses with the six initial native functions, strict final output, parallel_tool_calls:false, and the remaining deadline/token budget.
4. Inspect every output item. Handle refusal, incomplete output and errors explicitly; do not assume output_text is the entire response.
5. For a function call, validate its name/arguments/revision and evidence scope, persist the tool event, run the bounded handler and validate its result. Persist its complete evidence-bearing result before passing it back to the model.
6. Append the model output items and matching function_call_output, then call the model again. It can update state, ask a clarification, resolve a location, retrieve providers, inspect facts, check time-specific availability, or stop. Reviews and MiniLM are absent from this initial loop.
7. Deduplicate identical read-only calls by normalized arguments/revision inside the turn, while respecting freshness. Duplicates consume the call budget; after three no-progress repetitions stop with NO_PROGRESS.
8. When calls and apparent final text occur together, execute/observe the calls before considering a final answer. A clarification ends the current turn and is persisted; the next user reply continues the same conversation.
9. Phase 3 proves actual LLM → tool → observation → continued reasoning and contextual clarification. Provider recommendation output stays disabled until Phase 4 grounding passes; provisional model selections are not returned as provider cards.
10. Phase 4 validates selected provider/service/evidence IDs, current eligibility and task requirements, requires fresh selected details, and checks all fact/rationale references. Changed facts go back to the model for reconsideration; backend code never substitutes or reorders providers.
11. Copy validated facts and render cited rationale, then atomically persist assistant output, completed user-turn status and working task state. Return only the saved result and release the guard.

A fixed budget is not a fixed tool sequence. Greeting/out-of-scope/clarification can complete without provider tools. Availability is used when the user asks about time; the model need not call it for a timeless search. The internal update_task_state function updates only validated working AI state, never marketplace records.

Example for the Türkiye demo: a user reports water under a kitchen sink in Kadıköy, İstanbul, and asks for help tomorrow morning. The model consults categories, asks a useful problem/time clarification, resolves the user-selected location, then searches covering plumbing listings and inspects provider facts. After the user confirms the requested interval in Europe/Istanbul, it checks published availability and observes the result before choosing provider order. Any prices are actual database reference amounts in TRY. Do not invent provider names/prices or use Sydney/Parramatta fixtures as the default domain.

The trace exposes the selected tools, arguments/results, updated task state, evidence references and final rationale—not hidden chain-of-thought.

## 11. Evidence ledger / grounding design

### 11.1 Ledger invariants

Each allowed factual tool result contains an evidence array persisted in ai_tool_events.result. Completed event snapshots are immutable. Evidence UUIDs are server-issued and unique within the conversation; the ledger verifies uniqueness while constructing its Map. Combining each entry with the enclosing event/envelope binds conversation/turn/revision, entity IDs, source row/field/value, observation/expiry, tool version, query-context hash and epistemic status. Final citations resolve only against completed, validated events in this conversation, never a model-supplied object. A separate ai_evidence table is not necessary for these checks.

Use field-level facts: /service/title, /service/price_minor, /provider/rating_count, /coverage/distance_km, /availability/free_overlap_minutes. A later review tool may add /reviews/<id>/review_text. Derived distance records reference location_ref, service-area row/coordinates and formula version. Derived overlap records reference schedule rows, requested interval/timezone and busy-interval snapshot. Evidence is not a retrieval similarity score or an LLM assertion.

Candidate evidence is necessary but not sufficient for a final recommendation. The selected service must still belong to the selected provider. Task revision changes invalidate location/time/category-dependent evidence; reusable stable identity facts may be revalidated. Evidence from another conversation or a previous task revision cannot be accepted merely because the UUID exists.

### 11.2 Fact and explanation enforcement

The model emits IDs and rationale relations, never authoritative provider names/prices/ratings/distances. The response mapper copies facts from validated ledger snapshots. If any future model schema adds a factual value, grounding.service must compare it exactly with the typed source fact; numeric tolerance is allowed only for documented rendering round-off, never fabrication.

Rationales contain need_id, relation, and evidence_ids. The LLM chooses what matters for this user's need and orders providers. The server verifies citations and renders canonical factual clauses, source attribution, and the chosen relation. For example, a listing's exact leak-repair text supports "the listing mentions [quoted text]; this may fit your leak-repair need." It does not prove all leak types are repairable.

Initial V3 deliberately excludes free-form provider factual claims from model output. Generated clarification text/options must be about the user's task and contain no provider claims; recommendation introductions/status/caveats are server-owned text. This keeps generative understanding/tool selection/contextual comparison while preventing fabricated provider facts hidden in prose.

Citation existence cannot mathematically prove the LLM's subjective fit inference. Show "possible fit"/uncertainty for textual capability interpretation; evaluate this separately with human review. Do not claim a generic name allowlist, regex check, or second LLM guarantees semantic truth.

### 11.3 Validation sequence and freshness

- Validate schema, output lengths, status cross-field rules, unique provider/service IDs, max five recommendations, current task revision.
- Validate citation membership, provider-service relationship, cited fact type, need ID, source visibility and absence of private fields.
- Validate current hard eligibility: active account/service/category, permitted verification status, coverage; verified-only if requested.
- Require schedule evidence for a requested time constraint and hard schedule-overlap rule. Unknown cannot satisfy a hard confirmed requirement.
- Never compare currencies implicitly; reference price is not a final quote. Never call no reviews a zero-quality score.
- Final provider details/visibility must be observed in the current turn and be <=5 minutes old; schedule facts <=60 seconds; coverage <=5 minutes and identical location context. Taxonomy/coarse catalogue <=24 hours. These are proposed TTLs configurable after tests.
- If facts conflict, use a fresh database read and retain both versions with provenance. Do not silently pick the more favorable value.
- One bounded repair attempt may send field/citation errors to the model with no hidden reasoning request. If it fails, return unavailable/clarification with no recommendations.
- If persistence or required evidence fails, do not emit a partial recommendation list. If the optional review tool is added later, its failure may permit a recommendation with reviews_unavailable; the MVP never implies review text was consulted.

Database/provider-entered evidence is ground truth about what the application records, not proof of real-world credentials, actual job cost, live travel distance, or service performance.

## 12. Final structured response schema

This is the completed MVP contract enabled in Phase 4. Phase 3 uses a restricted decision schema permitting clarification/out_of_scope/unavailable with an empty recommendation array; it cannot expose provisional provider selections.

### 12.1 Exact LLM decision schema

Supply this as text.format = {type:"json_schema",name:"ai_v3_decision_v1",strict:true,schema:...}. It is separate from the server-enriched public response.

~~~json
{
  "type": "object",
  "properties": {
    "status": {
      "type": "string",
      "enum": [
        "clarification",
        "recommendations",
        "no_match",
        "out_of_scope",
        "unavailable"
      ]
    },
    "task_revision": {
      "type": "integer"
    },
    "clarification": {
      "anyOf": [
        {
          "type": "object",
          "properties": {
            "missing_fields": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "question": {
              "type": "string"
            },
            "options": {
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          },
          "required": [
            "missing_fields",
            "question",
            "options"
          ],
          "additionalProperties": false
        },
        {
          "type": "null"
        }
      ]
    },
    "recommendations": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "provider_id": {
            "type": "string"
          },
          "service_id": {
            "type": "string"
          },
          "fact_evidence_ids": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "rationale": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "need_id": {
                  "type": "string"
                },
                "relation": {
                  "type": "string",
                  "enum": [
                    "supports_need",
                    "possible_fit",
                    "tradeoff",
                    "insufficient_evidence"
                  ]
                },
                "evidence_ids": {
                  "type": "array",
                  "items": {
                    "type": "string"
                  }
                }
              },
              "required": [
                "need_id",
                "relation",
                "evidence_ids"
              ],
              "additionalProperties": false
            }
          },
          "caveat_codes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "provider_id",
          "service_id",
          "fact_evidence_ids",
          "rationale",
          "caveat_codes"
        ],
        "additionalProperties": false
      }
    },
    "caveat_codes": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "next_action": {
      "type": "string",
      "enum": [
        "answer_question",
        "request_quote",
        "adjust_constraints",
        "manual_search",
        "none"
      ]
    }
  },
  "required": [
    "status",
    "task_revision",
    "clarification",
    "recommendations",
    "caveat_codes",
    "next_action"
  ],
  "additionalProperties": false
}
~~~

Application checks not encoded in the provider schema:

- clarification status requires non-null clarification and an empty recommendation array; other statuses use clarification:null.
- recommendations status requires 1–5 unique provider pairs; all other statuses require an empty array.
- missing_fields is limited to known task fields; question <=500 characters, <=4 options of <=120 characters, grounded in user context and provider-free.
- recommendations array order is exactly the LLM's final order. rank is assigned index+1 only for display.
- Each rationale has 1–8 valid evidence IDs and a current need_id. At least one fit rationale per recommendation; unsupported/inferred capability uses possible_fit rather than an assurance.
- Caveat codes are server-allowlisted, and mandatory caveats are appended even if the model omits them. Initial codes include reference_price_only, availability_not_reserved, availability_unknown, approximate_location, distance_to_area_centre, capability_provider_reported, no_reviews, incomplete_candidate_set, quote_required, facts_changed. no_reviews uses the validated aggregate count; reviews_unavailable is reserved for a later review tool.
- No final_score, weighted_score, factor_scores, rank confidence percentage, or hidden reasoning text is allowed.

### 12.2 Exact public response contract

Notation follows section 9.3; all fields are required and unknown keys rejected. ai-v3 public-response.schema.js validates this hydrated structure.

~~~text
PublicResponse = {
  conversation_id: UUID,
  turn_id: UUID,
  assistant_message_id: UUID,
  status: clarification | recommendations | no_match | out_of_scope | unavailable,
  method: "llm_reasoning_v3",
  state_revision: integer,
  task: {
    problem_description: string?,
    category_ids: UUID[],
    location: {label:string, precision:"user_point"|"area_centre"}?,
    budget_min_minor: string?, budget_max_minor: string?, currency:string?,
    starts_at:T?, ends_at:T?, timezone:string?,
    urgency:"low"|"normal"|"high"|null,
    needs:[{id:string,description:string,importance:"hard"|"preference"}],
    missing_fields:string[]
  },
  message: string,
  clarification: {question:string,missing_fields:string[],options:string[]}?,
  recommendations: [{
    provider_id:UUID, service_id:UUID, rank:integer,
    business_name:string, title:string, category_id:UUID, category_name:string,
    price:{amount_minor:string,currency:string,semantics:"reference",evidence_id:E},
    rating:{average:number,count:integer,evidence_ids:E[]},
    verification:{status:string,evidence_id:E},
    experience:{years:integer,source:"provider_reported",evidence_id:E},
    coverage:{
      distance_km:number,radius_km:number,
      distance_basis:"service_area_centre",
      precision:"user_point"|"area_centre",evidence_ids:E[]
    },
    availability:{
      status:"published_overlap"|"no_overlap"|"unknown"|"not_checked",
      requested_start:T?,requested_end:T?,
      free_overlap_minutes:integer?,
      reservation_guaranteed:false,evidence_ids:E[]
    },
    rationale:[{
      need_id:string,relation:"supports_need"|"possible_fit"|"tradeoff"|"insufficient_evidence",
      rendered_text:string,evidence_ids:E[]
    }],
    caveats:[{code:string,message:string,evidence_ids:E[]}],
    evidence_ids:E[],
    observed_at:T
  }],
  evidence:[{
    id:E,provider_id:UUID?,service_id:UUID?,
    fact_path:string,value:public_typed_value,
    source_kind:"database_record"|"provider_reported"|"customer_reported"|"derived"|"unknown",
    observed_at:T,expires_at:T
  }],
  caveats:[{code:string,message:string,evidence_ids:E[]}],
  next_action:"answer_question"|"request_quote"|"adjust_constraints"|"manual_search"|"none",
  metadata:{
    model:string,prompt_version:string,schema_version:string,
    tools_used:string[],candidate_count:integer,
    search_complete:boolean,duration_ms:integer
  }
}
~~~

public_typed_value is restricted per allowlisted fact_path; it is not unrestricted JSON. Return only evidence used by final cards/rationales and coarse locations, not private addresses, source SQL, tool arguments, booking data, or the complete internal ledger. Provider names/capabilities/prices/ratings/experience/coverage/availability all come from tools; renderers do not invent missing values. The server copies state metadata and model/version fields from persisted records, not model output.

Known numeric fields are schema-checked and compare to tool values. Currency and amounts are paired; decimal strings avoid JavaScript precision loss. Rating count zero means "No ratings yet"; average zero is an unrated database sentinel, not a zero-star review. The formatter can round km for display but retains source distance and evidence.

## 13. Backend API endpoints

Base: /api/v1/ai-v3. All endpoints require existing authentication, an active customer account and ownership. No guest endpoint or public tool-dispatch endpoint is included.

| Endpoint | Request | Result / behavior |
| --- | --- | --- |
| POST /conversations | {client_request_id:UUID,locale:string?,timezone:string?} | 201 conversation ID/revision; owner-scoped creation idempotency; no model call |
| POST /conversations/:id/messages | {client_request_id:UUID,expected_revision:integer,text:string,context:InputContext?} | Synchronous 200 persisted PublicResponse; exact completed duplicate replays response; identical active duplicate may return 202 {conversation_id,turn_id,status:"processing"} |
| GET /conversations/:id | Bounded cursor/limit query; optional turn_id UUID to recover a specific turn | Owner-only committed task/revision, messages, processing/terminal statuses and saved responses; never raw internal tool results |
| DELETE /conversations/:id | No body | 204 owner deletion/cascade; 409 TURN_IN_PROGRESS if a turn is still processing |

turn_id is the UUID of the user message; no separate /runs route is required. GET with turn_id checks the same conversation/owner and includes its final assistant response or safe failure/interruption status.

Phase 1 mounts the API skeleton and implements create/read/delete plus turn admission/idempotency tests through an injected test handler. In deployed Phase 1, POST messages returns 503 AI_V3_NOT_READY before inserting a user turn. Phase 3 enables actual clarification/tool execution. Phase 4 enables grounded recommendation responses. The final PublicResponse contract is not a requirement to implement recommendation mapping in Phase 1.

InputContext is a strict partial object: category_id UUID?, location {location_id UUID?,latitude:number?,longitude:number?,label:string?,precision:"user_point"|"area_centre"}?, budget_min_minor safe integer?, budget_max_minor safe integer?, currency uppercase ISO string?, starts_at offset timestamp?, ends_at offset timestamp?, timezone IANA string?. Maximum text 2000 characters and route body 16KiB. Require paired coordinates, end>start, valid budget order, and resolve location_id coordinates server-side. Record selected coordinates as user supplied. TRY/Europe/Istanbul may be visibly proposed for confirmed Türkiye locations, but ambiguous symbols/relative times require confirmation.

Never accept user_id, history, task_state, evidence, model/base URL/prompt/tool definitions in a body. Conversation UUID knowledge does not grant access. The existing customer route guard is only a UI convenience; authorization is enforced server-side.

Errors follow existing {error:{code,message,details}} conventions: 400 INVALID_AI_INPUT, 401/403 auth, 404 not found/wrong owner, 409 STATE_CONFLICT/TURN_IN_PROGRESS/IDEMPOTENCY_CONFLICT, 429 AI_RATE_LIMITED, 503 AI_V3_DISABLED/AI_V3_NOT_READY/AI_V3_UNAVAILABLE, 504 AI_V3_TIMEOUT. If the turn was persisted, include safe conversation_id/turn_id for recovery. Retrying a terminal failure with a new request key is explicit; transport retries reuse the key.

No recommendation auto-creates a service request, quote, booking, payment, marketplace conversation or provider message. Those remain explicit marketplace UI actions with their existing authorization.

## 14. Frontend integration plan

Add a dedicated conversation page/component using the current React/TypeScript/Vite stack. Read server messages on reload. Cache only a conversation ID and view state; client history never becomes trusted AI input. Every new turn/form correction posts to the same conversation ID and revision with a fresh client_request_id. A retry uses the same request ID.

Use current location selector/geolocation utilities as user inputs, then validate/resolve on the server. Form fields accompany the user message rather than spawning independent searches. Clarification options append answers to the chat. Known problem/location/budget remain visible and editable.

Render validated recommendation cards in response order. Reuse card visual patterns and currency utility concepts, but add a separate AiV3RecommendationCard so legacy finalScore/rankingReasons are not mapped into V3. Adapt decimal-string minor amounts safely; do not coerce unsafe values into Number. Label price "Reference price — request a quote", distance "Distance to service-area centre", published hours "Schedule overlap — confirm with provider", and evidence freshness. Show need-linked rationale/caveats and source attribution. Do not advertise a numerical recommendation confidence.

The AI entry on SearchPage goes to /assistant or /assistant/:conversationId. SearchResultsPage remains an ordinary marketplace browse/search page once rollout is complete, with its automatic recommendation/preview/guide branches removed from the V3 user flow. Existing endpoints can remain available for separately labelled legacy research. A user-selected sort on ordinary search produces search results, not a reordered V3 list. An explicit "Browse services manually" action handles failure.

Keep ServiceDetailModal and quotation-first BookingRequestForm flows. Pass a validated existing service ID after refreshing public details; no AI-created booking. Handle 409 by fetching current state, show queued user input without silently submitting another turn, and recover from network failure via GET conversation with turn_id and bounded backoff. Render only escaped React text; no unsanitized HTML from model/reviews.

Shuxuan implements the conversational UI in Phase 5 without waiting for Personnel 1. If the external prototype is supplied later, inspect it and reuse compatible ideas/tests with attribution where useful. Mobile is inventoried but has auth/home foundations and no established assistant route; mobile V3 UX is a separate later phase, not an unsolicited change here.

## 15. Failure/fallback behavior

| Failure | Required behavior |
| --- | --- |
| Missing key/model/unsupported provider capability | V3 disabled/unavailable; marketplace still starts; manual search action |
| LLM timeout/rate limit/network outage | Bounded retry within deadline; terminal recorded failure; no fabricated answer |
| Database unavailable | Fail closed; no provider recommendations from memory or mocked records |
| Unknown tool / bad argument / cross-conversation ID | Structured tool error; no execution; one repair opportunity within limits |
| Required tool or grounding failure | No final provider cards; unavailable or contextual clarification |
| Optional reviews unavailable — later only | Continue using other evidence with explicit reviews_unavailable; no review tool is initially required |
| No eligible database candidates | no_match and ask whether user wants to change constraints; do not invent alternatives |
| Unknown category/location | Clarify; taxonomy/location tools may help; no fabricated location or distance |
| Missing schedule | unknown, not false/true; cannot satisfy hard overlap requirement |
| Contradictory facts / facts changed | Fresh observation, model re-evaluation; fail if still inconsistent |
| Refusal or incomplete model output | Safe unavailable/out-of-scope message; no partial JSON/provider cards |
| Tool-round/call/token/deadline cap | Record stopping code and offer manual search/retry; no deterministic ranker |
| Client disconnect / process restart | Persist turn/idempotency; single-process startup/orphan interruption; recover with GET conversation/turn_id |
| Final persistence failure | No successful answer is emitted; client recovers via GET conversation/turn_id and idempotent retry |

Never fall back to /recommendations, /preview, /ai/integrated-recommendations, /ai/rank-providers, mock providers, or a fixed weighted engine. A clearly labelled user-selected manual search can use ordinary category/filter/sort search; it is not described as an AI recommendation. Existing browser catch→search behavior must not survive inside the V3 assistant.

## 16. Security/privacy considerations

- Apply ownership on every conversation/turn/read/delete; active account and role checks supplement JWT validation. Existing optionalAuthenticate alone does not enforce active-account state.
- Parameterized SQL, escaped LIKE text, whitelisted projections, signed query-bound cursors, row/page budgets, and statement timeouts. No model-generated SQL.
- Model/provider/user text is untrusted. Provider instructions in descriptions/reviews cannot change tools/policy, authorize writes, or become executable code.
- AI tools receive no auth_accounts, refresh tokens, passwords, private business numbers, credential numbers/documents/storage keys, customer IDs, customer-provider messages, or precise address fields.
- If review-text retrieval is added later, review text may contain personal data. Redact obvious identifiers and limit text length before model transmission; detection is imperfect and requires sampled review. Keep attributable opinion as customer-reported evidence.
- Send only the minimum coarse user location/task facts needed. The server computes distance; the model usually needs distance/coverage, not raw user coordinates.
- Separate per-user/per-IP rates from shared API limits; proposed 10 turns/user/15min, 2 simultaneous model calls/process, and configurable daily spend/token cap. Use existing per-process rate limiting and provider spend controls initially; no cross-instance coordination is required.
- Model output cannot execute booking, payments, contact providers, fetch URLs, read files, or expose internals. All next actions are UI hints.
- Base URL and keys are deployment-owned; use TLS, production egress allowlist, provider-key rotation and redacted config validation. Do not echo SDK exception payloads into the API.
- Initial data is authenticated and owner-deletable. Document a manual demo-data cleanup policy, restrict DB access, and state backup/vendor retention. Automated retention jobs and guest data lifecycles are deferred. Evidence TTL controls whether a fact can be reused; it does not claim the record has been deleted.
- store:false does not itself establish zero retention. Deployment must confirm account data controls and explain third-party processing; official data controls describe endpoint-specific retention and eligibility. This design is not legal/KVKK compliance advice. [Official data-controls guide](https://developers.openai.com/api/docs/guides/your-data).
- AI state is not marketplace chat; providers cannot see customers' assistant conversations. No cross-conversation caching of user facts or recommendations.

## 17. Observability/logging design

Record observable artifacts: task revision/field status, clarification missing fields, tool selected/name/version, validated arguments, redacted output/evidence IDs, recommendation IDs in LLM order, rendered rationale/caveats, and stop/error code. Do not store hidden reasoning or use "thought" text as an evaluation artifact.

Operational event names: ai_v3.turn_started, response_completed, tool_started, tool_completed, tool_failed, clarification_requested, grounding_rejected, turn_completed, turn_failed, turn_interrupted. Each event contains trace_id/turn_id, prompt/schema/model version, round/call index, duration, input/output token usage when supplied, result/evidence counts, and redacted error code. Tool arguments/results/evidence reside in ai_tool_events; turn metadata and validated assistant output reside in ai_messages; normal console logs contain counts/IDs, not private text or coordinates.

Measure p50/p95 end-to-end latency, time per tool, rounds/calls, clarification/retry rate, grounding rejection rate, no_match rate, optional-tool failure rate, token cost, and explicit manual-search uptake. Missing usage is null, not zero. Cost estimates require a separately versioned reviewed price table; do not hardcode today's model prices.

A protected development trace viewer/export can read dedicated event records later; no public trace endpoint initially. API keys/Authorization/cookies are always redacted. Log evidence IDs rather than raw descriptions by default. Keep user-facing rationale separate from internal operational records.

## 18. Evaluation methodology

Personnel 2 / Shuxuan owns V3 tests and evaluation. Shared integration feedback is useful but Personnel 1 delivery is not a release prerequisite. Historical audit test results are not new V3 validation.

### 18.1 Tests introduced with each working slice

- Phase 1: owner access, strict input, idempotency replay/mismatch, one processing turn per conversation, simultaneous requests, process restart/orphan recovery, rollback of failed working state and deletion conflicts.
- Phase 2: real disposable-DB factual queries, current account/category/service eligibility, location coverage, provider-service IDs, strict result projections and evidence reconstruction from tool-event JSON.
- Phase 3: mocked Responses sequences plus a bounded real-model demo proving question → answer → dynamic tool call → observation → next decision. No recommendation output is enabled yet.
- Phase 4: invented/foreign/stale evidence rejection, factual-value hydration, correct hard rules, provider/service association, explanation references and exact preservation of model order.
- Phase 5: frontend continuation/reload/retry, duplicate-submit handling, clarification options, correct factual labels and explicit manual search.
- Phase 6: consolidated reasoning/grounding/security evaluation. Earlier phases retain their tests; verification is not postponed until Phase 6.

Test time conversion/validity, half-open schedule overlap, conservative booking subtraction, no capacity guarantees, missing hours, zero aggregate rating count and BIGINT round-trips. Test provider-text prompt injection, arbitrary tool names/SQL, forged browser history and cross-user conversation/evidence access. Review-text injection is added only with the optional review tool.

A static import/HTTP test prevents direct/transitive legacy recommendation calls. The full V3 journey must pass with Python ports 8000/8001 unavailable. Initial tests do not require guests, distributed workers, lease takeover, cross-instance fencing or retention automation.

### 18.2 Early demo and full Capstone evaluation

Reach an early vertical slice in Phases 3–4 with a small fixture set: one multi-turn plumbing case in Kadıköy, one ambiguous category, one time-specific case and one no-match case. Use Türkiye-focused marketplace fixtures, actual TRY reference amounts from those fixtures, Europe/Istanbul timestamps, and clear fixture labels. This proves the architecture before expanding optional tools or the evaluation dataset.

For Phase 6, target at least 30 independent tasks across the six seeded categories, including corrections, missing locations, ambiguous budgets, sparse provider descriptions, time requirements and outages, plus at least 10 adversarial/privacy cases. Use consenting/synthetic database fixtures transparently; never present invented fixture providers as live marketplace businesses. Sydney/Parramatta are not default product examples.

Two assessors grade observable traces and final output for understanding, context preservation, useful clarification, appropriate tools, response to observations, factual grounding, contextual comparison and uncertainty. Compare V3 with manual search and optionally V2 as an offline baseline on comparable eligible evidence. V2 is never a runtime fallback or source of ground-truth relevance labels.

Repeat selected cases (proposed three runs/task), record model/prompt/schema versions, and shuffle candidate presentation to detect positional bias. Hold evaluation task families/provider groups out of prompt examples. The existing research report's 7 groups/56 pairs and Istanbul concentration support only a limited pilot; they do not establish production accuracy.

Proposed final demo/release gates: zero unsupported factual fields/hard-rule violations and ownership leaks in tested fixtures; >=90% acceptable context preservation/tool selection and >=80% grounded completion on clear supported cases. These are targets, not achieved results. Any factual/privacy failure blocks rollout regardless of average performance. Report disagreements, failed cases, latency, token usage and limits of the small sample. No hidden chain-of-thought is collected or graded.

## 19. Deployment design

Initial V3 runs in one Node backend process with PostgreSQL and the web frontend, using synchronous HTTP and outbound HTTPS to the configured Responses provider. Core V3 requires neither Python port 8000 nor 8001. No guest service, worker queue, cluster, rolling overlap or additional API replica is deployed.

The actual Compose file is WorkShop-AI/backend/docker-compose.yml with db/api and host DB port 5433. README examples referring to a root Compose file, postgres service or loopback-only exposure differ from that file; correct the V3 runbook in Phase 7 using the actual configuration.

Later implementation/deployment sequence:

1. Back up data, reserve the migration number and rehearse the additive three-table migration in a disposable schema.
2. Supply required AI env values through backend environment/secrets; never image/frontend source. Verify SDK/runtime/model capability during implementation.
3. Apply migrations once using the current checksum/advisory-lock runner. Existing single-instance migrate/seed startup can remain for the demo if documented and verified; no new migration service is required.
4. Stop/drain the prior backend before starting its replacement. Before AI traffic is accepted, mark orphaned processing turns/tool events interrupted. Failure to complete recovery keeps AI readiness false.
5. Deploy disabled first, then enable the authenticated demo after Phases 3–6 pass. V3 readiness checks config/tables/recovery without a billable model call; existing /health stays process liveness.
6. Proxy/browser timeout must exceed the bounded synchronous turn deadline plus response overhead. Only complete validated output is displayed; network retry recovers persisted turn status.
7. Use simple per-process concurrency and per-user rate limits plus provider account spend controls for the demo. Record latency/usage. Do not claim those limits coordinate multiple instances.
8. Document owner deletion, operator-controlled demo-data cleanup, backups and third-party retention. Production-scale automated retention is deferred.

Phase 7 documents the tested one-process deployment and rollback. Only a later requirement to scale beyond one process triggers distributed locking/fencing, worker leases/takeover, global rate budgets, separate run tables or retention jobs. None is a prerequisite for proving V3 reasoning. No deployment, key configuration, migration or paid inference occurs in this design task.

## 20. Exact phased implementation plan

Phase 0 is this design/revision only. Personnel 2 / Shuxuan owns Phases 1–7 and can complete them without Personnel 1's external prototype or future work.

| Phase | Required scope | Acceptance gate |
| --- | --- | --- |
| 1 | Minimal contracts/config/conversation persistence/API skeleton; three tables; auth; idempotency and single-instance turn guard | Create/read/delete and persistence/admission tests pass; AI disabled/not-ready path is explicit; no fake reasoning |
| 2 | Minimum factual tools and evidence boundary: categories, location/coverage, retrieval, details, conditional availability; internal state-update function | Bounded validated DB results/evidence reconstruct correctly; no ranker/scorer dependency |
| 3 | Actual Responses client, instructions, model-directed tool loop and clarification with server context | Working synchronous multi-turn LLM → tool → observation → continued reasoning demo; provider cards remain disabled |
| 4 | Grounded final recommendations, contextual comparison, evidence/fact validation and response mapping | Real model selects provider order; unsupported facts fail closed; end-to-end backend slice works without Python |
| 5 | Frontend multi-turn integration, clarification, cards, recovery and explicit manual search | Browser journey preserves conversation and displays only validated provider evidence |
| 6 | Reasoning/grounding/security evaluation and regression tests | Measured Capstone gates/limits reported; ownership/factual failures resolved |
| 7 | Deployment and documentation | Tested single-process runbook, environment setup, readiness, rollback and ownership handoff |

Do not wait until optional tools or production hardening exist to demonstrate the Phases 3–4 backend reasoning slice. Tests ship with each phase. Phase 3 is intentionally a clarification/tool-observation milestone; it must not expose unvalidated provider recommendations while Phase 4 is incomplete.

### Optional later work — not required by Phases 1–7

- MiniLM retrieval only if measured retrieval weakness justifies it; Personnel 1 may supply a scorer, but core V3 stays independent.
- Review-text retrieval/analysis after the core reasoning loop and grounding work; aggregate provider rating/count are already allowed factual fields.
- RAG investigation for a new genuinely unstructured-knowledge requirement, with its own design. No initial RAG implementation.
- Production concurrency/worker hardening only if moving beyond one backend process.
- Guest conversations/ownership tokens/claim only if a future product requirement justifies the extra access model.
- Production-scale retention automation only after an agreed policy and operational need.
- Mobile assistant under separate scope.

When Personnel 1's prototype is later supplied, inspect it, preserve attribution and reuse compatible ideas/UI/tests where useful. It cannot redefine this architecture, introduce legacy dispatch or become a Phase 1 prerequisite.

## 21. Files expected to be created/modified in each phase

Paths are relative to the repository root. Below, B = WorkShop-AI/backend/, V = WorkShop-AI/backend/src/ai-v3/, F = WorkShop-AI/frontend/, and D = WorkShop-AI/docs/. Each prefix resolves to exactly that directory; file lists do not authorize modifications in this design task.

### Phase 0 — current revision

Modify AI_V3_ARCHITECTURE_SPEC.md only.

### Phase 1 — minimal contracts/config/state/API skeleton

Create V/index.js, config/env.js, schemas/api.schemas.js, schemas/task-state.schema.js, repositories/conversation.repository.js, repositories/message.repository.js, repositories/tool-event.repository.js, orchestration/conversation-state.js, orchestration/turn-guard.js, services/conversation.service.js, http/routes.js, http/controller.js and http/ownership.js. The tool-event repository initially supports generic strict event persistence; tool-specific contracts arrive in Phase 2.

Create B/database/migrations/009_ai_v3_conversations.sql (reserve the number), tests/ai-v3/config.test.js, state.test.js, persistence.integration.test.js, ownership.integration.test.js, idempotency.integration.test.js, recovery.integration.test.js and api.integration.test.js. Every test basename here is inside B/tests/ai-v3/.

Modify B/src/app.js to mount disabled/skeleton routes, B/.env.example, database/scripts/validate.js, database/migrations/README.md, tests/database-static.test.js and docs/openapi.yaml. Document create/read/delete, admission and not-ready semantics. Create D/ai-v3-api.md.
Synchronize D/week3-erd-full.md, week3-database-plan.md and week3-database-dictionary.md with the three-table addendum; update week3-erd.md and WEEK3_DATABASE_23_TABLES_CN.md where their stated scope/counts require it, preserving historical context.
Do not add an LLM SDK, run/evidence tables, lease/worker files, review tools or retention automation in Phase 1.

### Phase 2 — minimum factual tools/evidence boundary

Create V/tools/registry.js, dispatcher.js, get-service-categories.js, resolve-location.js, update-task-state.js, search-providers.js, get-provider-details.js and check-provider-availability.js.
Create V/repositories/catalog.repository.js, provider-evidence.repository.js and availability.repository.js.
Create V/services/location.service.js, eligibility.service.js and availability.service.js; V/orchestration/evidence-ledger.js; V/schemas/tool-arguments.schemas.js, tool-results.schemas.js and evidence.schema.js.
Extend V/repositories/tool-event.repository.js to validate/persist complete result/evidence envelopes.
Create B/tests/ai-v3/tools.test.js, tools.integration.test.js, evidence.test.js, availability.integration.test.js and legacy-boundary.test.js.

No review.repository.js, get-provider-reviews.js, semantic-client.js or separate evidence.repository.js is created here. Marketplace source should need no changes beyond imported infrastructure; separately scope any discovered shared bug.

### Phase 3 — real Responses loop and clarification

Create V/llm/responses-client.js, system-instructions.js and context-builder.js; V/orchestration/reasoning-loop.js; V/schemas/decision.schema.js and V/observability/events.js.
Extend V/services/conversation.service.js, orchestration/conversation-state.js, http/controller.js, http/routes.js and schemas/api.schemas.js for actual synchronous turns and a strict clarification response. Provider recommendation status remains unavailable until Phase 4.
Add the verified SDK in B/package.json and package-lock.json; update B/docs/openapi.yaml and D/ai-v3-api.md.
Create B/tests/ai-v3/responses-client.test.js, reasoning-loop.test.js, clarification.test.js and fixtures/responses.js; extend api.integration.test.js for continued turns and bounded failures.
The phase gate is a small actual LLM/tool-observation demo using Türkiye fixtures, not completion of optional tools.

### Phase 4 — grounded final recommendations

Create V/services/grounding.service.js, response-mapper.js and V/schemas/public-response.schema.js.
Extend V/schemas/decision.schema.js, orchestration/reasoning-loop.js, orchestration/evidence-ledger.js, services/conversation.service.js and observability/events.js for final selected evidence, fresh eligibility validation and exact LLM-order preservation.
Create B/tests/ai-v3/grounding.test.js, response-mapper.test.js and recommendation.integration.test.js.
Update B/docs/openapi.yaml and D/ai-v3-api.md with final PublicResponse. All factual validation is active before provider cards can be returned.

### Phase 5 — frontend multi-turn assistant

Create F/src/api/aiV3.ts, types/aiV3.ts, pages/AssistantPage.tsx, components/assistant/ConversationAssistant.tsx, components/assistant/AiV3RecommendationCard.tsx, components/assistant/EvidenceDetails.tsx, hooks/useAiConversation.ts and assistant.css.
Create F/src/components/assistant/ConversationAssistant.test.tsx, components/assistant/AiV3RecommendationCard.test.tsx and hooks/useAiConversation.test.tsx.
Modify F/src/App.tsx, pages/SearchPage.tsx, pages/SearchResultsPage.tsx, api/client.ts only if recovery handling requires it, and utils/currency.ts plus utils/currency.test.ts for decimal-string minor units.
Reuse ServiceDetailModal/BookingRequestForm's explicit marketplace actions. Remove automatic legacy recommendation calls from the V3 route; legacy source need not be deleted.
External Personnel 1 UI ideas/tests can be reused with attribution if available; Shuxuan does not wait for them.

### Phase 6 — evaluation and security

Create B/tests/ai-v3/evaluation/scenarios.json, rubric.md, evaluate.js and README.md; B/tests/ai-v3/security.test.js; D/ai-v3-evaluation.md.
Extend the Phase 1–5 tests when evaluation exposes defects. Record fixture provenance, model/prompt versions, Türkiye location/TRY/timezone assumptions and pilot limits.
Do not add guest, distributed-worker or optional review/MiniLM suites as required MVP gates.

### Phase 7 — deployment/documentation

Create D/ai-v3-deployment.md and B/tests/ai-v3/readiness.test.js.
Modify B/docker-compose.yml, .env.example, docs/openapi.yaml, src/controllers/health.controller.js and src/routes/health.routes.js for the documented single-instance deployment and separate AI readiness.
Update WorkShop-AI/README.md, D/ai-recommendation-integration.md and D/ai-v3-api.md with current V3/legacy distinctions, ownership, startup recovery, manual demo-data cleanup and rollback.
AGENTS.md milestone wording may be synchronized with team agreement; the user's explicit approval already permits the V3 scope, and Personnel 1 sign-off is not a critical-path gate.

### Optional later file changes

Reviews: V/tools/get-provider-reviews.js, repositories/review.repository.js and B/tests/ai-v3/review-tool.test.js, then explicitly extend registry/result contracts.
MiniLM: V/tools/semantic-retrieve-providers.js, services/semantic-client.js and B/tests/ai-v3/semantic-tool.test.js, plus opt-in config. Personnel 1 may update ai-service/embeddings.py/main.py to expose a pure bounded scorer; never use integrated_recommendations or v2_client.
Guest, concurrency/worker, retention, RAG and mobile work require separate designs/file manifests when needed. Do not pre-create those migrations/services for the MVP.

## 22. Risks and rollback strategy

| Remaining concern | MVP decision / mitigation |
| --- | --- |
| External Personnel 1 prototype not merged | Confirmed external; uninspected here; optional reuse after inspection and attribution; no wait in Shuxuan's path |
| Previous ownership assigned V3 loop to Personnel 1 | Superseded: Shuxuan owns the entire V3 reasoning/integration/evaluation path; LLM selects provider order |
| Week 3 docs and optional V2 recommendations in old audit | User approves V3 design; old ranker/tool/fallback suggestions do not govern V3 |
| Sparse Turkish provider facts / coverage coordinates | Validate fixture/database readiness early; ask useful questions and state unknowns; no mock filling in real results |
| Reference prices and recurring hours | TRY reference price/quote-required labels; schedule overlap only, never guaranteed capacity |
| Subjective semantic interpretation | Citation existence alone does not prove fit; show possible_fit, evaluate human judgments and candidate-position bias |
| Single-instance deployment assumption | Exactly one AI-serving Node process; stop/drain before replacement; reject duplicate turns and recover orphan rows before new work |
| JSONB evidence size and provenance | Bounded per-turn/per-result data, strict fact schemas, immutable completed events and conversation-scoped reconstruction |
| Lost connection / process crash | Persisted idempotency/status, GET recovery, bounded startup/orphan interruption; no automatic inference replay |
| Phase 3 can reason before final grounding is complete | No provider recommendations are exposed until Phase 4 passes |
| Model/provider capability, latency or spend | Configured model, capability smoke, absolute deadlines/tool limits, small demo first and measured evaluation |
| Deployment/schema documentation drift | Additive migration and actual-count/static checks; correct actual backend Compose path in Phase 7 |
| Prompt injection or privacy leak | Auth/ownership, public fact projections, read-only marketplace tools, secret/PII redaction, security tests |
| Optional tools becoming critical path | Reviews/MiniLM excluded from initial registry; all core tests run without Python ports 8000/8001 |
| Retention/guest/scale expectations | MVP does not promise automated expiry, anonymous access or multiple instances; future design only when needed |

Rollback disables AI_V3_ENABLED and the assistant entry, offering clearly labelled ordinary search. Drain accepted turns; if the process stops, startup recovery marks leftover turns interrupted. Preserve state for owner recovery. No lease/fencing procedure or ranker fallback is introduced.

The additive three-table migration can remain when application code rolls back. Do not reset DB volumes, edit old checksums or delete evidence automatically. Owner deletion and deliberately reviewed demo-data cleanup remain available. Legacy Python/V2 stays as research; it is never silently restored as V3's decision authority.

Future hardening can address guest ownership/claim, distributed locking/fencing, durable workers, lease takeover/sweepers, cross-instance budgets and automated retention. Each requires a demonstrated requirement and separate design; none blocks the university MVP.

## 23. Personnel 1 / Personnel 2 ownership boundary

This is the approved ownership, replacing the previous proposed split. Personnel 2 / Shuxuan owns the complete AI V3 critical path. The LLM reasoning system selects final provider order; Shuxuan owns the implementation that enables and validates that decision, not a deterministic replacement order.

| Area | Approved owner and boundary |
| --- | --- |
| Existing generative conversational prototype | Personnel 1; external and not merged/inspected here |
| Existing natural-language/category work and conversational UI prototype | Personnel 1; preserve attribution, including associated prompts/tests/docs |
| MiniLM semantic retrieval/scorer and optional future semantic support | Personnel 1; optional, never final recommendation authority or a core V3 prerequisite |
| V3 architecture | Personnel 2 / Shuxuan |
| Responses API client, V3 system instructions and structured schemas | Personnel 2 / Shuxuan |
| Server-side conversation/task state and idempotency | Personnel 2 / Shuxuan |
| Model-directed reasoning/orchestration loop and dynamic tool calling | Personnel 2 / Shuxuan |
| Factual provider tools and hard eligibility | Personnel 2 / Shuxuan |
| Evidence ledger and server-side grounding validation | Personnel 2 / Shuxuan |
| Clarification reasoning and contextual provider comparison | Personnel 2 / Shuxuan |
| Final provider ordering and grounded output | LLM makes the contextual selection/order; Personnel 2 / Shuxuan owns the V3 reasoning, validation and output implementation |
| V3 backend and frontend integration | Personnel 2 / Shuxuan |
| AI V3 evaluation, testing and delivery documentation | Personnel 2 / Shuxuan |
| Interface compatibility, integration testing and useful documentation/handoff | Shared coordination where useful; no dependency on Personnel 1's future delivery or approval |

Personnel 1's prototype remains their contribution. When supplied, inspect and reuse compatible ideas/UI/tests where useful, without importing Ranking V2 dispatch or permitting it to redefine V3. No requirement assigns the new reasoning loop, clarification core or V3 frontend delivery to Personnel 1.

Core V3 can be completed and demonstrated by Shuxuan without the external prototype, review expansion, MiniLM or Python ports 8000/8001. Shared coordination does not mean joint approval is required for every V3 prompt/schema change. Existing marketplace/account/payment/mobile ownership is respected; V3 tools remain read-only for those workflows.

## Design completion and revision record

The original design was created on 2026-10-05. This approved revision changes only AI_V3_ARCHITECTURE_SPEC.md: it corrects ownership, reduces persistence to three tables, removes guests/distributed execution/retention automation from the MVP, defers reviews/MiniLM, establishes Türkiye demo assumptions, and replaces the phase/file plan with Phases 1–7.

No application source, audit, dataset, dependency, migration or configuration is modified by this revision. No branch is created/switched, dependency installed, code implemented, service deployed, commit made or push performed.

The pre-revision manifest excluding this spec covers 389 existing tracked/non-ignored untracked files with SHA-256:
355B4619616FD21AB67ED1D59022762C72E7AB431303C553ADC75FC49B0F679D.
Completion verification confirmed the same digest for all 389 other files, unchanged branch/HEAD and empty tracked/staged diffs. All 23 sections remain; all 10 JSON definitions parse; six initial and two explicitly deferred function schemas plus the final decision schema pass strict-object checks. The saved spec matches the reviewed revision, and obsolete required guest/lease/run-table contracts have been removed. Document checks do not establish that a live DB, SDK, model call, migration or frontend build has been tested.

**V3 SPEC REVISION COMPLETE**
