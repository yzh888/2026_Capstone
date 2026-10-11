# AI Reasoning V3 — Backend Integration Guide

## Part A — 中文版

### 1. 集成概览

截至 2026-10-10，V3 已是现有 Express Backend 内的 CommonJS 模块：HTTP → owned conversation service → LLM-directed reasoning → 六个注册工具 → PostgreSQL evidence/grounding → 持久化 public response。当前 working tree 已包含 Backend 和 Assistant 集成，不需要重建 Reasoning 系统、新 AI service、Python、RAG、MCP 或 ranking engine。

这是**交接文档，不是集成/部署完成报告**。Phase 5 本地人工验收由项目负责人报告完成，未在本任务重复为 staging acceptance。Phase 6 确定性证据已接受，正式 paid pilot 仍单独 BLOCKED，见 [Phase 6 摘要](ai-v3-phase6-evaluation-handoff.md)。Phase 7A 审查在 Codex 对话中，无单独保存的 7A 文件；本指南重新核对实际文件，并参考 report.md（历史项目报告，未随包提供；证据汇总见 Phase 6 Evaluation Summary）、[API 文档](ai-v3-api.md) 和 [批准的设计](../../AI_V3_ARCHITECTURE_SPEC.md)。实际实现优先于旧设计描述。

版本记录：branch `SHUXUAN_RANKING_V2_PR`，HEAD `100aec843a603209c3b0eec38439c1a5684b5d77`；接受代码含未提交文件，HEAD 本身不能重现全部 V3。比较的 local `origin/main` 为 `72b93a08a5ba82a0b766d389ca7a89307424d1e7`，**不代表今天远端最新 main**。目标团队版本尚待确认。

### 2. 源代码交接清单

路径约定：接收方以 `git rev-parse --show-toplevel` 确定实际 Git root；portable edition 以 `<GIT_ROOT>` 表示该目录，`<PROJECT_ROOT>` = `<GIT_ROOT>/WorkShop-AI`。文中 `WorkShop-AI/...` 均相对于该 Git root；以下目录加文件名构成完整 repository-relative path。Markdown 链接相对于本文件目录。

交接范围为 `WorkShop-AI/backend/src/ai-v3/` 的 **50 个生产模块**；当前均 untracked，所检查的 HEAD/local main 没有这些路径。此前静态核对 50 个模块及 [base freeze](../backend/tests/ai-v3/evaluation/live-source-freeze.json) 的 **157/157** entries 无 SHA-256 差异；manifest 的 `src/ai-v3/...` keys 相对于 `WorkShop-AI/backend/`。

未来交接必须包含全部 50 个模块的实际内容，记录或提供接受版本的逐文件 SHA-256 manifest，并在 transfer 后逐文件核验。Git HEAD 不能代表当前 untracked V3 文件；Phase 6 source-freeze manifest 是验证证据，不是 production runtime dependency。清单存在不证明目标分支已收到源码；本次文档任务不创建、复制、打包或 transfer 生产源码。

| 目录 | 完整文件列表 | 数量 / 用途 |
|---|---|---|
| `WorkShop-AI/backend/src/ai-v3/` | `index.js` | 1 / runtime、router、initialization composition |
| `WorkShop-AI/backend/src/ai-v3/config/` | `env.js`, `models.js` | 2 / configuration 与 provider capability policy |
| `WorkShop-AI/backend/src/ai-v3/http/` | `controller.js`, `ownership.js`, `routes.js` | 3 / HTTP、auth 与 ownership |
| `WorkShop-AI/backend/src/ai-v3/llm/` | `context-builder.js`, `model-observation.js`, `model-task-view.js`, `responses-client.js`, `system-instructions.js` | 5 / safe context、native Responses、prompt |
| `WorkShop-AI/backend/src/ai-v3/observability/` | `events.js` | 1 / sanitized events |
| `WorkShop-AI/backend/src/ai-v3/orchestration/` | `conversation-state.js`, `evidence-ledger.js`, `reasoning-loop.js`, `reconcile-structured-schedule.js`, `turn-guard.js` | 5 / state、evidence、loop、schedule authority、turn guard |
| `WorkShop-AI/backend/src/ai-v3/repositories/` | `availability.repository.js`, `catalog.repository.js`, `conversation.repository.js`, `message.repository.js`, `provider-evidence.repository.js`, `tool-event.repository.js` | 6 / scoped SQL facts 与 persistence |
| `WorkShop-AI/backend/src/ai-v3/schemas/` | `api.schemas.js`, `decision.schema.js`, `evidence.schema.js`, `public-response.schema.js`, `recommendation-decision.schema.js`, `task-state.schema.js`, `tool-arguments.schemas.js`, `tool-results.schemas.js` | 8 / strict contracts |
| `WorkShop-AI/backend/src/ai-v3/services/` | `availability.service.js`, `conversation.service.js`, `eligibility.service.js`, `grounding.service.js`, `location.service.js`, `response-mapper.js`, `search-semantics.service.js`, `structured-schedule.service.js` | 8 / admission、grounding、location、schedule、mapping |
| `WorkShop-AI/backend/src/ai-v3/tools/` | `bind-model-task.js`, `check-provider-availability.js`, `dispatcher.js`, `get-ai-provider-search.js`, `get-ai-service-catalogue.js`, `get-provider-details.js`, `get-service-categories.js`, `registry.js`, `resolve-location.js`, `search-providers.js`, `update-task-state.js` | 11 / six tools、binding 与 server pagination |

共享文件由对应团队负责，**不是 Shuxuan 独占代码**。当前 host 文件已有修改；对目标分支仅合并必要 delta：

| 精确路径 | 最小处理 / owner |
|---|---|
| `WorkShop-AI/backend/src/app.js` | Backend：V3 import/mount，保留全部团队 routes/middleware |
| `WorkShop-AI/backend/src/server.js` | Backend：加入 awaited initialization，保留团队 lifecycle；禁止整体替换 |
| `WorkShop-AI/backend/package.json`, `WorkShop-AI/backend/package-lock.json` | Backend + Shuxuan：加入 `openai` 7.28.0，保留团队 dependencies，形成目标 lock |
| `WorkShop-AI/backend/src/config/env.js` | Backend：复用 DB/JWT/server interfaces；不要用本分支覆盖目标配置 |
| `WorkShop-AI/backend/database/migrations/009_ai_v3_foundation.sql` | Backend + Shuxuan：DDL 参考；第 6 节的 destination forward migration 必须另行批准 |
| `WorkShop-AI/backend/database/scripts/validate.js`, `WorkShop-AI/backend/tests/database-static.test.js`, `WorkShop-AI/backend/database/migrations/README.md`, `WorkShop-AI/docs/week3-erd.md` | Backend：按目标 migration/schema 调整验证与文档，不能覆盖团队新增表 |
| `WorkShop-AI/backend/.env.example`, `WorkShop-AI/backend/docs/openapi.yaml`, `WorkShop-AI/docs/ai-v3-api.md` | Backend/Frontend/Shuxuan：选择性同步 names 和当前契约；不是生产执行代码 |

复用 host prerequisites：`WorkShop-AI/backend/src/config/database.js`、`WorkShop-AI/backend/src/middleware/authenticate.js`、`WorkShop-AI/backend/src/middleware/require-role.js`、`WorkShop-AI/backend/src/repositories/user.repository.js`、`WorkShop-AI/backend/src/services/token.service.js`、`WorkShop-AI/backend/src/utils/app-error.js`、`WorkShop-AI/backend/src/utils/async-handler.js`。这些接口在所检查 local main 已存在，无必要复制实现。

`WorkShop-AI/backend/tests/ai-v3/` 和 Frontend colocated V3 tests 是独立 review/regression companions，非生产 runtime；评估 manifest/results/docs 作为证据交付，local secrets/demo assets 排除。不可把全部 dirty tree 当作 V3 delta。

### 3. Backend 集成点

| 当前接口 | 真实行为 / 集成要求 |
|---|---|
| `createAiV3Runtime(config, options = {})` | disabled/invalid 返回 null；有效时组合 location authority、dispatcher、context、Responses client、grounding、runTurn/renderFinal；支持已有 transaction/client/logger injection seams |
| `aiV3Router` | `index.js` 导出的已组合 router；import 本身不连接 DB/外部 provider |
| `initializeAiV3()` | 调用 singleton service.initialize；在接受 AI traffic 前 await；有效且启用时通过 DB transaction 将 orphan processing events/turns 标记 interrupted，无 inference replay |
| `WorkShop-AI/backend/src/app.js` | 当前 import `require('./ai-v3')`，mount `/api/v1/ai-v3`；保留 host JSON/CORS/rate/error middleware |
| `WorkShop-AI/backend/src/server.js` | Case A：initialize resolves 且含 `error_code`，记录 warning 后继续 `app.listen()`，V3 可能 unavailable；Case B：initialize throws/rejects，进入 `start().catch(...)`，本 startup path 不到达 `app.listen()`；health 200 不等于 V3 ready |
| `boundedTransaction` / host `withTransaction` | V3 transaction-local statement/lock timeout 均 5,000 ms；host pool 提供 BEGIN/COMMIT/ROLLBACK/release |
| Auth / ownership | Bearer JWT → `request.auth.userId/roles`；customer route gate，再从 DB 确认 active customer；owner-filtered reads，foreign/missing ID 返回 404 |
| Turn admission | UUID idempotency key + input hash + expected revision；重复优先 replay；changed payload 拒绝；successful assistant/task/turn 原子提交，失败不替换 committed task |

**当前 `server.js` MUST NOT blindly replace 团队 server。** 所检查 local main 有 Socket.IO attach/close、notification jobs、shutdown guard 和 DNS handling；本分支没有这些 lifecycle/dependencies。最小 delta 是在团队 startup 流程中 await V3 initialization，并保留团队 listen/realtime/jobs，shutdown 时正确 drain/close 后再 close DB pool。不要复制本分支整个 package 文件而移除 Socket.IO。

当前 signal handlers 用 `server.close` 后 `closePool`；尚未在目标环境排练。V3 turn guard 是 process-local，startup recovery 也不是跨实例 lease：**一个 AI-serving Node process**，替换时先 drain/stop 旧实例，不能 rolling overlap 或同时启用多个 AI worker。更高可用性/分布式协调不是本次最小交接范围。

### 4. API 契约

所有路径均要求 JWT、customer role、当前 active account 和相应 ownership。schemas 拒绝额外 `user_id/history/task_state/evidence/model/tool` 等字段；正文不是客户端可信状态。

| Method / 精确路径 | Request / Result |
|---|---|
| POST `/api/v1/ai-v3/conversations` | `{client_request_id: UUID, locale?: string/null, timezone?: IANA/null}`；201 `{data: {id,state_revision,task_state,created_at,updated_at}}`；同 owner/key/相同输入返回既有 conversation，不调用模型 |
| GET `/api/v1/ai-v3/conversations/:id` | 可选 `cursor`（正整数字符串）、`limit`（1–100，默认 20）、`turn_id` UUID；200 `{data: {...conversation,messages,next_cursor}}`；saved response/status，不公开 raw tool results |
| POST `/api/v1/ai-v3/conversations/:id/messages` | `{client_request_id: UUID, expected_revision: nonnegative integer, text: 1–2000 characters, context?: object/null}`；通常 200 `{data:{conversation_id,turn_id,status,error_code,response}}`；相同 active duplicate 可为 202/processing；completed duplicate replay 已保存结果 |
| DELETE `/api/v1/ai-v3/conversations/:id` | 空 body；204，owned cascade；processing turn 为 409 `TURN_IN_PROGRESS` |

`context` allowlist：`category_id`、`location`、`budget_min_minor`、`budget_max_minor`、`currency`、`starts_at`、`ends_at`、`timezone`。location 接受 DB `location_id` 或成对 coordinates，含 `precision`；DB ID 的 coordinates 由服务器读出，不能同时提交 ID+coordinates。完整 schedule 校验区间、IANA zone 与 offsets；null/omitted 不清除既有已知值。当前 host JSON limit 为 1 MB，不把旧设计的 16 KiB 当作已实现限制。

`turn_id` 是 user message UUID。message 含 role/text、decimal-string sequence、nullable response/status/error/timestamps；assistant response 为 strict `clarification/out_of_scope/unavailable/recommendations/no_match` public union。无 conversation-list、`/runs` 或单独 polling/status endpoint：通过 owned GET（可带 turn_id）恢复 `processing/completed/failed/interrupted`。

错误 envelope `{error:{code,message,details?}}`：400 `INVALID_AI_INPUT`；401 auth；403 `FORBIDDEN/ACCOUNT_INACTIVE`；404 `AI_CONVERSATION_NOT_FOUND`；409 `STATE_CONFLICT/TURN_IN_PROGRESS/IDEMPOTENCY_CONFLICT`；429 `AI_RATE_LIMITED`；503 `AI_V3_DISABLED/AI_V3_UNAVAILABLE/AI_V3_NOT_READY/AI_V3_MODEL_UNAVAILABLE`；504 `AI_V3_TIMEOUT`。执行失败可能向 HTTP 统一映射为 `AI_V3_UNAVAILABLE`，内部 stop_code 保持 sanitized；已 admitted 的失败含安全 turn linkage 供 GET recovery。共享 limiter 的 429/错误格式也须在目标验证。不得把 HTTP 200 或 clarification 自动记作推荐成功。

### 5. LLM/model adapter

已有 `WorkShop-AI/backend/src/ai-v3/llm/responses-client.js` 提供 `createResponse({input,tools,outputSchema,instructions,signal,remainingMs,mode})`；native OpenAI `responses.create`。模型自主选择六个允许工具；服务器绑定 identity/revision/provenance、执行 SQL facts、投影 observation，再 replay 完整 accepted `response.output` 和 matching `function_call_output/call_id`。严禁 forced named tool、legacy ranker fallback、隐藏 reasoning 日志或手工 substitute/sort providers。

当前 terminal 使用 `recommendationDecisionSchema`（`ai-v3-phase4-decision-v1`），生成 strict `text.format` JSON schema，之后 grounding/hydration 产生 public response。wire schema name 仍是历史 `ai_v3_phase3_decision`，不是 terminal 仍停在 Phase 3。OpenAI native path 同时提供 tools/schema，`parallel_tool_calls=false`、`store=false`、encrypted reasoning include；loop 也检查行为，不以 200 证明 serial compliance。注册 Groq/OpenRouter 有 capability-specific split modes，不可由 registry 存在推断与 OpenAI 同等 acceptance。

已接受参考：OpenAI `gpt-6-luna` / `low` / prompt `ai-v3-phase4-prompt-v4`。默认 deadline 45,000 ms、8 tool rounds、20 tool calls、2,048 output tokens；config 允许 timeout 1,000–45,000、rounds 1–12、calls 1–20、output 256–8,192。保留 accepted selection/bounds，修改需另行 review。SDK/应用 provider retry 为 0；异常 redacted，events 只允许 metadata。隐藏/opaque reasoning 仅 turn-local continuation，不进入 public DTO。

Lin Shao 与 Shuxuan 协调 provider/model capabilities、native continuation/schema、usage/errors/privacy 以及 account access；不要求其独立模型代码替换已测试 adapter。**运行时注意**：host package 声明 Node ≥20，但当前 lock 中 OpenAI 7.28.0 声明 Node ≥22；不能认为 Node 20 足够。目标验证完整 dependency engine compatibility；历史评估使用 Node 24.18.0。

### 6. PostgreSQL migration 集成

V3 DDL 参考为 [009_ai_v3_foundation.sql](../../REFERENCE_ONLY/WorkShop-AI/backend/database/migrations/009_ai_v3_foundation.sql)：

| 表 | 作用 / 必须保留 |
|---|---|
| `ai_conversations` | users owner FK/cascade、owner-scoped creation-key uniqueness、request-hash check、JSON task state/revision、updated_at trigger |
| `ai_messages` | scoped conversation/origin FK、sequence、owned request/hash、processing lifecycle、snapshot/metadata；partial uniques：request、一个 processing user turn、一个 assistant reply |
| `ai_tool_events` | conversation+user turn scope、call uniqueness、tool/version/revision、arguments/result/status；JSON/status checks 与 user-origin trigger |

依赖既有 001–008 的 `users`、`gen_random_uuid()`、`set_updated_at()` 及 marketplace/roles/taxonomy/location/provider/service/service-area/availability/booking schema。这八个 migration 在所检查 HEAD/local main 与当前一致；不修改其历史。现有 runner `WorkShop-AI/backend/database/scripts/migrate.js` + `common.js` 以 filename 排序，用 advisory lock、逐文件 transaction、`schema_migrations(filename,checksum,applied_at)`；拒绝缺失已 applied 文件、历史 gap 和 checksum 变化。

**确认的 local 历史冲突：**

| 当前分支文件（`WorkShop-AI/backend/database/migrations/`） | 所检查 local main |
|---|---|
| `009_ai_v3_foundation.sql` | 009 已用于 `009_bookings_allow_rebooking_after_cancel.sql`；无 V3 等价表 migration |
| `010_bookings_allow_rebooking_after_cancel.sql` | 等价来源 `009_bookings_allow_rebooking_after_cancel.sql` |
| `011_service_request_targeting.sql` | 等价来源 `010_service_request_targeting.sql` |
| `012_request_clarification_conversations.sql` | 等价来源 `013_request_clarification_conversations.sql` |

所检查 main 还有 attachments/provider-responses/reference-requests/notification migrations，序列到 015；不覆盖或重复导入。**DO NOT blindly copy, rename or execute existing V3 009 against a team database。** 插入早于已 applied 文件的 pending migration 可被 runner 的 gap check 拒绝；复制 renamed marketplace files 可能重复 DDL 或破坏 ledger 完整性。

Backend 必须在另行授权下核对实际 destination ledger/schema、保留 applied filenames/checksums、备份现有数据，并批准 forward-only V3 migration。准确新 filename 依目标真实版本预留，不在这里臆定；现有 demo 已 applied 009 也不得重命名。先在 disposable/staging copy 排练，验证三表/约束和既有数据；本任务不创建/执行 migration，也不连接 DB。

### 7. 环境与部署配置

仅列 environment names，无 credentials/示例值：

| 组 | Names |
|---|---|
| 启用 V3 必须配置/核对 | `AI_V3_ENABLED`, `AI_V3_MODEL`, `AI_V3_REFERENCE_SECRET`；选用 OpenAI 时 `AI_V3_API_KEY` |
| 有默认值、部署须确认的 V3 policy | `AI_V3_PROVIDER`, `AI_V3_REASONING_EFFORT`, `AI_V3_TIMEOUT_MS`, `AI_V3_MAX_TOOL_ROUNDS`, `AI_V3_MAX_TOOL_CALLS`, `AI_V3_MAX_OUTPUT_TOKENS` |
| 可选 provider 配置 | `AI_V3_BASE_URL`（只允许 registry URL）；按 provider 使用 `OPENROUTER_API_KEY` 或 `GROQ_API_KEY`，无需全部配置 |
| Host DB | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_POOL_MAX`, `DB_SCHEMA` |
| Host JWT | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` |
| Host/browser 路由 | `NODE_ENV`, `PORT`, `CORS_ORIGINS`, `FRONTEND_URL`, `VITE_API_BASE_URL` |
| 可选 Geoapify | `GEOAPIFY_API_KEY`, `GEOAPIFY_TIMEOUT_MS`, `GEOAPIFY_COUNTRY_CODES` |
| 既有 booking policy | `BOOKING_CANCEL_CUTOFF_HOURS` |

配置必须在模块 import 前安全注入；不要把 secrets 放进 Frontend/build/logs。reference secret 必须为专用 64-hex，保持重启兼容，不复用 API/JWT key；任意 rotation 需单独兼容计划。仅凭变量存在不能确认 provider entitlement。

Geoapify 是 public `/api/v1/location-suggestions` autocomplete 的外部依赖；V3 `resolve_location` 查询 PostgreSQL 并绑定来源，不依赖 Geoapify。建议未配置时明确记录 optional autocomplete 状态，仍可通过自然语言与 DB location 机制继续，不为其改写 reasoning。

单 AI-serving process；proxy timeout 需大于 bounded turn deadline 加 HTTP overhead，不能绕过 guard/grounding 来消除超时。当前 `/api/v1/health` 只报 liveness；确认 initialization ready、DB/schema/recovery 和 owned reload 后才能声明 non-billable readiness，真实 provider availability 仅在另行授权时验证。生产 bounds 不是 monetary hard cap；Phase 6 test-side USD 1 admission/journal 不自动保护 production traffic。

**`WorkShop-AI/backend/docker-compose.yml` 的 API command 执行 `npm run db:migrate && npm run db:seed && npm start`。不得对 preserved staging/production data 盲目运行。** PostgreSQL image 为 16，shared Compose 的 volume 也不是私人 smoke/evaluation volume。由 Backend 选择已核实 non-destructive startup；当前 `npm start` 单独执行 `node src/server.js`，不会调用 migration/seed。部署/restart 必须另行授权。

### 8. Frontend 接口边界

已实现 customer guarded `/customer/assistant/:conversationId?`，新增页面 `WorkShop-AI/frontend/src/pages/AssistantPage.tsx`、hook `WorkShop-AI/frontend/src/hooks/useAiConversation.ts`、clients `WorkShop-AI/frontend/src/api/aiV3.ts` 和 `WorkShop-AI/frontend/src/api/aiV3Protocol.ts`、types `WorkShop-AI/frontend/src/types/aiV3.ts`。复用 host `api/client.ts` 的 JWT/base URL；新 API client allowlists body 并验证 unknown DTO。

现有 `WorkShop-AI/frontend/src/components/assistant/` 三个生产组件负责 messages/clarification、ordered cards 和 evidence freshness；`WorkShop-AI/frontend/src/assistant.css`、`WorkShop-AI/frontend/src/utils/assistantSchedule.ts`、`WorkShop-AI/frontend/src/types/servicePresentation.ts` 保留。共享 `WorkShop-AI/frontend/src/App.tsx`、`WorkShop-AI/frontend/src/components/Layout.tsx`、`WorkShop-AI/frontend/src/pages/SearchPage.tsx`、`WorkShop-AI/frontend/src/components/search/ServiceDetailModal.tsx`、`WorkShop-AI/frontend/src/components/booking/BookingRequestForm.tsx`、`WorkShop-AI/frontend/src/utils/quoteRequest.ts`、`WorkShop-AI/frontend/src/utils/currency.ts` 做选择性 delta；不要再次复制 main subtree。

Backend 是 history/revision/grounding authority；Frontend 保存 view/draft/immutable retry receipt，GET reload 已保存状态。processing poll 至多 30 次、间隔 2 秒；uncertain/conflict recovery 未确认时阻止新 send；retry 重用 key，不自动 POST。cards 保持 server/model 顺序、精确 minor-string price、reference-price/unknown-availability caveats；不映射 legacy score/confidence/finalScore/rankingReasons。Details 进入既有 modal/request-quote，只有明确用户操作才创建 marketplace request，不自动 booking。

Backend 拥有 auth/DB/HTTP/deployment；Frontend 拥有 UI/client/guards；Shuxuan 拥有 reasoning/authority contracts 并联合验收；Lin Shao 协调 LLM interface，provider/account owner 负责实际账户。UI selection/Geoapify configuration 是单独 shared concern，不重写整个 Frontend。

### 9. 安全集成顺序

以下是未来另行批准的步骤，本任务不执行：

1. 团队确认实际 destination commit、dirty state、shared ownership 和 DB ledger；local ref 不等于远端现状。
2. Shuxuan 保留 accepted source/manifest，记录 50-file hashes 与 destination version；不覆盖当前未提交工作。
3. 添加目标缺少的完整 V3 source，保持 import closure。
4. Backend 选择性合并 routes/startup/SDK 与 target lock，保留 realtime/jobs/lifecycle，并验证 Node/dependency engines。
5. Backend 批准 forward-only migration/history handling，备份并在 disposable/staging copy 排练。
6. Frontend 选择性集成既有 Assistant 与 presentation adaptations，保留 team auth/search/quote flows。
7. Backend/operations 安全配置 staging，initially disabled、确认 non-billable readiness；启用/真实请求单独授权。
8. 团队按 [Acceptance Checklist](ai-v3-handoff-acceptance-checklist.md) 留证验收、drain/restart/rollback 排练并签字。

上述为必需集成步骤；new ranking、new AI service、distributed workers、RAG/MCP、UI rewrite 和正式 Phase 6 paid quality study 不是 source handoff 前置要求。rollback 优先 disable V3 或回退兼容 application build，保留 forward schema/history/data，不以 DROP/reset/volume recreation 实现。

### 10. 已知限制与排除项

目前 verified 是源代码/契约/接受 manifest 与历史限定验收证据；**目标 integration、migration execution、runtime readiness 和 recovery acceptance 均 PENDING / NOT RUN**。单进程假设、Node engine mismatch、destination ledger conflict 与未核实 provider/config 是实际交接事项，不据此虚构生产 reasoning bug。

排除 populated `.env`、credentials/JWTs、demo DB/volumes、historical personal/customer data、temporary logs/ZIPs、Windows encrypted launcher/config、protected evaluation journals/keys、`node_modules`、`.git` 和 V3 不用的 Legacy Ranking V2 components。Phase 6 operator/controller/checker/budget/journal 保持 test-only，不进入生产 execution。Formal Paid Pilot **STILL BLOCKED**，与 source handoff/Phase 7 acceptance 分开；具体 gates 见 Phase 6 摘要，不在这里重新实施评估。

## Part B — English Version

### 1. Integration overview

As of 2026-10-10, V3 is an embedded CommonJS module in the existing Express Backend: HTTP → owned conversation service → LLM-directed reasoning → six registered tools → PostgreSQL evidence/grounding → persisted public response. The current working tree already contains Backend and Assistant integration. No rebuilt reasoning system, new AI service, Python runtime, RAG, MCP or ranking engine is needed.

This is **handoff documentation, not completed integration/deployment**. The owner reports Phase 5 local manual acceptance complete; it was not repeated as staging acceptance here. Phase 6 deterministic evidence is accepted; its formal paid pilot remains separately BLOCKED: [Phase 6 summary](ai-v3-phase6-evaluation-handoff.md). Phase 7A is in the Codex conversation, with no separately saved 7A file. This guide rechecks actual files and references report.md (historical project report, not bundled; provenance summarized in Phase 6 Evaluation Summary), [API documentation](ai-v3-api.md) and [approved design](../../AI_V3_ARCHITECTURE_SPEC.md); current implementation takes precedence over older design statements.

Source record: branch `SHUXUAN_RANKING_V2_PR`, HEAD `100aec843a603209c3b0eec38439c1a5684b5d77`. Accepted work includes uncommitted files, so HEAD alone cannot reproduce V3. Compared local `origin/main`: `72b93a08a5ba82a0b766d389ca7a89307424d1e7`, **not proof of today's latest remote main**. The actual team destination remains to be confirmed.

### 2. Source handoff manifest

Path convention: recipients use `git rev-parse --show-toplevel` to identify their actual Git root. This portable edition denotes it as `<GIT_ROOT>`; `<PROJECT_ROOT>` = `<GIT_ROOT>/WorkShop-AI`. All WorkShop-AI/... paths are relative to that Git root; directory plus filename below forms the complete repository-relative path. Markdown links are relative to this document's directory.

The handoff scope is the **50 production modules** in `WorkShop-AI/backend/src/ai-v3/`; all are currently untracked and absent at these paths from inspected HEAD/local main. Earlier static checks found no SHA-256 differences across the 50 modules and **157/157** entries in the [base freeze](../backend/tests/ai-v3/evaluation/live-source-freeze.json). Manifest src/ai-v3/... keys are relative to WorkShop-AI/backend/.

The eventual handoff must include the actual contents of all 50 modules, record or supply an exact per-file SHA-256 manifest for the accepted version, and verify every file after transfer. Git HEAD cannot represent the currently untracked V3 files. The Phase 6 source-freeze manifest is verification evidence, not a production runtime dependency. An inventory does not prove source transfer to the destination branch; this documentation task creates, copies, packages or transfers no production source.

| Directory | Complete filenames | Count / purpose |
|---|---|---|
| `WorkShop-AI/backend/src/ai-v3/` | `index.js` | 1 / runtime, router, initialization composition |
| `WorkShop-AI/backend/src/ai-v3/config/` | `env.js`, `models.js` | 2 / configuration and provider capability policy |
| `WorkShop-AI/backend/src/ai-v3/http/` | `controller.js`, `ownership.js`, `routes.js` | 3 / HTTP, auth and ownership |
| `WorkShop-AI/backend/src/ai-v3/llm/` | `context-builder.js`, `model-observation.js`, `model-task-view.js`, `responses-client.js`, `system-instructions.js` | 5 / safe context, native Responses, prompt |
| `WorkShop-AI/backend/src/ai-v3/observability/` | `events.js` | 1 / sanitized events |
| `WorkShop-AI/backend/src/ai-v3/orchestration/` | `conversation-state.js`, `evidence-ledger.js`, `reasoning-loop.js`, `reconcile-structured-schedule.js`, `turn-guard.js` | 5 / state, evidence, loop, schedule authority, turn guard |
| `WorkShop-AI/backend/src/ai-v3/repositories/` | `availability.repository.js`, `catalog.repository.js`, `conversation.repository.js`, `message.repository.js`, `provider-evidence.repository.js`, `tool-event.repository.js` | 6 / scoped SQL facts and persistence |
| `WorkShop-AI/backend/src/ai-v3/schemas/` | `api.schemas.js`, `decision.schema.js`, `evidence.schema.js`, `public-response.schema.js`, `recommendation-decision.schema.js`, `task-state.schema.js`, `tool-arguments.schemas.js`, `tool-results.schemas.js` | 8 / strict contracts |
| `WorkShop-AI/backend/src/ai-v3/services/` | `availability.service.js`, `conversation.service.js`, `eligibility.service.js`, `grounding.service.js`, `location.service.js`, `response-mapper.js`, `search-semantics.service.js`, `structured-schedule.service.js` | 8 / admission, grounding, location, schedule, mapping |
| `WorkShop-AI/backend/src/ai-v3/tools/` | `bind-model-task.js`, `check-provider-availability.js`, `dispatcher.js`, `get-ai-provider-search.js`, `get-ai-service-catalogue.js`, `get-provider-details.js`, `get-service-categories.js`, `registry.js`, `resolve-location.js`, `search-providers.js`, `update-task-state.js` | 11 / six tools, binding and server pagination |

Shared files belong to the respective teams, **not exclusively to Shuxuan**. Host changes already exist here; merge only necessary deltas into the destination:

| Exact path | Minimum treatment / owner |
|---|---|
| `WorkShop-AI/backend/src/app.js` | Backend: V3 import/mount, preserve team routes/middleware |
| `WorkShop-AI/backend/src/server.js` | Backend: awaited initialization, retain team lifecycle; no wholesale replacement |
| `WorkShop-AI/backend/package.json`, `WorkShop-AI/backend/package-lock.json` | Backend + Shuxuan: add `openai` 7.28.0, retain team dependencies, produce destination lock |
| `WorkShop-AI/backend/src/config/env.js` | Backend: reuse DB/JWT/server interfaces; do not overwrite destination configuration |
| `WorkShop-AI/backend/database/migrations/009_ai_v3_foundation.sql` | Backend + Shuxuan: DDL reference; separately approve the destination forward migration in section 6 |
| `WorkShop-AI/backend/database/scripts/validate.js`, `WorkShop-AI/backend/tests/database-static.test.js`, `WorkShop-AI/backend/database/migrations/README.md`, `WorkShop-AI/docs/week3-erd.md` | Backend: reconcile validation/documentation with destination schema/history; retain team tables |
| `WorkShop-AI/backend/.env.example`, `WorkShop-AI/backend/docs/openapi.yaml`, `WorkShop-AI/docs/ai-v3-api.md` | Backend/Frontend/Shuxuan: selectively synchronize names/current contracts; not production execution code |

Reuse host prerequisites: `WorkShop-AI/backend/src/config/database.js`, `WorkShop-AI/backend/src/middleware/authenticate.js`, `WorkShop-AI/backend/src/middleware/require-role.js`, `WorkShop-AI/backend/src/repositories/user.repository.js`, `WorkShop-AI/backend/src/services/token.service.js`, `WorkShop-AI/backend/src/utils/app-error.js`, `WorkShop-AI/backend/src/utils/async-handler.js`. These interfaces already exist in inspected local main; no duplicated implementations are needed.

`WorkShop-AI/backend/tests/ai-v3/` and colocated Frontend V3 tests are separate review/regression companions, not runtime dependencies. Supply evaluation manifests/results/docs as evidence; exclude local secrets/demo assets. Do not package the whole dirty tree as the V3 delta.

### 3. Backend integration points

| Existing interface | Actual behavior / integration requirement |
|---|---|
| `createAiV3Runtime(config, options = {})` | Returns null when disabled/invalid; otherwise composes location authority, dispatcher, context, Responses client, grounding and runTurn/renderFinal; existing transaction/client/logger injection seams |
| `aiV3Router` | Composed router exported from index.js; importing does not connect to DB/external providers |
| `initializeAiV3()` | Calls singleton service.initialize; await before AI traffic. When enabled/valid, a DB transaction interrupts orphan processing events/turns without inference replay |
| `WorkShop-AI/backend/src/app.js` | Imports `require('./ai-v3')`, mounts `/api/v1/ai-v3`; preserve host JSON/CORS/rate/error middleware |
| `WorkShop-AI/backend/src/server.js` | Case A: initialization resolves with error_code, logs a warning and proceeds to app.listen(), while V3 may remain unavailable. Case B: initialization throws/rejects, enters start().catch(...) and does not reach app.listen() in this startup path. Health 200 is not V3 readiness |
| `boundedTransaction` / host `withTransaction` | V3 transaction-local statement/lock timeouts: 5,000 ms each; host supplies BEGIN/COMMIT/ROLLBACK/release |
| Auth / ownership | Bearer JWT → request.auth.userId/roles; customer gate plus current active customer from DB; owner-filtered reads, foreign/missing ID returns 404 |
| Turn admission | UUID idempotency key/input hash/expected revision; duplicates replay first, changed payload rejects; successful assistant/task/turn commits atomically, failure preserves committed task |

**Current server.js MUST NOT blindly replace the team server.** Inspected local main includes Socket.IO attach/close, notification jobs, shutdown guard and DNS handling; this branch lacks those lifecycle/dependencies. Add awaited V3 initialization within team startup, retaining listen/realtime/jobs. Drain/close the appropriate services before closing the DB pool. Do not replace package files and remove Socket.IO.

Current signal handling closes the HTTP server then the pool; it has not been rehearsed on the destination. The turn guard is process-local and startup recovery is not a distributed lease: use **one AI-serving Node process**, drain/stop the old instance before replacement, and avoid rolling overlap/multiple AI workers. Distributed/high-availability coordination is outside this minimum handoff.

### 4. API contract

All paths require JWT, customer role, current active account and applicable ownership. Strict schemas reject extra user_id/history/task_state/evidence/model/tool fields; client bodies do not supply trusted state.

| Method / exact path | Request / result |
|---|---|
| POST `/api/v1/ai-v3/conversations` | `{client_request_id: UUID, locale?: string/null, timezone?: IANA/null}`; 201 `{data:{id,state_revision,task_state,created_at,updated_at}}`; same owner/key/input returns the existing conversation, no model call |
| GET `/api/v1/ai-v3/conversations/:id` | Optional cursor (positive integer string), limit (1–100, default 20), turn_id UUID; 200 `{data:{...conversation,messages,next_cursor}}`; saved response/status, no raw tool results |
| POST `/api/v1/ai-v3/conversations/:id/messages` | `{client_request_id: UUID, expected_revision: nonnegative integer, text: 1–2000 characters, context?: object/null}`; normally 200 `{data:{conversation_id,turn_id,status,error_code,response}}`; identical active duplicate may return 202/processing; completed duplicate replays saved output |
| DELETE `/api/v1/ai-v3/conversations/:id` | Empty body; 204 owned cascade; processing turn yields 409 TURN_IN_PROGRESS |

Context allowlist: category_id, location, budget_min_minor, budget_max_minor, currency, starts_at, ends_at, timezone. Location accepts a DB location_id or paired coordinates, with precision. Server resolves DB-ID coordinates; ID+coordinates cannot be submitted together. Complete schedules validate interval, IANA zone and offsets; null/omitted context preserves known values. Current host JSON limit is 1 MB; the old design's 16 KiB limit is not the implemented host setting.

Turn ID is the user-message UUID. Messages contain role/text, decimal-string sequence and nullable response/status/error/timestamps; assistant response is the strict clarification/out_of_scope/unavailable/recommendations/no_match public union. There is no conversation-list, /runs or separate polling/status endpoint. Owned GET, optionally with turn_id, recovers processing/completed/failed/interrupted state.

Error envelope: `{error:{code,message,details?}}`. Codes: 400 INVALID_AI_INPUT; 401 auth; 403 FORBIDDEN/ACCOUNT_INACTIVE; 404 AI_CONVERSATION_NOT_FOUND; 409 STATE_CONFLICT/TURN_IN_PROGRESS/IDEMPOTENCY_CONFLICT; 429 AI_RATE_LIMITED; 503 AI_V3_DISABLED/AI_V3_UNAVAILABLE/AI_V3_NOT_READY/AI_V3_MODEL_UNAVAILABLE; 504 AI_V3_TIMEOUT. Execution failures may be mapped to AI_V3_UNAVAILABLE at HTTP while retaining sanitized internal stop_code; admitted failures include safe turn linkage for GET recovery. Verify shared-limiter 429/error behavior on the destination too. HTTP 200 or clarification alone is not recommendation success.

### 5. LLM/model adapter

`WorkShop-AI/backend/src/ai-v3/llm/responses-client.js` implements `createResponse({input,tools,outputSchema,instructions,signal,remainingMs,mode})` over native OpenAI responses.create. The model chooses six allowed tools; the server binds identity/revision/provenance, executes SQL facts and projects observations. The loop replays complete accepted response.output with matching function_call_output/call_id. Preserve autonomous tool choice; no forced named tool, legacy ranker fallback, hidden-reasoning logs or manual provider substitution/sorting.

Current terminal schema is recommendationDecisionSchema (`ai-v3-phase4-decision-v1`), strict text.format JSON schema, followed by grounding/hydration into the public response. The historical wire schema name remains ai_v3_phase3_decision; it does not mean terminal behavior is still Phase 3. Native OpenAI combines tools/schema, parallel_tool_calls=false, store=false and encrypted-reasoning include. The loop also checks behavior; 200 does not prove serial compliance. Registered Groq/OpenRouter adapters use capability-specific split modes; registry membership is not equivalent OpenAI acceptance evidence.

Accepted reference: OpenAI gpt-6-luna / low / prompt ai-v3-phase4-prompt-v4. Defaults: 45,000 ms deadline, 8 tool rounds, 20 calls, 2,048 output tokens. Config allows timeout 1,000–45,000, rounds 1–12, calls 1–20 and output 256–8,192. Preserve accepted selection/bounds; changes require separate review. SDK/application provider retries are 0; exceptions are redacted and events allow metadata only. Opaque/hidden reasoning is turn-local continuation, not public DTO content.

Lin Shao and Shuxuan coordinate provider/model capabilities, native continuation/schema, usage/errors/privacy and account access; his separate model work need not replace the tested adapter. **Runtime detail:** host package declares Node ≥20, but locked OpenAI 7.28.0 declares Node ≥22. Node 20 is not sufficient evidence of compatibility. Check destination engines across the lock; historical evaluation used Node 24.18.0.

### 6. PostgreSQL migration integration

DDL reference: [009_ai_v3_foundation.sql](../../REFERENCE_ONLY/WorkShop-AI/backend/database/migrations/009_ai_v3_foundation.sql).

| Table | Purpose / preserve |
|---|---|
| ai_conversations | users owner FK/cascade, owner-scoped creation-key uniqueness, request-hash check, JSON task/revision and updated_at trigger |
| ai_messages | Scoped conversation/origin FKs, sequence, owned request/hash, processing lifecycle, snapshots/metadata; partial unique request, one processing user turn and one assistant reply |
| ai_tool_events | Conversation/user-turn scope, call uniqueness, tool/version/revision, arguments/result/status, JSON/status checks and user-origin trigger |

Depends on existing 001–008 users, gen_random_uuid(), set_updated_at() and marketplace/roles/taxonomy/location/provider/service/service-area/availability/booking schema. Those eight migration files match inspected HEAD/local main/current source; preserve their histories. Runner `WorkShop-AI/backend/database/scripts/migrate.js` and common.js sorts filenames, uses advisory locking/per-file transactions and schema_migrations(filename,checksum,applied_at), and rejects missing applied files, history gaps and checksum changes.

**Confirmed local history conflict:**

| Current branch filename under `WorkShop-AI/backend/database/migrations/` | Inspected local main |
|---|---|
| 009_ai_v3_foundation.sql | 009 is already 009_bookings_allow_rebooking_after_cancel.sql; no equivalent V3 table migration |
| 010_bookings_allow_rebooking_after_cancel.sql | Equivalent source 009_bookings_allow_rebooking_after_cancel.sql |
| 011_service_request_targeting.sql | Equivalent source 010_service_request_targeting.sql |
| 012_request_clarification_conversations.sql | Equivalent source 013_request_clarification_conversations.sql |

Inspected main also has attachments/provider-response/reference-request/notification migrations through 015; do not overwrite or duplicate them. **DO NOT blindly copy, rename or execute existing V3 009 against a team database.** A pending file inserted before an applied file can fail the runner's gap check; renamed marketplace copies can duplicate DDL or break ledger integrity.

Backend must separately inspect actual destination ledger/schema, preserve applied filenames/checksums, back up data and approve a forward-only V3 migration. Reserve the exact new filename against the real destination, not an assumed number here. Do not rename already-applied demo 009. Rehearse on disposable/staging copies and verify tables/constraints/data preservation. This documentation task creates/executes no migration and connects to no DB.

### 7. Environment and deployment configuration

Environment names only; no credentials/example values:

| Group | Names |
|---|---|
| Required configuration/review when enabling V3 | AI_V3_ENABLED, AI_V3_MODEL, AI_V3_REFERENCE_SECRET; AI_V3_API_KEY for OpenAI |
| Defaulted V3 policy to confirm at deployment | AI_V3_PROVIDER, AI_V3_REASONING_EFFORT, AI_V3_TIMEOUT_MS, AI_V3_MAX_TOOL_ROUNDS, AI_V3_MAX_TOOL_CALLS, AI_V3_MAX_OUTPUT_TOKENS |
| Optional provider configuration | AI_V3_BASE_URL (registry URL only); OPENROUTER_API_KEY or GROQ_API_KEY for the selected provider, not all keys |
| Host DB | DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, DB_POOL_MAX, DB_SCHEMA |
| Host JWT | JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, JWT_ACCESS_EXPIRES_IN, JWT_REFRESH_EXPIRES_IN |
| Host/browser routing | NODE_ENV, PORT, CORS_ORIGINS, FRONTEND_URL, VITE_API_BASE_URL |
| Optional Geoapify | GEOAPIFY_API_KEY, GEOAPIFY_TIMEOUT_MS, GEOAPIFY_COUNTRY_CODES |
| Existing booking policy | BOOKING_CANCEL_CUTOFF_HOURS |

Inject configuration securely before module import; never put secrets in Frontend/builds/logs. Use a dedicated 64-hex reference secret, preserve restart compatibility and do not reuse an API/JWT key; rotation needs a separate compatibility plan. Presence alone does not verify provider entitlement.

Geoapify powers public /api/v1/location-suggestions autocomplete. V3 resolve_location reads PostgreSQL and binds provenance independently. Explicitly record optional autocomplete status when unconfigured; natural-language/DB location resolution can continue without a reasoning rewrite.

One AI-serving process; proxy timeouts must exceed the bounded turn deadline plus HTTP overhead. Do not bypass guards/grounding to avoid timeouts. /api/v1/health is liveness only. Establish initialization ready, DB/schema/recovery and owned reload for non-billable readiness; verify actual provider availability only when separately authorized. Production bounds are not a monetary hard cap; the test-only Phase 6 USD 1 admission/journal does not automatically protect production traffic.

**Current WorkShop-AI/backend/docker-compose.yml API startup runs npm run db:migrate && npm run db:seed && npm start. Do not blindly use it against preserved staging/production data.** PostgreSQL image is 16; the shared Compose volume is not the private smoke/evaluation volume. Backend chooses a verified non-destructive startup. Current npm start alone executes node src/server.js without migration/seed. Deployment/restart needs separate authorization.

### 8. Frontend interface boundary

Implemented guarded customer route: /customer/assistant/:conversationId?. Existing page `WorkShop-AI/frontend/src/pages/AssistantPage.tsx`, hook `WorkShop-AI/frontend/src/hooks/useAiConversation.ts`, clients `WorkShop-AI/frontend/src/api/aiV3.ts` / `WorkShop-AI/frontend/src/api/aiV3Protocol.ts` and types `WorkShop-AI/frontend/src/types/aiV3.ts` reuse host api/client.ts JWT/base URL. The V3 client allowlists bodies and validates unknown DTOs.

The three production components in WorkShop-AI/frontend/src/components/assistant/ handle messages/clarification, ordered cards and evidence freshness. Preserve `WorkShop-AI/frontend/src/assistant.css`, `WorkShop-AI/frontend/src/utils/assistantSchedule.ts` and `WorkShop-AI/frontend/src/types/servicePresentation.ts`. Selectively integrate shared `WorkShop-AI/frontend/src/App.tsx`, `WorkShop-AI/frontend/src/components/Layout.tsx`, `WorkShop-AI/frontend/src/pages/SearchPage.tsx`, `WorkShop-AI/frontend/src/components/search/ServiceDetailModal.tsx`, `WorkShop-AI/frontend/src/components/booking/BookingRequestForm.tsx`, `WorkShop-AI/frontend/src/utils/quoteRequest.ts`, `WorkShop-AI/frontend/src/utils/currency.ts`; do not copy main's entire subtree again.

Backend owns history/revision/grounding authority. Frontend retains view/draft/immutable retry receipts and reloads saved state through GET. Processing polling is bounded to 30 attempts/2-second intervals; unconfirmed conflict/uncertain recovery blocks new sends. Retry reuses its key; no automatic POST. Cards preserve server/model order, exact minor-string prices and reference-price/unknown-availability caveats, without legacy score/confidence/finalScore/rankingReasons. Details reuse the modal/request-quote flow; only explicit user actions create marketplace requests, never automatic bookings.

Backend owns auth/DB/HTTP/deployment; Frontend owns UI/client/guards; Shuxuan owns reasoning/authority contracts and joint acceptance. Lin Shao coordinates the LLM interface; the actual account owner owns billing/access. UI selection/Geoapify configuration remains a separate shared concern, not a Frontend rewrite.

### 9. Safe integration sequence

Future separately authorized steps; none executed here:

1. Confirm actual destination commit, dirty state, shared ownership and DB ledger; local refs are not current remote proof.
2. Shuxuan preserves accepted source/manifests and records 50-file hashes/destination version, retaining current uncommitted work.
3. Add the complete missing V3 source/import closure.
4. Backend selectively integrates routes/startup/SDK/destination lock, retaining realtime/jobs/lifecycle and validating Node/dependency engines.
5. Backend approves forward-only migration/history handling, backup and disposable/staging rehearsal.
6. Frontend selectively adopts existing Assistant/presentation adaptations while retaining team auth/search/quote flows.
7. Backend/operations securely configures staging, initially disabled, then confirms non-billable readiness; enabling/real requests require separate authorization.
8. Teams record [Acceptance Checklist](ai-v3-handoff-acceptance-checklist.md) evidence, rehearse drain/restart/rollback and sign off.

These are required integration steps. New ranking/services/distributed workers/RAG/MCP/UI rewrite/formal Phase 6 paid quality study are not source-handoff prerequisites. Rollback should disable V3 or restore a compatible application build while retaining forward schema/history/data, not DROP/reset/recreate volumes.

### 10. Known limitations and exclusions

Verified here: source/contracts/accepted manifest and historical bounded acceptance evidence. **Destination integration, migration execution, runtime readiness and recovery acceptance remain PENDING / NOT RUN.** Single-process scope, Node engine mismatch, destination ledger conflict and unverified provider/configuration are concrete handoff concerns, not invented reasoning defects.

Exclude populated .env, credentials/JWTs, demo DB/volumes, historical personal/customer data, temporary logs/ZIPs, Windows encrypted launcher/configuration, protected evaluation journals/keys, node_modules, .git and Legacy Ranking V2 components unused by V3. Phase 6 operator/controller/checker/budget/journal remain test-only, outside production execution. Formal Paid Pilot **STILL BLOCKED** is separate from source handoff/Phase 7 acceptance; use the Phase 6 summary for its gates, without restarting evaluation here.
