# 成员3交付包说明

这个目录不是另起一套数据库，而是基于组员当前已经实现并通过测试的 PostgreSQL Database V1 做 Member 3 的 Provider 部分收口。

## 文件

- `member3_provider_final.md`
  - 可直接用于组内文档/汇报的英文最终稿。
  - 包含 Provider Persona、Provider Journey、Provider Data Model、土耳其市场依据、交接与未决问题。

- `provider_data_model.json`
  - 机器可读 Provider Data Model。
  - 明确哪些字段/实体已经存在，哪些是 proposed extension。
  - 可给 Backend / Frontend / AI 组员作为字段合同参考。

- `provider_journey.json`
  - 机器可读 Provider Journey。
  - 每个阶段映射到实际数据库表及当前实现状态。

- `provider_erd_current.mmd`
  - 只画当前真实 Database V1 中与 Provider 强相关的 Mermaid ERD。

- `provider_erd_target.mmd`
  - 在当前结构上加入 `provider_credentials`、`provider_portfolio_items`、`profile_image_url` 的目标 ERD。
  - Proposed，不代表仓库已经实现。

- `008_provider_profile_extensions_PROPOSAL.sql`
  - 数据库扩展提案，不要直接声称“已经完成/已经跑过”。
  - 只补客户明确要求但当前数据库缺少的 credential/certificate、portfolio、profile image 数据基础。
  - 合并前必须让 Database/Backend 负责人 review，并按仓库迁移编号调整。

- `provider_gap_matrix.csv`
  - 客户 Week 2 Provider 字段与当前 Database V1 的覆盖矩阵。

## 最重要的结论

当前组员做的 Database V1 已经覆盖 Member 3 大部分 Provider Data Model：Provider、Service、Category、Service Area、Availability、Rating、Reviews、Quote、Booking 都已经存在。

真正明确缺失的核心只有：

1. Provider credentials / certificates 数据表；
2. Provider portfolio/media 数据表；
3. Provider profile image reference。

Pricing 目前不要贸然改。当前 `services.price_minor` + `quotes.amount_minor` 已经可以支撑 quotation-first MVP；等客户确认 fixed / starting-from / hourly / quote-only 之后再扩展 pricing semantics。

当前 HTML prototype 主要是 customer-side，已经有 Pro Profile、Quote Comparison、Booking 等页面，但没有完整 Provider onboarding/dashboard，因此 Member 3 的 Provider Journey 应直接交给 UI/UX 负责人补 Provider-side screens。
