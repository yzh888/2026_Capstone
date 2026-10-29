# WorkShop AI Week 3 完整 ERD

本图根据迁移执行器以及 `001`–`007` 的实际 SQL 生成，覆盖当前 schema 的全部 **23 张表**（22 张业务表 + 1 张 `schema_migrations` 技术表）和全部 **47 个直接外键**。字段旁的 `PK`、`FK`、`UK` 分别表示主键、外键和唯一键；Mermaid 无法完整表达 `NOT NULL`、CHECK、部分索引、`ON DELETE` 和跨表触发器，这些细节以迁移 SQL及 [WEEK3_DATABASE_23_TABLES_CN.md](WEEK3_DATABASE_23_TABLES_CN.md) 为准。

```mermaid
erDiagram
    SCHEMA_MIGRATIONS {
        text filename PK
        char checksum
        timestamptz applied_at
    }

    USERS {
        uuid id PK
        varchar email UK
        varchar phone UK
        varchar display_name
        varchar account_status
        timestamptz created_at
        timestamptz updated_at
    }

    ROLES {
        uuid id PK
        varchar code UK
        varchar name
        text description
        timestamptz created_at
    }

    USER_ROLES {
        uuid user_id PK,FK
        uuid role_id PK,FK
        timestamptz assigned_at
    }

    AUTH_ACCOUNTS {
        uuid id PK
        uuid user_id FK
        varchar provider
        varchar provider_user_id
        text password_hash
        timestamptz created_at
        timestamptz updated_at
    }

    REFRESH_TOKENS {
        uuid id PK
        uuid auth_account_id FK
        text token_hash UK
        uuid replaced_by_token_id FK,UK
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }

    PROVIDERS {
        uuid id PK
        uuid user_id FK,UK
        varchar business_name
        text profile_description
        smallint experience_years
        varchar verification_status
        numeric rating_average
        int rating_count
        timestamptz created_at
        timestamptz updated_at
    }

    CATEGORIES {
        uuid id PK
        uuid parent_id FK
        varchar name UK
        varchar slug UK
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    LOCATIONS {
        uuid id PK
        char country_code
        varchar city
        varchar district
        text address
        numeric latitude
        numeric longitude
        timestamptz created_at
        timestamptz updated_at
    }

    PROVIDER_SERVICE_AREAS {
        uuid id PK
        uuid provider_id FK
        uuid location_id FK
        numeric radius_km
        timestamptz created_at
    }

    SERVICES {
        uuid id PK
        uuid provider_id FK
        uuid category_id FK
        varchar title
        text description
        bigint price_minor
        char currency
        text_array skills
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }

    AVAILABILITY {
        uuid id PK
        uuid provider_id FK
        smallint day_of_week
        time start_time
        time end_time
        varchar timezone
        date valid_from
        date valid_until
        boolean is_available
        timestamptz created_at
        timestamptz updated_at
    }

    SERVICE_REQUESTS {
        uuid id PK
        uuid customer_id FK
        uuid category_id FK
        uuid location_id FK
        text raw_query
        text description
        bigint budget_min_minor
        bigint budget_max_minor
        char currency
        timestamptz preferred_start_at
        timestamptz preferred_end_at
        varchar urgency
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }

    QUOTES {
        uuid id PK
        uuid service_request_id FK
        uuid provider_id FK
        uuid service_id FK
        bigint amount_minor
        char currency
        text message
        timestamptz proposed_start_at
        timestamptz proposed_end_at
        boolean time_window_confirmed
        boolean outside_availability_confirmed
        varchar status
        timestamptz expires_at
        timestamptz created_at
        timestamptz updated_at
    }

    BOOKINGS {
        uuid id PK
        uuid customer_id FK
        uuid provider_id FK
        uuid service_id FK
        uuid service_request_id FK,UK
        uuid quote_id FK,UK
        uuid location_id FK
        timestamptz starts_at
        timestamptz ends_at
        bigint agreed_price_minor
        char currency
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }

    CONVERSATIONS {
        uuid id PK
        uuid customer_id FK
        uuid provider_id FK
        uuid service_request_id FK
        uuid booking_id FK
        timestamptz created_at
        timestamptz updated_at
    }

    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id FK
        text body
        timestamptz sent_at
        timestamptz read_at
    }

    REVIEWS {
        uuid id PK
        uuid booking_id FK,UK
        uuid customer_id FK
        uuid provider_id FK
        smallint overall_rating
        text review_text
        smallint service_quality_rating
        smallint communication_rating
        smallint price_satisfaction_rating
        smallint punctuality_rating
        timestamptz created_at
        timestamptz updated_at
    }

    PAYMENTS {
        uuid id PK
        uuid booking_id FK
        uuid payer_id FK
        varchar processor
        varchar external_payment_id
        bigint amount_minor
        char currency
        varchar status
        timestamptz paid_at
        timestamptz created_at
        timestamptz updated_at
    }

    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK
        varchar type
        varchar title
        text body
        jsonb metadata
        timestamptz read_at
        timestamptz created_at
    }

    FAVORITES {
        uuid id PK
        uuid customer_id FK
        uuid provider_id FK
        timestamptz created_at
    }

    USER_INTERACTIONS {
        uuid id PK
        uuid user_id FK
        varchar interaction_type
        uuid provider_id FK
        uuid service_id FK
        uuid category_id FK
        uuid request_id FK
        jsonb metadata
        timestamptz created_at
    }

    RECOMMENDATION_LOGS {
        uuid id PK
        uuid user_id FK
        uuid request_id FK
        uuid provider_id FK
        uuid service_id FK
        int rank
        numeric score
        varchar model_version
        jsonb context
        timestamptz created_at
    }

    USERS ||--o{ USER_ROLES : has
    ROLES ||--o{ USER_ROLES : grants
    USERS ||--o{ AUTH_ACCOUNTS : authenticates_with
    AUTH_ACCOUNTS ||--o{ REFRESH_TOKENS : issues
    REFRESH_TOKENS o|--o| REFRESH_TOKENS : replaces
    USERS ||--o| PROVIDERS : extends_to

    CATEGORIES o|--o{ CATEGORIES : parent_of
    PROVIDERS ||--o{ PROVIDER_SERVICE_AREAS : covers
    LOCATIONS ||--o{ PROVIDER_SERVICE_AREAS : area_center
    PROVIDERS ||--o{ SERVICES : offers
    CATEGORIES ||--o{ SERVICES : classifies
    PROVIDERS ||--o{ AVAILABILITY : schedules

    USERS ||--o{ SERVICE_REQUESTS : creates
    CATEGORIES o|--o{ SERVICE_REQUESTS : categorizes
    LOCATIONS ||--o{ SERVICE_REQUESTS : requested_at
    SERVICE_REQUESTS ||--o{ QUOTES : receives
    PROVIDERS ||--o{ QUOTES : submits
    SERVICES o|--o{ QUOTES : referenced_by
    USERS ||--o{ BOOKINGS : books
    PROVIDERS ||--o{ BOOKINGS : fulfils
    SERVICES o|--o{ BOOKINGS : scheduled_as
    SERVICE_REQUESTS ||--o| BOOKINGS : results_in
    QUOTES ||--o| BOOKINGS : accepted_as
    LOCATIONS ||--o{ BOOKINGS : occurs_at

    USERS ||--o{ CONVERSATIONS : starts
    PROVIDERS ||--o{ CONVERSATIONS : participates_in
    SERVICE_REQUESTS o|--o{ CONVERSATIONS : discusses
    BOOKINGS o|--o{ CONVERSATIONS : relates_to
    CONVERSATIONS ||--o{ MESSAGES : contains
    USERS ||--o{ MESSAGES : sends
    BOOKINGS ||--o| REVIEWS : receives
    USERS ||--o{ REVIEWS : writes
    PROVIDERS ||--o{ REVIEWS : is_reviewed
    BOOKINGS ||--o{ PAYMENTS : has
    USERS ||--o{ PAYMENTS : pays
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ FAVORITES : saves
    PROVIDERS ||--o{ FAVORITES : is_saved

    USERS o|--o{ USER_INTERACTIONS : generates
    PROVIDERS o|--o{ USER_INTERACTIONS : targets_provider
    SERVICES o|--o{ USER_INTERACTIONS : targets_service
    CATEGORIES o|--o{ USER_INTERACTIONS : targets_category
    SERVICE_REQUESTS o|--o{ USER_INTERACTIONS : relates_to_request
    USERS o|--o{ RECOMMENDATION_LOGS : receives_recommendation
    SERVICE_REQUESTS o|--o{ RECOMMENDATION_LOGS : drives
    PROVIDERS o|--o{ RECOMMENDATION_LOGS : recommends_provider
    SERVICES o|--o{ RECOMMENDATION_LOGS : recommends_service
```

## 关系阅读重点

- `USERS ||--o| PROVIDERS`：一个 user 可以没有 provider profile，也最多只有一个；由 `providers.user_id UNIQUE` 保证。
- `SERVICE_REQUESTS ||--o| BOOKINGS` 和 `QUOTES ||--o| BOOKINGS`：一个 request / quote 最多形成一个 booking。
- `BOOKINGS ||--o| REVIEWS`：一个 booking 最多一条 review。
- `USERS ↔ ROLES`、`PROVIDERS ↔ LOCATIONS`、`USERS ↔ PROVIDERS（收藏）` 分别通过 `USER_ROLES`、`PROVIDER_SERVICE_AREAS`、`FAVORITES` 实现 N:M。
- `AVAILABILITY` 只直接关联 `PROVIDERS`，当前没有与 `SERVICES` 或 `BOOKINGS` 的直接 FK。
- 分析表关系使用可空 FK 和 `SET NULL`；图中的 `o|` 表示该父目标对一条分析记录是可选的。
- `SCHEMA_MIGRATIONS` 是独立技术表，没有业务 FK。

## Mermaid 无法展示但数据库实际执行的规则

- `bookings_validate_consistency`：核对 request customer、accepted quote、provider/service、金额与币种。
- `reviews_validate_consistency`：只允许 completed booking 的真实 customer/provider 组合。
- `conversations_validate_consistency`：核对 request/booking 与会话双方。
- `messages_validate_sender`：发送者必须是会话 customer 或 provider 对应 user。
- `reviews_update_provider_rating`：评价增删改后刷新 provider 平均分和评价数。
- 13 个 `updated_at` 触发器自动维护可变表的更新时间。
- 48 个显式索引以及 PK/UNIQUE 自动索引服务于身份、发现、排期、消息、通知和分析查询。
