# WorkShop AI Week 3 数据库完整说明

本文以 `backend/database/migrations/` 的实际 SQL 为最高优先级，并结合迁移执行器、Seed、Repository 和 Service 代码说明当前 Database V1。它描述的是已经实现的 PostgreSQL 结构，不是未来设计草案。

## 实际表数量与迁移来源

实际 schema 中共有 **23 张表**：**22 张业务表**由 `002`–`006` 迁移创建，另有 **1 张技术表 `schema_migrations`** 由迁移执行器在运行迁移前创建。因此“23 张表”包含迁移记录表。`001_foundation.sql` 创建扩展和通用函数，`007_indexes_and_integrity.sql` 创建索引、函数与触发器，这两个迁移本身不新增表。

| 创建来源 | 创建的表 | 数量 |
|---|---|---:|
| 迁移执行器 `backend/database/scripts/common.js` | `schema_migrations` | 1 |
| `002_identity_and_auth.sql` | `users`, `roles`, `user_roles`, `auth_accounts`, `refresh_tokens` | 5 |
| `003_marketplace.sql` | `providers`, `categories`, `locations`, `provider_service_areas`, `services`, `availability` | 6 |
| `004_requests_quotes_bookings.sql` | `service_requests`, `quotes`, `bookings` | 3 |
| `005_communication_and_support.sql` | `conversations`, `messages`, `reviews`, `payments`, `notifications`, `favorites` | 6 |
| `006_ai_data_foundation.sql` | `user_interactions`, `recommendation_logs` | 2 |
| **合计** | **23 张表** | **23** |

完整表名依次为：`schema_migrations`, `users`, `roles`, `user_roles`, `auth_accounts`, `refresh_tokens`, `providers`, `categories`, `locations`, `provider_service_areas`, `services`, `availability`, `service_requests`, `quotes`, `bookings`, `conversations`, `messages`, `reviews`, `payments`, `notifications`, `favorites`, `user_interactions`, `recommendation_logs`。

## 通用设计约定

- 主要业务实体使用 `UUID`，默认由 `gen_random_uuid()` 生成，避免依赖单机自增序列，也便于不同服务或环境生成不冲突的 ID。
- 金额使用 `BIGINT` 保存最小货币单位，不使用浮点数。
- 可变业务记录通常使用 `TIMESTAMPTZ` 的 `created_at` / `updated_at`；迁移 `007` 为 13 张可变表安装自动更新时间触发器。
- FK 的删除策略按数据生命周期选择 `CASCADE`、`RESTRICT` 或 `SET NULL`，不使用无差别级联删除。
- PK 与 UNIQUE 约束会由 PostgreSQL 自动建立唯一 B-tree 索引；下面“索引”还会列出迁移 `007` 中显式创建的查询索引。

## 技术表

### Table 1 — schema_migrations

#### 1. 表的作用

记录已经应用的迁移文件、内容校验值和应用时间。迁移器用它判断哪些 SQL 待执行、已执行文件是否被修改，以及迁移历史是否出现缺口。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `filename` | `TEXT` | PK | 否 | 无 | 迁移文件名，例如 `002_identity_and_auth.sql` |
| `checksum` | `CHAR(64)` | — | 否 | 无 | SQL 文件的 SHA-256 十六进制校验值 |
| `applied_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 迁移成功提交的时间 |

#### 3. Primary Key

`filename TEXT PRIMARY KEY`。同一个迁移文件只能登记一次；这里不用 UUID，因为文件名本身就是稳定的迁移身份。

#### 4. Foreign Keys

没有外键。这是迁移工具的独立技术元数据，不属于业务关系图中的业务链路。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- 三个字段均为 `NOT NULL`。
- `schema_migrations_filename_check` 要求文件名符合三位数字前缀加小写蛇形名称的 `.sql` 格式。
- `schema_migrations_checksum_check` 要求校验值为 64 位小写十六进制字符。

#### 6. Indexes

只有 PK 自动索引，没有迁移 `007` 的额外显式索引。迁移状态按 `filename` 查询和排序，PK 已足够。

#### 7. 与其他表的关系

没有 FK 关系。它记录“迁移文件”，而不是用户、服务或交易实体。

#### 8. 业务逻辑示例

运行 `npm run db:migrate` 时，迁移器先读取该表；如果 `007_indexes_and_integrity.sql` 已登记且 checksum 一致，就不会重复执行。

#### 9. 为什么不把它合并到其他表

迁移历史属于部署基础设施，必须独立于业务数据，否则业务表故障或清理可能破坏迁移状态。

## A. 用户与身份认证

### Table 2 — users

#### 1. 表的作用

保存所有账号共用的身份和安全个人资料，是 customer、provider 和 admin 的基础用户实体。密码不会保存在这里。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | 用户 ID |
| `email` | `VARCHAR(320)` | UK | 否 | 无 | 规范化后的登录邮箱 |
| `phone` | `VARCHAR(32)` | UK | 是 | `NULL` | 可选电话号码 |
| `display_name` | `VARCHAR(120)` | — | 否 | 无 | 展示名称 |
| `account_status` | `VARCHAR(20)` | — | 否 | `'active'` | 账号生命周期状态 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`。UUID 可作为跨 API、测试 schema 和未来分布式组件都稳定的公开实体标识。

#### 4. Foreign Keys

本表没有外键；它被 `user_roles`、`auth_accounts`、`providers` 以及多张交易/支持表引用。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `users_email_unique`：`email` 唯一。
- `users_phone_unique`：非空 `phone` 唯一；PostgreSQL 允许多个 `NULL`。
- `users_email_normalized_check`：邮箱必须是去除两端空格的小写非空值。
- `users_phone_nonempty_check`、`users_display_name_nonempty_check`：已提供文本不得为空白。
- `users_account_status_check`：只允许 `pending`, `active`, `suspended`, `closed`。

#### 6. Indexes

- PK、`email` UK、`phone` UK 的自动唯一索引支持按 ID、邮箱登录和电话唯一性检查。
- `idx_users_account_status(account_status)` 支持按账号状态筛选。

#### 7. 与其他表的关系

- `users 1:N user_roles`
- `users 1:N auth_accounts`
- `users 1:0..1 providers`，因为 `providers.user_id` 唯一
- `users 1:N service_requests / bookings / reviews / payments / notifications / messages / favorites`
- `users 1:N user_interactions / recommendation_logs`，但分析表中的用户 FK 可空

#### 8. 业务逻辑示例

Customer 注册后先创建一条 `users`，再创建 password `auth_accounts` 和 customer `user_roles`，但 `users` 本身不接触密码哈希。

#### 9. 为什么不把它合并到其他表

用户身份、登录方式、角色和 provider 业务资料生命周期不同。拆分后一个用户可以有多个登录方式和角色，又不会重复邮箱或密码数据。

### Table 3 — roles

#### 1. 表的作用

定义 RBAC 角色目录。Seed 创建 `customer`、`provider` 和 `admin`，路由中间件使用角色 code 判断访问权限。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | 角色 ID |
| `code` | `VARCHAR(50)` | UK | 否 | 无 | 程序使用的角色代码 |
| `name` | `VARCHAR(100)` | — | 否 | 无 | 角色显示名称 |
| `description` | `TEXT` | — | 是 | `NULL` | 角色说明 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |

#### 3. Primary Key

`id UUID PRIMARY KEY`。用户角色关联使用稳定 UUID，而业务授权使用唯一的 `code`。

#### 4. Foreign Keys

没有外键；`user_roles.role_id → roles.id ON DELETE CASCADE` 引用本表。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `roles_code_unique`：角色 code 唯一。
- `roles_code_format_check`：code 必须为小写字母开头的小写字母/数字/下划线格式。
- `roles_name_nonempty_check`：名称不得为空白。

#### 6. Indexes

PK 与 `code` UK 自动索引；没有额外显式索引。按 code 分配角色已由唯一索引覆盖。

#### 7. 与其他表的关系

`roles 1:N user_roles`；结合 `users 1:N user_roles` 构成 `users N:M roles`。

#### 8. 业务逻辑示例

创建 provider profile 后，服务层查找 `roles.code='provider'`，再向 `user_roles` 写入关联。

#### 9. 为什么不把它合并到其他表

角色是可复用权限分类。独立表避免在每个 user 上复制角色描述，也允许一个用户拥有多个角色。

### Table 4 — user_roles

#### 1. 表的作用

作为 users 与 roles 的桥接表，实现多角色账号和 RBAC 分配。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `user_id` | `UUID` | PK, FK | 否 | 无 | 被分配角色的用户 |
| `role_id` | `UUID` | PK, FK | 否 | 无 | 分配的角色 |
| `assigned_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 分配时间 |

#### 3. Primary Key

`PRIMARY KEY (user_id, role_id)`。复合主键直接保证同一用户不会重复拥有同一角色，因此不需要额外 `id`。

#### 4. Foreign Keys

- `user_id → users.id ON DELETE CASCADE`：用户删除时移除其角色关联。
- `role_id → roles.id ON DELETE CASCADE`：角色删除时移除对应关联。

#### 5. UNIQUE / CHECK / NOT NULL constraints

两个 FK 均 `NOT NULL`；复合 PK 同时提供组合唯一性。没有额外 CHECK。

#### 6. Indexes

- 复合 PK 自动索引 `(user_id, role_id)`，适合查询某用户的全部角色。
- `idx_user_roles_role(role_id)` 支持反向查询某角色下的用户，并覆盖 FK 查询路径。

#### 7. 与其他表的关系

- `users 1:N user_roles`
- `roles 1:N user_roles`
- 通过本表形成 `users N:M roles`

#### 8. 业务逻辑示例

同一账号注册后拥有 customer 关联，建立 provider profile 后再增加 provider 关联，无需覆盖原角色。

#### 9. 为什么不把它合并到其他表

若把单个 `role` 字段放入 `users`，就无法自然支持同时是 customer 和 provider 的账号，也会增加角色扩展成本。

### Table 5 — auth_accounts

#### 1. 表的作用

保存用户的具体认证方式，将安全凭证与用户个人资料分离。数据模型支持 password、Google 和 Apple 三种 provider，但 Week 3 只实现 password 登录流程。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | 认证账号 ID |
| `user_id` | `UUID` | FK, 组合 UK | 否 | 无 | 所属用户 |
| `provider` | `VARCHAR(20)` | 组合 UK | 否 | 无 | `password` / `google` / `apple` |
| `provider_user_id` | `VARCHAR(255)` | 组合 UK | 是 | `NULL` | OAuth provider 的外部用户 ID |
| `password_hash` | `TEXT` | — | 是 | `NULL` | password 方式的 Argon2 哈希 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`。Refresh token 通过独立 auth account ID 关联到具体登录方式。

#### 4. Foreign Keys

- `user_id → users.id ON DELETE CASCADE`：用户删除后，其登录凭证一并删除。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `auth_accounts_user_provider_unique(user_id, provider)`：每个用户每种登录方式最多一条。
- `auth_accounts_external_identity_unique(provider, provider_user_id)`：同一 OAuth 身份不能关联多个本地用户。
- `auth_accounts_provider_check`：provider 只能为 `password`, `google`, `apple`。
- `auth_accounts_credentials_check`：password 行必须有 `$argon2...` 哈希且无外部 ID；Google/Apple 行必须有非空外部 ID且无密码哈希。
- `user_id`、`provider` 和时间字段为 `NOT NULL`。

#### 6. Indexes

PK 与两个组合 UNIQUE 的自动唯一索引；没有额外显式索引。它们已覆盖按用户/provider 和外部身份查找账号的核心查询。

#### 7. 与其他表的关系

- `users 1:N auth_accounts`
- `auth_accounts 1:N refresh_tokens`

#### 8. 业务逻辑示例

用户用邮箱密码注册时会创建 `provider='password'` 的 auth account；未来接入 Google 后，可以为同一 user 再增加一条 `provider='google'` 的记录。

#### 9. 为什么不把它合并到其他表

分离后 `users` 不保存密码，并且一个用户可以绑定多种登录方式；password 与 OAuth 的互斥字段也能通过专门 CHECK 明确约束。

### Table 6 — refresh_tokens

#### 1. 表的作用

保存 refresh token 的哈希、有效期、撤销时间和轮换链路，支持 JWT 会话刷新、旧 token 重放拒绝和登出撤销。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Token 的 JWT `jti` |
| `auth_account_id` | `UUID` | FK | 否 | 无 | 签发该 token 的认证账号 |
| `token_hash` | `TEXT` | UK | 否 | 无 | Refresh token 的 SHA-256 哈希 |
| `replaced_by_token_id` | `UUID` | FK, UK | 是 | `NULL` | 轮换后替代它的新 token |
| `expires_at` | `TIMESTAMPTZ` | — | 否 | 无 | 过期时间 |
| `revoked_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 撤销时间 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，同时被写入 JWT `jti`，使签名 token 与数据库记录可以精确匹配。

#### 4. Foreign Keys

- `auth_account_id → auth_accounts.id ON DELETE CASCADE`：认证账号删除时清理其会话 token。
- `replaced_by_token_id → refresh_tokens.id ON DELETE SET NULL`：自引用记录轮换链；替代 token 删除后保留旧记录但清空链接。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `refresh_tokens_token_hash_unique`：哈希唯一。
- `refresh_tokens_replacement_unique`：一个新 token 最多作为一个旧 token 的直接替代。
- `refresh_tokens_expiry_check`：过期时间晚于创建时间。
- `refresh_tokens_revocation_check`：撤销时间不得早于创建时间。
- `refresh_tokens_not_self_replaced_check`：token 不能指向自身。
- `token_hash` 不得为空白；关键签发/过期字段为 `NOT NULL`。

#### 6. Indexes

- PK、`token_hash` UK、`replaced_by_token_id` UK 自动索引。
- `idx_refresh_tokens_active_account(auth_account_id, expires_at) WHERE revoked_at IS NULL` 优化查找某认证账号仍未撤销且在有效期内的 token。

#### 7. 与其他表的关系

- `auth_accounts 1:N refresh_tokens`
- `refresh_tokens 1:0..1 refresh_tokens` 自引用轮换关系

#### 8. 业务逻辑示例

客户端提交有效 refresh token 后，服务锁定旧记录、创建新 token、设置旧记录的 `revoked_at` 和 `replaced_by_token_id`；再次使用旧 token 会被拒绝。

#### 9. 为什么不把它合并到其他表

一个认证账号在不同设备或多次登录中可产生多条 token，且 token 有独立的过期、撤销和轮换生命周期，不能压缩为 `auth_accounts` 的单个字段。

## B. Provider / Marketplace

### Table 7 — providers

#### 1. 表的作用

保存服务商专属的业务资料和评价汇总。Provider 是 user 的可选扩展；普通 customer 无需在此表中有记录。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Provider ID |
| `user_id` | `UUID` | FK, UK | 否 | 无 | 对应的基础用户 |
| `business_name` | `VARCHAR(160)` | — | 否 | 无 | 商户/服务商名称 |
| `profile_description` | `TEXT` | — | 是 | `NULL` | 服务商简介 |
| `experience_years` | `SMALLINT` | — | 否 | `0` | 从业年数 |
| `verification_status` | `VARCHAR(20)` | — | 否 | `'unverified'` | 认证状态 |
| `rating_average` | `NUMERIC(3,2)` | — | 否 | `0` | 总体评分平均值缓存 |
| `rating_count` | `INTEGER` | — | 否 | `0` | 评价数量缓存 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`。市场 API 使用 provider ID，而账号认证仍使用 user ID，从而保持业务身份与登录身份分离。

#### 4. Foreign Keys

- `user_id → users.id ON DELETE RESTRICT`：有 provider 业务历史时禁止直接删除基础用户。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `providers_user_unique(user_id)`：一个 user 最多一个 provider profile。
- `business_name` 不得为空白。
- `experience_years` 必须在 0–100。
- `verification_status` 只能为 `unverified`, `pending`, `verified`, `rejected`, `suspended`。
- `rating_average` 为 0–5，`rating_count >= 0`；0 条评价时平均值必须为 0，有评价时平均值必须在 1–5。

#### 6. Indexes

- PK 和 `user_id` UK 自动索引，支持从 user 快速定位 provider。
- `idx_providers_verification_rating(verification_status, rating_average DESC)` 支持按认证状态和评分排序服务商。

#### 7. 与其他表的关系

- `users 1:0..1 providers`
- `providers 1:N provider_service_areas / services / availability / quotes / bookings / conversations / reviews / favorites`
- 与 `user_interactions`、`recommendation_logs` 是可选的 1:N 分析关系

#### 8. 业务逻辑示例

用户创建 provider profile 后，系统写入 `providers` 并为 user 添加 provider 角色；随后才能创建属于该 provider 的 service。

#### 9. 为什么不把它合并到其他表

只有部分 user 是服务商。分表避免普通客户出现大量无意义的 provider 字段，也防止重复保存邮箱、电话和凭证。

### Table 8 — categories

#### 1. 表的作用

保存服务分类目录，用于组织 service，也可给 service request 添加结构化分类。`parent_id` 允许未来使用层级分类。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | 分类 ID |
| `parent_id` | `UUID` | FK | 是 | `NULL` | 可选父分类 |
| `name` | `VARCHAR(100)` | UK | 否 | 无 | 分类名称 |
| `slug` | `VARCHAR(120)` | UK | 否 | 无 | URL/程序友好标识 |
| `is_active` | `BOOLEAN` | — | 否 | `TRUE` | 是否可用于新数据 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，供 services 和 service_requests 稳定引用；名称变更不会改变关系 ID。

#### 4. Foreign Keys

- `parent_id → categories.id ON DELETE RESTRICT`：自引用父分类；有子分类时不能删除父分类。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `name` 与 `slug` 各自唯一。
- `parent_id` 不能等于本行 `id`。
- `name` 不得为空白。
- `slug` 必须为小写字母/数字及单连字符分段格式。

#### 6. Indexes

- PK、`name` UK、`slug` UK 自动索引。
- `idx_categories_parent(parent_id)` 优化读取某父分类的子分类。
- `idx_categories_active_name(name) WHERE is_active=TRUE` 优化公开活动分类列表。

#### 7. 与其他表的关系

- `categories 1:N categories` 自引用层级，每个子分类可有 0..1 个父分类。
- `categories 1:N services`，service 必须有分类。
- `categories 1:N service_requests`，request 的分类可空。
- 与 `user_interactions` 是可选 1:N 关系。

#### 8. 业务逻辑示例

Seed 创建 electrician 分类；Provider 创建电工 service 时必须引用一个活动 category。

#### 9. 为什么不把它合并到其他表

分类会被多个 service/request 复用并有独立激活状态和层级。独立表避免重复文本并保证统一分类。

### Table 9 — locations

#### 1. 表的作用

保存可复用的结构化地点，供 provider 服务范围、customer 请求和 booking 使用，并可选择保存成对经纬度。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | 地点 ID |
| `country_code` | `CHAR(2)` | — | 否 | 无 | 两位大写国家代码 |
| `city` | `VARCHAR(120)` | — | 否 | 无 | 城市 |
| `district` | `VARCHAR(120)` | — | 是 | `NULL` | 区域 |
| `address` | `TEXT` | — | 是 | `NULL` | 详细地址 |
| `latitude` | `NUMERIC(9,6)` | — | 是 | `NULL` | 纬度 |
| `longitude` | `NUMERIC(9,6)` | — | 是 | `NULL` | 经度 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`。不同业务表可以共享同一结构化 location，而不依赖可变化的地址字符串作关联键。

#### 4. Foreign Keys

本表无外键；被 `provider_service_areas.location_id`、`service_requests.location_id`、`bookings.location_id` 以 `RESTRICT` 方式引用。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- 国家代码必须为两位大写字母；city 不得为空白。
- district/address 若提供则不得为空白。
- latitude 与 longitude 必须同时为空或同时存在。
- 纬度范围 -90..90；经度范围 -180..180。
- 当前 schema 不对地点文本组合设置 UNIQUE，允许现实中相似地点分别记录。

#### 6. Indexes

- PK 自动索引。
- `idx_locations_city_district(country_code, city, district)` 优化按国家、城市、区域筛选地点。

#### 7. 与其他表的关系

- `locations 1:N provider_service_areas`
- `locations 1:N service_requests`
- `locations 1:N bookings`

#### 8. 业务逻辑示例

Customer 创建 Sydney location 后可在 service request 中引用它；Provider 也可通过 service area 指向某 location 并设置覆盖半径。

#### 9. 为什么不把它合并到其他表

请求、预约和服务范围都需要地点。独立表避免三处重复同一结构，并集中经纬度完整性约束。

### Table 10 — provider_service_areas

#### 1. 表的作用

把 provider 与 location 连接，并保存覆盖半径，表达服务商可以在某地点周围多大范围内提供服务。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | 服务范围 ID |
| `provider_id` | `UUID` | FK, 组合 UK | 否 | 无 | 服务商 |
| `location_id` | `UUID` | FK, 组合 UK | 否 | 无 | 范围中心地点 |
| `radius_km` | `NUMERIC(7,2)` | — | 否 | 无 | 服务半径（公里） |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，便于 API 独立更新或删除一个服务范围。

#### 4. Foreign Keys

- `provider_id → providers.id ON DELETE CASCADE`：provider 删除时其覆盖范围没有独立保留意义。
- `location_id → locations.id ON DELETE RESTRICT`：正在被范围引用的地点不能删除。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `UNIQUE(provider_id, location_id)`：同一 provider 对同一地点只能有一条范围。
- `radius_km > 0`。
- 所有业务字段均 `NOT NULL`。

#### 6. Indexes

- PK 和 provider/location 组合 UK 自动索引，可从 provider 查询其范围。
- `idx_provider_service_areas_location(location_id)` 优化反向查找覆盖某地点的 providers。

#### 7. 与其他表的关系

- `providers 1:N provider_service_areas`
- `locations 1:N provider_service_areas`
- 通过本表形成 `providers N:M locations`，并携带 `radius_km` 属性。

#### 8. 业务逻辑示例

某电工 provider 可添加 Sydney location、半径 30km；同一 provider 也能为另一 location 添加不同半径。

#### 9. 为什么不把它合并到其他表

Provider 可服务多个地点，同一地点也可被多个 provider 覆盖，且半径属于“provider 与 location 的关系”，不是任一单表的固有属性。

### Table 11 — services

#### 1. 表的作用

保存 provider 发布的具体服务商品信息，包括分类、说明、价格、技能标签和发布状态。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Service ID |
| `provider_id` | `UUID` | FK | 否 | 无 | 所属 provider |
| `category_id` | `UUID` | FK | 否 | 无 | 服务分类 |
| `title` | `VARCHAR(160)` | — | 否 | 无 | 服务标题 |
| `description` | `TEXT` | — | 否 | 无 | 服务说明 |
| `price_minor` | `BIGINT` | — | 否 | 无 | 最小货币单位价格 |
| `currency` | `CHAR(3)` | — | 否 | `'TRY'` | 三位大写货币代码 |
| `skills` | `TEXT[]` | — | 否 | `'{}'` | 技能/标签数组 |
| `status` | `VARCHAR(20)` | — | 否 | `'draft'` | 发布状态 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，作为公开 service detail、quote 和 booking 的稳定标识。

#### 4. Foreign Keys

- `provider_id → providers.id ON DELETE RESTRICT`：有 service 时不允许直接删除 provider。
- `category_id → categories.id ON DELETE RESTRICT`：有 service 时不允许删除其分类。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- title/description 非空白。
- `price_minor >= 0`。
- currency 必须是三位大写字母。
- skills 数组不能包含 `NULL` 元素。
- status 只能为 `draft`, `active`, `inactive`, `archived`。
- 当前没有限制同一 provider 的标题必须唯一，允许合理的多个相似服务。

#### 6. Indexes

- PK 自动索引。
- `idx_services_provider_status(provider_id, status)` 优化 provider 后台及状态过滤。
- `idx_services_category_status(category_id, status)` 优化按分类发现活动服务。
- `idx_services_skills_gin` 为 `skills` 数组建立 GIN 索引，支持标签包含查询。

#### 7. 与其他表的关系

- `providers 1:N services`
- `categories 1:N services`
- `services 1:N quotes / bookings`，但 quote 和 booking 的 `service_id` 可空
- 与 `user_interactions`、`recommendation_logs` 是可选 1:N 分析关系

#### 8. 业务逻辑示例

Provider 发布一项 active 电路维修 service；只有该 provider 拥有的 active service 才能被其 quote 引用。

#### 9. 为什么不把它合并到其他表

Provider 资料描述“谁提供服务”，service 描述“提供什么和价格多少”。一名 provider 可有多项服务，因此必须分表。

### Table 12 — availability

#### 1. 表的作用

保存 provider 的每周可用时间窗口、时区和可选生效日期，为后续排期和可用性查询提供基础。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Availability ID |
| `provider_id` | `UUID` | FK | 否 | 无 | 所属 provider |
| `day_of_week` | `SMALLINT` | — | 否 | 无 | 星期编号 0–6 |
| `start_time` | `TIME WITHOUT TIME ZONE` | — | 否 | 无 | 当地开始时间 |
| `end_time` | `TIME WITHOUT TIME ZONE` | — | 否 | 无 | 当地结束时间 |
| `timezone` | `VARCHAR(64)` | — | 否 | `'Europe/Istanbul'` | IANA 时区标识 |
| `valid_from` | `DATE` | — | 是 | `NULL` | 可选开始日期 |
| `valid_until` | `DATE` | — | 是 | `NULL` | 可选结束日期 |
| `is_available` | `BOOLEAN` | — | 否 | `TRUE` | 是否可用 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，每个窗口可以通过 API 独立修改或删除。

#### 4. Foreign Keys

- `provider_id → providers.id ON DELETE CASCADE`：provider 删除后窗口无独立意义。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `day_of_week` 为 0–6。
- `end_time > start_time`；跨夜时间需拆成两行。
- timezone 不得为空白，API 进一步验证为可接受的 IANA 时区。
- `valid_until` 不得早于 `valid_from`。
- 当前不对重复/重叠窗口设置数据库 UNIQUE；服务层管理单个窗口字段合法性。

#### 6. Indexes

- PK 自动索引。
- `idx_availability_provider_schedule(provider_id, day_of_week, start_time, end_time) WHERE is_available=TRUE` 优化读取 provider 的有效周排期。

#### 7. 与其他表的关系

`providers 1:N availability`。当前 `bookings` 没有直接指向 availability 的 FK；两者都通过 provider 关联，availability 是排期基础而不是预约来源记录。

#### 8. 业务逻辑示例

Provider 可添加周一 09:00–17:00、`Australia/Sydney` 的窗口，公开 availability 列表按 provider 和时间排序。

#### 9. 为什么不把它合并到其他表

一个 provider 有多个周期窗口，而 service/booking 是商品和具体预约。独立表避免在 provider 行中存复杂数组，也便于逐行增删改。

## C. Customer Request / Transaction

### Table 13 — service_requests

#### 1. 表的作用

保存 customer 发起的服务需求，同时保留原始自然语言 `raw_query` 和可人工填写的结构化字段。它是 quote 与 booking 流程的起点。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Request ID |
| `customer_id` | `UUID` | FK | 否 | 无 | 发起请求的 user |
| `category_id` | `UUID` | FK | 是 | `NULL` | 可选结构化分类 |
| `location_id` | `UUID` | FK | 否 | 无 | 服务地点 |
| `raw_query` | `TEXT` | — | 否 | 无 | 用户原始输入，应用层保持原样 |
| `description` | `TEXT` | — | 是 | `NULL` | 补充说明 |
| `budget_min_minor` | `BIGINT` | — | 是 | `NULL` | 最低预算（最小货币单位） |
| `budget_max_minor` | `BIGINT` | — | 是 | `NULL` | 最高预算（最小货币单位） |
| `currency` | `CHAR(3)` | — | 否 | `'TRY'` | 预算币种 |
| `preferred_start_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 偏好开始时间 |
| `preferred_end_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 偏好结束时间 |
| `urgency` | `VARCHAR(20)` | — | 否 | `'normal'` | 紧急程度 |
| `status` | `VARCHAR(20)` | — | 否 | `'open'` | 请求状态 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，供多个 provider 的 quotes、最终 booking、conversation 和事件日志引用。

#### 4. Foreign Keys

- `customer_id → users.id ON DELETE RESTRICT`：有请求历史时保留客户身份引用。
- `category_id → categories.id ON DELETE SET NULL`：分类删除时保留请求原文与历史，只清除可选分类。
- `location_id → locations.id ON DELETE RESTRICT`：请求仍引用地点时禁止删除。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `raw_query` 必须为非空白文本；description 若提供也不得为空白。
- 预算上下界均需非负，并在两者存在时满足 `max >= min`。
- currency 为三位大写字母。
- 偏好结束时间必须晚于开始时间。
- urgency 只允许 `low`, `normal`, `high`, `emergency`。
- status 只允许 `draft`, `open`, `matched`, `quoted`, `booked`, `cancelled`, `closed`。
- 没有对 request 设置业务 UNIQUE，一个 customer 可以创建多条请求。

#### 6. Indexes

- PK 自动索引。
- `idx_service_requests_customer_created(customer_id, created_at DESC)`：客户按时间查看自己的请求。
- `idx_service_requests_discovery(category_id, location_id, status, created_at DESC)`：provider 按分类、地点和状态发现请求。
- `idx_service_requests_location_status(location_id, status, created_at DESC)`：地点/状态筛选。
- `idx_service_requests_open(created_at DESC) WHERE status IN ('open','matched','quoted')`：可报价请求发现。

#### 7. 与其他表的关系

- `users 1:N service_requests`
- `categories 1:N service_requests`，request 侧可不选分类
- `locations 1:N service_requests`
- `service_requests 1:N quotes`
- `service_requests 1:0..1 bookings`，因为 `bookings.service_request_id` 唯一
- `service_requests 1:N conversations`，conversation 侧可空
- 与两个分析日志表是可选 1:N 关系

#### 8. 业务逻辑示例

Customer 输入“需要电工检查跳闸”，系统原样保存 `raw_query`，并保存地点、AUD 预算范围、偏好时间和 normal urgency；多个 provider 随后可分别报价。

#### 9. 为什么不把它合并到其他表

Request 表达客户需求，service 表达 provider 的标准商品，quote 表达一次商业响应。三者生命周期和所有者不同，不能混在一行。

### Table 14 — quotes

#### 1. 表的作用

保存 provider 对某个 service request 的报价，包括金额、币种、说明、可选 service、拟议时间、过期时间和状态。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Quote ID |
| `service_request_id` | `UUID` | FK, 组合 UK | 否 | 无 | 被报价的请求 |
| `provider_id` | `UUID` | FK, 组合 UK | 否 | 无 | 报价 provider |
| `service_id` | `UUID` | FK | 是 | `NULL` | 可选的 provider service |
| `amount_minor` | `BIGINT` | — | 否 | 无 | 报价金额 |
| `currency` | `CHAR(3)` | — | 否 | `'TRY'` | 报价币种 |
| `message` | `TEXT` | — | 是 | `NULL` | 报价说明 |
| `proposed_start_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 建议开始时间 |
| `proposed_end_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 建议结束时间 |
| `status` | `VARCHAR(20)` | — | 否 | `'pending'` | 报价状态 |
| `expires_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 过期时间 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，供客户查看/接受报价以及 booking 唯一引用。

#### 4. Foreign Keys

- `service_request_id → service_requests.id ON DELETE RESTRICT`：有报价时保留原请求。
- `provider_id → providers.id ON DELETE RESTRICT`：保留报价主体。
- `service_id → services.id ON DELETE SET NULL`：服务被移除时仍保留历史报价。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `UNIQUE(service_request_id, provider_id)`：每个 provider 对同一 request 最多一条 quote。
- amount 非负，currency 为三位大写字母。
- message 若提供不得为空白。
- 拟议结束时间必须晚于开始时间。
- `expires_at` 必须晚于 `created_at`。
- status 只允许 `pending`, `accepted`, `rejected`, `withdrawn`, `expired`。

#### 6. Indexes

- PK 与 request/provider 组合 UK 自动索引。
- `idx_quotes_request_status(service_request_id, status)`：客户查看某请求的报价并按状态过滤。
- `idx_quotes_provider_status(provider_id, status, created_at DESC)`：provider 查看自己的报价。
- `idx_quotes_service(service_id) WHERE service_id IS NOT NULL`：按可选 service 关联查询。

#### 7. 与其他表的关系

- `service_requests 1:N quotes`
- `providers 1:N quotes`
- `services 1:N quotes`，quote 侧可不关联 service
- `quotes 1:0..1 bookings`，因为 booking 的 quote FK 唯一

#### 8. 业务逻辑示例

三个不同 provider 可以针对同一个 open request 各提交一条 quote；客户接受其中一条后，服务层拒绝同一 request 的其他 pending quotes。

#### 9. 为什么不把它合并到其他表

Quote 是 booking 前的可变提议；一个 request 可有多个 quote，但最终最多一个 booking。分表才能保存竞争报价、拒绝和撤回历史。

### Table 15 — bookings

#### 1. 表的作用

保存从已接受 quote 创建的实际预约，并固定 customer、provider、service、request、location、时间、约定金额和状态。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Booking ID |
| `customer_id` | `UUID` | FK | 否 | 无 | 预约客户 |
| `provider_id` | `UUID` | FK | 否 | 无 | 履约 provider |
| `service_id` | `UUID` | FK | 是 | `NULL` | 可选报价 service |
| `service_request_id` | `UUID` | FK, UK | 否 | 无 | 来源 request |
| `quote_id` | `UUID` | FK, UK | 否 | 无 | 已接受 quote |
| `location_id` | `UUID` | FK | 否 | 无 | 履约地点 |
| `starts_at` | `TIMESTAMPTZ` | — | 否 | 无 | 开始时间 |
| `ends_at` | `TIMESTAMPTZ` | — | 否 | 无 | 结束时间 |
| `agreed_price_minor` | `BIGINT` | — | 否 | 无 | 已约定金额 |
| `currency` | `CHAR(3)` | — | 否 | `'TRY'` | 币种 |
| `status` | `VARCHAR(20)` | — | 否 | `'pending'` | 预约状态 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，用于 participant 查询、状态流转、conversation、review 和 payment 关联。

#### 4. Foreign Keys

- `customer_id → users.id ON DELETE RESTRICT`
- `provider_id → providers.id ON DELETE RESTRICT`
- `service_id → services.id ON DELETE SET NULL`
- `service_request_id → service_requests.id ON DELETE RESTRICT`
- `quote_id → quotes.id ON DELETE RESTRICT`
- `location_id → locations.id ON DELETE RESTRICT`

这些删除规则保留交易历史；可选 service 被移除时只清空链接。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `UNIQUE(service_request_id)`：一个 request 最多一个 booking。
- `UNIQUE(quote_id)`：一个 quote 最多生成一个 booking。
- `ends_at > starts_at`；金额非负；currency 三位大写。
- status 只允许 `pending`, `confirmed`, `in_progress`, `completed`, `cancelled`。
- `bookings_validate_consistency` 触发器要求：customer 等于 request customer；quote 属于同一 request/provider 且已 accepted；service 与 quote/provider 一致；金额和币种等于 quote。

#### 6. Indexes

- PK、request UK、quote UK 自动索引。
- `idx_bookings_customer_schedule(customer_id, starts_at DESC)`：客户预约列表。
- `idx_bookings_provider_schedule(provider_id, starts_at DESC)`：provider 排期列表。
- `idx_bookings_service(service_id) WHERE service_id IS NOT NULL`：按 service 查询。
- `idx_bookings_location(location_id)`：按地点查询。
- `idx_bookings_status_schedule(status, starts_at)`：状态与时间筛选。

#### 7. 与其他表的关系

- `users 1:N bookings`；`providers 1:N bookings`
- `services 1:N bookings`，booking 侧可空
- `service_requests 1:0..1 bookings`
- `quotes 1:0..1 bookings`
- `locations 1:N bookings`
- `bookings 1:N payments / conversations`
- `bookings 1:0..1 reviews`

`availability` 与 booking 没有直接 FK；当前服务层用已接受 quote 创建 booking，availability 仅是 provider 排期数据基础。

#### 8. 业务逻辑示例

Customer 接受 AUD 145.00 的 quote 后创建 booking；服务层从 quote/request 派生参与者和金额，数据库触发器再次防止伪造 provider 或价格。

#### 9. 为什么不把它合并到其他表

Quote 是提议，booking 是已建立的履约记录。Booking 需要独立的排期、状态、支付、会话和评价关系，不能靠更新 quote 代替。

## D. Communication / Support

### Table 16 — conversations

#### 1. 表的作用

保存 customer 与 provider 之间的会话上下文，可选择关联 service request、booking，或同时关联两者。消息正文不放在此表。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Conversation ID |
| `customer_id` | `UUID` | FK | 否 | 无 | 会话 customer |
| `provider_id` | `UUID` | FK | 否 | 无 | 会话 provider |
| `service_request_id` | `UUID` | FK | 是 | `NULL` | 可选关联 request |
| `booking_id` | `UUID` | FK | 是 | `NULL` | 可选关联 booking |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 最近更新时间；新增消息时也更新 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，作为消息列表和发送消息端点的会话标识。

#### 4. Foreign Keys

- `customer_id → users.id ON DELETE RESTRICT`
- `provider_id → providers.id ON DELETE RESTRICT`
- `service_request_id → service_requests.id ON DELETE SET NULL`
- `booking_id → bookings.id ON DELETE SET NULL`

参与者需要保留；可选业务上下文被删除时，会话和消息历史仍可保留。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- customer/provider/时间字段为 `NOT NULL`。
- 当前没有 conversation 组合 UNIQUE，因此同一参与者可以存在多个不同上下文会话。
- `conversations_validate_consistency` 触发器验证：request 属于 customer；booking 的 customer/provider 与会话一致；若同时链接 request 和 booking，两者必须是同一 request。

#### 6. Indexes

- PK 自动索引。
- `idx_conversations_customer_updated(customer_id, updated_at DESC)`：客户会话列表。
- `idx_conversations_provider_updated(provider_id, updated_at DESC)`：provider 会话列表。
- `idx_conversations_request(service_request_id) WHERE ... IS NOT NULL`：按 request 查会话。
- `idx_conversations_booking(booking_id) WHERE ... IS NOT NULL`：按 booking 查会话。

#### 7. 与其他表的关系

- `users 1:N conversations`（customer）
- `providers 1:N conversations`
- `service_requests 1:N conversations`，conversation 侧可空
- `bookings 1:N conversations`，conversation 侧可空
- `conversations 1:N messages`

#### 8. 业务逻辑示例

Customer 为某个已建立 booking 创建 conversation；触发器确认 booking 的 customer 与 provider 正是会话双方。

#### 9. 为什么不把它合并到其他表

Conversation 保存参与者和上下文，messages 保存不断增长的消息流。分离后不需要在每条消息重复 request/booking 和双方身份。

### Table 17 — messages

#### 1. 表的作用

保存会话中的有序消息、发送者、发送时间和可选已读时间，是 Week 3 REST 消息持久化基础。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Message ID |
| `conversation_id` | `UUID` | FK | 否 | 无 | 所属会话 |
| `sender_id` | `UUID` | FK | 否 | 无 | 发送消息的 user |
| `body` | `TEXT` | — | 否 | 无 | 消息正文 |
| `sent_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 发送时间 |
| `read_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 已读时间 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，用于唯一定位消息，也可安全写入通知 metadata。

#### 4. Foreign Keys

- `conversation_id → conversations.id ON DELETE CASCADE`：明确删除会话时删除从属消息。
- `sender_id → users.id ON DELETE RESTRICT`：有消息历史时保留发送者引用。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- body 必须是非空白文本。
- `read_at` 若存在必须不早于 `sent_at`。
- `messages_validate_sender` 触发器确认 sender 是 conversation customer 或该 conversation provider 对应的 user。
- 消息内容不需要 UNIQUE。

#### 6. Indexes

- PK 自动索引。
- `idx_messages_conversation_sent(conversation_id, sent_at DESC)`：按会话时间读取消息。
- `idx_messages_sender(sender_id)`：按发送者关联查询并覆盖 FK 路径。

#### 7. 与其他表的关系

- `conversations 1:N messages`
- `users 1:N messages`

#### 8. 业务逻辑示例

Provider 在 conversation 中发送“预约已完成”；数据库根据 provider.user_id 确认 sender 是参与者后才允许插入。

#### 9. 为什么不把它合并到其他表

一个会话有任意数量消息。独立明细表能高效分页和排序，避免 conversation 行变成不可查询的大型 JSON/数组。

### Table 18 — reviews

#### 1. 表的作用

保存完成 booking 后 customer 对 provider 的一次真实评价，包含文字、总体评分和四个详细评分，并驱动 provider 评分汇总。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Review ID |
| `booking_id` | `UUID` | FK, UK | 否 | 无 | 被评价的 booking |
| `customer_id` | `UUID` | FK | 否 | 无 | 评价 customer |
| `provider_id` | `UUID` | FK | 否 | 无 | 被评价 provider |
| `overall_rating` | `SMALLINT` | — | 否 | 无 | 总体评分 1–5 |
| `review_text` | `TEXT` | — | 是 | `NULL` | 可选评价文字 |
| `service_quality_rating` | `SMALLINT` | — | 否 | 无 | 服务质量评分 |
| `communication_rating` | `SMALLINT` | — | 否 | 无 | 沟通评分 |
| `price_satisfaction_rating` | `SMALLINT` | — | 否 | 无 | 价格满意度评分 |
| `punctuality_rating` | `SMALLINT` | — | 否 | 无 | 准时性评分 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`；`booking_id` 的额外唯一性表达业务的一次预约一次评价。

#### 4. Foreign Keys

- `booking_id → bookings.id ON DELETE RESTRICT`
- `customer_id → users.id ON DELETE RESTRICT`
- `provider_id → providers.id ON DELETE RESTRICT`

评价历史会阻止直接删除其真实 booking/参与者。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `reviews_booking_unique(booking_id)`：一个 booking 最多一条 review。
- 五个 rating 都必须为 1–5 的整数。
- review_text 若提供不得为空白。
- `reviews_validate_consistency` 触发器要求 booking 已 completed，且 customer/provider 与 booking 一致。
- `reviews_update_provider_rating` 在增删改后重新计算 provider 的 `rating_average` 和 `rating_count`。

#### 6. Indexes

- PK 与 booking UK 自动索引。
- `idx_reviews_provider_created(provider_id, created_at DESC)`：公开 provider 评价列表。
- `idx_reviews_customer_created(customer_id, created_at DESC)`：客户评价历史。

#### 7. 与其他表的关系

- `bookings 1:0..1 reviews`
- `users 1:N reviews`
- `providers 1:N reviews`

#### 8. 业务逻辑示例

完成 booking 后，只有该 booking 的 customer 能评价其中的 provider；插入五星 overall review 后触发器更新 provider 的平均分和数量。

#### 9. 为什么不把它合并到其他表

Booking 是履约事实，review 是之后可选产生的评价。分离保持交易数据稳定，也允许独立索引和评分汇总。

### Table 19 — payments

#### 1. 表的作用

保存 booking 的内部支付生命周期记录，包括付款人、处理器标识、金额、币种和状态。Week 3 只创建 mock pending 记录，不连接真实支付网关。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Payment ID |
| `booking_id` | `UUID` | FK | 否 | 无 | 对应 booking |
| `payer_id` | `UUID` | FK | 否 | 无 | 付款 user |
| `processor` | `VARCHAR(40)` | 组合 UK | 否 | 无 | 支付处理器名称；当前为 mock 标识 |
| `external_payment_id` | `VARCHAR(255)` | 组合 UK | 是 | `NULL` | 未来外部支付 ID |
| `amount_minor` | `BIGINT` | — | 否 | 无 | 支付金额 |
| `currency` | `CHAR(3)` | — | 否 | `'TRY'` | 币种 |
| `status` | `VARCHAR(20)` | — | 否 | `'pending'` | 支付状态 |
| `paid_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 支付完成时间 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 更新时间，由触发器维护 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，允许一个 booking 以后存在多次支付尝试或交易记录。

#### 4. Foreign Keys

- `booking_id → bookings.id ON DELETE RESTRICT`：有支付记录时保留 booking。
- `payer_id → users.id ON DELETE RESTRICT`：保留付款主体。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `UNIQUE(processor, external_payment_id)`：同一处理器的非空外部支付 ID 不可重复。
- processor 必须非空白，external ID 若有也不得为空白。
- `amount_minor > 0`；currency 为三位大写字母。
- status 只允许 `pending`, `authorized`, `succeeded`, `failed`, `refunded`, `cancelled`。
- `paid_at` 若存在不得早于 `created_at`。

#### 6. Indexes

- PK 与 processor/external ID 组合 UK 自动索引。
- `idx_payments_booking_created(booking_id, created_at DESC)`：booking 支付历史。
- `idx_payments_payer_created(payer_id, created_at DESC)`：付款人支付列表。
- `idx_payments_status_created(status, created_at DESC)`：状态处理/筛选。

#### 7. 与其他表的关系

- `bookings 1:N payments`
- `users 1:N payments`（payer）

#### 8. 业务逻辑示例

Booking customer 请求创建 mock payment 时，金额和币种从 booking 读取并保存为 pending，而不是由客户端自由指定。

#### 9. 为什么不把它合并到其他表

Payment 有独立处理器、状态、外部 ID 和重试生命周期；一个 booking 可能有多条尝试，因此不能只在 booking 放一个支付状态。

### Table 20 — notifications

#### 1. 表的作用

保存用户的站内通知、可选 JSON metadata 和已读状态。Quote、booking 和 message 流程会写入记录；外部推送尚未实现。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Notification ID |
| `user_id` | `UUID` | FK | 否 | 无 | 接收用户 |
| `type` | `VARCHAR(60)` | — | 否 | 无 | 通知类型 |
| `title` | `VARCHAR(160)` | — | 否 | 无 | 标题 |
| `body` | `TEXT` | — | 否 | 无 | 内容 |
| `metadata` | `JSONB` | — | 是 | `NULL` | 关联 ID 等结构化上下文 |
| `read_at` | `TIMESTAMPTZ` | — | 是 | `NULL` | 已读时间 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 创建时间 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，用于当前用户按 ID 幂等标记已读。

#### 4. Foreign Keys

- `user_id → users.id ON DELETE CASCADE`：用户删除时其个人通知一并删除。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- type/title/body 均必须为非空白文本。
- metadata 若存在必须是 JSON object。
- `read_at` 不得早于 `created_at`。
- 通知不需要业务 UNIQUE，同类事件可产生多条记录。

#### 6. Indexes

- PK 自动索引。
- `idx_notifications_unread_user(user_id, created_at DESC) WHERE read_at IS NULL`：未读通知列表。
- `idx_notifications_user_created(user_id, created_at DESC)`：用户全部通知时间线。

#### 7. 与其他表的关系

`users 1:N notifications`。具体 quote/booking/conversation ID 只保存在可选 metadata，不是 FK。

#### 8. 业务逻辑示例

Provider 提交 quote 后，系统为 request customer 创建 `quote_received` 通知，并在 metadata 保存 quote/request ID。

#### 9. 为什么不把它合并到其他表

通知是面向用户的事件投影，可来自多种业务表。独立表统一未读/已读查询，避免给每张来源表增加通知字段。

### Table 21 — favorites

#### 1. 表的作用

保存 customer 收藏 provider 的关系，实现用户的服务商收藏列表。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Favorite ID |
| `customer_id` | `UUID` | FK, 组合 UK | 否 | 无 | 收藏者 user |
| `provider_id` | `UUID` | FK, 组合 UK | 否 | 无 | 被收藏 provider |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 收藏时间 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，同时通过组合 UNIQUE 表达收藏关系唯一性。

#### 4. Foreign Keys

- `customer_id → users.id ON DELETE CASCADE`
- `provider_id → providers.id ON DELETE CASCADE`

收藏只是从属关系，任一主体删除后该关系没有独立保留价值。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `UNIQUE(customer_id, provider_id)`：同一 customer 不能重复收藏同一 provider。
- 两个 FK 与创建时间均 `NOT NULL`；没有额外 CHECK。

#### 6. Indexes

- PK 与 customer/provider 组合 UK 自动索引，适合列出某 customer 的收藏。
- `idx_favorites_provider(provider_id, created_at DESC)` 优化从 provider 反向统计/查询收藏。

#### 7. 与其他表的关系

- `users 1:N favorites`
- `providers 1:N favorites`
- 通过本表形成 `users N:M providers` 的收藏关系

#### 8. 业务逻辑示例

Customer 收藏一个 provider 后插入一行；再次收藏触发组合 UNIQUE，并由 API 转换为 `409 FAVORITE_EXISTS`。

#### 9. 为什么不把它合并到其他表

收藏是典型多对多关系。桥接表比在 user/provider 中保存 ID 数组更容易保证唯一性、外键完整性和分页查询。

## E. AI Data Foundation

### Table 22 — user_interactions

#### 1. 表的作用

保存轻量、受控的用户/市场行为事件，为未来分析或推荐数据准备提供事实日志。当前服务只做 best-effort 记录，不执行 AI 计算。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Interaction ID |
| `user_id` | `UUID` | FK | 是 | `NULL` | 可选行为用户；公开浏览可为空 |
| `interaction_type` | `VARCHAR(40)` | — | 否 | 无 | 受控事件类型 |
| `provider_id` | `UUID` | FK | 是 | `NULL` | 可选 provider 目标 |
| `service_id` | `UUID` | FK | 是 | `NULL` | 可选 service 目标 |
| `category_id` | `UUID` | FK | 是 | `NULL` | 可选 category 目标 |
| `request_id` | `UUID` | FK | 是 | `NULL` | 可选 service request 上下文 |
| `metadata` | `JSONB` | — | 是 | `NULL` | 小型结构化扩展信息 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 事件时间 |

#### 3. Primary Key

`id UUID PRIMARY KEY`，每个事件独立记录，可跨不同目标类型聚合。

#### 4. Foreign Keys

- `user_id → users.id ON DELETE SET NULL`
- `provider_id → providers.id ON DELETE SET NULL`
- `service_id → services.id ON DELETE SET NULL`
- `category_id → categories.id ON DELETE SET NULL`
- `request_id → service_requests.id ON DELETE SET NULL`

所有目标 FK 都可空并使用 `SET NULL`，使业务实体删除后仍可保留匿名化事件历史。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- interaction type 只允许 `search`, `view_provider`, `view_service`, `favorite_provider`, `request_quote`, `accept_quote`, `booking`, `review`。
- metadata 若存在必须是 JSON object。
- `interaction_type` 与 `created_at` 为 `NOT NULL`；事件不设 UNIQUE，因为同类行为可重复发生。

#### 6. Indexes

- PK 自动索引。
- `idx_user_interactions_user_created(user_id, created_at DESC)`：用户时间线。
- `idx_user_interactions_type_created(interaction_type, created_at DESC)`：按事件类型分析。
- `idx_user_interactions_provider_created`、`idx_user_interactions_service_created`、`idx_user_interactions_category_created`、`idx_user_interactions_request_created`：分别优化非空目标的时间序列查询。

#### 7. 与其他表的关系

与 `users`、`providers`、`services`、`categories`、`service_requests` 都是可选的 N:1 目标关系；从父表看均为可选 1:N 事件关系。

#### 8. 业务逻辑示例

用户查看 active service 后，服务尝试写入 `view_service`，并附上 provider/service/category ID；即使日志失败，关键读取请求也不会失败。

#### 9. 为什么不把它合并到其他表

行为事件是追加式分析数据，不应给 service、provider 或 booking 行增加浏览/点击数组；独立事件表也能保留发生时间和多目标上下文。

### Table 23 — recommendation_logs

#### 1. 表的作用

为未来推荐结果建立可审计的数据结构，可记录用户/请求上下文、被推荐 provider/service、排名、分数和模型版本。Week 3 没有推荐引擎写入它。

#### 2. 主要字段

| 字段 | PostgreSQL 类型 | Key | 是否可空 | Default | 说明 |
|---|---|---|---|---|---|
| `id` | `UUID` | PK | 否 | `gen_random_uuid()` | Recommendation log ID |
| `user_id` | `UUID` | FK | 是 | `NULL` | 可选目标用户 |
| `request_id` | `UUID` | FK | 是 | `NULL` | 可选请求上下文 |
| `provider_id` | `UUID` | FK | 是 | `NULL` | 可选推荐 provider |
| `service_id` | `UUID` | FK | 是 | `NULL` | 可选推荐 service |
| `rank` | `INTEGER` | — | 否 | 无 | 推荐名次 |
| `score` | `NUMERIC(12,6)` | — | 是 | `NULL` | 可选模型分数 |
| `model_version` | `VARCHAR(100)` | — | 否 | 无 | 未来模型/规则版本 |
| `context` | `JSONB` | — | 是 | `NULL` | 推荐上下文快照 |
| `created_at` | `TIMESTAMPTZ` | — | 否 | `NOW()` | 记录时间 |

#### 3. Primary Key

`id UUID PRIMARY KEY`。每个排名结果独立记录，便于未来按 request/model/rank 重建一次推荐输出。

#### 4. Foreign Keys

- `user_id → users.id ON DELETE SET NULL`
- `request_id → service_requests.id ON DELETE SET NULL`
- `provider_id → providers.id ON DELETE SET NULL`
- `service_id → services.id ON DELETE SET NULL`

删除业务目标后只清除目标链接，保留模型审计历史。

#### 5. UNIQUE / CHECK / NOT NULL constraints

- `rank > 0`。
- `model_version` 必须为非空白文本。
- context 若存在必须是 JSON object。
- rank/model_version/created_at 为 `NOT NULL`。
- 当前没有结果组合 UNIQUE，也没有数据库约束要求 provider/service 至少一个非空；未来写入服务应按实际推荐目标控制。

#### 6. Indexes

- PK 自动索引。
- `idx_recommendation_logs_user_created(user_id, created_at DESC)`：用户历史。
- `idx_recommendation_logs_request_rank(request_id, model_version, rank) WHERE request_id IS NOT NULL`：重建某请求、某模型版本的排名。
- `idx_recommendation_logs_provider_created` 与 `idx_recommendation_logs_service_created`：按非空推荐目标分析。

#### 7. 与其他表的关系

与 `users`、`service_requests`、`providers`、`services` 均为可选 N:1 关系；没有连接 embedding 或 vector 表，因为这些表尚不存在。

#### 8. 业务逻辑示例

未来推荐引擎可以为某 request 写入多行 rank 1、2、3 的 provider/service 结果及 model version；当前 Week 3 测试确认该表保持未使用状态。

#### 9. 为什么不把它合并到其他表

推荐结果依赖模型版本和上下文，属于可重算、可审计的输出，而不是 provider/service 的固定属性。分离可避免污染核心交易表。

# 核心业务流程

## 5.1 用户注册与登录

```text
users
  ├─ auth_accounts ─ refresh_tokens
  └─ user_roles ─ roles
```

1. 注册创建 `users` 身份记录。
2. Password 凭证以 Argon2 哈希写入 `auth_accounts`，不会写入 `users`。
3. 系统从 `roles` 查找 customer，并写入 `user_roles`。
4. Access token 直接签发给客户端；refresh token 的 SHA-256 哈希及有效期写入 `refresh_tokens`。
5. Refresh 时锁定旧记录、验证未过期/未撤销、创建新记录并连接 `replaced_by_token_id`；logout 设置撤销时间。

## 5.2 Provider 创建服务

```text
users ──0..1── providers ──1:N── services ──N:1── categories
                       ├──1:N── availability
                       └──1:N── provider_service_areas ──N:1── locations
```

普通 user 创建 provider profile 后，`providers.user_id` 唯一约束保证一人最多一个 profile，服务层同时增加 provider 角色。创建 service 时，`services.provider_id` 固定为当前用户的 provider，分类必须存在且活动。Provider 还可用 `provider_service_areas` 保存地点和半径，并用 `availability` 保存每周时区化窗口。

`services` 与 `availability` 当前没有直接 FK；两者都属于 provider。这样 availability 表达服务商排期，而不是某项 service 的专属日历。

## 5.3 Customer 发起服务请求

```text
users(customer) ──1:N── service_requests
categories ──1:N── service_requests   （category_id 可空）
locations  ──1:N── service_requests
```

`service_requests` 原样保存 `raw_query`，并保存可选 description/category、必需 location、预算上下界和 currency、偏好时间窗口、urgency 与 status。当前没有自然语言 AI 解析；结构化字段由请求输入和普通验证处理。

Provider 发现请求时只看到可报价状态，并且 API 隐藏 `customer_id`；customer 只管理自己的请求，admin 架构可查看全部。

## 5.4 Quote Flow

```text
service_requests ──1:N── quotes ──N:1── providers
                              └──N:0..1── services
```

一个 service request 可以收到多个 provider 的报价，但 `UNIQUE(service_request_id, provider_id)` 限制每个 provider 对同一请求最多一条。若 quote 引用 service，服务层要求它是该 provider 的 active service。币种必须与 request 一致。

Pending quote 可由所属 provider 编辑或撤回，由 request customer 接受或拒绝。接受一个 quote 会拒绝同 request 的其他 pending quotes，并将 request 更新为 matched。

## 5.5 Booking Flow

```text
service_requests ──1:0..1── bookings ──N:1── users(customer)
quotes           ──1:0..1── bookings ──N:1── providers
services         ──1:N───── bookings   （service_id 可空）
locations        ──1:N───── bookings
```

Booking 只能从 accepted quote 创建；`service_request_id` 与 `quote_id` 都唯一，所以一个 request 和一个 quote 各自最多形成一个 booking。服务层从 quote/request 派生 customer、provider、service、金额与币种，数据库 `bookings_validate_consistency` 触发器再次核对这些字段。

Provider 可按 `pending → confirmed → in_progress → completed` 推进状态，并在 pending/confirmed 时取消；customer 可取消 pending/confirmed。`availability` 不被 booking 直接引用，当前只提供 provider 周期排期基础，不能把它描述为 booking 的外键来源。

## 5.6 Messaging

```text
users(customer) ──1:N── conversations ──1:N── messages
providers       ──1:N── conversations
```

Conversation 固定 customer/provider，并可选关联属于该 customer 的 request 或双方匹配的 booking。数据库触发器验证上下文参与者。Message 的 sender 必须是 conversation customer，或 conversation provider 对应的 user；该规则由服务层与 `messages_validate_sender` 共同保护。

当前实现是 REST 数据持久化，不是 WebSocket 实时通信。

## 5.7 Review

```text
bookings ──1:0..1── reviews
users(customer) ──1:N── reviews
providers       ──1:N── reviews
```

`reviews.booking_id` 唯一，且触发器要求 booking 已 completed、review customer/provider 与 booking 完全一致。因此用户不能对没有真实完成预约的 provider 任意创建评价。评价变更后，触发器从 reviews 重新计算 provider 的平均总体评分和数量。

## 5.8 Payment

```text
bookings ──1:N── payments ──N:1── users(payer)
```

Payment 记录属于一个 booking 和一个 payer。当前 API 由 booking 派生 amount/currency，只写入 `workshop_ai_mock` 的 pending lifecycle 记录。真实支付网关、外部支付 ID 获取、扣款和退款处理属于后续阶段，没有在 Week 3 实现。

## 5.9 Favorites

```text
users(customer) ──1:N── favorites ──N:1── providers
```

Favorites 是 users 与 providers 的 N:M 桥接表。组合 UNIQUE 防止一个 customer 重复收藏同一 provider；两侧 `CASCADE` 使主体删除后自动清理无独立价值的收藏关系。

## 5.10 AI Data Foundation

```text
users / providers / services / categories / service_requests
                         └── user_interactions

users / service_requests / providers / services
                         └── recommendation_logs
```

`user_interactions` 保存受控行为事件；`recommendation_logs` 预留未来推荐结果、rank、score、model version 与 context。其目标 FK 均可空且采用 `ON DELETE SET NULL`，便于保留分析历史。

**AI algorithms are NOT implemented yet.** 当前没有 AI 推荐、自然语言解析、embedding 生成、pgvector 表或向量搜索；只有未来可使用的数据记录基础。

# 数据库关系总表

下表覆盖当前 schema 的全部 **47 个直接外键**。关系从“父表被引用”方向描述；“子侧可空”表示子记录允许没有该父记录。

| 父表 | 子表 | 关系 | FK | ON DELETE / 业务意义 |
|---|---|---|---|---|
| `users` | `user_roles` | 1:N | `user_roles.user_id → users.id` | `CASCADE`；用户拥有多个角色关联 |
| `roles` | `user_roles` | 1:N | `user_roles.role_id → roles.id` | `CASCADE`；一个角色可分配给多个用户 |
| `users` | `auth_accounts` | 1:N | `auth_accounts.user_id → users.id` | `CASCADE`；一个用户可绑定多种认证方式 |
| `auth_accounts` | `refresh_tokens` | 1:N | `refresh_tokens.auth_account_id → auth_accounts.id` | `CASCADE`；认证账号签发多条 token |
| `refresh_tokens` | `refresh_tokens` | 1:0..1 | `refresh_tokens.replaced_by_token_id → refresh_tokens.id` | `SET NULL`；记录可选且唯一的轮换后继 |
| `users` | `providers` | 1:0..1 | `providers.user_id → users.id` | `RESTRICT`；provider 是 user 的可选唯一扩展 |
| `categories` | `categories` | 1:N | `categories.parent_id → categories.id` | `RESTRICT`；可选父分类与多个子分类 |
| `providers` | `provider_service_areas` | 1:N | `provider_service_areas.provider_id → providers.id` | `CASCADE`；provider 的服务覆盖范围 |
| `locations` | `provider_service_areas` | 1:N | `provider_service_areas.location_id → locations.id` | `RESTRICT`；地点被多个范围引用 |
| `providers` | `services` | 1:N | `services.provider_id → providers.id` | `RESTRICT`；service 属于一个 provider |
| `categories` | `services` | 1:N | `services.category_id → categories.id` | `RESTRICT`；service 必须有一个分类 |
| `providers` | `availability` | 1:N | `availability.provider_id → providers.id` | `CASCADE`；provider 有多个可用窗口 |
| `users` | `service_requests` | 1:N | `service_requests.customer_id → users.id` | `RESTRICT`；customer 创建多个请求 |
| `categories` | `service_requests` | 1:N（子侧可空） | `service_requests.category_id → categories.id` | `SET NULL`；分类可选，删除后保留请求 |
| `locations` | `service_requests` | 1:N | `service_requests.location_id → locations.id` | `RESTRICT`；请求发生在一个地点 |
| `service_requests` | `quotes` | 1:N | `quotes.service_request_id → service_requests.id` | `RESTRICT`；一个请求可收到多个报价 |
| `providers` | `quotes` | 1:N | `quotes.provider_id → providers.id` | `RESTRICT`；provider 可提交多个报价 |
| `services` | `quotes` | 1:N（子侧可空） | `quotes.service_id → services.id` | `SET NULL`；报价可选择关联标准 service |
| `users` | `bookings` | 1:N | `bookings.customer_id → users.id` | `RESTRICT`；customer 可有多个预约 |
| `providers` | `bookings` | 1:N | `bookings.provider_id → providers.id` | `RESTRICT`；provider 可履约多个预约 |
| `services` | `bookings` | 1:N（子侧可空） | `bookings.service_id → services.id` | `SET NULL`；保留历史预约 |
| `service_requests` | `bookings` | 1:0..1 | `bookings.service_request_id → service_requests.id` | `RESTRICT` + UNIQUE；每个请求最多一个预约 |
| `quotes` | `bookings` | 1:0..1 | `bookings.quote_id → quotes.id` | `RESTRICT` + UNIQUE；每个报价最多一个预约 |
| `locations` | `bookings` | 1:N | `bookings.location_id → locations.id` | `RESTRICT`；预约地点 |
| `users` | `conversations` | 1:N | `conversations.customer_id → users.id` | `RESTRICT`；customer 参与多个会话 |
| `providers` | `conversations` | 1:N | `conversations.provider_id → providers.id` | `RESTRICT`；provider 参与多个会话 |
| `service_requests` | `conversations` | 1:N（子侧可空） | `conversations.service_request_id → service_requests.id` | `SET NULL`；可选请求上下文 |
| `bookings` | `conversations` | 1:N（子侧可空） | `conversations.booking_id → bookings.id` | `SET NULL`；可选预约上下文 |
| `conversations` | `messages` | 1:N | `messages.conversation_id → conversations.id` | `CASCADE`；会话包含消息 |
| `users` | `messages` | 1:N | `messages.sender_id → users.id` | `RESTRICT`；user 发送消息 |
| `bookings` | `reviews` | 1:0..1 | `reviews.booking_id → bookings.id` | `RESTRICT` + UNIQUE；完成预约最多一条评价 |
| `users` | `reviews` | 1:N | `reviews.customer_id → users.id` | `RESTRICT`；customer 写评价 |
| `providers` | `reviews` | 1:N | `reviews.provider_id → providers.id` | `RESTRICT`；provider 被评价 |
| `bookings` | `payments` | 1:N | `payments.booking_id → bookings.id` | `RESTRICT`；预约可有多个支付尝试 |
| `users` | `payments` | 1:N | `payments.payer_id → users.id` | `RESTRICT`；user 是付款人 |
| `users` | `notifications` | 1:N | `notifications.user_id → users.id` | `CASCADE`；用户接收通知 |
| `users` | `favorites` | 1:N | `favorites.customer_id → users.id` | `CASCADE`；customer 收藏关系 |
| `providers` | `favorites` | 1:N | `favorites.provider_id → providers.id` | `CASCADE`；provider 被收藏 |
| `users` | `user_interactions` | 1:N（子侧可空） | `user_interactions.user_id → users.id` | `SET NULL`；可选行为用户 |
| `providers` | `user_interactions` | 1:N（子侧可空） | `user_interactions.provider_id → providers.id` | `SET NULL`；可选 provider 目标 |
| `services` | `user_interactions` | 1:N（子侧可空） | `user_interactions.service_id → services.id` | `SET NULL`；可选 service 目标 |
| `categories` | `user_interactions` | 1:N（子侧可空） | `user_interactions.category_id → categories.id` | `SET NULL`；可选 category 目标 |
| `service_requests` | `user_interactions` | 1:N（子侧可空） | `user_interactions.request_id → service_requests.id` | `SET NULL`；可选 request 上下文 |
| `users` | `recommendation_logs` | 1:N（子侧可空） | `recommendation_logs.user_id → users.id` | `SET NULL`；未来推荐目标用户 |
| `service_requests` | `recommendation_logs` | 1:N（子侧可空） | `recommendation_logs.request_id → service_requests.id` | `SET NULL`；未来请求上下文 |
| `providers` | `recommendation_logs` | 1:N（子侧可空） | `recommendation_logs.provider_id → providers.id` | `SET NULL`；未来推荐 provider |
| `services` | `recommendation_logs` | 1:N（子侧可空） | `recommendation_logs.service_id → services.id` | `SET NULL`；未来推荐 service |

# ERD 关系符号说明

## 1 : 1

严格的 1:1 表示双方都必须恰好一条。当前 schema 没有一个完全“双向必需”的独立 1:1 关系；实际业务更多使用可选扩展 `1:0..1`。

## 1 : 0..1

父记录可以没有子记录，也最多只有一条子记录，通常由子表 FK 上的 UNIQUE 保证：

- `users 1:0..1 providers`：`providers.user_id` 唯一。
- `service_requests 1:0..1 bookings`：`bookings.service_request_id` 唯一。
- `quotes 1:0..1 bookings`：`bookings.quote_id` 唯一。
- `bookings 1:0..1 reviews`：`reviews.booking_id` 唯一。
- `refresh_tokens 1:0..1 refresh_tokens`：可空且唯一的替代 token 自引用。

## 1 : N

一个父记录可被多条子记录引用，子表 FK 不唯一。例如：

- `providers 1:N services`
- `service_requests 1:N quotes`
- `conversations 1:N messages`
- `bookings 1:N payments`
- `users 1:N notifications`

若子表 FK 可空，则每条子记录对该父表是 `0..1`，例如 `categories → service_requests`、`services → quotes` 以及分析日志目标关系。

## N : M

关系数据库使用桥接表把 N:M 拆成两个 1:N：

- `users ↔ roles` 通过 `user_roles`；复合 PK 防止重复角色分配。
- `providers ↔ locations` 通过 `provider_service_areas`；桥接行还保存 `radius_km`。
- `users(customer) ↔ providers` 通过 `favorites`；组合 UNIQUE 防止重复收藏。

完整 Mermaid 图见 [week3-erd-full.md](week3-erd-full.md)，精简 ERD 见 [week3-erd.md](week3-erd.md)。
