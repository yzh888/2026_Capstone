# AI Reasoning V3 — Phase 6 Evaluation Summary

## Part A — 中文版

### 1. 目的与范围

本文供 Backend、Frontend、LLM 集成及 Capstone 团队交接使用，汇总截至 **2026-10-10（Australia/Sydney）** 已接受的 Phase 6 工程证据。Phase 6 检查任务状态、工具执行、事实依据、安全、持久化和评估执行控制；确定性测试验证工程契约，不能替代真实模型质量评估。Phase 5 本地人工验收由项目负责人报告完成；本任务不重新验收 Phase 5。

依据为 report.md（历史项目报告，未随包提供；证据汇总见 Phase 6 Evaluation Summary） 的 Phase 6A、6B-1、6B-2、6B-3A、scenario evidence follow-up、minimal operator binding 和 budget safety remediation 记录，以及 [评估说明](ai-v3-evaluation.md)、[场景集](../backend/tests/ai-v3/evaluation/scenarios.json)、[rubric](../backend/tests/ai-v3/evaluation/rubric.md) 和 live-plan.js（test-only 评估计划实现，未随包提供；计划范围见 Phase 6 摘要）。最新记录优先于旧的“尚未实现”描述；历史运行结果不代表当前服务健康。本次只检查证据并创建此文档，未运行测试、数据库操作或外部请求。

### 2. 被评估系统

V3 使用 LLM 主导的多轮推理和 PostgreSQL provider/service 事实。六个注册工具为 `get_service_categories`、`resolve_location`、`update_task_state`、`search_providers`、`get_provider_details`、`check_provider_availability`；其中状态更新工具负责绑定用户输入的任务状态。会话、消息、工具事件及任务修订持久化；evidence ledger 与 grounding 校验事实范围、来源、时效和硬约束。模型选择 provider/service 及推荐顺序，服务器验证资格与事实并保持该顺序，不用固定排序充当质量标准。

评估参考为 OpenAI `gpt-6-luna`、reasoning `low`、prompt `ai-v3-phase4-prompt-v4`。离线和 synthetic operator 使用脚本化模型输出；这不是上述模型的真实执行。

### 3. 已完成验证

以下为已接受的历史结果，覆盖有重叠，**不得相加为总测试数或模型质量分数**。日期及精确命令见对应 report.md 标题。

| 类别 | 日期与实际证据 | 验证范围与边界 |
|---|---|---|
| A. 离线场景 | 2026-10-09 Phase 6A：**53/53**，41 task + 12 attack，六类服务，**107** checks；2026-10-10 budget 记录再次确认相同结果 | `offline_mock`，真实生产契约/组件与合成适配器；非 SQL 或真实模型试验 |
| B. 单元与安全回归 | 2026-10-10 budget remediation：**406/406，15 suites，0 failed/0 skipped**，含 **68** budget tests | 禁止 DB/network/provider IO；**没有重跑 PostgreSQL integration** |
| C. 隔离 PostgreSQL | 2026-10-09：6B-3A **37/37**；follow-up **48/48 = 37 + 11，0 failed/0 skipped** | 实际隔离 SQL、ownership、状态/事实/来源检查；provider 输出为模拟 |
| D. Synthetic operator | 2026-10-10：**116/116 = 107 offline + 9 PostgreSQL tests**；P1 Cleaning 一轮，P2 Electrician 两轮 | 实际生产 service/dispatcher/SQL/grounding/reload；2 新会话、3 user turns、3 assistant responses、10 tool events，13 次模拟 Responses 请求；非 HTTP/JWT 或真实模型验收 |
| E. 历史真实 OpenAI | 2026-10-08 Istanbul：**1 个正向 turn，8 次真实请求、7 个工具执行**；24,026 ms；137,216 input / 1,018 output tokens | 原生自主工具、continuation、grounding、Alpha→Beta 顺序与持久化 reload；合成市场数据，非正式质量矩阵；没有可据此宣称的实际货币成本 |
| F. 非计费预算/执行防护 | 2026-10-10：上述 **68** budget tests | 完整请求 synthetic counting、身份/摘要匹配、预留与保守结算、cache-write/上下文分层、未知 usage、耗尽和中断 journal；非实际 billing/counting API 验证 |

历史真实验收的两个入选 provider/service 均有匹配任务区间的 **120 分钟 published free overlap**；不保证预订。证据为 `validation.json`（历史本地证据工件，未随包提供），摘要见 report.md Phase 6A 的 “Gaps and skipped validation”。离线正式结果在 `results.json`（历史本地证据工件，未随包提供）；最新 406-test JSON 在 `offline-regression-accepted.json`（历史本地证据工件，未随包提供）。

原始 `offline_mock`、`simulated_provider`、未来 `real_provider` 与 human-assessor 记录分开保存。历史准备阶段曾出现测试适配器缺陷及一次 probable mock TTL/clock flake，report.md 保留失败与最终通过记录；最新 406-test 任务未观察到 failure/flake。生产修复或一般化可靠性不能由这些历史问题推断。

### 4. 验证边界

| 项目 | 状态 | 含义 |
|---|---|---|
| 生产契约与确定性硬约束 | VERIFIED | 已测试的状态、修订、来源、安全、schema 与 fail-closed 范围 |
| 实际 SQL 持久化及 saved reload | VERIFIED | 隔离 synthetic service journeys 和历史 live turn；非当前部署健康结论 |
| 客观 grounding | VERIFIED / PARTIAL | 已执行的来源、时效、ownership、事实及约束检查有效；完整正式矩阵仍未执行 |
| 合成执行及失败行为 | VERIFIED | 仅限测试中的模拟执行、负例及 IO 阻断 |
| 真实模型自主决策质量 | PARTIAL | 历史正向机制成立；跨场景质量尚未评估 |
| 现实服务推荐 usefulness | HUMAN REVIEW REQUIRED | 合成 listing 不证明现实业务能力或用户适合度 |
| latency / tokens / monetary cost | PARTIAL / UNKNOWN | 上述历史单轮 latency/tokens 已记录；正式矩阵未测，实际货币成本未确认；模拟计数不是 usage |
| 独立人工评分 | HUMAN REVIEW REQUIRED | 无已完成的双 assessor 评分与 reconciliation |
| 完整正式 real-model 矩阵 | NOT EXECUTED | 已计划 39 task + 12 attack；重复后 83 attempts / 112 planned turns，非 83 个独立任务 |

### 5. 已知限制

正式 real-model pilot 尚未运行。**50K 完整请求输入 ceiling 对实际 pilot 的适用性仍为 UNPROVEN**：合成 boundary 测试不证明真实请求能在该上限内完成。真实 OpenAI `responses.inputTokens.count` 对完整请求/opaque replay 的支持及 count-to-billed-usage 一致性尚待单独授权验证。

执行时须确认 account/project、实际 model/SKU、dated pricing、处理模式/premiums、counting 费用、usage/output 语义、剩余额度及并发支出。Journal 测试证明本地 reservation-before-dispatch 和禁止自动恢复；未知收费保留 reservation，必须外部核对，不可当作零成本或自动重试。真实 SDK binding、稳定受保护 journal/key 和双独立 assessor 工作流仍需落实。不能把 schema-valid flags 或模拟评分当作外部证明。以上是未完成的验证门槛，**不是已确认的生产推理缺陷**。

### 6. 付费实验状态

**Paid Pilot: STILL BLOCKED。** 这是正式 Phase 6 受控付费评估的状态，不表示 V3 生产逻辑失败、API account 被停用、历史验收/本地 demo 无效，或 Phase 7 source handoff 必须暂停。

批准的计划为 **六个 case、八个 planned turns**：P1 Cleaning/clear（1）、P2 Electrician/follow-up（2）、P3 Plumbing/scheduled（1）、P4 Locksmith/budget correction（2）、P5 AC maintenance/no-match（1）、P6 Appliance repair/unknown hours（1）。单独 contingency ceilings 为 **10 turns / 120 provider requests**；controller 至多 **12 requests/turn**，评估 reference output bound 为 **2,048 tokens/request**。这些是上限，不是要执行的目标；更低的获批限额和 admission 可提前停止。

建议/测试策略允许的内部 cap **不超过 USD 1**，不构成授权，也不保证六个 case 全部完成。用户报告的 **USD 10 organization-level enforced monthly cap** 是 account-side backstop，未在本任务验证；不是精确逐笔交易限额或本 pilot 预算。历史 usage 不是最大请求 bound。本文件不授予任何付费或 counting 请求权限。

### 7. 交接状态及下一步

**Source Handoff Readiness ≠ Formal Phase 6 Paid Evaluation Completion ≠ Production Deployment Acceptance。** 场景/rubric、接受结果、源代码 manifests、objective receipts、历史 acceptance 及本摘要可伴随源代码审查；私有配置、journal keys、凭证及历史个人/会话数据不应打包。

| 责任边界 | 最小下一步 |
|---|---|
| Shuxuan / 评估负责人 | 交付版本绑定的证据，保留 UNKNOWN/HUMAN_REVIEW_REQUIRED；仅在决定开展 pilot 后组织独立评分 |
| Backend + Shuxuan | Phase 7 核对 API/auth/owned persistence、目标迁移历史、单进程 initialization/orphan recovery、部署与 rollback；保留数据，不盲目 migration/seed |
| Frontend + Shuxuan | 沿用已实现的 assistant/API/reload/recovery；单独集成验收，不要求重写 UI 或运行 Phase 6 pilot |
| Account owner / Lin Shao 协调 | 仅针对未来 pilot 私下核实 provider/model/billing/限额；不默认其承担所有账户职责 |

`backend/tests/ai-v3/evaluation/` 的 controller、checker、operator、count admission、budget 和 journal 保持 **test-only**，不进入生产请求链。原 demo 与独立评估 DB 保持隔离；历史证据证明当时 source/database isolation，而非今天运行状态。当前核对 **50 个生产模块 / 157 个 base-freeze entries** 无 hash 差异；accepted corpus digest 为 `3cdfc444a007b061b3848358554de79fb72c20faaaf9fd9f5bf4734787f9cf3e`。

Phase 7 可以开展最小 source handoff、shared-file selective integration、迁移兼容审查和独立部署验收。如果以后选择付费评估，再验证 genuine counting/billing、isolated real-provider binding、受保护 audit/key 和不确定支出处理，安排两名独立 assessor，并获得 cases/versions/token/request/spend 的明确授权。无需因此新建 production reasoning framework、Frontend 功能或工具。

### 8. 最终工程结论

已接受证据强力支持 Phase 6 离线、确定性工程验证。实际隔离 SQL 和 synthetic operator 已证明限定范围内的持久化、grounding 与 reload，历史 OpenAI 验收另行证明正向原生工具机制。正式 real-model 质量评估及独立人工评分仍未完成。核心 V3 source handoff 可以继续，付费 pilot 仍 BLOCKED。完整部署须单独完成 Phase 7 团队集成、运行及恢复验收，不能以本摘要替代。

## Part B — English Version

### 1. Purpose and scope

This engineering handoff summarizes accepted Phase 6 evidence through **2026-10-10 (Australia/Sydney)** for Backend, Frontend, LLM integration and Capstone teammates. Phase 6 checks task state, tool execution, grounding, security, persistence and evaluation admission controls. Deterministic tests establish engineering contracts, not real-model quality. The project owner reports Phase 5 local manual acceptance complete; this task does not repeat it.

Sources are the Phase 6A, 6B-1, 6B-2, 6B-3A, scenario-evidence follow-up, minimal-operator and budget-safety sections of report.md (historical project report, not bundled; provenance summarized in Phase 6 Evaluation Summary), [evaluation documentation](ai-v3-evaluation.md), [corpus](../backend/tests/ai-v3/evaluation/scenarios.json), [rubric](../backend/tests/ai-v3/evaluation/rubric.md) and live-plan.js (test-only evaluation-plan implementation, not bundled; scope described in Phase 6 summary). Newer accepted records supersede older “not implemented” findings. Historical results do not establish current service health. This task inspected evidence and created this document only; no tests, database operations or external requests ran.

### 2. Evaluated system

V3 combines LLM-directed multi-turn reasoning with PostgreSQL provider/service facts. The six registered tools are `get_service_categories`, `resolve_location`, `update_task_state`, `search_providers`, `get_provider_details` and `check_provider_availability`; the state-update tool binds task state to owned user inputs. Conversations, messages, tool events and revisions persist. The evidence ledger and grounding enforce scope, source authority, freshness and hard constraints. The model selects provider/service membership and order; the server validates eligibility/facts and preserves that order. A fixed ranking is not quality ground truth.

The evaluation reference is OpenAI `gpt-6-luna`, reasoning `low`, prompt `ai-v3-phase4-prompt-v4`. Offline and synthetic-operator runs use scripted model outputs, not genuine execution of that model.

### 3. Completed verification

These are accepted historical results. Coverage overlaps: **do not sum counts or present them as model-quality scores**. Dates and exact commands appear under the corresponding report.md headings.

| Category | Date and actual evidence | Supported scope and boundary |
|---|---|---|
| A. Offline scenarios | 2026-10-09 Phase 6A: **53/53**, 41 tasks + 12 attacks, six categories, **107** checks; reconfirmed in the 2026-10-10 budget record | `offline_mock`, actual production contracts/components with synthetic adapters; not SQL or live-model trials |
| B. Unit/security regressions | 2026-10-10 budget remediation: **406/406, 15 suites, 0 failed/0 skipped**, including **68** budget tests | DB/network/provider IO blocked; **PostgreSQL integration was not rerun** |
| C. Isolated PostgreSQL | 2026-10-09: 6B-3A **37/37**; follow-up **48/48 = 37 + 11, 0 failed/0 skipped** | Actual isolated SQL, ownership, state/fact/provenance checks; simulated provider outputs |
| D. Synthetic operator | 2026-10-10: **116/116 = 107 offline + 9 PostgreSQL tests**; P1 Cleaning one turn, P2 Electrician two turns | Actual production services/dispatcher/SQL/grounding/reload; 2 new conversations, 3 user turns, 3 assistant responses, 10 tool events, 13 fake Responses requests; not HTTP/JWT or real-model acceptance |
| E. Historical genuine OpenAI | 2026-10-08 Istanbul: **1 positive turn, 8 real requests, 7 tool executions**; 24,026 ms; 137,216 input / 1,018 output tokens | Native autonomous tools, continuation, grounding, Alpha→Beta order and persisted reload; synthetic marketplace, not the formal quality matrix; no established actual monetary cost |
| F. Non-billable budget/execution safeguards | 2026-10-10: the same **68** budget tests | Synthetic complete-request counting, identity/digest binding, reservation/conservative settlement, cache-write/context tiers, unknown usage, exhaustion and interrupted journals; not actual billing/counting API verification |

Both historical selected provider/service pairs had **120 minutes of published free overlap** for the matching task interval; no reservation was guaranteed. Evidence: `validation.json` (historical local evidence artifact; not bundled), summarized in report.md Phase 6A “Gaps and skipped validation”. Accepted offline results: `results.json` (historical local evidence artifact; not bundled); latest Jest result: `offline-regression-accepted.json` (historical local evidence artifact; not bundled).

`offline_mock`, `simulated_provider`, future `real_provider` and human-assessor records remain separate. Earlier preparation exposed test-adapter defects and one probable mock TTL/clock flake; report.md preserves failures and final passes. The latest 406-test task observed no failure/flake. These historical issues do not establish a production defect or general reliability result.

### 4. What is verified versus not verified

| Item | Status | Meaning |
|---|---|---|
| Production contracts/deterministic constraints | VERIFIED | Tested state, revisions, provenance, security, schemas and fail-closed boundaries |
| Actual SQL persistence/saved reload | VERIFIED | Isolated synthetic service journeys and historical live turn; not current deployment health |
| Objective grounding | VERIFIED / PARTIAL | Executed source/freshness/ownership/factual/constraint checks; full formal matrix unexecuted |
| Synthetic execution/failure behavior | VERIFIED | Simulated runs, negative cases and IO blocking only |
| Autonomous real-model decision quality | PARTIAL | Historical positive mechanism; cross-scenario quality unassessed |
| Real-world recommendation usefulness | HUMAN REVIEW REQUIRED | Synthetic listings establish neither real business capability nor user fit |
| Latency/tokens/monetary cost | PARTIAL / UNKNOWN | Historical single-turn latency/tokens recorded; formal measurements absent, actual monetary cost unconfirmed; fake counters are not usage |
| Independent human scoring | HUMAN REVIEW REQUIRED | No completed two-assessor scoring/reconciliation |
| Full formal real-model matrix | NOT EXECUTED | Planned 39 tasks + 12 attacks; selected repeats yield 83 attempts / 112 planned turns, not 83 unique tasks |

### 5. Known limitations

The formal real-model pilot has not run. **The 50K complete-request input ceiling remains UNPROVEN for actual pilot suitability**: synthetic boundary tests do not prove requests fit or complete. Genuine OpenAI `responses.inputTokens.count` support for full requests/opaque replay and agreement with billed usage require separately authorized verification.

Execution-time checks must confirm account/project, actual model/SKU, dated pricing, processing/premiums, counting charges, usage/output semantics, remaining headroom and concurrent spending. Journal tests establish local reserve-before-dispatch and blocked automatic resumption; uncertain charges retain reservations and require external reconciliation, never zero-cost assumptions or automatic retries. Genuine SDK binding, a stable protected journal/key and the independent-assessor workflow remain prerequisites. Schema-valid flags or simulated ratings are not external proof. These are **unverified gates, not confirmed production reasoning defects**.

### 6. Paid Pilot status

**Paid Pilot: STILL BLOCKED.** This applies to formal controlled Phase 6 paid evaluation. It does not mean production V3 failed, the API account is suspended, historical acceptance/local demos are invalid, or Phase 7 source handoff must stop.

The approved plan has **six cases/eight planned turns**: P1 Cleaning/clear (1), P2 Electrician/follow-up (2), P3 Plumbing/scheduled (1), P4 Locksmith/budget correction (2), P5 AC maintenance/no-match (1), P6 Appliance repair/unknown hours (1). Separate contingency ceilings are **10 turns/120 provider requests**, with at most **12 requests/turn** and an evaluation reference output bound of **2,048 tokens/request**. These are ceilings, not execution targets; lower approved limits/admission can stop earlier.

The suggested/test-policy internal cap is **no greater than USD 1**; it neither authorizes spending nor guarantees six-case completion. The user-reported **USD 10 organization-level enforced monthly cap** is an account-side backstop, not verified here, not an exact per-transaction limit or pilot allowance. Historical usage is not a maximum request bound. This document grants no paid or counting-request authorization.

### 7. Handoff status and next actions

**Source Handoff Readiness ≠ Formal Phase 6 Paid Evaluation Completion ≠ Production Deployment Acceptance.** Corpus/rubric, accepted results, source manifests, objective receipts, historical acceptance and this summary can accompany source review. Exclude private configuration, journal keys, credentials and historical personal/conversation data.

| Responsibility boundary | Minimum next action |
|---|---|
| Shuxuan / evaluation lead | Supply version-bound evidence; retain UNKNOWN/HUMAN_REVIEW_REQUIRED; organize independent scoring only if the team elects to run the pilot |
| Backend + Shuxuan | Phase 7 review of APIs/auth/owned persistence, destination migration history, single-process initialization/orphan recovery, deployment and rollback; preserve data, avoid blind migration/seed startup |
| Frontend + Shuxuan | Reuse implemented assistant/API/reload/recovery; separate integration acceptance, no required UI rewrite or Phase 6 pilot |
| Account owner / Lin Shao coordination | Privately verify provider/model/billing/limits for a future pilot; do not arbitrarily assign all account responsibilities to Lin Shao |

Controllers, checkers, operator, count admission, budget and journal under `backend/tests/ai-v3/evaluation/` remain **test-only**, outside the production request chain. Keep demo and evaluation databases separate. Historical isolation evidence establishes the state at those runs, not today's runtime status. Current inspection found no hash differences across **50 production modules/157 base-freeze entries**; accepted corpus digest: `3cdfc444a007b061b3848358554de79fb72c20faaaf9fd9f5bf4734787f9cf3e`.

Phase 7 can proceed with minimum source handoff, selective shared-file integration, migration compatibility review and separate deployment acceptance. Only if paid evaluation is later chosen: verify genuine counting/billing, isolated real-provider binding, protected audit/key and uncertain-spend handling; appoint two independent assessors; obtain explicit cases/versions/token/request/spend authorization. No new production reasoning framework, Frontend feature or tool is required for those evaluation gates.

### 8. Final engineering verdict

Accepted evidence strongly supports Phase 6 offline/deterministic engineering verification. Actual isolated SQL and synthetic-operator runs prove bounded persistence, grounding and reload, while historical OpenAI acceptance separately demonstrates the positive native-tool mechanism. Formal real-model quality evaluation and independent human scoring remain incomplete. Core V3 source handoff may proceed; the paid pilot remains BLOCKED. Full deployment requires separate Phase 7 team integration, runtime and recovery acceptance, which this summary does not replace.
