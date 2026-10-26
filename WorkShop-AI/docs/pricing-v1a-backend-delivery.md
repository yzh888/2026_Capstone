# Pricing V1a Backend delivery contract

Version: Product development sprint, 2026-10-22. This describes the accepted Backend implementation and its delivery gates. Backend delivery acceptance is not production-release approval.

**Product status: incomplete and not accepted.** The subsequent product sprint adds provider declaration/review collection, policy-gated real-table analysis components, owned-quote comparison and a guarded synthetic V3 customer flow. It does not establish genuine real-market acceptance or deliver demand, time or historical pricing. See [product development contract](pricing-product-development.md) and the [unapproved Director policy proposal](pricing-product-policy-proposal.md). The original 68-file foundation and its acceptance below remain historical evidence; the new product changes are a separate delivery.

## Scope and defaults

Pricing is one optional native tool, `get_market_price_insights`, in the existing AI Reasoning V3 system:

`Existing AI Reasoning V3 → get_market_price_insights → trusted Backend Pricing calculation → validated result`

V3's existing `createAiV3Runtime` supplies its existing Responses client to `createReasoningLoop`. The authorized seventh-tool branch calls `pricing-runtime-integration.js`; Backend calculation, source acquisition, validation and deterministic rendering use ordinary JavaScript modules and the existing transaction owner. Pricing creates no LLM client, selects no model and adds no chatbot, agent framework, model server or inference loop. The calculation module's independently testable API is a Backend boundary within this tool.

The ordinary V3 registry, prompt and output contract retain the original six tools. The Pricing seam is branded in process, requires `NODE_ENV=test`, explicit offline dependencies and an owner-bound Backend grant/request ticket. HTTP headers, model arguments and arbitrary objects cannot enable it. Production Pricing remains disabled. No production grant provider or real-market numerical authority exists.

Synthetic fixtures and schema-valid approval labels are test data, not organizational approval. Original six-tool compatibility is covered by the inherited and existing V3 regressions.

### Model dependencies and compatibility modules

`NO_QWEN_INTEGRATION_FOUND_IN_PRICING`: inspection of the committed Pricing source and its 87-file local dependency closure found no Qwen, Tongyi, DashScope, Alibaba or Ollama integration. Pricing-specific source imports no model SDK. The existing V3 `llm/responses-client.js`, `config/models.js` and `config/env.js` are unchanged from before Pricing; their approved provider/model policy is reused. Unrelated AI Review/NLP and historical project integrations are outside this tool's scope.

The composed durable path does not import `tools/pricing-staging-dispatcher.js` or `tools/get-market-price-insights.js`. They retain the older Slice C, in-memory, non-authoritative classification contract used by permanent tests, including `v3-pricing-fixture.js` and `d1r-evidence.unit.test.js`. Removing them would remove tested compatibility behavior. `tools/pricing-stage.contract.js` is also imported by the durable runtime for the shared tool name/version, empty arguments and native definition. These modules remain for those actual references; the staging dispatcher must not replace durable admission or dispatch.

The small finalization wrapper composes fresh grounding with deterministic rendering and enforces its disabled mode. The durable-admission wrapper requires the injected transaction to commit before returning and checks deadlines. Source Capture records the original acquisition for independent evidence validation. These establish distinct correctness boundaries and remain intact. The earlier scope-correction delivery found no justified runtime removal and changed documentation only; subsequent product extensions are documented separately above.

### Composition of the accepted 68-file commit

Commit `79a373b55779c5808efcd038acd2f1fce2460d9d` contains:

| Category | Files | Scope |
|---|---:|---|
| Core Backend Pricing calculation | 6 | `src/pricing`: arithmetic, schemas, analysis, source contract, service and repository |
| V3 integration and compatibility | 25 | `src/ai-v3`: existing V3 changes, admission, Capture/Evidence, finalization, privacy and tool contracts; includes the two retained Slice C compatibility modules |
| Permanent tests and fixtures | 31 | Unit/regression tests, JavaScript fixtures and synthetic JSON; excludes runner configuration |
| Documentation and test configuration | 6 | This document, package script/setup configuration, three Pricing guard/manifest/config files and the offline denial setup |
| Total | 68 | 31 application-directory files, 31 tests/fixtures, five test-configuration files and one document |

Of the 31 application-directory files, 29 are in the V3 runtime's static local import closure; the other two are the retained staging dispatcher/handler used by tests. The 39 untracked historical/disposable PostgreSQL assets are outside this commit and remain untouched. No essential tests are removed to reduce the file count.

## Runtime and Windows development

Windows remains supported with Node ≥22, the existing project dependencies and the project's existing Backend/PostgreSQL configuration. Pricing introduces no requirement to install Ubuntu, Linux, a WSL distribution, a new Docker engine or an inference provider on a developer PC. Production Pricing has no additional operating-system or model runtime dependency.

The temporary Linux Docker runner was used only for the completed isolated PostgreSQL acceptance after host forwarding failed. Linux-native npm dependencies were installed only inside that disposable runner; existing Windows dependencies were used for the guarded offline tests. The runner, synthetic database, networks and temporary archives were removed, as recorded in the D4-G2R2 report. No permanent model or operating-system installation resulted. The historical acceptance procedure below is evidence, not a prerequisite for running the tool or the Windows offline lane.

## Contracts and evidence

The analyzer uses canonical decimal strings and exact monetary arithmetic; source acquisition requires a Backend-bound context and approved policy, not model-supplied geography, categories, units or provenance. The public-listing query selects an exact, ordered eligible cohort and reads a 257th sentinel: at most 256 candidates may be analyzed, and overflow must remain explicit. Provider balancing, comparable scope, currency, units, inclusions and freshness are policy-bound.

An acquisition receipt binds the query, source snapshot, membership, ordering and overflow. Source Capture retains the original analysis input, acquired rows and outcome for independent validation. Aggregate evidence has strict versioned v1a and r2 readers. The current r2 production listing population is `production_unverified`: it can establish a negative `insufficient_data` assessment with null statistics, never a market-price estimate. Acquisition/validation failure is unavailable, not population insufficiency.

The model's Pricing decision contains only the exact version, `pricing_analysis` status and an observed `insight_ref`. It cannot choose amounts or rewrite explanation text. The Backend renders the deterministic public DTO. Finalization revalidates current ownership, task/location epoch, context, policy, capture, cohort and expiry freshly; preparation, immediate pre-save validation, assistant insert, state commit and turn completion use the same transaction/client. READ COMMITTED does not freeze Marketplace data from its fresh source read through commit; stronger snapshot guarantees remain unproven.

Durable admission reserves and counts once per owned turn/task/context, survives restart and does not retry acquisition after ambiguous completion. Call replay and same-context duplicate attempts fail or replay under explicit contracts. Private Capture Event JSONB is not public/model/provider evidence. Pricing's private reader and the legacy six-tool evidence SQL are separate; the latter filters names and necessary columns in SQL before private results materialize. Saved capable requests/responses, replay, history, evidence versions and disabled sessions have strict compatibility checks.

## Location privacy and precision

Model structured location projection is coarse: it omits coordinates, location IDs, signed references and authority provenance while preserving exact internal Task State. The existing authenticated conversation-owner history contract still returns exact coordinates/references. Product/privacy sign-off is pending. Ownership tests do not authorize model, provider, public or analytics disclosure. Owner session/client caches, exports, compromise risks and retention/backups require review. A coarse owner-history DTO would require a separately approved versioned client/replay migration, not silent nulling or approximation.

### Exact coordinate compatibility — D4-G2

D4-G1 recorded two limitations; D4-G2 repairs them without changing signed V3 points or monetary/source hash domains. Geography strings now must be the exact bounded, finite JavaScript number round-trip spelling used by V3 signing: `String(Number(value)) === value`. This permits seven-decimal and smaller canonical exponent values, rejects aliases, negative zero, nonfinite/out-of-range values and never rewrites input. Previously accepted canonical strings keep their exact bytes and commitments. Database location NUMERIC(9,6) storage is unchanged; user_point authority retains its original JavaScript precision.

Current authoritative/persisted Task State equality uses a dedicated typed raw-value comparison, including exact fractional numeric equality. It compares all fields and array order, validates strict Task State schemas, and does not apply defaults/trimming to make different raw states equal. The shared integer-only canonical encoder, monetary arithmetic, source/evidence commitments, evidence versions and saved records remain unchanged. The same comparison applies to durable admission and both final grounding state checks; the remaining authority fields still use their original canonical comparison.

The nine retained G1 point cases now complete the composed offline path, including positive/negative six/seven decimals and near-boundary/integer values. Output stays `production_unverified` / `insufficient_data` with null statistics. Focused tests also cover changed final digits, invalid strings, owner/conversation/reference/revoked-authority/revision/snapshot rejection before event counting, no duplicate acquisition, fresh source/membership rejection, exact legacy SQL binding and private model projection. No production point-to-Pricing authority provider or capability is introduced. The older Slice C staging binding is not the composed durable path and its hash interpretation is unchanged.

`PRICING_COORDINATE_PRECISION_DECISION_REQUIRED`: the previous fail-closed-only recommendation is superseded for the tested composed contract by this authorized exact compatibility repair. This does not authorize customer use. Clean declared-dependency execution, targeted actual PostgreSQL verification and conditional local delivery must pass their own D4-G2 gates; current acceptance state is recorded below and in the external sprint report.

## Capacity, provenance and retention gates

Combined Capture plus envelope is capped at 60,000 bytes and the selected physical event at 65,536 bytes. Complete original Capture must fit; no truncation-to-fit, approximate replacement or hidden retry. Payload shape matters: the inherited synthetic feasibility case measured 25,702 bytes for the small case and 748,098 for 256 services. This is not an approved business capacity threshold.

Capture JSONB persists with the conversation lifecycle, including database backups. Pricing-specific retention, deletion, backup handling and capacity approval are pending. Genuine source-population provenance, verified price/job scope metadata and an approved production comparison/policy provider are absent. No actual HTTP, Frontend, paid-model/provider or release acceptance is established here.

## Safe offline execution

From `WorkShop-AI/backend`, with Node ≥22 and the project's declared dependencies already installed:

```sh
npm run test:pricing:offline
```

The portable config uses repository-relative paths and standard project-local dependency resolution. It explicitly selects the original 19 Pricing candidate suites, six accepted V3 suites and the two D4-G1 suites plus the D4-G2 exact-coordinate suite. It loads the accepted deny-only setup through `setupFilesAfterEnv`, after Jest's framework is initialized and before test modules import application code. Database pools/transactions, pg/OpenAI/Stripe SDK loading, dotenv loading, HTTP, socket connect, listeners and fetch are denied; tests inject clients and synthetic data.

The package's ordinary Jest configuration also runs a path-scoped wrapper for the exact 19 Pricing candidates and the three characterization/runner suites; unrelated suites receive no offline mocks. It retains normal discovery patterns, clearMocks and scripts. Keep the manifest/guard synchronized when adding Pricing suites. Missing setup/manifest or invalid Pricing NODE_ENV fails before application/test imports. Do not override setup settings to bypass protection.

Expected and D4-G1 actually verified: inherited 799, D3-B2 52, existing V3 111, privacy 41 = 1,003 PASS; precision 9 and runner 14 = 23 additional PASS; 27 suites, 1,026 total, zero failed/skipped. Default-config focused runner also passed 14 checks; production NODE_ENV was rejected before any test cases.

D4-G2 clean dependency acceptance: one worktree-owned lockfile-based `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline --include=dev` completed (480 packages). Package and lockfile hashes were unchanged. `npm run test:pricing:offline` then ran from project-local dependencies, with NODE_PATH cleared and no external modulePaths: baseline 1,026 plus 46 new = **1,072 PASS, zero failed/skipped, 28 suites**. Installed manifests match the lock (Jest 30.5.0, Zod 4.5.2, pg 8.23.0). The installed @jest/core bundle embeds a 30.4.2 version banner; this discrepancy is recorded rather than claiming it is absent. Resolution paths were verified local, so this is distinct from G1's shared dependency execution.

D4-G2 Gate C was blocked by Windows localhost ECONNREFUSED before its 11 acceptance cases ran. D4-G2R reproduced the host failure with a new exclusively owned PostgreSQL 16 instance: internal readiness and SELECT 1 succeeded, Docker advertised the localhost mapping, Windows saw no listener, Test-NetConnection failed and six bounded worktree-local pg attempts returned ECONNREFUSED. The precise Docker Desktop forwarding cause remains unassigned; no system networking or protected resources were modified.

The explicitly authorized isolated Node 22 runner then passed SELECT 1 on its first attempt and independently checked the exact database, user and run marker on the owned internal network. It used no host mounts, Docker socket, privileged mode or production credentials. Only an allowlisted code/migration payload and existing local dependencies were streamed into a read-only sealed workspace in tmpfs.

**D4-G2R PostgreSQL acceptance was BLOCKED; D4-G2R2 subsequently passed below.** The Windows-provisioned dependency tree includes the Windows-only unrs native resolver binding. Linux Jest validation failed before test discovery; a recovery-only Node CJS resolver could not be loaded because resolver-path validation itself requires the unavailable native binding. No dependencies were installed, framework code patched or checks bypassed during D4-G2R. That run executed zero PostgreSQL cases, zero PASS/FAIL/skipped, with two launcher/configuration failures. SQL smoke success is not Event/Capture/finalization acceptance.

The required final Windows guarded lane ran once in D4-G2R: **1,072 PASS, zero failed/skipped, 28 suites**. Accepted runtime hashes were unchanged. Gate D was not entered in that recovery run.

All six old D4-G2 assets and eight new instance-pinned recovery harness files remain uncommitted and excluded from normal delivery/discovery; do not repoint them. The new database/runner/network and temporary bundle/credentials were verified and removed. Historical containers, volumes, user-defined networks and Docker context were preserved. Docker's built-in bridge ID changed between observations; this exception is recorded without attribution or repair.

### D4-G2R2 isolated Linux acceptance

The revised order authorized Linux-native dependencies inside a disposable runner using the existing Node 22.23.3 image and unchanged lockfile. `npm ci --ignore-scripts --no-audit --no-fund --include=dev --include=optional` installed 482 packages. The Linux x64 GNU unrs binding loaded successfully, no Windows binding was selected, and package/lockfile hashes stayed unchanged. No host Linux installation, image pull, dependency-version change or framework patch was required. The external bootstrap network was removed before synthetic database credentials were introduced. The runner then used only its owned internal network, read-only source/dependencies and bounded tmpfs storage.

A new instance-pinned suite independently verified its PostgreSQL 16.15 database/user/marker and passed **14 actual PostgreSQL cases, zero failed/skipped**. These cover positive/negative seven-decimal and fractional six-decimal points plus integers; durable admission and private Capture JSONB; same-client fresh grounding and atomic assistant/state/turn completion; replay; changed coordinate/source/membership rejection; two injected rollback boundaries; owner/revision/revoked-authority rejection; original six-tool SQL compatibility; private model projection; and `production_unverified` / `insufficient_data` with null statistics. Connectivity smoke checks are excluded from that count. No actual model API was called, and accepted runtime code needed no further repair.

After PostgreSQL acceptance, the final Windows delivery lane passed **1,072 tests in 28 suites, zero failed/skipped** in 98.004 seconds, using the already installed project-local dependencies with NODE_PATH cleared. Both test gates for the authorized exact 68-file local commit passed. The final external D4-G2R2 report records its commit identity, exact file count and verified cleanup/preservation. The seven new pinned harness files are excluded from the commit and ordinary discovery, alongside all older harnesses; their deleted instance identities must never be redirected.


## Historical acceptance and delivery

The accepted 57 isolated PostgreSQL cases are historical evidence (R2's 48 composed plus nine privacy cases). They are not newly executed or automatically rerunnable CI tests. All 18 old instance-pinned files remain byte-for-byte in `backend/tests/pricing` (B1 five, B3 six, R2 seven) and are excluded from proposed ordinary source commits. The exact filenames/hashes and external report locations/hashes are recorded in the D4-G1 report. Normal discovery and the explicit offline allowlist exclude every `*.postgres.acceptance.js`; no historical Docker guard is imported by the offline lane.

Historical fixtures bootstrap migrations/marker tables, TRUNCATE synthetic tables CASCADE and perform corruption/error SQL. Guards bind exact deleted disposable container/database identities; B3/R2 also validate full private network identity and exclusive attachment. Never weaken or re-pin these guards, use application credentials or redirect endpoints to make old runs pass. Deletion status is inherited from accepted reports; D4-G1 performs no Docker/DB discovery. Recommend a separately reviewed historical acceptance archive including report evidence; external handoff artifacts are the alternative. Final archive/retention choice and any future reusable harness require separate authorization. No broad ignore rule hides them.

Stable external report references (obtain the accepted originals through the controlled handoff):

| Filename | Purpose |
|---|---|
| WEEK10_PRICING_PHASE2_SLICE_D3B1_POSTGRES_ACCEPTANCE_RESUMED_REPORT.md | Resumed isolated event/admission acceptance |
| WEEK10_PRICING_PHASE2_SLICE_D3B3_COMPOSED_POSTGRES_ACCEPTANCE_REPORT.md | Composed durable V3 acceptance |
| WEEK10_PRICING_PHASE2_SLICE_D3B3R_PRIVACY_REMEDIATION_REPORT.md | SQL/model privacy remediation |
| WEEK10_PRICING_PHASE2_SLICE_D3B3R2_POSTGRES_PRIVACY_REACCEPTANCE_REPORT.md | 57-case actual PostgreSQL privacy re-acceptance, including seven-decimal legacy geography |
| WEEK10_PRICING_PHASE2_D4G0_GIT_DELIVERY_AUDIT_REPORT.md | Exact 76-file source/hash/diff baseline |
| WEEK10_PRICING_PHASE2_D4G1_DELIVERY_HYGIENE_REPORT.md | Guarded delivery lane, precision decisions and preservation evidence |
| WEEK10_PRICING_PHASE2_D4G2_FAST_TRACK_DELIVERY_REPORT.md | Exact-coordinate repair, clean dependencies and original connectivity blocker |
| WEEK10_PRICING_PHASE2_D4G2R_RECOVERY_DELIVERY_REPORT.md | Verified smoke transports, platform resolver blocker and unchanged delivery gate |
| WEEK10_PRICING_PHASE2_D4G2R2_FINAL_DELIVERY_REPORT.md | Linux-native dependencies, 14-case PostgreSQL acceptance, final regression and conditional local delivery |

Docker default-bridge identity changed between historical observations; logs did not establish initiating cause/actor. This unresolved environmental observation is independent of Pricing correctness; D4-G2R records its own before/after identities.

Only the designated Pricing worktree may change. Main's original dirty state and the separate V3 integration merge must stay untouched. Preserve all nine protected worktrees: Main, AI_REVIEW_RISK_V1_DELIVERY_WORKTREE, AI_REVIEW_RISK_V1_WORKTREE, AI_REVIEW_V1_WORKTREE, AI_REVIEW_WEEK10_INTEGRATION_WORKTREE, AI_V3_FINAL_DELIVERY_WORKTREE, AI_V3_GIT_HANDOFF_WORKTREE, AI_V3_MAIN_INTEGRATION_WORKTREE and AI_V3_SEARCH_INLINE_WORKTREE. Preserve their HEAD/status/MERGE_HEAD, registry and all 32 refs. Never reset, clean, stash, switch, repair merges or alter historical resources as incidental cleanup.

The authorized D4-G2R2 delivery is complete in the exact 68-file local commit `79a373b55779c5808efcd038acd2f1fce2460d9d`, after 14 PostgreSQL and 1,072 guarded offline tests passed. The executive scope correction preserves that commit and all runtime/test behavior; historical PostgreSQL acceptance remains applicable because no database-relevant source changed. Only the designated Pricing branch may advance through an authorized corrective commit; the other refs and nine protected worktrees must remain unchanged. Push, merge, archival changes, production capability, Slice E and rollout remain separately gated. Owner-history privacy, coordinate/product UX, provenance/policy, retention/capacity and actual integration/release gates remain open. Production Pricing remains disabled.
