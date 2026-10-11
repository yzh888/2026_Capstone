# V3 selective integration — shared files are not replacement files

Repository-relative paths start at the parent Git root, with WorkShop-AI/ retained. Current host file fingerprints and every transitive import are in SHARED_FILE_REQUIREMENTS.json and IMPORT_REQUIREMENTS.json. Verify the actual receiving baseline; the inspected old local origin/main is a comparison reference only. No shared implementation files are copied into this package.

## Backend deltas — Backend owner with Shuxuan

| Shared file | Reviewed V3-specific treatment |
|---|---|
| WorkShop-AI/backend/src/app.js | Add the aiV3Router import from ./ai-v3 and mount /api/v1/ai-v3 before not-found/error handling. Retain JWT/auth, CORS, JSON/rate middleware and every team route. |
| WorkShop-AI/backend/src/server.js | Await initializeAiV3 before listen. Controlled error_code result: warning then ordinary HTTP listen, V3 may be unavailable. Rejection: start().catch, no listen in that path. Retain team Socket.IO, notification jobs, startup/shutdown guards and DB pool lifecycle. |
| WorkShop-AI/backend/package.json and package-lock.json | Selectively add pinned openai 7.28.0; retain team dependencies. The locked SDK requires Node >=22. Verify full destination engine compatibility and regenerate/review the destination lock through a separately authorized integration task. Do not copy source package/lock files over team files. |
| WorkShop-AI/backend/src/config/env.js | Reuse the team's getDatabaseConfig/getAuthConfig/serverConfig interfaces. V3-specific configuration is contained in the packaged config/env.js. Inject variable names from the integration guide securely before V3 import; no credential values are supplied. |
| WorkShop-AI/backend/database/scripts/validate.js; backend/tests/database-static.test.js; backend/database/migrations/README.md; docs/week3-erd.md | Reconcile V3 schema assertions/documentation with the approved forward migration and current team tables. Do not replace team validation or delete newer migration expectations. All paths here are under WorkShop-AI/. |
| WorkShop-AI/backend/docs/openapi.yaml; backend/.env.example | Selectively document the four current APIs/configuration names; retain unrelated team contracts. No populated environment file is included. |

## Existing Backend interface requirements — verify, do not duplicate

| Existing host path under WorkShop-AI/ | Required interface |
|---|---|
| backend/src/config/database.js | getPool(), withTransaction(work) supplying query-capable client with BEGIN/COMMIT/ROLLBACK/release, closePool(). V3 applies its bounded transaction settings. |
| backend/src/config/env.js | getDatabaseConfig(), getAuthConfig(), serverConfig; existing dotenv/DB/JWT configuration only. |
| backend/src/middleware/authenticate.js | authenticate middleware sets request.auth.userId/roles after verified Bearer access token. |
| backend/src/middleware/require-role.js | requireRole('customer'); ownership service additionally checks current active DB account. |
| backend/src/repositories/user.repository.js | findUserById(userId, client), compatible current user/role/status mapping. |
| backend/src/services/token.service.js | verifyAccessToken(token), compatible subject/roles and current JWT configuration. |
| backend/src/utils/app-error.js | AppError(statusCode, code, message, details?) contract. |
| backend/src/utils/async-handler.js | asyncHandler forwards asynchronous route failures. |

The recursive host dependency closure is eight Backend files; runtime packages and their observed locks are in DEPENDENCIES.json. Node built-ins are not package omissions.

## Frontend deltas — Frontend owner with Shuxuan

Copy only the 11 packaged NEW Assistant files after verifying the receiving tree has no conflicting implementation. Retain current auth/client/location/search/request baseline; all 18 shared transitive dependencies and their hashes are identified in SHARED_FILE_REQUIREMENTS.json.

| Shared path under WorkShop-AI/ | Reviewed V3-specific delta |
|---|---|
| frontend/src/App.tsx | Import AssistantPage; add /customer/assistant/:conversationId? inside existing customer RoleGuard/WorkspaceGuard/Layout. Do not alter provider/admin routes. |
| frontend/src/components/Layout.tsx | Add customer-only AI Assistant NavLink to /customer/assistant. Preserve other navigation. |
| frontend/src/pages/SearchPage.tsx | Ask AI explicitly navigates to /customer/assistant with assistantDraft=query and assistantLocation=selectedLocation. It does not submit an AI turn or replace manual search. |
| frontend/src/components/search/ServiceDetailModal.tsx | Accept ServicePresentation; preserve detail/request identity. Render string priceMinor with formatMinorCurrencyExact, reference-price caveat and service-area-centre distance basis. Retain team modal/accessibility/request flow. |
| frontend/src/components/booking/BookingRequestForm.tsx | Accept ServicePresentation without losing draft/target IDs; use exact string formatting and referencePrice label. Explicit user action continues the existing quote flow, not model-generated booking. |
| frontend/src/utils/quoteRequest.ts | buildServiceRequestPayload(service: ServicePresentation, draft: BookingRequestDraft) retains provider/service/category identity and existing request body semantics. Preserve validation/helpers; do not blindly replace the module. |
| frontend/src/utils/currency.ts | Add the exact formatMinorCurrencyExact fragment in SELECTIVE_DELTAS/formatMinorCurrencyExact.ts.fragment, retaining formatMinorCurrency and existing callers. It uses decimal strings/BigInt and Intl parts, not Number conversion. Review symbol conflicts; never overwrite the shared module. |

New ServicePresentation is supplied under frontend/src/types/servicePresentation.ts and the card's toServicePresentation adapter is supplied in AiV3RecommendationCard.tsx. The recipient must apply the compatible shared prop/formatter deltas; missing host exports are integration work, not an invitation to duplicate shared components. No frontend dependency redesign is needed; React/react-dom/router versions are recorded for comparison.

Preserve existing apiRequest/ApiError, useAuth, useLocations, LocationAutocomplete and timezone utilities. Use strict V3 DTO parsing, owned GET reload, immutable retry receipts and bounded processing polling. Never map legacy score/confidence/finalScore/rankingReasons into V3. Geoapify autocomplete is optional and distinct from SQL-backed resolve_location.

## Migration and operational boundary

SQL in REFERENCE_ONLY/ is DDL reference, not an executable destination migration. Team local main used 009 for bookings and has different later numbering; inspect the real ledger, preserve applied filenames/checksums/data and approve a forward-only destination migration. Do not copy/rename/run the source 009 or its aliased marketplace migrations. Do not use shared Compose migration+seed startup blindly. One AI-serving Node process; preserve team lifecycle and rehearse recovery/rollback separately.

## Receiving acceptance

Use the unchanged bilingual guide/checklist for contracts and role responsibilities. Source Handoff Accepted, Integrated Deployment Accepted and Formal Phase 6 Paid Evaluation Complete are separate. This package records source preparation only; no transfer, signature, destination execution or deployment authorization has occurred.
