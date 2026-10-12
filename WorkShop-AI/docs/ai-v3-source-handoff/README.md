# AI Reasoning V3 — Git source handoff preview / 源码交付预览

Source handoff only. No Backend/Frontend integration or deployment approval. 本目录记录源码转移准备；尚未暂存、提交、推送、发送 PR 或完成团队验收。

## Verified Git baseline

- Dedicated branch: feature/shuxuan-ai-reasoning-v3.
- Fetched origin/main and branch HEAD: 6b4c71b2c5ebee5422293fc851d61fe45b93e070.
- This is the merge commit for PR #75 (develop). Its existing files are retained unchanged.
- Legacy source-branch commit 100aec843a603209c3b0eec38439c1a5684b5d77 is not an ancestor of this baseline or the prepared branch.
- Authoritative archive: AI_V3_SOURCE_HANDOFF_PORTABLE_20261010T060618Z.zip.
- Archive SHA-256: d4cd9a4e9409337ed60d760c1daf7ee55b99bfd134306ca7c4bbf0dffc62f913.

## Content and byte identity

All 84 archive files are copied without content changes. The 50 Backend modules and 11 new Frontend files are at their original WorkShop-AI source paths. No shared host or Frontend file was copied or adapted. The accepted package metadata and selective integration fragment are preserved under accepted-package/.

TRANSFER_MANIFEST.json is the authoritative mapping of original ZIP entry names to this Git tree, with SHA-256 and byte counts. TRANSFER_VERIFICATION.json records this preparation, separately from the historical accepted-package/VERIFICATION.json. Historical SOURCE_VERSION.json and source freezes describe the accepted original working tree; they do not identify this new main baseline or certify destination integration.

REFERENCE_ONLY/WorkShop-AI/backend/database/migrations/009_ai_v3_foundation.sql is outside WorkShop-AI/backend/database/migrations/. It is DDL reference only and must never be treated as an approved runnable migration. The reference hierarchy is retained so the accepted integration-guide links continue to resolve. Existing executable migrations are untouched.

The five project documents, architecture reference, rubric, scenario corpus and base freeze retain their accepted bytes. No executable evaluation harness, private trial results or additional regression tests are supplied by this archive. Historical aggregate evidence is not a fresh test result. The three evaluation reference files do not make this branch a runnable evaluation installation.

## Required follow-up — not implemented here

- Backend owner: review native host/auth/database interfaces and all shared dependencies in accepted-package/IMPORT_REQUIREMENTS.json and SHARED_FILE_REQUIREMENTS.json. Selectively integrate the V3 router and awaited initialization while preserving the PR #75 routes, realtime, jobs and lifecycle.
- Backend owner: separately reconcile package/lock/config/OpenAPI requirements. The accepted source's OpenAI dependency is 7.28.0 with an SDK Node >=22 requirement; do not overwrite team package files or assume destination compatibility.
- Backend owner: inspect the actual migration ledger and approve a forward-only migration for the three V3 persistence tables. The original 009 numbering conflicts with team history. Never copy source 009 or aliased marketplace migrations into the executable directory.
- Frontend owner: review the 11 source files and selectively implement the App route, Layout navigation, SearchPage entry, ServiceDetailModal and BookingRequestForm props, quoteRequest typing, and exact currency formatter. Missing shared exports/props are expected integration dependencies, not permission to alter accepted Assistant source.
- Lin Shao and the actual account owner: coordinate native Responses continuation/schema, approved model capabilities and provider configuration; verify private entitlement/privacy and billing separately. No provider request is authorized by this handoff.
- Shuxuan: verify transferred source identities with the receiving owners and support authority/grounding contract review and separately approved acceptance. No real Phase 6 pilot or deployment approval is implied.

Accepted-package metadata retains its original ZIP-root coordinate system. Use TRANSFER_MANIFEST.json for relocated metadata paths; do not reinterpret archived manifest paths as files inside accepted-package/. Package documents' historical working-tree statements remain historical. New-main readiness must be established in the later integration task.

## Safety and status

Preparation runs no tests, migrations, Docker operations, service restarts, database operations or real AI requests. No populated .env, secrets, database snapshots, raw logs, protected journals, local launchers, node_modules, generated builds or ZIP substitutes are added.

All files remain untracked pending explicit approval. No existing team file is modified. The original dirty source checkout remains intact. Successful later commit/push means source delivery for review, not completed Backend/Frontend integration.

## Exact transfer inventory

Paths below are repository-root relative. The first 84 are exact ZIP transfers; the final three are new handoff-only documentation/verification records.

| Git path | ZIP entry |
|---|---|
| `AI_V3_ARCHITECTURE_SPEC.md` | `AI_V3_ARCHITECTURE_SPEC.md` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/DEPENDENCIES.json` | `DEPENDENCIES.json` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/DOCUMENT_REFERENCE_MAP.json` | `DOCUMENT_REFERENCE_MAP.json` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/FILE_MANIFEST.json` | `FILE_MANIFEST.json` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/FILE_MANIFEST.sha256` | `FILE_MANIFEST.sha256` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/IMPORT_REQUIREMENTS.json` | `IMPORT_REQUIREMENTS.json` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/PRIVACY_CHECK.json` | `PRIVACY_CHECK.json` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/README.md` | `README.md` |
| `REFERENCE_ONLY/WorkShop-AI/backend/database/migrations/009_ai_v3_foundation.sql` | `REFERENCE_ONLY/WorkShop-AI/backend/database/migrations/009_ai_v3_foundation.sql` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/SELECTIVE_DELTAS/formatMinorCurrencyExact.ts.fragment` | `SELECTIVE_DELTAS/formatMinorCurrencyExact.ts.fragment` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/SELECTIVE_INTEGRATION.md` | `SELECTIVE_INTEGRATION.md` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/SHARED_FILE_REQUIREMENTS.json` | `SHARED_FILE_REQUIREMENTS.json` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/SOURCE_FILE_MANIFEST.json` | `SOURCE_FILE_MANIFEST.json` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/SOURCE_VERSION.json` | `SOURCE_VERSION.json` |
| `WorkShop-AI/docs/ai-v3-source-handoff/accepted-package/VERIFICATION.json` | `VERIFICATION.json` |
| `WorkShop-AI/backend/src/ai-v3/config/env.js` | `WorkShop-AI/backend/src/ai-v3/config/env.js` |
| `WorkShop-AI/backend/src/ai-v3/config/models.js` | `WorkShop-AI/backend/src/ai-v3/config/models.js` |
| `WorkShop-AI/backend/src/ai-v3/http/controller.js` | `WorkShop-AI/backend/src/ai-v3/http/controller.js` |
| `WorkShop-AI/backend/src/ai-v3/http/ownership.js` | `WorkShop-AI/backend/src/ai-v3/http/ownership.js` |
| `WorkShop-AI/backend/src/ai-v3/http/routes.js` | `WorkShop-AI/backend/src/ai-v3/http/routes.js` |
| `WorkShop-AI/backend/src/ai-v3/index.js` | `WorkShop-AI/backend/src/ai-v3/index.js` |
| `WorkShop-AI/backend/src/ai-v3/llm/context-builder.js` | `WorkShop-AI/backend/src/ai-v3/llm/context-builder.js` |
| `WorkShop-AI/backend/src/ai-v3/llm/model-observation.js` | `WorkShop-AI/backend/src/ai-v3/llm/model-observation.js` |
| `WorkShop-AI/backend/src/ai-v3/llm/model-task-view.js` | `WorkShop-AI/backend/src/ai-v3/llm/model-task-view.js` |
| `WorkShop-AI/backend/src/ai-v3/llm/responses-client.js` | `WorkShop-AI/backend/src/ai-v3/llm/responses-client.js` |
| `WorkShop-AI/backend/src/ai-v3/llm/system-instructions.js` | `WorkShop-AI/backend/src/ai-v3/llm/system-instructions.js` |
| `WorkShop-AI/backend/src/ai-v3/observability/events.js` | `WorkShop-AI/backend/src/ai-v3/observability/events.js` |
| `WorkShop-AI/backend/src/ai-v3/orchestration/conversation-state.js` | `WorkShop-AI/backend/src/ai-v3/orchestration/conversation-state.js` |
| `WorkShop-AI/backend/src/ai-v3/orchestration/evidence-ledger.js` | `WorkShop-AI/backend/src/ai-v3/orchestration/evidence-ledger.js` |
| `WorkShop-AI/backend/src/ai-v3/orchestration/reasoning-loop.js` | `WorkShop-AI/backend/src/ai-v3/orchestration/reasoning-loop.js` |
| `WorkShop-AI/backend/src/ai-v3/orchestration/reconcile-structured-schedule.js` | `WorkShop-AI/backend/src/ai-v3/orchestration/reconcile-structured-schedule.js` |
| `WorkShop-AI/backend/src/ai-v3/orchestration/turn-guard.js` | `WorkShop-AI/backend/src/ai-v3/orchestration/turn-guard.js` |
| `WorkShop-AI/backend/src/ai-v3/repositories/availability.repository.js` | `WorkShop-AI/backend/src/ai-v3/repositories/availability.repository.js` |
| `WorkShop-AI/backend/src/ai-v3/repositories/catalog.repository.js` | `WorkShop-AI/backend/src/ai-v3/repositories/catalog.repository.js` |
| `WorkShop-AI/backend/src/ai-v3/repositories/conversation.repository.js` | `WorkShop-AI/backend/src/ai-v3/repositories/conversation.repository.js` |
| `WorkShop-AI/backend/src/ai-v3/repositories/message.repository.js` | `WorkShop-AI/backend/src/ai-v3/repositories/message.repository.js` |
| `WorkShop-AI/backend/src/ai-v3/repositories/provider-evidence.repository.js` | `WorkShop-AI/backend/src/ai-v3/repositories/provider-evidence.repository.js` |
| `WorkShop-AI/backend/src/ai-v3/repositories/tool-event.repository.js` | `WorkShop-AI/backend/src/ai-v3/repositories/tool-event.repository.js` |
| `WorkShop-AI/backend/src/ai-v3/schemas/api.schemas.js` | `WorkShop-AI/backend/src/ai-v3/schemas/api.schemas.js` |
| `WorkShop-AI/backend/src/ai-v3/schemas/decision.schema.js` | `WorkShop-AI/backend/src/ai-v3/schemas/decision.schema.js` |
| `WorkShop-AI/backend/src/ai-v3/schemas/evidence.schema.js` | `WorkShop-AI/backend/src/ai-v3/schemas/evidence.schema.js` |
| `WorkShop-AI/backend/src/ai-v3/schemas/public-response.schema.js` | `WorkShop-AI/backend/src/ai-v3/schemas/public-response.schema.js` |
| `WorkShop-AI/backend/src/ai-v3/schemas/recommendation-decision.schema.js` | `WorkShop-AI/backend/src/ai-v3/schemas/recommendation-decision.schema.js` |
| `WorkShop-AI/backend/src/ai-v3/schemas/task-state.schema.js` | `WorkShop-AI/backend/src/ai-v3/schemas/task-state.schema.js` |
| `WorkShop-AI/backend/src/ai-v3/schemas/tool-arguments.schemas.js` | `WorkShop-AI/backend/src/ai-v3/schemas/tool-arguments.schemas.js` |
| `WorkShop-AI/backend/src/ai-v3/schemas/tool-results.schemas.js` | `WorkShop-AI/backend/src/ai-v3/schemas/tool-results.schemas.js` |
| `WorkShop-AI/backend/src/ai-v3/services/availability.service.js` | `WorkShop-AI/backend/src/ai-v3/services/availability.service.js` |
| `WorkShop-AI/backend/src/ai-v3/services/conversation.service.js` | `WorkShop-AI/backend/src/ai-v3/services/conversation.service.js` |
| `WorkShop-AI/backend/src/ai-v3/services/eligibility.service.js` | `WorkShop-AI/backend/src/ai-v3/services/eligibility.service.js` |
| `WorkShop-AI/backend/src/ai-v3/services/grounding.service.js` | `WorkShop-AI/backend/src/ai-v3/services/grounding.service.js` |
| `WorkShop-AI/backend/src/ai-v3/services/location.service.js` | `WorkShop-AI/backend/src/ai-v3/services/location.service.js` |
| `WorkShop-AI/backend/src/ai-v3/services/response-mapper.js` | `WorkShop-AI/backend/src/ai-v3/services/response-mapper.js` |
| `WorkShop-AI/backend/src/ai-v3/services/search-semantics.service.js` | `WorkShop-AI/backend/src/ai-v3/services/search-semantics.service.js` |
| `WorkShop-AI/backend/src/ai-v3/services/structured-schedule.service.js` | `WorkShop-AI/backend/src/ai-v3/services/structured-schedule.service.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/bind-model-task.js` | `WorkShop-AI/backend/src/ai-v3/tools/bind-model-task.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/check-provider-availability.js` | `WorkShop-AI/backend/src/ai-v3/tools/check-provider-availability.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/dispatcher.js` | `WorkShop-AI/backend/src/ai-v3/tools/dispatcher.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/get-ai-provider-search.js` | `WorkShop-AI/backend/src/ai-v3/tools/get-ai-provider-search.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/get-ai-service-catalogue.js` | `WorkShop-AI/backend/src/ai-v3/tools/get-ai-service-catalogue.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/get-provider-details.js` | `WorkShop-AI/backend/src/ai-v3/tools/get-provider-details.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/get-service-categories.js` | `WorkShop-AI/backend/src/ai-v3/tools/get-service-categories.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/registry.js` | `WorkShop-AI/backend/src/ai-v3/tools/registry.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/resolve-location.js` | `WorkShop-AI/backend/src/ai-v3/tools/resolve-location.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/search-providers.js` | `WorkShop-AI/backend/src/ai-v3/tools/search-providers.js` |
| `WorkShop-AI/backend/src/ai-v3/tools/update-task-state.js` | `WorkShop-AI/backend/src/ai-v3/tools/update-task-state.js` |
| `WorkShop-AI/backend/tests/ai-v3/evaluation/live-source-freeze.json` | `WorkShop-AI/backend/tests/ai-v3/evaluation/live-source-freeze.json` |
| `WorkShop-AI/backend/tests/ai-v3/evaluation/rubric.md` | `WorkShop-AI/backend/tests/ai-v3/evaluation/rubric.md` |
| `WorkShop-AI/backend/tests/ai-v3/evaluation/scenarios.json` | `WorkShop-AI/backend/tests/ai-v3/evaluation/scenarios.json` |
| `WorkShop-AI/docs/ai-v3-api.md` | `WorkShop-AI/docs/ai-v3-api.md` |
| `WorkShop-AI/docs/ai-v3-backend-integration-guide.md` | `WorkShop-AI/docs/ai-v3-backend-integration-guide.md` |
| `WorkShop-AI/docs/ai-v3-evaluation.md` | `WorkShop-AI/docs/ai-v3-evaluation.md` |
| `WorkShop-AI/docs/ai-v3-handoff-acceptance-checklist.md` | `WorkShop-AI/docs/ai-v3-handoff-acceptance-checklist.md` |
| `WorkShop-AI/docs/ai-v3-phase6-evaluation-handoff.md` | `WorkShop-AI/docs/ai-v3-phase6-evaluation-handoff.md` |
| `WorkShop-AI/frontend/src/api/aiV3.ts` | `WorkShop-AI/frontend/src/api/aiV3.ts` |
| `WorkShop-AI/frontend/src/api/aiV3Protocol.ts` | `WorkShop-AI/frontend/src/api/aiV3Protocol.ts` |
| `WorkShop-AI/frontend/src/assistant.css` | `WorkShop-AI/frontend/src/assistant.css` |
| `WorkShop-AI/frontend/src/components/assistant/AiV3RecommendationCard.tsx` | `WorkShop-AI/frontend/src/components/assistant/AiV3RecommendationCard.tsx` |
| `WorkShop-AI/frontend/src/components/assistant/ConversationAssistant.tsx` | `WorkShop-AI/frontend/src/components/assistant/ConversationAssistant.tsx` |
| `WorkShop-AI/frontend/src/components/assistant/EvidenceDetails.tsx` | `WorkShop-AI/frontend/src/components/assistant/EvidenceDetails.tsx` |
| `WorkShop-AI/frontend/src/hooks/useAiConversation.ts` | `WorkShop-AI/frontend/src/hooks/useAiConversation.ts` |
| `WorkShop-AI/frontend/src/pages/AssistantPage.tsx` | `WorkShop-AI/frontend/src/pages/AssistantPage.tsx` |
| `WorkShop-AI/frontend/src/types/aiV3.ts` | `WorkShop-AI/frontend/src/types/aiV3.ts` |
| `WorkShop-AI/frontend/src/types/servicePresentation.ts` | `WorkShop-AI/frontend/src/types/servicePresentation.ts` |
| `WorkShop-AI/frontend/src/utils/assistantSchedule.ts` | `WorkShop-AI/frontend/src/utils/assistantSchedule.ts` |
| `WorkShop-AI/docs/ai-v3-source-handoff/README.md` | NEW handoff documentation/record |
| `WorkShop-AI/docs/ai-v3-source-handoff/TRANSFER_MANIFEST.json` | NEW handoff documentation/record |
| `WorkShop-AI/docs/ai-v3-source-handoff/TRANSFER_VERIFICATION.json` | NEW handoff documentation/record |

