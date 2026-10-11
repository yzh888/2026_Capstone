# AI Reasoning V3 — Engineering Handoff Acceptance Checklist

## Part A — 中文版

### 1. 交接包核验

与 [Backend Integration Guide](ai-v3-backend-integration-guide.md) 配套使用。以下 37 项针对**实际团队目标版本/环境**，当前全部为 **PENDING / NOT RUN**；并非全部都是 Stage A source handoff 的前置条件，两个独立签收阶段见第 7 节。本次仅编写文档，没有执行测试、数据库或部署验收。历史本地结果不能直接成为目标 staging PASS；Phase 5 人工验收完成是项目负责人报告，未在此独立重复。

| ID | 预期结果 | 责任人 | 必需验收证据 | 当前状态 |
|---|---|---|---|---|
| P01 | 识别目标 commit、dirty files、共享代码 owner；不把旧 local main 当作最新团队版本 | Backend + Frontend | 目标版本和变更清单、集成范围批准 | PENDING / NOT RUN |
| P02 | 实际 transfer 全部 50 个 `WorkShop-AI/backend/src/ai-v3/` 模块内容，并在 transfer 后核验接受版本的逐文件 SHA-256 | Shuxuan + Backend | transfer inventory、准确逐文件 SHA-256 manifest 和目标核验记录；Phase 6 freeze 仅作 verification evidence，HEAD/清单不能证明 transfer | PENDING / NOT RUN |
| P03 | 目标 lock 保留团队 dependencies，兼容 OpenAI 7.28.0；满足 SDK Node ≥22 及其他 engine 要求 | Backend | package/lock selective diff、实际 Node/dependency 版本 | PENDING / NOT RUN |
| P04 | API/设计/测试证据齐全，目标回归另行执行并保留实际 passed/failed/skipped | Shuxuan + Backend + Frontend | `WorkShop-AI/docs/ai-v3-api.md`、本指南、`WorkShop-AI/docs/ai-v3-phase6-evaluation-handoff.md`；带版本/命令的目标结果 | PENDING / NOT RUN |
| P05 | 交接包不含 credentials、populated .env、demo DB/volume/dumps、个人数据、launcher、protected journals 或无关 legacy 代码 | Shuxuan + Backend | 包文件清单及脱敏/secret scan 结果；仅 names 的配置模板 | PENDING / NOT RUN |

### 2. Backend 验收

现有入口和服务复用，详见 guide 第 3–5 节。真实模型调用必须另行明确授权；未执行的项目保持 NOT RUN。

| ID | 预期结果 | 责任人 | 必需验收证据 | 当前状态 |
|---|---|---|---|---|
| B01 | `WorkShop-AI/backend/src/app.js` mount `/api/v1/ai-v3`；server await `initializeAiV3`；enabled/valid/recovery ready 与 health liveness 分开 | Backend + Shuxuan | 目标 selective diff、脱敏 initialization/readiness 记录 | PENDING / NOT RUN |
| B02 | 团队 auth/routes、Socket.IO、notification jobs、shutdown lifecycle 保留 | Backend | 团队 host diff 与相关回归结果；不能整体覆盖 server/package | PENDING / NOT RUN |
| B03 | 无 JWT 为 401，非 customer/非 active 拒绝，foreign conversation 为 404；客户端 forged state/history/user fields 拒绝 | Backend + Shuxuan | 隔离 synthetic users 的 HTTP negative cases，无私密 tokens | PENDING / NOT RUN |
| B04 | POST create 返回 201 `{data:conversation}`；同 owner/key/input replay 相同 ID，changed payload 为 409，无模型调用 | Backend | HTTP envelopes 与 owned SQL linkage；实际 call count 为 0 | PENDING / NOT RUN |
| B05 | POST message 使用 UUID key、expected_revision、text/allowlisted context；工具自主选择，通过实际 dispatcher 执行，安全保存 assistant/turn | Shuxuan + Backend + Lin Shao | 目标隔离数据下工具/SQL/turn linkage；mock 与另行授权 real-provider evidence 明确分开 | PENDING / NOT RUN |
| B06 | 连续多轮 revision、same-key replay、changed payload/conflicting revision 和并发 guard 正确；duplicate 不重复执行/计费 | Backend + Shuxuan | 多轮与 409/202 cases、revision/key/call-count 证据 | PENDING / NOT RUN |
| B07 | structured schedule、budget/location provenance、null-preservation、need grounding 保留当前 authority contracts | Shuxuan + Backend | owned user/context → committed task → tool binding 对照；负例及当前 authority regression | PENDING / NOT RUN |
| B08 | 推荐仅来自 fresh eligible evidence；details/availability hard constraints 校验；模型排序保留，无 fabricated facts/legacy scores | Shuxuan + Backend | synthetic SQL facts、actual tool observations、grounding result 与 public DTO 对照 | PENDING / NOT RUN |
| B09 | owned GET 支持分页/turn_id，重载保存的状态和 response；不 replay inference，不泄露 raw tool/provider payload | Backend + Frontend | HTTP/SQL/reload 对照与 call count；无虚构 conversation-list endpoint | PENDING / NOT RUN |
| B10 | 409/429/503/504、disabled/not-ready、timeout 与 sanitized error linkage 按当前实现处理；失败不覆盖 committed task | Backend + Shuxuan + Frontend | 隔离的 failure/timeout cases、实际 shared-limiter envelope、GET recovery；内部 stop_code 脱敏 | PENDING / NOT RUN |
| B11 | DELETE 仅删除 owned conversation，204/cascade；processing 返回 409，foreign 返回 404 | Backend | disposable staging conversation 的正负例和 scoped cascade 证据 | PENDING / NOT RUN |

### 3. 数据库验收

**禁止盲目复制、重命名或执行现有 `009_ai_v3_foundation.sql`。** 所检查 local main 的 009 已用于 bookings，后续 numbering 也不同。目标历史以实际 ledger 为准。

| ID | 预期结果 | 责任人 | 必需验收证据 | 当前状态 |
|---|---|---|---|---|
| D01 | 核对真实 `schema_migrations(filename,checksum,applied_at)` 和目标 schema，保留历史 applied filenames/checksums | Backend / DB owner | 脱敏 ledger/schema inventory 与目标 baseline，不能仅依据 local refs | PENDING / NOT RUN |
| D02 | 批准目标 forward-only V3 migration；无 009/gap/checksum 冲突、重复 marketplace DDL 或修改历史 | Backend + Shuxuan | migration design、准确预留 filename、与当前 009 DDL 的对照及审批 | PENDING / NOT RUN |
| D03 | 在另行授权的 disposable/staging copy 排练 migration；runner locking/transactions 与重启行为正确 | Backend / DB owner | 目标版本、备份标识、迁移/重复运行结果；生产/私人 demo 不作试验 | PENDING / NOT RUN |
| D04 | 三表 `ai_conversations/ai_messages/ai_tool_events`、owner/turn FKs、uniques/checks/indexes/triggers 与 dependencies 正确 | Backend + Shuxuan | catalog/constraint verification 和隔离 PostgreSQL negative tests | PENDING / NOT RUN |
| D05 | 现有 accounts/providers/services/categories/locations/bookings/request data 保留；无 seed/reset/recreate | Backend / DB owner | before/after non-private integrity evidence、已核实 startup command 和 rollback rehearsal | PENDING / NOT RUN |

### 4. Frontend 验收

使用已实现的 Assistant，而不是重新实现聊天或 recommendation engine。详情见 guide 第 8 节。

| ID | 预期结果 | 责任人 | 必需验收证据 | 当前状态 |
|---|---|---|---|---|
| F01 | 登录 customer 可进入 guarded `/customer/assistant/:conversationId?`；登出/换账号清理本地 view 并阻止 stale responses | Frontend + Backend | 目标浏览器 auth/route/account-change evidence | PENDING / NOT RUN |
| F02 | 初次实际操作按现有流程创建 owned conversation；保存 ID，new/delete 操作明确，无自动模型请求 | Frontend + Backend | UI → create API → route ID 对照、空白页 call counts | PENDING / NOT RUN |
| F03 | 自然语言、clarification、follow-up 与 structured schedule/context 正确送达；显示 saved task/revision | Frontend + Shuxuan | 目标多轮 journey；deterministic 与另行授权 live evidence 分开 | PENDING / NOT RUN |
| F04 | ordered cards 与 grounded DTO 一致；价格 minor-string/currency/reference caveat 正确，unknown availability 不当作承诺 | Frontend + Shuxuan | DTO → card 对照、金额边界/unknown cases；无 score/confidence/finalScore/rankingReasons | PENDING / NOT RUN |
| F05 | detail action 复用 `ServiceDetailModal`；explicit request quote 交给 `BookingRequestForm`/现有 request flow，无自动 booking/write | Frontend + Backend | modal/action/服务 identity 与 consented synthetic request evidence | PENDING / NOT RUN |
| F06 | reload 使用 owned GET；processing bounded polling、immutable receipt retry 正确；不重复 POST | Frontend + Backend | refresh/navigation/uncertain receipt/reload cases；request IDs 和 call counts | PENDING / NOT RUN |
| F07 | timeout/conflict/invalid DTO 不显示虚假成功；recovery 未确认时阻止新 turn，提供真实 retry/manual-search 路径 | Frontend + Backend | 409/429/503/504/invalid-response UI cases 与 HTTP 对照 | PENDING / NOT RUN |
| F08 | 单独声明 optional Geoapify autocomplete 状态；未配置不声称可用，V3 SQL location resolution 仍独立 | Frontend + Backend | config presence/受授权 suggestion evidence 或批准的 N/A scope；DB resolver evidence | PENDING / NOT RUN |

### 5. 部署与恢复验收

| ID | 预期结果 | 责任人 | 必需验收证据 | 当前状态 |
|---|---|---|---|---|
| R01 | guide 所列 V3/DB/JWT/browser names 安全注入；reference secret 专用、重启兼容；无 Frontend secret | Backend + deployment owner | presence/validity-only check、secret-storage owner；不输出值 | PENDING / NOT RUN |
| R02 | model/provider/effort/prompt/bounds 与批准版本一致；实际 availability 仅在显式授权下验证 | Lin Shao + Shuxuan + account owner | configuration identity、授权记录和目标实际 provider evidence；无授权保持 NOT RUN | PENDING / NOT RUN |
| R03 | 一个 AI-serving Node process；替换时先 drain/stop，proxy deadline 留足 overhead；禁止 overlapping instances | Backend + deployment owner | process/topology/proxy configuration 与部署流程 | PENDING / NOT RUN |
| R04 | non-destructive startup；DB ready 和 `initializeAiV3` ready 独立确认，health 200 不代替 V3 readiness | Backend + deployment owner | 目标启动命令、DB/schema/init 记录；不使用 migration+seed Compose command 盲启动 | PENDING / NOT RUN |
| R05 | graceful HTTP/team-service drain 后关闭 pool；orphan recovery 标记 interrupted，不自动重试 provider | Backend + Shuxuan | 隔离 authorized shutdown/restart pending-turn rehearsal 与 reload/call-count evidence | PENDING / NOT RUN |
| R06 | rollback 使用 disable/兼容 build，保留 forward schema、ledger 和数据；恢复步骤/owner 明确 | Backend + deployment owner | 备份/恢复 rehearsal、兼容版本和回滚触发条件；无 DROP/reset/volume recreation | PENDING / NOT RUN |
| R07 | public DTO/logs 仅安全 metadata；无 key/JWT/private fields/hidden reasoning/raw provider payload | Backend + Shuxuan | 脱敏 log/DTO review 和负例；安全 evidence export | PENDING / NOT RUN |
| R08 | staging、demo、evaluation 的 DB/volume/account scope 清楚分离；未经批准不使用历史 demo/customer data | Backend + deployment owner | 环境 identity、数据 consent/synthetic 声明和非破坏操作范围 | PENDING / NOT RUN |

### 6. 证据与责任归属

每个 ID 的 expected result、owner 和 required evidence 已列于上表。记录模板：`ID / destination commit + file hashes / environment identity / timestamp / owner / command or action / authorization / artifact / actual result / status / unresolved reason`。SQL/浏览器证据使用 synthetic 或 consenting 数据；移除 secrets、JWT、私密账户字段、hidden reasoning 和 raw provider payload。

- **PENDING / NOT RUN**：未在指定目标执行，不能根据本地历史、配置存在或 mocked response 升级。
- **VERIFIED**：仅用于已完成的指定检查，附 scope 和 evidence；静态 hash 验证不意味着部署通过。
- **PASS / FAIL / BLOCKED**：目标执行后按真实结果记录；失败、超时、跳过、unexecuted 不算成功。可选项目 N/A 必须有 owner 批准的原因，不能用于绕过 auth/grounding/DB safety。
- 证据分为 static source、deterministic mocked regression、isolated SQL、destination HTTP/browser、authorized real-provider、human judgment；不可互相冒充。guide 的历史 hash/Phase 6 证据只作参考。
- 真实 provider 验收若尚无授权，R02 以及依赖该验证的 end-to-end claims 保持未验证；可单独完成 non-billable/source handoff，不可声明 live readiness。外部账户/billing 由 account owner 负责，测试 spending harness 不自动约束 production。
- 本任务未调用 provider、运行测试、连接 DB 或部署。正式 Phase 6 paid quality pilot 的 assessor、预算及授权 gates 另行处理；它不是 source handoff 的强制前置条件。

### 7. 最终签字

| 角色 | 验收职责 | Stage A / Stage B 各自的姓名 / 日期 / evidence IDs / 决定 |
|---|---|---|
| AI Reasoning owner — Shuxuan | source identity、authority/grounding、reasoning interface | 待填写；PENDING |
| Backend owner | selective host integration、auth、migration、persistence/lifecycle | 待填写；PENDING |
| Frontend owner | Assistant journey、presentation、reload/recovery | 待填写；PENDING |
| LLM/model interface owner — Lin Shao，联合实际 account owner | provider contract/configuration、授权 availability、privacy | 待填写；PENDING |
| Deployment/evaluation lead（按实际范围） | 目标环境、rollback、证据完整性；evaluation 与部署分开 | 待填写；PENDING |

**Stage A — Source Handoff Accepted：**需要完整已 transfer 源码清单、已核验的版本/逐文件 identity、必需 contracts/engineering documents、secret-free 交接、明确团队目标与 integration owners，以及明确记录尚未完成的 integration/deployment 职责。证据对应 P01/P02/P05 及 P03/P04 的包内 dependency/contract/document 部分；不要求 P03/P04 的目标执行结果或全部 B/D/F/R tests 已通过。37 项仍是目标验收检查，不是全部 source-handoff 前置条件。此签收不意味着集成已部署或已验收。

**Stage B — Integrated Deployment Accepted：**适用的目标 Backend、Frontend、DB migration、runtime/provider 和 deployment/recovery 检查必须实际 PASS、附证据并获责任 owner 批准；source/package 也须保持已核验 identity。不得保留未解决的 source/auth/ownership/grounding/migration/privacy/recovery blockers；可选 exclusions 须明确批准。真实 provider 检查仍需授权，不可用 Stage A 签收代替。

`Source Handoff Accepted ≠ Integrated Deployment Accepted ≠ Formal Phase 6 Paid Evaluation Complete`

上表分别记录 Stage A 和 Stage B 的签字/范围/未决职责，不预填完成或授权。本文件当前未签收，所有 checks 仍 PENDING / NOT RUN。production deployment acceptance **不代表正式 paid Phase 6 quality evaluation 完成**；不得自动开始源码打包、集成、部署、paid pilot 或 Phase 7C。

## Part B — English Version

### 1. Handoff package verification

Use with the [Backend Integration Guide](ai-v3-backend-integration-guide.md). All 37 items target the **actual team destination version/environment** and remain **PENDING / NOT RUN**; they are not all Stage A source-handoff prerequisites. Section 7 defines two independent sign-off stages. This task writes documentation only; it executes no tests, database or deployment acceptance. Historical local results are not destination staging PASS. Phase 5 manual completion was reported by the project owner, not independently repeated here.

| ID | Expected result | Responsible owner | Required acceptance evidence | Current status |
|---|---|---|---|---|
| P01 | Identify destination commit, dirty files and shared owners; do not treat old local main as current team baseline | Backend + Frontend | Destination version/change inventory and integration-scope approval | PENDING / NOT RUN |
| P02 | Transfer actual contents of all 50 WorkShop-AI/backend/src/ai-v3/ modules and verify accepted per-file SHA-256 after transfer | Shuxuan + Backend | Transfer inventory, exact per-file SHA-256 manifest and destination verification; Phase 6 freeze is verification evidence only, HEAD/inventory does not prove transfer | PENDING / NOT RUN |
| P03 | Destination lock retains team dependencies and supports OpenAI 7.28.0, SDK Node ≥22 and other engine requirements | Backend | Selective package/lock diff and actual Node/dependency versions | PENDING / NOT RUN |
| P04 | Supply API/design/test evidence; run destination regressions separately and record actual passed/failed/skipped | Shuxuan + Backend + Frontend | `WorkShop-AI/docs/ai-v3-api.md`, guide, `WorkShop-AI/docs/ai-v3-phase6-evaluation-handoff.md`; versioned destination commands/results | PENDING / NOT RUN |
| P05 | Package excludes credentials, populated .env, demo DB/volumes/dumps, personal data, launcher, protected journals and unrelated legacy code | Shuxuan + Backend | Package inventory/redaction/secret-scan evidence; configuration templates with names only | PENDING / NOT RUN |

### 2. Backend acceptance

Reuse existing entrypoints/services; see guide sections 3–5. Real-model calls need separate explicit authorization; unexecuted items remain NOT RUN.

| ID | Expected result | Responsible owner | Required acceptance evidence | Current status |
|---|---|---|---|---|
| B01 | `WorkShop-AI/backend/src/app.js` mounts `/api/v1/ai-v3`; server awaits initializeAiV3; distinguish enabled/valid/recovery readiness from health liveness | Backend + Shuxuan | Destination selective diff and sanitized initialization/readiness records | PENDING / NOT RUN |
| B02 | Retain team auth/routes, Socket.IO, notification jobs and shutdown lifecycle | Backend | Team host diff and relevant regressions; no wholesale server/package replacement | PENDING / NOT RUN |
| B03 | Missing JWT yields 401; reject non-customer/inactive users; foreign conversation yields 404; reject forged state/history/user fields | Backend + Shuxuan | Isolated synthetic-user HTTP negative cases without private tokens | PENDING / NOT RUN |
| B04 | POST create returns 201 `{data:conversation}`; same owner/key/input replays ID, changed payload yields 409, no model call | Backend | HTTP envelopes/owned SQL linkage and actual call count 0 | PENDING / NOT RUN |
| B05 | POST message uses UUID key, expected_revision and text/allowlisted context; autonomously selected tools run through actual dispatcher; persist assistant/turn safely | Shuxuan + Backend + Lin Shao | Destination isolated tool/SQL/turn linkage; distinguish mock from separately authorized real-provider evidence | PENDING / NOT RUN |
| B06 | Correct multi-turn revisions, same-key replay, changed payload/revision conflicts and concurrent guard; duplicate execution/charges prevented | Backend + Shuxuan | Multi-turn and 409/202 cases, revision/key/call-count evidence | PENDING / NOT RUN |
| B07 | Preserve current structured schedule, budget/location provenance, null-preservation and need-grounding authority contracts | Shuxuan + Backend | Owned input/context → committed task → tool-binding comparison, negative cases/current authority regressions | PENDING / NOT RUN |
| B08 | Recommendations use fresh eligible evidence; details/availability hard constraints verified; retain model order, no fabricated facts/legacy scores | Shuxuan + Backend | Synthetic SQL facts, actual tool observations, grounding/public DTO comparison | PENDING / NOT RUN |
| B09 | Owned GET supports pagination/turn_id and reloads saved state/response; no inference replay/raw tool/provider exposure | Backend + Frontend | HTTP/SQL/reload comparison and call count; no invented conversation-list endpoint | PENDING / NOT RUN |
| B10 | Handle current 409/429/503/504, disabled/not-ready, timeout and sanitized linkage contracts; failed turns preserve committed task | Backend + Shuxuan + Frontend | Isolated failure/timeout cases, actual shared-limiter envelope, GET recovery and sanitized internal stop_code | PENDING / NOT RUN |
| B11 | DELETE removes only owned conversation with 204/cascade; processing yields 409, foreign yields 404 | Backend | Disposable staging conversation positive/negative cases and scoped cascade evidence | PENDING / NOT RUN |

### 3. Database acceptance

**Do not blindly copy, rename or execute existing 009_ai_v3_foundation.sql.** Inspected local main already uses 009 for bookings and has different later numbering. Actual destination ledger is authoritative.

| ID | Expected result | Responsible owner | Required acceptance evidence | Current status |
|---|---|---|---|---|
| D01 | Inspect actual schema_migrations(filename,checksum,applied_at)/destination schema; preserve applied filenames/checksums | Backend / DB owner | Sanitized ledger/schema inventory and destination baseline, not local refs alone | PENDING / NOT RUN |
| D02 | Approve destination forward-only V3 migration without 009/gap/checksum conflicts, duplicated marketplace DDL or history edits | Backend + Shuxuan | Migration design/reserved exact filename, comparison with current 009 DDL and approval | PENDING / NOT RUN |
| D03 | Rehearse migration on separately authorized disposable/staging copy; correct runner locking/transactions/restart behavior | Backend / DB owner | Destination version, backup identity, migration/repeated-run results; no production/private demo experiment | PENDING / NOT RUN |
| D04 | Verify ai_conversations/ai_messages/ai_tool_events, owner/turn FKs, uniques/checks/indexes/triggers and dependencies | Backend + Shuxuan | Catalog/constraint verification and isolated PostgreSQL negative tests | PENDING / NOT RUN |
| D05 | Preserve accounts/providers/services/categories/locations/bookings/request data; no seed/reset/recreation | Backend / DB owner | Non-private before/after integrity evidence, verified startup command and rollback rehearsal | PENDING / NOT RUN |

### 4. Frontend acceptance

Use the existing Assistant rather than rebuilding chat or recommendations; see guide section 8.

| ID | Expected result | Responsible owner | Required acceptance evidence | Current status |
|---|---|---|---|---|
| F01 | Customer login reaches guarded /customer/assistant/:conversationId?; logout/account change clears local view and blocks stale responses | Frontend + Backend | Destination browser auth/route/account-change evidence | PENDING / NOT RUN |
| F02 | Existing flow creates owned conversation on first actual operation, stores ID and exposes explicit new/delete, with no automatic model request | Frontend + Backend | UI → create API → route ID comparison and blank-page call counts | PENDING / NOT RUN |
| F03 | Natural-language, clarification/follow-up and structured schedule/context reach Backend correctly; display saved task/revision | Frontend + Shuxuan | Destination multi-turn journey; distinguish deterministic and separately authorized live evidence | PENDING / NOT RUN |
| F04 | Ordered cards match grounded DTO; exact minor-string/currency/reference caveats; unknown availability is not a promise | Frontend + Shuxuan | DTO/card comparison, amount-boundary/unknown cases; no score/confidence/finalScore/rankingReasons | PENDING / NOT RUN |
| F05 | Reuse ServiceDetailModal and explicit BookingRequestForm/existing quote flow; no automatic booking/write | Frontend + Backend | Modal/action/service identity and consented synthetic request evidence | PENDING / NOT RUN |
| F06 | Reload uses owned GET; bounded processing polling/immutable receipt retries, without duplicate POST | Frontend + Backend | Refresh/navigation/uncertain-receipt/reload cases, request IDs and call counts | PENDING / NOT RUN |
| F07 | Timeout/conflict/invalid DTO never shows false success; unconfirmed recovery blocks new turns and offers actual retry/manual-search paths | Frontend + Backend | 409/429/503/504/invalid-response UI cases and HTTP comparison | PENDING / NOT RUN |
| F08 | Declare optional Geoapify autocomplete status separately; do not claim availability when unconfigured; V3 SQL resolver stays independent | Frontend + Backend | Configuration presence/authorized suggestion evidence or approved N/A scope; DB resolver evidence | PENDING / NOT RUN |

### 5. Deployment and recovery acceptance

| ID | Expected result | Responsible owner | Required acceptance evidence | Current status |
|---|---|---|---|---|
| R01 | Securely inject guide-listed V3/DB/JWT/browser names; dedicated restart-compatible reference secret; no Frontend secret | Backend + deployment owner | Presence/validity-only verification and secret-storage owner; no values | PENDING / NOT RUN |
| R02 | Model/provider/effort/prompt/bounds match approved version; actual availability verified only with explicit authorization | Lin Shao + Shuxuan + account owner | Configuration identity, authorization and destination provider evidence; NOT RUN without authorization | PENDING / NOT RUN |
| R03 | One AI-serving Node process, drain/stop before replacement, proxy overhead allowance; no overlapping instances | Backend + deployment owner | Process/topology/proxy configuration and deployment procedure | PENDING / NOT RUN |
| R04 | Non-destructive startup; independently establish DB/init readiness; health 200 does not prove V3 readiness | Backend + deployment owner | Destination startup command and DB/schema/init records; no blind migration+seed Compose startup | PENDING / NOT RUN |
| R05 | Graceful HTTP/team-service drain before pool closure; orphan recovery marks interrupted without automatic provider retry | Backend + Shuxuan | Isolated authorized shutdown/restart pending-turn rehearsal, reload/call counts | PENDING / NOT RUN |
| R06 | Roll back via disable/compatible build while retaining forward schema/ledger/data; explicit recovery steps/owner | Backend + deployment owner | Backup/recovery rehearsal, compatible build and rollback triggers; no DROP/reset/volume recreation | PENDING / NOT RUN |
| R07 | Public DTO/logs expose safe metadata only, no key/JWT/private fields/hidden reasoning/raw provider payload | Backend + Shuxuan | Sanitized log/DTO review, negative cases and safe evidence exports | PENDING / NOT RUN |
| R08 | Distinguish staging/demo/evaluation DB/volume/account scope; no unapproved historical demo/customer data use | Backend + deployment owner | Environment identity, consent/synthetic declaration and non-destructive scope | PENDING / NOT RUN |

### 6. Evidence and ownership

Every ID above has an expected result, owner and required evidence. Record: `ID / destination commit + file hashes / environment identity / timestamp / owner / command or action / authorization / artifact / actual result / status / unresolved reason`. Use synthetic/consenting SQL/browser data; remove secrets, JWTs, private account fields, hidden reasoning and raw provider payloads.

- **PENDING / NOT RUN**: not executed on the named destination; local history, configuration presence or mocked output cannot upgrade it.
- **VERIFIED**: only a completed, scoped check with evidence; static hash verification does not prove deployment acceptance.
- **PASS / FAIL / BLOCKED**: record actual destination results; failure/timeout/skipped/unexecuted never counts as success. Optional N/A requires an owner-approved reason and cannot bypass auth/grounding/DB safety.
- Distinguish static source, deterministic mocked regression, isolated SQL, destination HTTP/browser, authorized real-provider and human-judgment evidence. Guide historical hashes/Phase 6 results are references only.
- Without provider authorization, R02 and dependent end-to-end claims stay unverified. Non-billable/source handoff can complete separately, without claiming live readiness. The account owner owns external billing/access; the test spending harness does not automatically constrain production.
- This task runs no provider calls, tests, DB connections or deployments. Formal Phase 6 paid quality-pilot assessor/budget/authorization gates remain separate, not mandatory source-handoff prerequisites.

### 7. Final sign-off

| Role | Acceptance responsibility | Separate Stage A / Stage B name / date / evidence IDs / decision |
|---|---|---|
| AI Reasoning owner — Shuxuan | Source identity, authority/grounding, reasoning interface | To complete; PENDING |
| Backend owner | Selective host integration, auth, migration, persistence/lifecycle | To complete; PENDING |
| Frontend owner | Assistant journey, presentation, reload/recovery | To complete; PENDING |
| LLM/model interface owner — Lin Shao with actual account owner | Provider contract/configuration, authorized availability, privacy | To complete; PENDING |
| Deployment/evaluation lead, as applicable | Destination environment, rollback, evidence completeness; distinguish evaluation/deployment | To complete; PENDING |

**Stage A — Source Handoff Accepted:** requires complete transferred-source inventory, verified version/per-file identities, required contracts/engineering documents, secret-free handoff, identified team destination/integration owners, and explicitly recorded outstanding integration/deployment responsibilities. Evidence covers P01/P02/P05 and package dependency/contract/document portions of P03/P04. Destination execution results in P03/P04 or all B/D/F/R tests need not have passed. The 37 items remain destination acceptance checks, not all source-handoff prerequisites. This sign-off does not mean integration is deployed or accepted.

**Stage B — Integrated Deployment Accepted:** applicable destination Backend, Frontend, DB migration, runtime/provider and deployment/recovery checks must actually PASS with evidence and responsible-owner approval; source/package identity must remain verified. No source/auth/ownership/grounding/migration/privacy/recovery blockers may remain; optional exclusions require explicit approval. Real-provider checks still need authorization; Stage A cannot substitute for them.

`Source Handoff Accepted ≠ Integrated Deployment Accepted ≠ Formal Phase 6 Paid Evaluation Complete`

Record separate Stage A and Stage B signatures/scope/outstanding responsibilities in the table; prefill no completion or authorization. This checklist is unsigned and all checks remain PENDING / NOT RUN. Production deployment acceptance **does not complete formal paid Phase 6 quality evaluation**. Do not automatically start source packaging, integration, deployment, paid pilot or Phase 7C.
