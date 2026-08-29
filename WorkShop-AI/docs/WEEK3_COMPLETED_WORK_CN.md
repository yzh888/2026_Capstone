# WorkShop AI Week 3 已完成任务说明

本文根据当前已经实现并验证的仓库内容整理，用于向组员说明我独立完成的 WorkShop AI Week 3 工作。文中只记录已经存在的代码、数据库、测试和文档，不把后续周次的功能描述为已完成。

## 1. 本周总体目标

Week 3 的重点是为 WorkShop AI 本地服务市场建立可以继续开发的后端基础，主要包括：

- Backend API V1
- Database V1
- Authentication System
- Customer Account System
- Provider Account System

当前成果覆盖了用户注册登录、账号资料、服务商资料、市场基础数据以及服务请求到报价、预约的 REST 流程。AI、真实支付、实时通信等后续阶段功能没有提前实现。

## 2. 从零搭建 Backend 项目

后端项目从零建立，当前仓库实际使用的技术包括：

- Node.js 和 JavaScript
- Express.js
- PostgreSQL
- `/api/v1` 版本化 REST API
- JWT access token 和 refresh token
- Argon2id 密码哈希
- Zod 请求校验
- Jest 和 Supertest 自动化测试
- Docker 与 Docker Compose 本地数据库环境

项目采用容易理解的分层结构：

- `routes`：声明 URL、HTTP 方法以及认证和角色要求
- `controllers`：接收 HTTP 请求并组织响应
- `services`：处理业务规则、状态流转和所有权判断
- `repositories`：执行参数化 PostgreSQL 查询
- `middleware`：处理认证、RBAC、请求校验、404 和统一错误响应
- `validators`：用 Zod 定义请求体、路径参数和查询参数规则
- `config`：集中管理环境变量和数据库连接
- `tests`：保存 API、认证、数据库和安全回归测试

这种结构把 HTTP、业务规则和 SQL 分开，组员后续增加模块时可以快速找到修改位置，也能降低多人协作时互相影响的范围。

## 3. Database V1

Database V1 已经在本地 PostgreSQL 中实际执行和验证，并不只是概念设计。

- 数据库名称：`workshop_ai`
- PostgreSQL 版本：`16.15`
- 已应用迁移：`7`
- 待应用迁移：`0`
- Seed 状态：执行成功，并且可以重复运行

迁移文件如下：

1. `001_foundation.sql`：启用 UUID 基础能力并建立通用 `updated_at` 函数
2. `002_identity_and_auth.sql`：用户、角色、认证账号和 refresh token
3. `003_marketplace.sql`：服务商、分类、地点、服务范围、服务和可用时间
4. `004_requests_quotes_bookings.sql`：服务请求、报价和预约
5. `005_communication_and_support.sql`：会话、消息、评价、支付记录、通知和收藏
6. `006_ai_data_foundation.sql`：用户行为和推荐结果日志的数据基础
7. `007_indexes_and_integrity.sql`：索引、更新时间触发器和跨表完整性校验

Seed 文件 `001_roles_and_categories.sql` 会安全地写入 `customer`、`provider`、`admin` 三种基础角色和六个初始服务分类。迁移工具会记录文件的 SHA-256 校验值，并检查迁移顺序、历史缺口和迁移文件是否被修改。

## 4. 数据库模块设计

当前数据库共有 23 张表，其中 22 张是业务表，另外 1 张 `schema_migrations` 用于记录迁移状态。

### Identity / Authentication

- `users`
- `roles`
- `user_roles`
- `auth_accounts`
- `refresh_tokens`

`users` 只保存账号身份和安全的个人资料。密码或 OAuth 身份放在 `auth_accounts`，角色通过 `users -> user_roles -> roles` 的多对多关系分配。

### Provider / Marketplace

- `providers`
- `categories`
- `services`
- `locations`
- `provider_service_areas`
- `availability`

一个普通用户可以扩展为一个 provider。Provider 可以发布 service、设置 availability，并通过 `provider_service_areas` 关联 location 和服务半径。

### Customer Request / Transaction

- `service_requests`
- `quotes`
- `bookings`

核心关系是：`Customer -> Service Request -> Quote -> Booking`。客户创建服务请求，服务商提供报价，客户接受报价后才能创建预约。预约中的客户、服务商、服务、金额和币种会与请求及已接受报价进行一致性校验。

### Communication / Support

- `conversations`
- `messages`
- `reviews`
- `payments`
- `notifications`
- `favorites`

主要关系包括 `Conversation -> Messages` 和 `Booking -> Review`。会话参与者、消息发送者、预约评价人与被评价服务商都通过服务层和数据库触发器进行一致性检查。`payments` 当前只是内部 mock lifecycle 数据记录，不处理真实资金。

### AI Data Foundation

- `user_interactions`
- `recommendation_logs`

这两张表只为以后记录用户行为和推荐结果提供数据结构。Week 3 没有推荐算法、模型调用、embedding 或向量搜索。

### Technical Migration Table

- `schema_migrations`

该表由迁移工具使用，保存已应用迁移的文件名、校验值和应用时间，不属于业务实体。

## 5. 组员新增数据库需求的实现情况

### 已实现的数据基础

以下组员提出的需求已经进入实际数据库结构和对应后端逻辑：

- `auth_accounts` 支持 `password`、`google`、`apple` 三种认证方式的数据架构
- `service_requests.raw_query` 原样保存用户输入
- 服务请求的 `description`、预算范围、偏好开始/结束时间和 `urgency`
- 服务的 `description` 和 `skills` 标签数组
- Provider 的 `profile_description` 和 `experience_years`
- Provider 地理服务范围和 `radius_km`
- 评价文字 `review_text`
- 总体、服务质量、沟通、价格满意度、准时性五个评分维度
- `user_interactions` 用户行为日志
- `recommendation_logs` 推荐结果日志结构
- 文档中保留了未来增加 pgvector/embedding 数据结构的兼容路径

### 尚未实现的 AI 功能

目前只有数据基础，没有实现 AI 推荐、自然语言解析、embedding 生成或 pgvector 查询。`recommendation_logs` 在 Week 3 不会被推荐引擎写入，测试也确认没有产生虚假的推荐结果。

## 6. Authentication System

当前已经实现的认证端点包括：

- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`

注册时，系统会在一个事务中创建 `users`、Argon2id 密码认证账号、默认 `customer` 角色和 refresh token 记录。明文密码不会保存，`password_hash` 只存在于 `auth_accounts`，不会存入 `users`，也不会通过 API 返回。

登录成功后返回短期 JWT access token 和 refresh token。Access token 会检查算法、签发者、受众、token 类型、用户 ID、角色和有效期。Refresh token 在数据库中只保存 SHA-256 哈希；刷新成功后旧 token 会被撤销并替换，登出也会撤销相应 token。

## 7. RBAC 权限控制

当前角色包括：

- `customer`
- `provider`
- `admin`

角色关系通过 `users -> user_roles -> roles` 实现，因此一个用户可以同时拥有 customer 和 provider 角色。用户创建 provider profile 后，需要刷新 token 或重新登录，新的 access token 才会包含 provider 角色。

API 对认证和权限错误作了区分：

- `401 Unauthorized`：没有提供有效认证，或 token 无效/已过期
- `403 Forbidden`：已经认证，但角色或资源所有权不允许当前操作

除角色检查外，服务商资料、服务、服务请求、报价、预约、收藏、会话/消息、评价、通知、服务范围和 availability 等资源都包含相应的所有权或参与者检查。部分敏感资源会用 `404` 隐藏不属于当前用户的记录，减少资源枚举风险。

## 8. Customer Account System

客户当前可以通过以下端点管理自己的账号资料：

- `GET /api/v1/users/me`
- `PATCH /api/v1/users/me`

可更新字段只限于 `displayName` 和 `phone`。请求校验采用严格字段列表，用户不能通过该接口直接修改 email、角色、账号状态、密码或其他系统管理字段，从而避免 mass assignment。

注册时用户会获得默认 customer 角色。Customer 还可以在对应权限范围内创建服务请求、管理收藏、接受/拒绝报价、创建预约、发起会话以及在预约完成后提交评价。

## 9. Provider Account System

Provider Account System 已实现：

- `POST /api/v1/providers`：为当前用户创建 provider profile
- `GET /api/v1/providers/:id`：读取公开 provider profile
- `PATCH /api/v1/providers/:id`：更新自己的 provider profile；admin 架构支持必要的管理覆盖

Provider 是普通用户账号的扩展，不重复保存 email、phone 或密码。当前 provider 专属字段包括：

- `business_name`
- `profile_description`
- `experience_years`
- `verification_status`
- `rating_average`
- `rating_count`

一个 user 最多只能拥有一个 provider profile。更新资料、服务、服务范围和 availability 时都会验证 provider 所有权，不能修改其他服务商的数据。

## 10. Backend API V1

当前 Backend API V1 共实现并记录了 55 个端点，统一放在 `/api/v1` 下。主要模块包括：

- Authentication
- Users
- Providers
- Categories
- Services
- Locations
- Provider Service Areas
- Availability
- Service Requests
- Quotes
- Bookings
- Favorites
- Conversations 和 Messages
- Reviews
- Payments 数据基础
- Notifications

API 已经支持从账号、provider profile、服务列表，到客户请求、服务商报价、客户接受报价和建立预约的基础流程。消息目前是 REST 持久化，支付目前是 mock lifecycle 记录，通知目前是数据库内记录。

完整的端点、请求字段、权限、状态流转和响应说明请查看 `docs/week3-api.md`。

## 11. API Validation 和安全性

当前实现的主要安全和校验措施包括：

- 使用 Zod 校验 request body、path params 和 query params
- 校验客户端提交的 UUID
- 金额使用整数 minor units，并检查非负或正数规则
- 校验真实日历日期、ISO 时间、时间顺序和 IANA 时区
- 对角色、服务、请求、报价和预约状态使用 allow-list
- 对分页的 `page` 和 `limit` 设置范围
- PostgreSQL 查询使用 `$1`、`$2` 等参数，不拼接用户输入值
- 统一错误处理中间件提供一致的 JSON 错误格式
- 未预期的 `500` 错误不会向客户端泄露 PostgreSQL 错误代码、约束名称或详细信息
- JWT 中间件验证 token 的必要 claims
- 业务服务层执行角色和资源所有权检查
- Active service 可以公开读取；draft、inactive、archived service 只允许对应 provider owner 或 admin 查看
- Repository 更新操作使用明确字段映射，避免客户端直接控制数据库列

这些控制符合当前大学项目 MVP 的范围，但不代表已经加入大型企业系统的全部安全设施。

## 12. 自动化测试

最终验证结果为：

```text
Test Suites: 5 passed, 5 total
Tests:       59 passed, 59 total
Failed:      0
```

测试文件及主要覆盖范围包括：

- `backend-api-v1.integration.test.js`：市场模块完整集成流程、RBAC、所有权和安全边界
- `auth-accounts.integration.test.js`：注册、登录、Argon2、JWT、refresh rotation、logout、账号和 provider profile
- `health.test.js`：健康检查和统一 404
- `database-static.test.js`：迁移、ERD、seed、表、FK、索引、函数和触发器一致性
- `error-handler.test.js`：确认服务器错误不会泄露原始数据库错误信息

PostgreSQL 集成测试会创建独立临时 schema，应用仓库中的 7 个真实迁移和真实 seed，然后在测试结束后只删除该临时 schema。因此测试验证的是实际数据库结构，而不是简单的 mock 数据库。

## 13. 文档成果

- `docs/week3-erd.md`：实际 Database V1 的 Mermaid ERD 和关系说明
- `docs/week3-api.md`：完整 API 端点、字段、权限、状态流转和边界说明
- `docs/week3-database-dictionary.md`：23 张表的用途、主键、关键字段、外键和约束说明
- `docs/WEEK3_COMPLETION_CHECKLIST.md`：Week 3 每项要求的状态、实现证据和测试证据
- `docs/week3-database-plan.md`：数据库设计原则、删除策略、索引、迁移顺序和未来 pgvector 路径
- `README.md`：从零安装、环境配置、Docker、迁移、seed、运行 API 和测试的操作说明
- `AGENTS.md`：项目范围、技术方向、安全要求和协作规则

这些文档与当前迁移、API 和测试保持一致，可以作为组员继续开发和老师检查 Week 3 成果的入口。

## 后续阶段 / 有意暂缓的功能

以下功能属于后续项目周次，因此当前没有实现：

- AI provider recommendation
- natural-language AI parsing
- embeddings
- pgvector vector search
- AI pricing
- chatbot
- AI review analysis
- fake review detection
- real payment gateway integration
- WebSocket real-time messaging
- SMS / email / push infrastructure
- large admin dashboard

当前仓库只在必要位置保留了数据基础或扩展路径，不会伪装成已经完成上述产品功能。

## 15. Google / Apple Sign-In 状态

- Google Sign-In：`PENDING EXTERNAL CREDENTIALS`
- Apple Sign-In：`PENDING EXTERNAL CREDENTIALS`

`auth_accounts` 已经支持 `google` 和 `apple` provider 类型，环境示例也预留了未来 OAuth 配置。但是目前没有真实 Google/Apple client credentials，因此没有 OAuth API 端点，也没有使用假凭证或模拟“登录成功”。拿到有效外部凭证后，组员可以基于现有认证数据模型继续集成。

## 16. 最终成果总结

我已经独立完成 WorkShop AI Week 3 的后端基础：从零搭建 Node.js/Express 分层项目，使 PostgreSQL Database V1 在 `workshop_ai` 数据库中实际运行，完成密码认证、JWT、refresh token、RBAC、客户账号、服务商账号和 Backend API V1。当前 7 个迁移全部已应用、0 个待处理，5 个测试套件中的 59/59 个测试全部通过。后续组员可以在现有数据库约束、API 分层、权限控制、测试和文档基础上继续开发后续周次功能。
