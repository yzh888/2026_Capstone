# AI V3 API, persistence and Phase 3 reasoning

## Reconciled service-location authority

The server retains proof in task JSONB; it projects only optional
`metadata.location_authority: { status: 'unconfirmed' | 'pending' | 'active', revision: number }`
on public task state and assistant responses. `revision` here is an **authority epoch**,
separate from `state_revision`/`task_revision`. Grounded responses with this metadata
must report active authority. Older saved DTOs without it remain readable; absence
does not enable provider actions. Proof IDs, exact source clauses and active reference
are not added to this public block or model context. Existing conversation-bound
signed references and public/own-private catalogue checks remain enforced.

First unconfirmed authorization is staged with the admitted user message without
an independent conversation revision. A positive bounded service request and
explicit current-place context, an explicit structured selection, or a securely
linked answer to the preceding service-location question can establish authority
through the trusted update handler. A bare geographic mention or resolver result
cannot. Normal initialization and a subsequent requirement-only update remain
0 → 1 → 2. Positive purpose uses bounded English service/trade verbs/nouns, not
model interpretation or hardcoded acceptance sentences.
The current prompt is `ai-v3-phase4-prompt-v6-objective-v1`; it retains V5
cross-turn provenance, bounded semantic repair and historical referent instructions.

## Service-objective continuity and explicit replacement

An established `basic_service` objective and its owned source remain stable for
normal replies. Additive symptoms are separate needs with their own current-turn
provenance. A destructive full-task proposal is rejected atomically; the existing
single semantic repair tells the model to preserve the objective and add the
observation separately. Changing `problem_description` cannot implicitly rewrite
the established objective. Other preferences retain their existing correction and
hard-constraint rules.

The optional user request context accepts:

```json
{"objective_change":{"action":"replace","need_id":"basic_service","description":"I need someone who can repair a kitchen tap."}}
```

`description` is trimmed, nonempty, at most 500 characters and must occur exactly
in the current user's submitted text. The target must be the existing preference
objective. Owned admission checks the current expected revision; the full context
participates in immutable request hashing/replay. The trusted update still checks
eligible message provenance and hard constraints. No LLM tool parameter, historical
operation or generic affirmative answer can create this permission.

Search keeps one composer. The customer types the new objective, reviews the old
and new text, and explicitly selects **Confirm replacement and send**. Confirmation
is bound to conversation, saved revision, target and current draft, and is cleared
by edits, navigation, account changes or sending. A transport retry retains the
original receipt; a non-admitted 409 requires recovery and fresh confirmation.
No operation is automatically sent with later replies.

This operation does not authorize a service location or provider action. Existing
Location Authority remains independent, including fail-closed handling of wording
it cannot classify; use a complete service request and confirm the location if
asked. Standalone cancellation has no destructive operation in this contract:
preserve the objective and ask the targeted objective clarification. Full
cancellation remains a separate lifecycle extension.

No task/public recommendation schema or database migration changes. Old saved
history and requests without this field remain readable. Deploy the updated strict
Backend **before** allowing clients to emit `objective_change`; older strict
Backends reject it. Updated readers must also accept the new targeted objective
question before it is emitted. Coordinate open-client/cache/rollback compatibility;
P1-02 remains open. The running local browser copy is not updated by host edits.

An actual new destination, withdrawal, contradiction or recognized uncertain
location instruction revokes an active/legacy authorization in the admission
transaction. Only the authority restriction/confirmation status is committed
early; ordinary needs, budget and schedule remain working changes. Revocation
increments committed task revision and authority epoch once. Failure or startup
interruption preserves that restriction. A new explicit confirmation stages proof;
trusted activation increments the authority epoch and the normal working task
revision. For example: task 1/epoch 1 active → admitted task 2/epoch 2 pending →
successful explicit reconfirmation task 3/epoch 3 active. Final CAS uses the actual
committed admission base; immutable same-ID replay retains its original receipt
and does not reconcile/resend again. Recover GET after admission/failure/409 to
obtain current revision; do not infer it from the submitted expected_revision.

Ordinary symptoms and requirements do not revoke unchanged authorization. A
specific same-place continuation may match the already-authorized catalogue place.
For an explicit coordinate selection, continuity may match the same owned prior
declaration/selection label; the server does not infer point geography from labels.
Incidental third-party residence is not a destination command. Bounded positive
service destination clauses, negated destinations/cancellation, conflicting clauses,
alternative/uncertain destinations and location-related unsupported instructions
are treated separately. Ambiguous catalogue matches cannot authorize a new place.
Unclassified clauses fail closed for existing authority. Recognized requirement
clauses also undergo a read-only public-catalogue place-mention check; an unparsed
destination cannot hide inside ordinary requirement grammar. This check never
reads private addresses or grants authorization.
A pending state cannot be cleared by an old source/reference, null/no-op proposal,
LLM assertion or historical recommendation. A current form confirmation may use
one of these whole-message phrases in the same turn as `context.location`:
`Use this service location`, `Confirm this service location`,
`Use the location I selected` (optionally prefixed by `Please`),
`Use my selected location`, `Use the selected location`, or the Turkish UI phrases
`Bu hizmet konumunu kullan` / `Seçtiğim konumu kullan`. The phrase alone
without the selection grants nothing. Ordinary symptom descriptions (for example
"My kitchen tap keeps dripping") do not block a current form selection, but any
in/at/near destination or public catalogue place mention in the text still does. Unsupported language is not claimed to be
general multilingual intent understanding; unresolved location instructions require
clarification or a safe unavailable decision.

The frontend keeps drafts separate, fetches actual saved state after admission,
and does not automatically re-send acknowledged selections. AI-grounded provider
actions require matching active saved/response authority epochs, current task
revision, confirmed location and unexpired grounding. An expired or historical
recommendation remains informational and does not regain AI authority.

View details on a saved recommendation is a separate current-catalogue lookup.
After the conversation read is confirmed, the client fetches the public Service,
Provider and Category by their IDs and opens the ordinary service modal using
only those current records. A missing, ineligible or unreadable public listing
does not open an actionable modal. Expiry labels the AI match as out of date but
does not close a modal already sourced from current catalogue records. The modal's
message and quote actions follow ordinary marketplace eligibility checks and
explicit customer quote/booking confirmation; they do not treat the historical
AI recommendation as current evidence. No marketplace request is created by
authority activation, replay, clarification or history reads.

Rollout/rollback must retain strict optional description readers **and** this
optional public authority block/internal authority enforcement. Older strict
readers do not become compatible by publishing a new bundle. Reader-compatible,
security-preserving rollback and actual cached/open-client transition remain
separately required; local tests alone do not close P1-02.

## Cross-layer task authority (Phase 5 smoke remediation)

The assistant composer now offers optional date, start/end and explicit IANA
service-timezone controls. A complete interval is serialized as offset-bearing
timestamps in the ordinary conversation message context, for example
`2026-10-10T10:00:00+03:00` to `2026-10-10T12:00:00+03:00` with
`Europe/Istanbul`. Editing controls does not submit a request. Invalid,
incomplete, nonexistent or repeated local intervals are blocked in the composer;
the backend still validates input and remains final authority. A timezone alone
can be explicitly confirmed only when no complete task interval exists. Existing selected location context is preserved.
Textual dates and the browser's creation timezone do not authorize a service
interval. A submitted interval requires both endpoints and an explicit current
message IANA service timezone; omission/null timezone cannot inherit the browser
timezone. During authenticated, owned turn admission, the server reconciles
non-null structured schedule fields into the turn-local working snapshot before
the first model invocation. They become `user_confirmed`, with source references
to the real admitted user message and its exact text quote (the values are held
in that message's structured context). A complete correction replaces all three
fields and their sources together. Once a complete interval exists, any non-null
structured schedule submission (including reaffirmation) requires the complete
`starts_at` + `ends_at` + `timezone` bundle. Timezone-only and endpoint-only
corrections fail with `400 INVALID_AI_INPUT`; the server does not infer whether
the user intended to preserve instants or local wall-clock times. Omitted/null
schedule values preserve existing authority and cannot clear an interval.

Before structured schedule admission becomes authoritative, the backend verifies
each endpoint's encoded UTC offset against the supplied IANA zone at that
endpoint's instant using server timezone data. DST changes, negative offsets and
fractional-hour offsets are supported; an Istanbul `+11:00` bundle is rejected,
while the matching October 2026 `+03:00` bundle is accepted. Both endpoints are
checked independently. This is a structured user admission contract only:
internal availability/tool checks retain their equivalent-instant RFC3339
comparisons and do not require textual offset equality globally.

Admission increments the working revision once only when values, confirmation
status or current-turn provenance change. Explicit reaffirmation in a fresh
message renews its schedule sources with one revision; reconciling the same
message/snapshot again changes nothing. The original `expected_revision` remains
the admission guard; finalization checks the committed admission base (including
any independent location revocation), not a working schedule revision. Idempotent replay bypasses
reconciliation. The normal successful finalization commits the working snapshot
atomically. A runtime failure leaves the admitted snapshot only on the user turn,
without committing it to the conversation. Omitted/null context or fields never
clear existing values; later model null proposals also preserve the admitted
schedule. Unsupported non-null model corrections still require owned eligible
structured provenance and cannot override newer confirmed facts.

Schedule admission does not require an availability call, change
`require_schedule_overlap`, exclude unknown availability, or select/order any
providers. At final recommendation grounding, a complete user-confirmed
starts_at/ends_at/timezone requires current valid availability evidence for every
selected provider/service pair, independent of rationale citations. Evidence must
belong to the owned turn, current task revision, selected pair and exact interval
instants/timezone; obsolete, expired or invalid observations grant no authority.
This is an evidence requirement, not an automatic hard-overlap filter. When
require_schedule_overlap=false, unknown and no_overlap remain possible truthful
fallbacks and are rendered as observed. Hard overlap still requires positive free
published_overlap. No-schedule recommendations and legitimate grounded no_match
do not automatically require availability. The backend never calls a tool,
selects/reorders providers or fabricates availability to satisfy this rule.

Only a recommendation rejected solely with AVAILABILITY_EVIDENCE_REQUIRED gets
one factual_replan opportunity in tool mode, sharing the existing per-turn budget
with BASE_SEARCH_REQUIRED. The model chooses factual investigation, any revised
selection and final order. Repeated missing evidence fails safely; tool/deadline,
no-progress, semantic and terminal-decision repair bounds remain unchanged.
Successful scheduled public cards contain the matching observed availability;
authenticated reload returns the persisted order and objects without recomputation.

After an atomic task update accepts an exact, sourced problem description,
an empty needs list establishes `basic_service` as an inferred preference using
that description (an exact prefix of at most 500 characters) and the same owned
provenance. This is the basic job, not an additional constraint. Empty needs/null
proposals preserve known values. "No special requirements" cannot clear this
need or authorize verification, urgency or mandatory overlap. Recommendation
rationales still require current need IDs and factual evidence; no grounding or
eligibility checks are relaxed.

Prompt `ai-v3-phase4-prompt-v4` retains the v3 authority/provenance rules and adds
the scheduled pair-level evidence policy and optional-versus-hard distinction.
Preserving an established location uses `location_selection=null`. A binder
`CANDIDATE_REQUIRED` failure can offer one correction only when its safe internal
diagnostic identifies a gratuitous current-location/current-form selector and
the location is already confirmed. Foreign/unobserved replacement locations do
not gain authority. This shares the existing single semantic correction budget
with returned `accepted=false` results. Failed correction removes tools and
permits only a truthful terminal response. The binder is always called again.

The closed clarification library also includes "What specific requirements do
you have?" for `needs`. An affirmative answer followed by the unchanged pending
requirements question gets one terminal clarification correction; a second
unchanged question fails closed. No requirement details are manufactured.

Existing operational logging retains `semantic_proposal_failed` with the tool,
closed failure code, stage (`before_dispatch`/`after_dispatch`), allowed invalid
field names and correction attempt (0 original / 1 correction). Raw arguments,
user payloads, signed references, private evidence and reasoning are excluded.
There is no migration or new persistence table.

Phase 1 adds configuration, strict schemas, authenticated conversation storage,
ownership, idempotency, a single-process admission guard, startup interruption
recovery and an HTTP skeleton. It performs zero inference and executes no tools.
The authoritative design is [AI_V3_ARCHITECTURE_SPEC.md](../../AI_V3_ARCHITECTURE_SPEC.md).
Phase 1/2 are complete; Phase 3 now enables model-directed task clarification
and internal factual tools. The earlier phase-specific validation records below
are historical. Provider recommendation output remains disabled until Phase 4.

## Configuration and initialization

AI_V3_ENABLED defaults false. Ordinary disabled startup requires no AI credentials
and does not load the SDK. Enabled Phase 3 requires a deployment-configured model,
API key and persistent dedicated reference secret, with valid bounded runtime
settings described below. Invalid configuration fails closed without breaking
marketplace startup. No Python service is required.

Importing the module does not connect to PostgreSQL. The server awaits AI
initialization before listening. Disabled initialization does no AI database work.
Enabled initialization atomically interrupts leftover processing user messages
and unfinished tool events. It neither generates replies nor replays work.
Recovery failure leaves AI readiness false; marketplace startup continues.
Apply migration 009 before enabling V3. Initialization runs once per service
instance; there is no background retry/sweeper.

## HTTP contract

Base path: /api/v1/ai-v3. Bearer authentication and the customer role are required.
Enabled operations recheck the current database account is active and has the
customer role. Disabled/unavailable responses return no private data and avoid
database access. Ownership is checked before disclosing processing status.
Cross-user and missing IDs both return 404 AI_CONVERSATION_NOT_FOUND.

Responses use {data: ...} or {error:{code,message,details?}}. Unexpected driver
or schema errors become 503 AI_V3_UNAVAILABLE. Raw SQL, internal hashes,
execution metadata, working snapshots and tool results are not exposed.

| Endpoint | Current result |
| --- | --- |
| POST /conversations | 201 new or exact creation replay; no inference |
| GET /conversations/:id | 200 committed task/revision and bounded owner messages |
| DELETE /conversations/:id | 204 owner deletion/cascade; 409 while processing |
| POST /conversations/:id/messages | Ready Phase 3: synchronous 200 saved safe decision; exact active retry 202; disabled/unavailable 503 |

Create body:

~~~json
{
  "client_request_id": "570a9530-df16-4206-9777-a684168e6e51",
  "locale": "tr-TR",
  "timezone": "Europe/Istanbul"
}
~~~

Locale/timezone are optional and nullable, normalizing absent values to null.
Locale uses Intl validation. Timezone must be an IANA zone (or UTC); numeric
offsets and informal abbreviations are rejected. Same owner/key/validated body
returns the same ID and current committed state. Changed payload returns
409 IDEMPOTENCY_CONFLICT. Another owner has a separate key namespace.

Message body:

~~~json
{
  "client_request_id": "46f6d8f2-7438-44e5-8c63-dfc62b560a24",
  "expected_revision": 0,
  "text": "There is water under the kitchen sink.",
  "context": {
    "currency": "TRY",
    "budget_max_minor": 50000,
    "starts_at": "2026-10-06T09:00:00+03:00",
    "ends_at": "2026-10-06T11:00:00+03:00",
    "timezone": "Europe/Istanbul"
  }
}
~~~

Text is trimmed, nonempty and at most 2000 characters. Optional context accepts
only category_id, location, integer minor-unit budgets, currency, interval and
timezone. Budget bounds must be nonnegative safe integers and ordered.
Intervals require both endpoints, explicit offsets and end after start.
Location accepts a UUID location_id or paired bounded latitude/longitude,
optional label and required precision (user_point or area_centre); a database
ID cannot be combined with client coordinates. The server validates/resolves
current form input and gives the model signed conversation-bound references.

Unknown fields are rejected at every object boundary. Browser user_id, history,
task state, model, tools and evidence are prohibited. DELETE takes no body
(an empty object is also harmless). Unknown GET query fields are rejected.

GET accepts limit 1–100 (default 20), optional positive sequence cursor string,
and optional turn_id UUID for that conversation's user/assistant pair.
Messages are ascending by sequence; follow next_cursor until null. Sequences
are strings to preserve PostgreSQL BIGINT precision. Output contains text,
saved assistant response when present, processing/terminal status and safe
error code. Input context and internal execution/tool data are excluded.
The conversation row lock prevents finalization from yielding a mixed page.

Valid authenticated disabled operations return 503 AI_V3_DISABLED. Invalid
runtime configuration or failed initialization returns AI_V3_UNAVAILABLE without
inserting a turn. An isolated foundation service lacking runtime still returns
AI_V3_NOT_READY. A ready Phase 3 runtime uses real admission/processing/finalization,
and returns only a safe task clarification, out-of-scope or unavailable response.

## State and three-table migration

009_ai_v3_foundation.sql is additive; migrations 001–008 remain unchanged.
The existing runner owns the transaction and checksum.

- ai_conversations: mandatory authenticated owner, creation request key/hash,
  committed JSON task state and revision, timestamps.
- ai_messages: ordered user/assistant records. User message UUID is the turn ID.
  User rows hold request key/hash, processing status, input revision, detached
  task snapshot and versioned execution metadata. Assistant rows reference
  that originating user turn and hold saved structured output.
- ai_tool_events: generic persistence only; conversation/user-turn scope,
  call ID, tool/version, task revision, arguments/result, status and timing/errors.
  No real tool exists in Phase 1.

Checks enforce JSON objects, role/status shapes, positive sequence, terminal
finish time, nonnegative revisions/duration and completed event result.
Unique constraints/indexes enforce creation/message keys, message sequences,
one processing user turn per conversation, one assistant per turn and one
event call ID per turn. Composite foreign keys and immediate constraint triggers
require the origin to be a user in the same conversation. Message roles are
immutable. Owner/conversation deletion cascades. Terminal event results are
immutable through the repository's conditional transition.

Initial state supports problem, canonical categories, location reference,
budget/currency, interval/timezone, urgency, named needs, schedule/verification
rules and source references. Strict server metadata includes schema version,
revision, locale, per-field confirmation status, location provenance and pending
clarification. Clients cannot submit state. Execution metadata has a version,
deadline and zero call counters; model, prompt version, token usage and duration
are null before real execution.

## Admission tests and deployment limit

The internal admitTestTurn harness requires NODE_ENV=test. HTTP routes always
call submit and cannot invoke an injected handler. The harness accepts only
responses explicitly labelled type=test_only. It tests admission/persistence:

1. Recheck active owner, synchronously reserve a Map entry, then lock the
   conversation for durable admission.
2. Hash validated text/context/revision with canonical object-key order.
   Replay exact saved requests before checking a new revision. Changed
   payload on a reused key conflicts.
3. Different simultaneous requests in one conversation return 409 TURN_IN_PROGRESS.
   Exact active retries return the persisted processing turn ID; before persistence
   they return a retryable conflict. Different conversations progress independently.
4. Recover durable orphan markers under the guard without replay. Cap a
   conversation at 100 user turns (429 AI_RATE_LIMITED).
5. Give the test handler detached state and an absolute bounded deadline.
   Finalization checks processing status, deadline and starting committed revision;
   one transaction commits state, assistant and completed status.
6. Failure/timeout retains safe terminal trace without committing working state.
   Late callbacks cannot finalize. Release the guard in finally. If failure
   persistence fails, durable processing remains for next authorized admission
   or startup recovery.
7. DELETE conflicts with active Map entries or durable processing rows.
   It does not silently interrupt a turn to delete it.

This is valid only for **one AI-serving Node process**. No cluster, overlapping
deployments or multiple replicas. Stop/drain the old process before replacement.
There are no leases, distributed locks, workers, queues or recurring sweepers.
Transaction statement/lock waits are bounded to five seconds each.

## Validation

From WorkShop-AI/backend:

~~~powershell
node node_modules/jest/bin/jest.js --runInBand --no-cache tests/ai-v3 tests/database-static.test.js
npm run db:validate
~~~

PostgreSQL integration requires reachable configured DB_* settings and explicit
opt-in:

~~~powershell
$env:AI_V3_DB_TESTS = 'true'
node node_modules/jest/bin/jest.js --runInBand --no-cache tests/ai-v3/api.integration.test.js
Remove-Item Env:AI_V3_DB_TESTS
~~~

Tests use the existing tests/helpers/test-schema.js strategy: generate a unique
guarded workshop_ai_test_* schema, apply all migrations/seeds there, and remove
only that owned schema. No shared schema is reset. Without opt-in, real
PostgreSQL tests are visibly skipped and are not claimed as passed.

Isolated tests cover config, strict schemas/state, current account/owner checks,
creation replay, admission conflict/replay/concurrency, independent conversations,
failed-state rollback, timeout/late callback, orphan interruption, delete conflicts,
disabled/not-ready HTTP, safe errors, migration structure, exact source scope,
and absence of legacy/network clients. OpenAPI describes only the deployed
Phase 1 behavior; there is no claimed 200/202 message-processing success.

The Week 3 ERD has a labelled additive update because static validation compares
every current table/column. Wider historical dictionary/report rewrites remain
Phase 7 documentation debt.

## Before Phase 2

Run the opt-in PostgreSQL suite and apply migration 009 in the intended
environment. Review Phase 1 first. Tools, Responses client, recommendation,
grounding, frontend and semantic/review work are absent.

## Implementation inventory and local validation record

Created 22 files:

~~~text
backend/src/ai-v3/index.js
backend/src/ai-v3/config/env.js
backend/src/ai-v3/schemas/api.schemas.js
backend/src/ai-v3/schemas/task-state.schema.js
backend/src/ai-v3/repositories/conversation.repository.js
backend/src/ai-v3/repositories/message.repository.js
backend/src/ai-v3/repositories/tool-event.repository.js
backend/src/ai-v3/orchestration/conversation-state.js
backend/src/ai-v3/orchestration/turn-guard.js
backend/src/ai-v3/services/conversation.service.js
backend/src/ai-v3/http/routes.js
backend/src/ai-v3/http/controller.js
backend/src/ai-v3/http/ownership.js
backend/tests/ai-v3/contracts.test.js
backend/tests/ai-v3/conversation.test.js
backend/tests/ai-v3/http.test.js
backend/tests/ai-v3/boundary.test.js
backend/tests/ai-v3/startup.test.js
backend/tests/ai-v3/api.integration.test.js
backend/tests/ai-v3/helpers/memory.js
backend/database/migrations/009_ai_v3_foundation.sql
docs/ai-v3-api.md
~~~

Modified eight existing files: backend/.env.example, backend/src/app.js,
backend/src/server.js, backend/docs/openapi.yaml,
backend/database/scripts/validate.js, backend/database/migrations/README.md,
backend/tests/database-static.test.js and docs/week3-erd.md.

Local validation on 2026-10-05 (commands below omit only JSON report-output options):

| Check | Result |
| --- | --- |
| AI V3 suites plus database-static | 85 passed, 0 failed, 12 skipped; six passing suites and one skipped PostgreSQL suite |
| Executable backend regression suites | 186 passed, 0 failed; 16 passing suites |
| node --check | 24 JavaScript files passed |
| npm run db:validate | Passed: 9 migrations, 29 tables, 52 FKs, 54 explicit indexes, 8 functions, 24 triggers |
| git diff --check | Passed |

Executable regression command:

~~~powershell
node node_modules/jest/bin/jest.js --runInBand --no-cache --testPathIgnorePatterns 'integration.test.js|search.repository.test.js'
~~~

The two Jest counts overlap and must not be added. A preliminary broader run
reported 181 passed and 34 failed: 32 existing search-repository tests could not
initialize PostgreSQL without DB settings, and two startup-test fixtures used
an invalid port. Those fixtures were corrected and pass in the final runs.
The final executable command excludes the existing database-dependent suites.
The new disposable-schema PostgreSQL suite has 12 tests and remains unexecuted
because no DB connection settings are configured and Docker's engine is
unavailable. Static SQL validation does not prove live PostgreSQL execution;
migration 009 was not applied to shared or production data.

Repository scope audit compared SHA-256 hashes for all 390 pre-existing
non-ignored files: only the eight intended existing files changed and none
were deleted. Ranking V2, migrations 001–008, architecture/audit documents,
untracked training data and shortcut were unchanged. Branch remains
SHUXUAN_RANKING_V2_PR; HEAD remains
100aec843a603209c3b0eec38439c1a5684b5d77. The index is empty.
No dependency installation, model/API inference, Python service startup,
branch change, commit or push occurred. No listeners were present on 8000/8001.

Implementation stops at Phase 1. PostgreSQL integration validation and migration
application remain required before enabling V3; Phase 2 waits for review.

## Phase 2 internal factual tools

The preceding Phase 1 validation notes are historical. Phase 1 subsequently passed
145 PostgreSQL/regression tests with zero failures/skips in disposable schemas.
Phase 2 adds internal capabilities only. The four HTTP routes, authentication,
ownership and `AI_V3_NOT_READY` message behavior remain the Phase 1 contract.
There is no public tool dispatch route and no reasoning loop or provider cards.

`tools/registry.js` registers exactly `get_service_categories`, `resolve_location`,
`update_task_state`, `search_providers`, `get_provider_details`, and
`check_provider_availability`. `createToolDispatcher().dispatch(name, args, scope)`
is for trusted backend callers supplying an owned, processing user turn with a
live deadline. Scope is `{user_id,conversation_id,turn_id,task_revision,call_id}`;
arguments and results are strict and bounded. Unknown names/fields, invalid scopes
and stale revisions fail before a handler runs. Marketplace repositories use
parameterized SELECT statements only.

| Tool | Trusted internal required arguments | Result data and limits |
| --- | --- | --- |
| get_service_categories | cursor nullable, limit 1–50 | active taxonomy, parent IDs, signed UUID pagination |
| resolve_location | country_code nullable, city, district nullable, limit 1–10 | stored coarse catalogue matches, area_centre precision, explicit ambiguity |
| update_task_state | expected_revision, complete task without metadata | accepted/revision/state/status/missing/invalid fields; only working turn snapshot changes |
| search_providers | task_revision, category_ids (≤6), query_text nullable (≤500), cursor nullable, limit 1–20 | eligible provider-service facts, context hash, bounded pagination, truncation and subset coverage |
| get_provider_details | task_revision, provider_ids (1–5), service_ids (0–10) | current candidate public facts and explicit missing IDs; empty service list selects those providers' ledger candidate services, at most 10 |
| check_provider_availability | task_revision, provider_id, service_id, starts_at, ends_at, timezone | published/free overlap intervals and minutes; positive interval ≤7 days; no reservation guarantee |

Task updates validate source message ownership, sequence, quote containment and
actual stored form values. Structured category selections are user_confirmed.
A real active category observed through completed catalogue tools can instead be
inferred from a whole owned user message describing a service problem; it remains
inferred, never self-certified as user_confirmed. Numeric/time/currency fields
require exact supported form selections; explicit coordinates require a signed
point reference matching the submitted form coordinates. Textual location confirmation
requires an observed, fresh, nonambiguous completed resolve_location result, a
signed database reference, and a whole explicit place clause in actual user text.
Conservative normalized place labels must uniquely match the full catalogue,
not merely model-supplied resolution filters. Ambiguous city/district labels require
clarification. Location catalogue IDs must resolve through the server.
Confirmation of boolean eligibility rules is
limited to whole user messages `only verified providers`, `allow unverified
providers`, `require published schedule overlap`, or `schedule overlap is optional`.
A substring extracted from a negated or contradictory sentence cannot confirm a
rule. Description/urgency and quoted preference needs may remain inferred. Hard
needs are not self-certified from quotes. Null/empty proposal fields preserve
known state; explicit clearing and broader natural-language confirmation are
not implemented. Valid inferred categories are known rather than missing;
retrieval still needs a confirmed location. Accepted changes increment the working revision once; no-ops
preserve it. Conversation committed state is not changed by these tools.

Search enforces active service/category/account, provider role, permitted
verification state, active inferred-or-confirmed categories with owned user
provenance, confirmed location and covering service area.
Verified-only filters require confirmation. Budget, rating, experience and
schedule preferences do not become SQL filters. A confirmed hard schedule rule
requires fresh schedule evidence at the later grounding boundary; search itself
returns factual candidates without asserting that they satisfy a schedule rule.
Traversal is `(provider_id,service_id)` UUID keyset order. Nearest covering area
selection describes one factual area and never prioritizes providers. Literal
relational text matching escapes `%`, `_` and backslash. At most 60 distinct pairs
are observed per originating conversation/turn across all task revisions, with up
to 20 dispatches per turn. A separate lifetime identity set is reconstructed from
valid completed search events, including expired prior revisions. Old observations
consume the budget but cannot grant current details/availability membership.
Duplicates count once; fresh reads of already observed pairs remain possible at
the limit. Pages can contain fewer
than the requested limit to keep the complete event below 64 KiB. Each service
price has `price_semantics: reference`, without currency conversion.

Each ToolResult includes server UUID event/evidence IDs, status, input task
revision, observed/expires timestamps, strict data/evidence and a redacted error.
Field evidence identifies source table/row/version and a canonical SHA-256 hash
of conversation, originating turn, revision, full working task and arguments
(excluding the changing pagination cursor). Derived distance includes both
coordinate sources, area radius and `haversine-v1`; derived overlap includes
schedule row versions, requested interval/timezone, merged busy intervals and
`single_provider_capacity`. Booking/customer IDs and private addresses are absent.
Every returned service-area location ID, country, city and district has matching
field evidence from that locations row and its updated_at version. Area radius,
coverage and derived distance retain provider_service_areas provenance.
Ledger reconstruction reads only owned live-turn completed events, revalidates
contracts, field/entity associations, registered maximum TTL, context and expiry.
Malformed current events fail closed; invalid historical events grant neither
budget observations nor membership. Failed events carry no facts. Any revision
change invalidates old grounding facts while preserving valid lifetime observations.
TTL: taxonomy/coarse catalogue 24 hours, provider/coverage 5 minutes, schedule
60 seconds. Evidence is an observation, not a database-change subscription.

Pagination and location references use a dedicated HMAC-SHA256 secret supplied
explicitly as a 32-byte Buffer. `getAiV3ReferenceSecret` validates
`AI_V3_REFERENCE_SECRET` as exactly 64 hexadecimal characters before decoding.
There is no random factory default or dispatcher-created ephemeral authority.
No authentication credential is reused. The example configuration is blank;
provision the real secret outside source control and tool/model/frontend data.
Cursors bind full query,
conversation/turn/revision and expiry. Location references bind conversation and
are re-resolved against the catalogue; point references are confirmed against
actual stored form selections. Phase 3 must construct ONE shared reference service
from validated dedicated configuration and inject it into the dispatcher. Reusing
the same secret survives service/process reconstruction within existing reference
expiry/context constraints; replacing it invalidates old signatures. Ordinary
disabled marketplace startup does not construct this service or require the secret.

Availability reads schedules/bookings only after task starts_at, ends_at and
timezone are present and user_confirmed.
Arguments must match the task (timestamps by instant, timezone exactly). Missing
confirmation returns TASK_INFORMATION_REQUIRED; differences return
TASK_CONTEXT_MISMATCH before any schedule/booking reads, without rewriting arguments.
It expands recurring local date/time rows using their stored IANA zone and
inclusive validity dates, then clips/merges UTC half-open intervals `[start,end)`.
Missing publication is unknown; a published nonoverlapping interval is no_overlap.
Pending/confirmed/in_progress booking intervals are merged and subtracted once
under a conservative single-provider capacity assumption. Cancelled/completed
bookings do not consume capacity. Status published_overlap requires positive free
whole-minute overlap. All results set `reservation_guaranteed: false`; no job
duration or completion promise is inferred. Up to 64 schedules and 256 busy rows
are permitted; overflow fails closed. Invalid zones and ambiguous/nonexistent DST
endpoints yield unknown. Surrounding and seasonal timezone offsets are sampled
and round-trip verified; unusual historical transitions and fractional schedule
seconds are not comprehensively supported.

Processing admission and terminal completion are separate bounded transactions,
with scoped conversation/turn row locks, five-second SQL/lock timeouts, deadline
checks and savepoint rollback before failed-result persistence. Same call ID/name/
revision/arguments replays the immutable stored envelope; changed arguments
conflict. Replay does not refresh evidence; expired replay must not authorize
facts. The existing generic Phase 1 event repository methods remain for its test
harness; Phase 2 uses `finishValidated` exclusively. Migration 009 is unchanged.

Executable validation (set DB environment only to a disposable test instance):

```powershell
$env:AI_V3_DB_TESTS='true'
node node_modules/jest/bin/jest.js --runInBand tests/ai-v3
node node_modules/jest/bin/jest.js --runInBand
node database/scripts/validate.js
Get-ChildItem src/ai-v3,tests/ai-v3 -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
git diff --check
```

No later phase is started. See the root Phase 2 self-review report for final test
counts, every file in the delta, independent findings and readiness verdict.
That report and its ZIP preserve the historical FAIL finding. Current remediation
results and readiness are in AI_V3_PHASE2_REMEDIATION_REVIEW.md at repository root.


## Phase 3 Responses runtime (current implementation)

The Phase 1/2 sections above include historical validation records. The runtime
now uses the pinned official OpenAI JavaScript SDK 7.28.0 and
client.responses.create through one narrow injectable adapter. No provider
recommendations are public in this phase. The existing six native tools remain
the complete registry, and the model decides when/which to call. There is no fixed
category/location/search/details/availability pipeline.

Configuration:

| Variable | Runtime policy |
| --- | --- |
| AI_V3_ENABLED | false by default; disabled marketplace needs no AI config |
| AI_V3_PROVIDER | only openai/openrouter/groq; default openai for existing deployments; current reference demo is groq |
| AI_V3_API_KEY | selected credential for openai; server environment only |
| OPENROUTER_API_KEY | selected shared project credential for openrouter; no credential fallback; Personnel 1 code unchanged |
| GROQ_API_KEY | selected only for groq; server environment only; no credential fallback |
| AI_V3_MODEL | required and bound to provider registry; no automatic model or provider fallback |
| AI_V3_BASE_URL | optional assertion matching the provider's server-owned URL; arbitrary URLs reject |
| AI_V3_REASONING_EFFORT | validated model-specific effort below; default medium; explicit overrides take precedence; low-only reference providers require an explicit low override; invalid pairs fail closed |
| AI_V3_TIMEOUT_MS | 1000–45000; default 45000 for one absolute user-turn deadline |
| AI_V3_MAX_TOOL_ROUNDS | 1–12; default 8; final observation decision is still permitted at cap |
| AI_V3_MAX_TOOL_CALLS | 1–20; default 20; dispatcher hard ceiling remains 20 |
| AI_V3_MAX_OUTPUT_TOKENS | 256–8192 per model response; default 2048 |
| AI_V3_REFERENCE_SECRET | required dedicated 64 hex characters; stable across processes |
| AI_V3_LIVE_TESTS | explicit false by default; gated paid smoke only |
| AI_V3_OPENROUTER_LIVE_TESTS | explicit false by default; one authenticated actual-runtime demo validation on disposable PostgreSQL |
| AI_V3_GROQ_LIVE_TESTS | explicit false by default; one authorized actual-runtime Groq validation on disposable PostgreSQL |

`config/models.js` is the one authoritative, immutable provider/model capability map.
OpenAI uses https://api.openai.com/v1. The current reference demo provider is Groq,
using https://api.groq.com/openai/v1 and only openai/gpt-oss-120b with low effort.
This is a reference development/demo selection, not a permanent production model.
OpenRouter at https://openrouter.ai/api/v1 and its prior Nemotron model remain
historical compatibility only. Nemotron reached its explicit stop condition;
there is no fallback from Groq to OpenRouter or another provider/model.
Handover provider/model changes require a reviewed registry change; arbitrary
environment IDs, openrouter/free and cross-provider model bindings reject.
Current compatibility, checked against official model documentation on 2026-10-06:

| Model | Supported reasoning efforts |
| --- | --- |
| [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna) | none, low, medium, high, xhigh, max |
| [gpt-6.1-sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol) | low, medium, high, xhigh, max |
| [gpt-6-astra](https://developers.openai.com/api/docs/models/gpt-6-astra) | low, medium, high, xhigh, max |

`minimal` is unsupported for all three; `none` is rejected for Sol and Astra.
An unsupported pair returns `AI_V3_INVALID_CONFIG`; it is never silently converted
and there is no automatic model switch. Identifiers outside the map, including
credential-shaped values, URLs and arbitrary strings, are rejected. Model IDs
must not equal any available API/reference/JWT/Google/database secret, ignoring
absent or blank secrets. Failures contain no offending values.

The runtime validates configuration before construction. It rejects a reference
secret equal to other available JWT/Google/database/API credentials. ONE shared
reference service is constructed per runtime and injected into trusted current
form preparation and the dispatcher. Disabled startup does not load the SDK.
No database or network connection is opened merely by module import; model
requests begin only inside an admitted ready turn. Missing configuration leaves
AI unavailable while ordinary marketplace startup continues.
Runtime, loop and SDK-adapter construction also validate injected configuration
and capture detached safe values before any inference/metadata side effect.
Execution metadata and operational events accept only the same model enum.

All Responses calls use parallel_tool_calls:false. OpenAI and historical
OpenRouter calls use store:false; Groq omits that unsupported field. OpenAI keeps
its combined strict native tools + strict text.format json_schema and
include:[reasoning.encrypted_content]. Groq and historical OpenRouter use a split protocol:
Tool Mode sends the existing six strict tools, no text.format, no include and
no forced named tool_choice. The model chooses which factual action to take.
Zero executable calls mean TERMINAL_CANDIDATE, never public assistant prose:
one Terminal Format Mode call sends no tools and the existing strict Phase 3
schema, current server task context and accepted in-memory continuation.
Prior candidate prose is untrusted and does not become factual evidence.
Any invalid terminal decision fails closed; it cannot introduce recommendations.
SDK retries are zero, including transient
errors: no request can multiply the remaining deadline. The adapter supplies the
remaining timeout and abort signal and redacts all SDK exceptions.

Tool parameter schemas derive from authoritative model-facing Zod contracts with
z.toJSONSchema input semantics. All object properties are required and
additionalProperties:false. UUID format is removed while the identical UUID
pattern is retained for the provider's supported subset. Cross-field refinements
such as interval order, duplicates, valid IANA zones and provenance remain enforced
by the dispatcher; provider schemas do not replace application validation.
Contract tests compare derivation and strict structures for all six functions.

Terminal decision JSON Schema additionally expresses the static question-to-field
relationship: clarification is a nested anyOf with one strict object branch per
approved question plus null. Each question branch permits only its supported
missing_fields enum. This closes the proven QUESTION_FIELD_MISMATCH generation
gap while the actual decisionSchema validator remains unchanged. Status/payload
consistency, duplicate missing fields and duplicate options still require the
retained server refinements. The model still chooses status, question and semantic
fields; no tool or clarification is forced. Canonical question/option wording
remains model-authored from closed enums and is a server-authority review finding.
See root AI_V3_PHASE3_TERMINAL_DECISION_REMEDIATION.md for diagnosis and the
one final acceptance outcome; the pagination report remains historical evidence.

The model-facing `get_service_categories` contract is a strict empty object:
`{type:"object",properties:{},required:[],additionalProperties:false}`. After the
model autonomously selects it, `dispatchModel` supplies internal cursor=null and
limit=5 to an AI-only catalogue wrapper. It follows at most four signed pages
(20 active categories), using only the immediately preceding validated page's
exact next_cursor. Every internal page uses the existing signature/context/expiry
verifier. Deadline checks run before and after each page; the existing 5-second
SQL timeout and turn admission budget remain in effect. Aggregate facts/evidence
must fit 60,000 bytes. A discarded overflowing page or a catalogue above the
page bound yields has_more=true; next_cursor stays null because the model does
not manage this continuation. No full-catalogue claim is allowed when has_more.
One selected call produces one validated event with real category provenance.
Trusted `dispatch` callers retain the cursor/limit contract in the table above.
The other five contracts are unchanged; model-proposed revisions and signed
references remain validated against server authority and are audit findings in
the server-pagination remediation report, not redesigned in this phase.

The context builder reads the owned live originating user turn, exact current
text and validated structured context. Database selections and signed references
are read and bound server-side; the model sees semantic location selections.
Model arguments cannot choose authoritative conversation/turn identity,
revisions, signed references or provenance. Category pagination
has no model-authored cursor, limit, revision or scope. Recent completed user/assistant context includes
safe text/decisions without source message IDs, at most 12 rows and 24 KiB. Current request, working state and pending
question are bounded to 50 KiB. Failed/orphan user turns and raw event/execution
records are excluded from recent model context.

Within a turn, every relevant response.output reasoning/call/message item is
replayed unchanged in memory, followed by a matching function_call_output containing
the validated bounded ToolResult. No previous_response_id/provider storage is used.
Reasoning is never interpreted, persisted or logged; continuation is discarded on
exit and reconstructed from safe server records on the next user turn. Unexpected
output item types, refusal/incomplete/error responses and multiple executable calls
fail closed. A stale server scope receives a structured rejection; model-authored
revision fields are structurally rejected. Accepted state changes are read
again from the database before the next call.

Loop limits count all model tool attempts, including rejected requests. Accepted
read repeats use different provider call IDs, consume the dispatcher budget, and
stop after three identical attempts without state progress. Reused provider call
IDs reject. Three unchanged task updates stop NO_PROGRESS; real revision changes
reset the repetition tracker. Memory continuation is capped at 768 KiB and each
response output at 256 KiB. OpenAI retains its one bounded malformed-decision
repair; a tool returned during that repair fails closed. OpenRouter's terminal
format call is validated once without a repair retry. Two or more tool calls
execute ZERO tools. OpenAI retains immediate rejection. OpenRouter allows ONE
per-turn generic count correction, naming no tool and excluding the rejected
calls from continuation; a repeated violation fails closed. Never execute them
in parallel, sequentially, partly, or select the first. This is protocol safety,
not a deterministic business router. Timeout aborts provider
requests; checks before/after awaited steps prevent late tools/finalization.

Public Phase 3 decisions permit only clarification/out_of_scope/unavailable and
no provider array or arbitrary free prose. Clarification wording is a closed,
task-only question library: the model selects the relevant service ambiguity,
location, budget, timing, requirements or constraint-change question. Options are
bounded task-only labels. This initial English library intentionally limits phrasing
to make provider factual claims impossible before Phase 4 grounding. The model still
controls question/tool choice; later conversational breadth requires a separately
reviewed safe output design. Out-of-scope/unavailable messages are server-owned.

A ready POST returns 200 {data:{conversation_id,turn_id,status,error_code,response}}.
An identical active request returns 202 with the same turn ID; terminal replay
returns 200 without repeating inference/tools. Changed payload on a reused key
conflicts. Runtime submit uses the shared real admission/finalization helper, never
the test-only handler method. Finalization rereads the real working snapshot,
persists only the validated safe assistant output, commits state and saves a pending
clarification linked to the real assistant UUID in the same transaction.
Model/prompt/schema versions, counts/usage and stop codes are safe execution metadata;
the tool dispatcher owns its actual persisted call count.
The public assistant metadata contains only `prompt_version` and `schema_version`;
`model` is internal. New assistant rows omit it. GET and terminal replay also strip
the old public model field from historical Phase 3 rows without rewriting them.

Operational events include turn_started, response_completed, tool_started,
tool_completed, tool_failed, clarification_requested, turn_completed and turn_failed.
Only allowlisted IDs/counts/tool/model/version/code metadata is logged. User text,
provider text, keys, coordinates, function arguments/results and reasoning are not
ordinary log fields. Prompt version is ai-v3-phase3-prompt-v1; decision schema version
is ai-v3-phase3-decision-v1. They are recorded only after an actual model invocation.

Validation:

~~~powershell
$env:AI_V3_DB_TESTS='true' # DB_* must point only to disposable infrastructure
node node_modules/jest/bin/jest.js --runInBand tests/ai-v3
node node_modules/jest/bin/jest.js --runInBand
node database/scripts/validate.js
Get-ChildItem src/ai-v3,tests/ai-v3 -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
git diff --check
~~~

A separately gated live case is tests/ai-v3/phase3.live.test.js. It requires existing
secure AI_V3_API_KEY, AI_V3_MODEL and AI_V3_REFERENCE_SECRET, plus
AI_V3_LIVE_TESTS=true and AI_V3_DB_TESTS=true. It creates disposable fixture schemas,
runs a ≤4-call/4-round actual model/catalogue/continuation journey and validates
behavioral invariants rather than exact wording or tool sequence. Its optional
AI_V3_LIVE_EVIDENCE_PATH should point outside the repository and receives only model,
prompt version, tool names/counts, status, latency and usage. It never writes keys,
raw requests or reasoning. Without credentials/opt-in it is explicitly skipped;
provider readiness requires successful authorized live application evidence.

The separate `tests/ai-v3/openrouter-adapter.live.test.js` gate uses
AI_V3_OPENROUTER_LIVE_TESTS=true, AI_V3_DB_TESTS=true, process OPENROUTER_API_KEY,
and a securely provisioned reference secret. It sends one authenticated HTTP
turn through the actual V3 router/service/runtime/Phase 2 dispatcher, verifies
matching function_call_output and split terminal formatting, checks all message,
tool-event, logger and public surfaces for secret/reasoning leakage, and removes
its disposable schema. Its safe evidence path must be outside the repository.
The adapter treats plaintext reasoning as opaque transient continuation and
clears turn input in finally; no reasoning or candidate prose is stored or public.

Verified official API references:
- [Responses function calling](https://developers.openai.com/api/docs/guides/function-calling)
- [Stateless Responses item continuation](https://developers.openai.com/api/docs/guides/migrate-to-responses)

See root AI_V3_PHASE3_SERVER_PAGINATION_REMEDIATION.md for the current contract,
exact test results and the newly authorized single live acceptance outcome.
AI_V3_PHASE3_OPENROUTER_ADAPTER_REVIEW.md and
AI_V3_PHASE3_OPENROUTER_ADAPTER_REMEDIATION.md preserve earlier live failures.
AI_V3_PHASE3_SELF_REVIEW.md and earlier reports remain historical evidence.
Do not start Phase 4 from this phase.

### Groq reference demo capability adapter (Phase 3)

The central immutable provider policy selects only `openai/gpt-oss-120b` at
`https://api.groq.com/openai/v1`, with `GROQ_API_KEY` and low reasoning effort.
The existing OpenAI SDK is reused with retries disabled. Unknown models,
cross-provider bindings, arbitrary URLs and metadata/reference-secret
collisions fail before any external effect. Groq credentials participate in the
same collision/privacy checks even when they are inactive. No actual `.env` is
rewritten; a live harness injects its validated provider/model into the process.

Groq requests omit `store`, `include`, `previous_response_id`, `truncation`,
`prompt`, `prompt_cache_key` and `safety_identifier`. There is no stateful-ID
emulation: every continuation carries complete accepted output, exact matching
function output and refreshed authoritative server context. Plaintext reasoning
is opaque transient replay state and is cleared at turn end; it never becomes
business input, SQL data, metadata, logs, POST/GET output or errors.

Tool Mode includes the unchanged six strict tools without terminal `text.format`
or forced named tool choice. Terminal Format Mode has no tools and carries the
tightened actual Phase 3 schema. The existing server validator remains
authoritative. Multiple calls execute zero tools, with at most one generic
count correction per turn. Repeated no-op tools still stop with `NO_PROGRESS`.

`tests/ai-v3/groq-adapter.live.test.js` is opt-in through
`AI_V3_GROQ_LIVE_TESTS=true` and `AI_V3_DB_TESTS=true`, with securely provisioned
process credentials and an external evidence path. It uses the actual router,
authentication, service, runtime, SDK, dispatcher and synthetic disposable
PostgreSQL fixtures. Offline mocked request sizes are measured in serialized
bytes/characters, never presented as exact token counts. Completed live usage is
retained by request ordinal. HTTP 429 is classified as `FREE_TIER_RATE_LIMIT`
without retry, sleep, context reduction or protocol-incompatibility inference.
No raw provider body, header values or reasoning is retained.

The synthetic Groq compatibility probe passed its four capabilities, but actual
V3 readiness requires the authorized live journey. See
`AI_V3_PHASE3_GROQ_INTEGRATION_REVIEW.md` at repository root for current validation
and acceptance evidence. The subsequent Phase 3.5 authority section below
supersedes the earlier search/update/details/availability authority findings.
The provider adapter does not implement Phase 4.

### Phase 3 model observation and capacity boundary

All providers receive a compact observation only after complete ToolResult
validation. It contains the typed factual data, status, task revision, tool name,
evidence count and a bounded error code/retryable flag. Factual data bounds,
opaque evidence references and partial/has_more semantics remain unchanged.
Full evidence envelopes, identity, source associations, provenance, TTL and
context hashes stay in the server ledger and PostgreSQL. The compact view cannot
authorize grounding; final validation still reconstructs the full server ledger.

The central Groq policy fixes both Tool Mode and Terminal Format Mode at
512 output tokens. OpenAI retains its configured output budget. Six tools,
complete accepted response.output replay, exact call_id linkage, opaque reasoning
and refreshed server context remain unchanged. No deterministic routing is added.
The test/live 413 classifier may retain only explicitly recognized TPM integers
and fixed enums; unknown or ambiguous formats return NOT_DETERMINED. The runtime
still redacts provider errors and never retries them. See
AI_V3_PHASE3_GROQ_CAPACITY_REMEDIATION.md for the capacity validation outcome.

### Phase 3.5 server authority boundary

The table above documents trusted internal dispatch, not model arguments.
The six strict model contracts are now:

| Tool | Model arguments | Server binding |
| --- | --- | --- |
| get_service_categories | `{}` | Existing limit 5, at most four signed internal pages |
| resolve_location | country_code, city, district, limit | Existing bounded resolver; issued signed references stay server-side |
| update_task_state | `{task: semantic proposal}` | Current expected_revision, owned source IDs/exact quotes, signed location reference |
| search_providers | category_ids, query_text | Current task_revision, initial cursor null, limit 1, at most 20 internal pages |
| get_provider_details | provider_ids, service_ids | Current task_revision; authoritative candidate membership and eligibility |
| check_provider_availability | provider_id, service_id, starts_at, ends_at, timezone | Current task_revision; membership and confirmed task interval |

The semantic task contains the existing task fields except location_ref and
source_refs. Instead, location_selection is null (preserve), an observed resolver
location_id, or `current_form` to select the current owned form location.
All semantic fields are required; null/empty keeps the existing absence semantics.
No model identity, revision, cursor, page size, source ID/quote or signed token is
accepted. Resolver limit remains its existing bounded match-selection cap.

Task provenance is selected deterministically from at most 13 newest owned user
messages through the current turn (completed history plus the current user turn).
Each bound quote is an exact existing body or clause, never generated text.
Only existing form equality, explicit preference/literal text, observed catalogue
inference and explicit place statements qualify. The unchanged trusted handler
rechecks confirmation/inference, place ambiguity and source recency. Ungrounded
fields reject the proposal atomically; no known constraint is silently relaxed.
Resolver membership comes from the current validated, unexpired server ledger;
the model view does not contain signed location tokens.

Provider search follows only the immediately preceding validated signed page.
The existing SQL, UUID keyset traversal, hard constraints, location validation,
60 unique lifetime pairs, per-result 20 candidates/500 facts, byte bound and
deadline remain. One model action persists one full evidence event. Page/byte
exhaustion reports has_more/truncated truthfully; next_cursor remains null.
The compact model view also removes query hash, source linkage and signed
references; full evidence and trusted arguments remain unchanged in PostgreSQL.
Binding and trusted admission both check the locked snapshot revision, so a
concurrent state change cannot be overwritten.

Terminal canonical values remain approved presentation selection:
`OK / DEFERRED — PRESENTATION OWNERSHIP`. The live-validated decision schema,
provider policy, budgets and Phase 3 business semantics are unchanged. No hidden
tool router, recommendation or ranking is added. See
AI_V3_PHASE3_5_AUTHORITY_HARDENING.md for all gates and the one native OpenAI
regression outcome. Phase 4 is not started by this change.


### Phase 4 grounded recommendations (current behavior)

This section supersedes the historical task-only Phase 3 scope above. The six
tools, provider policy, native Responses protocol, budgets and Phase 3.5 authority
bindings are retained. No review-text or semantic retrieval tool is registered.

The strict model decision adds recommendations and no_match, with root fields
status, clarification and recommendations. Non-recommendation decisions contain
an empty array. A recommendation contains provider_id, service_id, rationales
(need_id, relation, evidence_ids) and caveat_codes only. There are 1–5 unique pairs;
each has 1–5 rationales with 1–8 distinct citations. Relations are supports_need,
possible_fit, tradeoff and insufficient_evidence. Names, prices, scores, prose and
other display facts cannot be authored by the model. The model chooses candidates
to inspect, relevant factual relations and final array order. Rank is index + 1.

Compact provider observations add fact_references (ID, factual path, provider and
service identity only). Full provenance, typed values, ownership/context and TTL
remain authoritative in the server ledger. Selected pairs need current search
membership and actual provider-detail evidence. Grounding checks current owned
turn/revision, active/public eligibility, category, confirmed verification/budget,
coverage, evidence freshness, source versions, conflicts, current needs and
allowed rationale fact types. Provider-reported capability text permits possible_fit,
not a performance guarantee. Cross-currency price comparison is rejected.

Every selected pair requires current availability evidence when all interval
fields are user-confirmed, also when overlap is optional and no rationale cites it.
It must match confirmed timestamp instants/timezone; unknown and no_overlap may
be truthful optional fallbacks, while neither can satisfy hard overlap.
The final grounding pass rechecks database facts inside the same transaction that
persists the assistant result, completed user turn and task. It rejects the entire
list if any selection fails; it never substitutes, drops or sorts providers.
One shared structure/grounding decision repair is allowed, with safe issue
codes/paths and no tools. A rejection solely for missing schedule observations
can instead use the one shared factual replan in tool mode. Repeated missing
evidence fails with SCHEDULE_EVIDENCE_REPLAN_EXHAUSTED. No backend tool call or
selection rewrite occurs. Failed repair returns zero cards. Provider retries remain zero.

Public response union: existing task-only AiV3Phase3Response, or
AiV3GroundedResponse (see backend/docs/openapi.yaml). New responses contain status,
clarification:null, recommendations, fixed message, next_action contact_provider
or manual_search, task_revision, coverage, caveats and metadata. Cards hydrate
business name, service/category, reference_price (decimal-string minor units and
currency), experience, verification, aggregate rating/count, coarse coverage,
optional schedule observation, server-rendered rationales, evidence IDs and
observed_at/expires_at. Count zero renders No ratings yet with average null.
Reference prices always require a quote; no currency conversion or booking
guarantee is implied. No private address/contact/booking IDs, signed tokens,
query hashes, source messages, reasoning or model/provider metadata is returned.

The public recommendation `service.description` is optional, non-null, nonblank
provider-reported listing text (1–6000 UTF-16 code units, preserved verbatim).
It comes only from the matching grounded provider-detail service, never from
model prose or rationale. Older saved cards may omit it; readers must retain
their missing-description fallback without backfilling or issuing new requests.
This additive public DTO field leaves the model decision schema/version unchanged.
Strict clients must accept the optional field before the Backend starts emitting
it. Coordinate Backend rollout and rollback: an older strict Backend reader can
reject saved responses containing the new field. No migration is required.

Caveats use a fixed allowlist: reference_price_only, quote_required,
availability_not_reserved, availability_unknown, approximate_location,
distance_to_area_centre, capability_provider_reported, no_reviews,
incomplete_candidate_set and facts_changed. Mandatory applicable caveats are
server appended. Changed facts fail grounding; facts_changed never rescues them.
No-match requires actual complete empty eligible retrieval and makes no global
claim. Bounded retrieval is explicitly an eligible database subset.

Current prompt version: ai-v3-phase4-prompt-v5-authority-v1. Grounded schema version:
ai-v3-phase4-decision-v1. Existing task-only responses retain their schema version.
Safe events add recommendation_decision_received, recommendation_grounding_started,
recommendation_grounding_failed, recommendation_repair_requested,
recommendation_grounding_completed, recommendation_returned and
recommendation_replan_requested, using bounded
counts/enums/timings only. No new migration is required. See repository-root
AI_V3_PHASE4_GROUNDED_RECOMMENDATIONS.md for validation and the single authorized
native OpenAI recommendation acceptance. Phase 5 is outside this change.

### Phase 4 search/no-match authority remediation

This paragraph supersedes the earlier empty-search absence rule. A model-selected
query_text is optional exploratory literal narrowing, never a confirmed hard
task constraint. Normally begin with a broad query_text=null search after
category/location are known; narrow later when useful. A complete empty filtered
query means COMPLETE_FOR_FILTERED_QUERY only. Terminal no_match requires a current,
complete, empty base search (query_text=null), and no current candidate membership.
Incomplete/truncated or filtered-only evidence cannot establish absence under the
confirmed constraints. Existing task hard constraints and SQL traversal remain.

Compact successful search observations include search {search_scope:
base_confirmed_constraints/exploratory_text_filter, search_complete:Boolean,
candidate_count:integer, no_match_authority:Boolean}. Scope comes from validated
actual dispatch arguments. The full ledger independently derives it from owned
persisted arguments and checks query-context hashes even for zero-fact searches.
Exploratory results always have no_match_authority=false. No raw query, hash,
signed token or additional hard task state is exposed by this metadata.

One missing-base-search rejection can send factual_replan with the fixed issue
BASE_SEARCH_REQUIRED and enable the unchanged six tools in the same reasoning
loop. The model autonomously chooses the next factual action; the backend does
not issue a search, replace arguments or select providers. A second unsupported
no_match after replan fails closed with NO_MATCH_EVIDENCE_REPLAN_EXHAUSTED.
The replan consumes existing tool-round/call/deadline limits and retains NO_PROGRESS.
The existing one structured decision repair is separate and disables tools.
Safe event no_match_replan_requested carries bounded metadata only. The strict
selection/card schema, current facts, citations, hydration, model array order,
caveats and final atomic revalidation are unchanged. See repository-root
AI_V3_PHASE4_SEARCH_SEMANTICS_REMEDIATION.md for offline/live results.


## Opt-in unavailable decision policy v1

AI_V3_UNAVAILABLE_POLICY_ENABLED defaults to false. A deployment owner may set it to true for the existing non-split OpenAI Native and Pricing Enhanced runtimes after Backend review. Standard startup constructs the policy with the same Backend transaction owner and a fixed owned-evidence reader; HTTP input cannot provide policy configuration or failure evidence. Split-mode providers ignore this flag and retain their existing schema/repair behavior. No deployment is enabled by this source change.

When enabled, the internal model decision schema requires nullable unavailable_reason on every terminal branch. Non-unavailable statuses require null. Allowed causes are RETRIEVAL_FAILED (current owned Search/Details operational failure), EVIDENCE_VALIDATION_FAILED (real current Grounding rejection), INVESTIGATION_LIMIT_REACHED (actual tool budget reached), and DECISION_FORMAT_FAILED (actual structure repair already consumed). A model claim alone cannot authorize abstention. Invalid arguments or foreign/stale evidence do not establish an operational failure.

Unsupported unavailable is rejected and may consume the single existing shared Schema/Grounding Decision Repair. Repair is terminal-only, grants no new tools, tokens or deadline, and must pass the original complete Schema, Grounding and final transaction checks. Repeated unsupported abstention fails safely without recommendations. It is never rewritten into recommendations/no_match. Retrieval failures establish an operational fact, not global provider absence or model motivation.

Persisted execution_metadata and safe operational events gain the effective prompt/decision unavailable-policy-v1 suffix only on enabled supported runtimes. Native public prompt metadata also carries the suffix. Pricing public metadata retains its existing strict presentation-contract identifiers for client compatibility; use execution_metadata/events to identify the effective policy prompt. The nullable reason is removed before original terminal parsing and is not added to the public HTTP DTO; existing conversation history remains readable. The feature does not modify model ID, base geographic instructions, Location Authority, Quote ownership or Pricing admission. Turn failures retain the existing public AI_V3_UNAVAILABLE mapping; internal policy codes appear only in allowlisted operational events.

Rollback: set the flag to false and restart only the authorized Backend through the deployment process. No migration or data rewrite is required. Existing completed messages remain immutable historical results. Keep the flag off until deployment owners approve policy semantics and validate rollout. Prior real Edge Native and Pricing successes never triggered Policy Rejection/Repair, so real Hosted recovery remains NOT VERIFIED; deterministic tests do not establish model reliability improvement.
