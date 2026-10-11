# AI Reasoning V3: backend integration status

This records what is wired into the team backend on branch `xjia0710` (base
`6067260`). The accepted handoff documents in `docs/ai-v3-*` and
`docs/ai-v3-source-handoff/` are unchanged and describe the original source.
Where they mention migration `009_ai_v3_foundation.sql` or Node 20, this file
describes the current backend: the tables are migration `019` and the backend
needs Node 22.

## 1. Code and mock tests: done

| Area | Change |
|---|---|
| `backend/src/app.js` | Mounts `aiV3Router` at `/api/v1/ai-v3`, before not-found and error handling. All other routes and middleware are unchanged. |
| `backend/src/server.js` | `start()` awaits `initializeAiV3()` before `listen`. A result with `error_code` logs a warning and the rest of the API still starts. A rejection goes to `start().catch`, closes the pool and exits with code 1 without listening. Socket.IO, notification jobs, the review-analysis worker and the shutdown order are unchanged. |
| `backend/package.json`, `package-lock.json` | Adds `openai` pinned to `7.28.0`. Only that package was added to the lock. |
| Node version | `engines.node`, the backend `Dockerfile` and the README now require Node 22. `openai@7.28.0` requires Node 22, and `google-auth-library` (already a dependency) also declares Node 22. |
| `backend/.env.example` | Adds the `AI_V3_*` names. `AI_V3_ENABLED=false` by default. |
| Location privacy | Migration 018 added private customer addresses to `locations`. The V3 catalogue (`src/ai-v3/repositories/catalog.repository.js`) now searches only public locations for `resolve_location` and place-label checks, and a form `location_id` resolves only when it is public or owned by the conversation's customer. This matches `findLocationForUser` in the marketplace repository. Reasoning, tools, evidence checks and recommendation order are otherwise unchanged. |
| `backend/database/migrations/019_ai_v3_foundation.sql` | `ai_conversations`, `ai_messages` and `ai_tool_events`, with the reference DDL unchanged. Listed in the migrations README, ERD, database plan and dictionary; `validate.js` and `tests/database-static.test.js` include the three tables. |
| `backend/docs/openapi.yaml` | Tag "AI Assistant V3" with the four endpoints, their bodies, responses and error codes. |

When `AI_V3_ENABLED` is not `true`, no runtime or OpenAI client is created and
every `/api/v1/ai-v3` request from a customer returns `503 AI_V3_DISABLED`.
`/api/v1/health` reports process liveness only, not V3 readiness.

Tests (mocked model, no request to a real provider):

| Suite | Database | Covers |
|---|---|---|
| `tests/ai-v3.unit.test.js` | No | Disabled by default, invalid configuration, controlled initialisation failure, 401/403/503 through the main app, other routes unchanged, model client request options and hidden provider errors, `server.js` startup order for success, controlled error and unexpected rejection. |
| `tests/ai-v3.integration.test.js` | Temporary schema (all migrations, including 019) | Login, customer role, suspended account and ownership; repeated create; message, tool event and reply saved; repeated and concurrent identical submits; stale revision; delete cascade; model failure; deadline; startup recovery of a processing turn; public/own/other private locations after migration 018. |

## 2. Local database migration: applied

On 2026-10-11, migrations 016-019 were applied to the local database
(`127.0.0.1:5433/workshop_ai`, schema `public`) using the existing migration
tool. Both commands exited successfully:

```powershell
npm run db:migrate
npm run db:status
```

Status: **19 applied, 0 pending**. The database now has 32 public tables,
including `schema_migrations`. The four new tables (`review_analyses`,
`ai_conversations`, `ai_messages`, `ai_tool_events`), the user avatar column,
and the four location columns are present. Key constraints, indexes and
triggers were checked.

Before and after migration, read-only checks compared the row counts and
content hashes of the 27 existing business tables using their original
columns. All matched. New columns were excluded from that comparison because
they are the intended schema changes. No seed or reset was run.

`AI_V3_ENABLED` remains false. Applying the tables does not complete real
model configuration, frontend wiring or real model checks.

## 3. Still to do

Frontend entry points (files from the handoff are present under
`frontend/src` but not yet wired in):

- `App.tsx`: customer route `/customer/assistant/:conversationId?` rendering
  `pages/AssistantPage.tsx` inside the existing customer guards and layout.
- `components/Layout.tsx`: customer-only "AI Assistant" link.
- `pages/SearchPage.tsx`: "Ask AI" navigation with `assistantDraft` and
  `assistantLocation`.
- `components/search/ServiceDetailModal.tsx` and
  `components/booking/BookingRequestForm.tsx`: accept `ServicePresentation`.
- `utils/quoteRequest.ts`: `buildServiceRequestPayload(service: ServicePresentation, draft)`.
- `utils/currency.ts`: add `formatMinorCurrencyExact` from
  `docs/ai-v3-source-handoff/accepted-package/SELECTIVE_DELTAS/`
  (`AiV3RecommendationCard.tsx` already imports it).
- Types: `types/aiV3.ts` and `types/servicePresentation.ts`; context
  `location_id` may be a public location or the customer's own private
  location, never another user's.

Real model configuration (AI group and backend):

- Confirm the production model, reasoning effort and bounds, and the provider
  account and billing owner.
- Configure a dedicated 64-hex `AI_V3_REFERENCE_SECRET` and the provider key
  outside the repository.
- Confirm privacy handling for user text, location and coordinates sent to
  the provider.

Real service checks:

- No real model request has been made. After configuration, check readiness
  without a paid call, then run a separately approved end-to-end check.
- Run a single AI-serving Node process; drain the old instance before
  replacing it.
- Run the paid quality evaluation only when separately approved.
