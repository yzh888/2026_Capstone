# 成员3 Provider V2.0 交付包说明

这版是在 V1 基础上做 **Turkey-localised V2.0**，不是另起一套数据库，也没有声称已经修改鲁哥当前跑通的 Database V1。

## 最重要的原则

- `provider_erd_current.mmd`：保持原样，代表当前真实已实现数据库。
- `provider_erd_target.mmd`：V2 目标结构，新增内容全部是 proposed。
- `008_provider_profile_extensions_PROPOSAL.sql`：仍然只是 proposal，必须由 Backend/Database 负责人 review 后才可以改成正式 migration。
- SQL/API/JSON 内部 code 使用 ASCII `snake_case`；用户界面显示土耳其语。例如数据库字段 `neighborhood`，前端 label 显示 `Mahalle`。这样既本土化，又避免把 `İ/ı/ş/ğ/ç/ö/ü` 等展示文字直接耦合到代码判断、enum 或 SQL 标识符。

## V2.0 主要新增

### 1. 土耳其 Provider 商业身份

加入：

- `non_merchant` → Tacir/Esnaf Olmayan Hizmet Veren
- `esnaf` → Esnaf
- `tacir` → Tacir
- `entity_type` → individual / legal_entity

新增 proposed 私有表：`provider_business_details`，保存：

- legal/trade/registered brand name
- tax office / tax number
- MERSİS number
- KEP address
- registered/private address reference

这些默认不进入 customer public profile。

### 2. 土耳其地址

当前数据库仍保留：

- `city`
- `district`
- `address`

对于 `country_code = TR`：

- `city` = İl
- `district` = İlçe

V2 proposal 新增：

- neighborhood = Mahalle
- village_or_town = Köy/Belde
- thoroughfare type/name
- site/block
- building_no = Dış Kapı No
- unit_no = İç Kapı No
- postal_code = Posta Kodu
- address_no

服务搜索公开层优先使用 `İl / İlçe / Mahalle + radius`；私人/注册地址的门牌、单元等不要默认公开。

### 3. Mobile-first 表述修正

不再写“土耳其服务商的 primary device 就是 smartphone”。

V2 写成：

> mobile-first design assumption supported by Turkish digital usage and incumbent marketplace behaviour

依据包括：TÜİK 2026 互联网使用率 92.3%、WhatsApp 90.0%，以及 Armut 2026 Provider App/Email 推送和快速报价机制。

## 文件说明

- `member3_provider_final.md`
  - 最终英文说明文档；Provider Persona + Journey + Data Model + V2 修改逻辑。

- `provider_persona.json`
  - V2 结构化 Persona。
  - 明确 market fact / marketplace observation / design assumption。

- `provider_journey.json`
  - V2 Provider Journey。
  - 新增 commercial status、business identity、Turkish address 等 onboarding 阶段。

- `provider_data_model.json`
  - V2 核心字段合同。
  - 区分 current database / proposed extension / public / restricted。

- `provider_erd_current.mmd`
  - 当前真实 DB Provider 子图，**没有改**。

- `provider_erd_target.mmd`
  - V2 目标 ERD：business details、phone verification、Turkey address、credentials、portfolio。

- `008_provider_profile_extensions_PROPOSAL.sql`
  - 给鲁哥 review 的 SQL proposal。
  - 不要直接放进正式 migrations 执行。

- `provider_gap_matrix.csv`
  - Client requirement + Turkey localisation 与当前 DB 的缺口表。

- `turkey_reference_data.json`
  - 给前端/后端/数据库共享的土耳其 label/code 映射。
  - 重点解决“界面要土耳其语，但代码标识符不要乱”的问题。

- `turkey_market_sources.md`
  - 土耳其背调来源、事实、以及每条事实如何影响设计。

- `CHANGELOG_V2.md`
  - V1 → V2 改了什么。

## 给 Backend/Database 负责人看的重点

V2 需要他 review 的主要数据库变化：

1. `provider_business_details` 是否进入下一版 migration；
2. `users.phone_verified_at`；
3. `locations` 是否现在补齐全部 Turkey/NVI 字段，还是 MVP 先补 `neighborhood` 等核心字段；
4. `provider_credentials`；
5. `provider_portfolio_items`；
6. public API 不能返回 tax/MERSİS/KEP/private address/credential document 等 restricted 字段；
7. 正式改库后需要同步 Zod / repository / service / routes / API docs / tests。

## Git 建议

在自己的 `SHUXUAN_ZHANG_AI` 分支里：

- 用 V2 文件覆盖 `docs/member3-provider/` 下同名 V1 文件；
- 新增 `turkey_reference_data.json`、`turkey_market_sources.md`、`CHANGELOG_V2.md`；
- 用 V2 SQL 覆盖 `backend/database/proposals/008_provider_profile_extensions_PROPOSAL.sql`；
- 不要移动到 `backend/database/migrations/`；
- push 后让 Backend/Database 负责人从你的 branch 拉取 review。
