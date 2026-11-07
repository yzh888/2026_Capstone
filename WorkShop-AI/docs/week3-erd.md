# Week 3 Database V1 - Implemented ERD

This ERD represents the Database V1 schema specified by the ordered PostgreSQL migrations through `033` (numbers `028`–`029` are the Pricing team's tables; `031` adds only indexes; `032` changes sensitive-field column types; `033` adds quote time-confirmation flags). Nullable fields are not marked separately by Mermaid, so nullability and complete checks remain authoritative in SQL. See [week3-database-dictionary.md](week3-database-dictionary.md) for a concise table-by-table reference.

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
        int auth_version
        text profile_image_storage_key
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
        text profile_image_storage_key
        int experience_years
        varchar verification_status
        varchar operational_status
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
        varchar geocoding_provider
        text external_place_id
        varchar visibility
        uuid owner_user_id FK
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
        timestamptz admin_removed_at
        text admin_removal_reason
        timestamptz created_at
        timestamptz updated_at
    }

    CAMPAIGNS {
        uuid id PK
        varchar title
        text description
        varchar target_type
        timestamptz starts_at
        timestamptz ends_at
        boolean is_published
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    CAMPAIGN_CATEGORIES {
        uuid campaign_id PK,FK
        varchar target_type FK
        uuid category_id PK,FK
    }

    CAMPAIGN_SERVICES {
        uuid campaign_id PK,FK
        varchar target_type FK
        uuid service_id PK,FK
    }

    PRICING_DECLARATIONS {
        uuid id PK
        uuid service_id FK,UK
        uuid quote_id FK,UK
        uuid category_id FK
        bigint amount_minor
        char currency
        text source_revision
        jsonb details
        uuid confirmed_by FK
        timestamptz confirmed_at
        text review_status
        uuid reviewed_by FK
        timestamptz reviewed_at
        text review_reference
    }

    PRICING_OBSERVATION_COVERAGE {
        text kind PK
        timestamptz started_at
    }

    PRICING_DECLARATION_EVENTS {
        bigint id PK
        uuid service_id FK
        uuid quote_id FK
        uuid provider_id FK
        uuid category_id FK
        text event_kind
        timestamptz recorded_at
        jsonb snapshot
    }

    PRICING_DEMAND_EVENTS {
        uuid request_id PK,FK
        uuid category_id FK
        char country_code
        text city
        text district
        timestamptz submitted_at
        timestamptz recorded_at
    }

    PRICING_REGISTRY_INSTALLATION {
        boolean singleton PK
        uuid instance_id UK
        text origin
    }

    PRICING_APPROVAL_AUTHORITIES {
        uuid user_id PK,FK
        text purpose PK
        timestamptz revoked_at
    }

    PRICING_REGISTRY_VERSIONS {
        uuid id PK
        jsonb configuration
        jsonb analytics_policy
        text content_digest
        uuid created_by FK
        timestamptz created_at
        timestamptz revoked_at
    }

    PRICING_REGISTRY_APPROVALS {
        uuid version_id PK,FK
        text purpose PK
        uuid approved_by FK
        text reference
        timestamptz approved_at
        timestamptz revoked_at
    }

    PRICING_REGISTRY_DEPLOYMENT {
        boolean singleton PK
        boolean enabled
        uuid version_id FK
        uuid revision
        uuid changed_by FK
    }

    PRICING_PILOT_ADMISSIONS {
        uuid user_id PK,FK
        uuid version_id FK
        uuid grant_id
        uuid admitted_by FK
        timestamptz expires_at
        timestamptz revoked_at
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
        uuid provider_id FK
        uuid service_id FK
        uuid submission_id
        char submission_fingerprint
        text raw_query
        text description
        bigint budget_min_minor
        bigint budget_max_minor
        char currency
        timestamptz preferred_start_at
        timestamptz preferred_end_at
        varchar urgency
        varchar status
        varchar provider_response_status
        text provider_response_note
        timestamptz provider_response_updated_at
        varchar provider_response_reason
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
        uuid service_request_id FK
        uuid quote_id FK
        uuid location_id FK
        timestamptz starts_at
        timestamptz ends_at
        bigint agreed_price_minor
        char currency
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }

    CUSTOMER_REFERENCE_REQUESTS {
        uuid id PK
        uuid service_request_id FK
        uuid provider_id FK
        uuid requester_customer_id FK
        uuid reference_customer_id FK
        uuid reference_booking_id FK
        text request_message
        text response_text
        varchar status
        timestamptz decision_at
        timestamptz answered_at
        timestamptz created_at
        timestamptz updated_at
    }

    REVIEWS {
        uuid id PK
        uuid booking_id FK,UK
        uuid customer_id FK
        uuid provider_id FK
        smallint overall_rating
        smallint service_quality_rating
        smallint communication_rating
        smallint price_satisfaction_rating
        smallint punctuality_rating
        text review_text
        timestamptz created_at
        timestamptz updated_at
    }

    REVIEW_ANALYSES {
        uuid id PK
        uuid review_id FK,UK
        varchar status
        varchar skip_reason
        varchar contract_version
        jsonb input_payload
        varchar sentiment
        numeric sentiment_score
        text[] complaints
        text[] strengths
        numeric fake_risk_score
        boolean is_suspicious
        boolean service_reported_suspicious
        text[] suspicious_reasons
        varchar model_version
        numeric risk_threshold
        varchar risk_policy_version
        smallint attempt_count
        timestamptz next_attempt_at
        timestamptz lease_expires_at
        uuid claim_token
        varchar last_error_code
        timestamptz analyzed_at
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

    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK
        varchar type
        varchar title
        text body
        jsonb metadata
        varchar dedupe_key
        timestamptz read_at
        timestamptz created_at
    }

    PUSH_DEVICES {
        uuid id PK
        uuid user_id FK
        uuid installation_id UK
        varchar platform
        varchar push_token
        timestamptz disabled_at
        varchar disabled_reason
        integer registration_version
        timestamptz last_registered_at
        timestamptz created_at
        timestamptz updated_at
    }

    PUSH_DELIVERIES {
        uuid id PK
        uuid notification_id FK
        uuid device_id FK
        uuid user_id FK
        varchar status
        smallint attempt_count
        smallint receipt_attempt_count
        timestamptz next_attempt_at
        timestamptz lease_expires_at
        uuid claim_token
        varchar ticket_id
        integer sent_registration_version
        varchar last_error_code
        timestamptz ticketed_at
        timestamptz finished_at
        timestamptz created_at
        timestamptz updated_at
    }

    FEEDBACK {
        uuid id PK
        uuid user_id FK
        varchar type
        varchar subject
        text description
        varchar status
        text admin_response
        uuid handled_by FK
        timestamptz created_at
        timestamptz updated_at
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
        uuid provider_id FK
        uuid service_id FK
        uuid category_id FK
        uuid request_id FK
        varchar interaction_type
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

    PROVIDER_BUSINESS_DETAILS {
        uuid id PK
        uuid provider_id FK,UK
        varchar entity_type
        varchar commercial_status
        varchar legal_name
        varchar trade_name
        varchar registered_brand_name
        varchar tax_office
        text tax_number
        text mersis_number
        varchar kep_address
        uuid registered_location_id FK
        timestamptz created_at
        timestamptz updated_at
    }

    PROVIDER_CREDENTIALS {
        uuid id PK
        uuid provider_id FK
        uuid category_id FK
        varchar credential_type_code
        varchar credential_name
        varchar issuer
        text credential_number
        text document_storage_key
        date issue_date
        date expiry_date
        varchar verification_status
        timestamptz verified_at
        text rejection_reason
        boolean is_public
        text original_filename
        varchar mime_type
        bigint size_bytes
        timestamptz created_at
        timestamptz updated_at
    }

    PROVIDER_VERIFICATION_SUBMISSIONS {
        uuid id PK
        uuid provider_id FK
        varchar status
        timestamptz submitted_at
        uuid reviewed_by_user_id FK
        timestamptz reviewed_at
        text review_note
        text rejection_reason
    }

    PROVIDER_VERIFICATION_SNAPSHOTS {
        uuid submission_id PK,FK
        varchar business_name
        text profile_description
        smallint experience_years
        varchar entity_type
        varchar commercial_status
        varchar legal_name
        varchar trade_name
        varchar registered_brand_name
        varchar tax_office
        text tax_number
        text mersis_number
        varchar kep_address
        uuid registered_location_id FK
        timestamptz business_details_created_at
        timestamptz business_details_updated_at
        timestamptz captured_at
    }

    PROVIDER_VERIFICATION_SUBMISSION_CREDENTIALS {
        uuid submission_id PK,FK
        uuid provider_id FK
        uuid credential_id PK,FK
        uuid replaces_credential_id FK
    }

    PROVIDER_PORTFOLIO_ITEMS {
        uuid id PK
        uuid provider_id FK
        uuid service_id FK
        varchar media_type
        text media_storage_key
        text thumbnail_storage_key
        text caption
        int sort_order
        boolean is_public
        text original_filename
        varchar mime_type
        bigint size_bytes
        timestamptz created_at
        timestamptz updated_at
    }

    SERVICE_REQUEST_ATTACHMENTS {
        uuid id PK
        uuid service_request_id FK
        uuid uploaded_by FK
        text storage_key
        text original_filename
        varchar mime_type
        bigint size_bytes
        timestamptz created_at
    }

    AI_CONVERSATIONS {
        uuid id PK
        uuid user_id FK
        uuid creation_request_id
        char creation_request_hash
        jsonb task_state
        int state_revision
        timestamptz created_at
        timestamptz updated_at
    }

    AI_MESSAGES {
        uuid id PK
        uuid conversation_id FK
        uuid turn_id FK
        bigint sequence_no
        varchar role
        text body
        jsonb structured_content
        uuid client_request_id
        char request_hash
        varchar processing_status
        int input_revision
        jsonb task_snapshot
        jsonb execution_metadata
        varchar error_code
        timestamptz created_at
        timestamptz finished_at
    }

    AI_TOOL_EVENTS {
        uuid id PK
        uuid conversation_id FK
        uuid turn_id FK
        varchar call_id
        varchar tool_name
        varchar tool_version
        int task_revision
        jsonb arguments
        jsonb result
        varchar status
        varchar error_code
        int duration_ms
        timestamptz started_at
        timestamptz finished_at
    }

    USERS ||--o{ USER_ROLES : has
    ROLES ||--o{ USER_ROLES : grants
    USERS ||--o{ AUTH_ACCOUNTS : authenticates_with
    AUTH_ACCOUNTS ||--o{ REFRESH_TOKENS : issues
    REFRESH_TOKENS o|--o| REFRESH_TOKENS : replaces
    USERS ||--o| PROVIDERS : owns_profile
    USERS o|--o{ LOCATIONS : owns_private

    CATEGORIES o|--o{ CATEGORIES : contains
    PROVIDERS ||--o{ PROVIDER_SERVICE_AREAS : covers
    LOCATIONS ||--o{ PROVIDER_SERVICE_AREAS : defines_area
    PROVIDERS ||--o{ SERVICES : offers
    CATEGORIES ||--o{ SERVICES : classifies
    USERS ||--o{ CAMPAIGNS : creates
    CAMPAIGNS ||--o{ CAMPAIGN_CATEGORIES : selects_categories
    CATEGORIES ||--o{ CAMPAIGN_CATEGORIES : is_selected
    CAMPAIGNS ||--o{ CAMPAIGN_SERVICES : selects_services
    SERVICES ||--o{ CAMPAIGN_SERVICES : is_selected
    SERVICES |o--o| PRICING_DECLARATIONS : declares_listing_price
    QUOTES |o--o| PRICING_DECLARATIONS : declares_quote_price
    CATEGORIES ||--o{ PRICING_DECLARATIONS : classifies_price
    USERS ||--o{ PRICING_DECLARATIONS : confirms_or_reviews
    SERVICES o|--o{ PRICING_DECLARATION_EVENTS : listing_price_history
    QUOTES o|--o{ PRICING_DECLARATION_EVENTS : quote_price_history
    PROVIDERS ||--o{ PRICING_DECLARATION_EVENTS : price_history
    CATEGORIES o|--o{ PRICING_DECLARATION_EVENTS : price_event_category
    SERVICE_REQUESTS ||--o| PRICING_DEMAND_EVENTS : first_submission
    CATEGORIES o|--o{ PRICING_DEMAND_EVENTS : demand_category
    USERS ||--o{ PRICING_APPROVAL_AUTHORITIES : holds_authority
    USERS ||--o{ PRICING_REGISTRY_VERSIONS : creates_version
    PRICING_REGISTRY_VERSIONS ||--o{ PRICING_REGISTRY_APPROVALS : approved_for
    USERS ||--o{ PRICING_REGISTRY_APPROVALS : approves
    PRICING_REGISTRY_VERSIONS o|--o| PRICING_REGISTRY_DEPLOYMENT : deployed_version
    USERS o|--o{ PRICING_REGISTRY_DEPLOYMENT : changes_deployment
    USERS ||--o| PRICING_PILOT_ADMISSIONS : admitted_user
    PRICING_REGISTRY_VERSIONS ||--o{ PRICING_PILOT_ADMISSIONS : admits_under
    USERS ||--o{ PRICING_PILOT_ADMISSIONS : admits
    PROVIDERS ||--o{ AVAILABILITY : schedules

    USERS ||--o{ SERVICE_REQUESTS : creates
    CATEGORIES o|--o{ SERVICE_REQUESTS : categorizes
    LOCATIONS ||--o{ SERVICE_REQUESTS : requested_at
    PROVIDERS o|--o{ SERVICE_REQUESTS : addressed_to
    SERVICES o|--o{ SERVICE_REQUESTS : requested_service
    SERVICE_REQUESTS ||--o{ SERVICE_REQUEST_ATTACHMENTS : carries
    USERS ||--o{ SERVICE_REQUEST_ATTACHMENTS : uploads
    SERVICE_REQUESTS ||--o{ QUOTES : receives
    PROVIDERS ||--o{ QUOTES : submits
    SERVICES o|--o{ QUOTES : prices
    QUOTES ||--o{ BOOKINGS : accepted_as
    USERS ||--o{ BOOKINGS : books
    PROVIDERS ||--o{ BOOKINGS : fulfils
    SERVICES o|--o{ BOOKINGS : schedules
    SERVICE_REQUESTS ||--o{ BOOKINGS : results_in
    LOCATIONS ||--o{ BOOKINGS : occurs_at
    SERVICE_REQUESTS ||--o{ CUSTOMER_REFERENCE_REQUESTS : requests_references
    PROVIDERS ||--o{ CUSTOMER_REFERENCE_REQUESTS : is_referenced
    USERS ||--o{ CUSTOMER_REFERENCE_REQUESTS : requests_reference
    USERS ||--o{ CUSTOMER_REFERENCE_REQUESTS : provides_reference
    BOOKINGS ||--o{ CUSTOMER_REFERENCE_REQUESTS : verifies_previous_customer
    BOOKINGS ||--o| REVIEWS : receives
    USERS ||--o{ REVIEWS : writes
    PROVIDERS ||--o{ REVIEWS : is_reviewed
    REVIEWS ||--o| REVIEW_ANALYSES : has_analysis
    BOOKINGS ||--o{ PAYMENTS : has
    USERS ||--o{ PAYMENTS : pays

    USERS ||--o{ CONVERSATIONS : starts
    PROVIDERS ||--o{ CONVERSATIONS : participates_in
    SERVICE_REQUESTS o|--o{ CONVERSATIONS : discusses
    BOOKINGS o|--o{ CONVERSATIONS : relates_to
    CONVERSATIONS ||--o{ MESSAGES : contains
    USERS ||--o{ MESSAGES : sends
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ PUSH_DEVICES : registers
    NOTIFICATIONS ||--o{ PUSH_DELIVERIES : is_pushed_as
    PUSH_DEVICES ||--o{ PUSH_DELIVERIES : receives
    USERS ||--o{ PUSH_DELIVERIES : is_recipient_of
    USERS ||--o{ FEEDBACK : submits
    USERS o|--o{ FEEDBACK : handles
    USERS ||--o{ FAVORITES : saves
    PROVIDERS ||--o{ FAVORITES : is_saved

    USERS o|--o{ USER_INTERACTIONS : generates
    PROVIDERS o|--o{ USER_INTERACTIONS : targets_provider
    SERVICES o|--o{ USER_INTERACTIONS : targets_service
    CATEGORIES o|--o{ USER_INTERACTIONS : targets_category
    SERVICE_REQUESTS o|--o{ USER_INTERACTIONS : relates_to_request
    USERS o|--o{ RECOMMENDATION_LOGS : receives
    SERVICE_REQUESTS o|--o{ RECOMMENDATION_LOGS : drives
    PROVIDERS o|--o{ RECOMMENDATION_LOGS : recommends_provider
    SERVICES o|--o{ RECOMMENDATION_LOGS : recommends_service

    PROVIDERS ||--o| PROVIDER_BUSINESS_DETAILS : has_business_identity
    LOCATIONS o|--o{ PROVIDER_BUSINESS_DETAILS : registered_at
    PROVIDERS ||--o{ PROVIDER_CREDENTIALS : holds
    CATEGORIES o|--o{ PROVIDER_CREDENTIALS : qualifies_for
    PROVIDERS ||--o{ PROVIDER_VERIFICATION_SUBMISSIONS : submits_for_review
    USERS o|--o{ PROVIDER_VERIFICATION_SUBMISSIONS : reviews
    PROVIDER_VERIFICATION_SUBMISSIONS ||--o| PROVIDER_VERIFICATION_SNAPSHOTS : captures_details
    LOCATIONS ||--o{ PROVIDER_VERIFICATION_SNAPSHOTS : recorded_as_registered_location
    PROVIDER_VERIFICATION_SUBMISSIONS ||--o{ PROVIDER_VERIFICATION_SUBMISSION_CREDENTIALS : includes
    PROVIDER_CREDENTIALS ||--o{ PROVIDER_VERIFICATION_SUBMISSION_CREDENTIALS : submitted_as
    PROVIDER_CREDENTIALS o|--o{ PROVIDER_VERIFICATION_SUBMISSION_CREDENTIALS : replaces
    PROVIDERS ||--o{ PROVIDER_PORTFOLIO_ITEMS : showcases
    SERVICES o|--o{ PROVIDER_PORTFOLIO_ITEMS : illustrates

    USERS ||--o{ AI_CONVERSATIONS : chats_with_assistant
    AI_CONVERSATIONS ||--o{ AI_MESSAGES : contains
    AI_MESSAGES o|--o{ AI_MESSAGES : replies_to
    AI_CONVERSATIONS ||--o{ AI_TOOL_EVENTS : records
    AI_MESSAGES ||--o{ AI_TOOL_EVENTS : runs_during
```

## Relationship notes

- `USERS` to `PROVIDERS` is one-to-zero-or-one; provider-specific data never duplicates identity credentials.
- `USERS` to `ROLES` is many-to-many through `USER_ROLES`.
- A `LOCATION` is either public with no owner or private with exactly one owning `USER`; this is enforced by the location visibility and owner constraints.
- `PROVIDERS` to `LOCATIONS` is many-to-many through `PROVIDER_SERVICE_AREAS`.
- Customer `USERS` to `PROVIDERS` is many-to-many through `FAVORITES`.
- A `SERVICE_REQUEST` or `QUOTE` may have multiple Booking records over time after cancellations. Migration `009` enforces at most one non-cancelled Booking per request and per quote with partial unique indexes; the ERD shows the historical one-to-many relationship because Mermaid cannot express conditional uniqueness.
- A booking can have zero or one review, and the booking foreign key is unique in `REVIEWS`.
- A review can have one current analysis task/result. Its unique `review_id` cascades on review deletion; only completed analyses contribute sentiment and risk results.
- A reference request links a prospective customer's service request to a previous customer's completed booking with the same provider. The previous customer may accept, decline, or provide one response.
- A `PUSH_DEVICES` row is one app installation, identified by a random `installation_id`. It belongs to the user who registered it last; at most one active row may hold a given Expo push token.
- `PUSH_DELIVERIES` holds one push task per notification and device (unique pair). `user_id` records the recipient when the task was queued, so a task is cancelled if the device later moves to another account.
- A feedback ticket belongs to one submitting `USER`; an optional handling `USER` records the last administrator who processed it.
- An administrator-removed `SERVICE` keeps its existing row and historical relationships. `admin_removed_at` and `admin_removal_reason` must both be set or both be null; a removed service has `status = 'inactive'`.
- A `CAMPAIGN` selects at least one Category or at least one Service, never both. The junction tables use composite keys to prevent duplicate selections and a constrained target type to prevent mixed modes. A deferred constraint trigger checks the nonempty target set at transaction commit.
- Category-targeted Campaigns include Services in each selected Category and its descendants at read time; overlapping branches yield each eligible Service once. Service-targeted Campaigns include only selected Services. Public eligibility also depends on the Campaign time window, publication flag, and each Service's current public availability. The Campaign row and selected targets remain when visibility changes.
- Campaign target junction rows cascade if a Campaign is physically deleted; referenced Categories, Services and the creator `USER` are restricted from deletion while referenced. V1 exposes no Campaign deletion endpoint.
- A verification submission has at most one business snapshot. Its `submission_id` is both the primary key and a foreign key; existing submissions created before migration `021` may have no snapshot. Each snapshot records the business details and registered location captured for that application.
- An `AI_CONVERSATION` belongs to one customer `USER` and cascades on user deletion. Each `AI_MESSAGES` assistant reply and each `AI_TOOL_EVENTS` row points to the user turn (`turn_id`) in the same conversation.
- A `PRICING_DECLARATIONS` row records confirmed terms for exactly one Service listing or one Quote. `PRICING_DECLARATION_EVENTS` and `PRICING_DEMAND_EVENTS` are append-only observation history written by triggers; source deletion cascades and advances `PRICING_OBSERVATION_COVERAGE`. The registry tables (`PRICING_REGISTRY_*`, `PRICING_APPROVAL_AUTHORITIES`, `PRICING_PILOT_ADMISSIONS`) are dormant configuration; versions and approvals are immutable except one-way revocation.
- A declined `SERVICE_REQUESTS` row may carry `provider_response_reason`, a preset decline code; it must be null for any other provider response.
- Optional analytical/log targets use nullable foreign keys with `ON DELETE SET NULL` so logs can remain.
- `SCHEMA_MIGRATIONS` is a technical table used only by the migration runner and has no business relationships.

The SQL migrations define checks, unique pairs, partial indexes, and deletion actions that Mermaid cannot express directly.

## Week 10 Pricing extension

```mermaid
erDiagram
  SERVICES o|--o| PRICING_DECLARATIONS : "listing declaration"
  QUOTES o|--o| PRICING_DECLARATIONS : "quote declaration"
  CATEGORIES ||--o{ PRICING_DECLARATIONS : "binds category"
  USERS ||--o{ PRICING_DECLARATIONS : "confirms or separately reviews"
```

Migration `028` requires exactly one of service_id/quote_id, not both. A declaration cannot establish current price authority after its bound amount/currency/category/revision changes. Review identity/reference stays private. This later extension is separate from the historical Week 3 table counts.

Migration `029` adds prospective immutable observation events:

```mermaid
erDiagram
  SERVICES o|--o{ PRICING_DECLARATION_EVENTS : "listing versions"
  QUOTES o|--o{ PRICING_DECLARATION_EVENTS : "private quote versions"
  PROVIDERS ||--o{ PRICING_DECLARATION_EVENTS : "owns source"
  CATEGORIES o|--o{ PRICING_DECLARATION_EVENTS : "nullable category"
  SERVICE_REQUESTS ||--o| PRICING_DEMAND_EVENTS : "first open submission"
  CATEGORIES o|--o{ PRICING_DEMAND_EVENTS : "original submitted category"
```

`PRICING_OBSERVATION_COVERAGE` records two capture/retention start markers without business FKs. Source deletions cascade; category redaction and cascade deletion conservatively invalidate earlier analytical coverage. These events contain no invented past prices or backfilled demand.

Migration `029` adds dormant approval authority and version lifecycle relationships:

```mermaid
erDiagram
  USERS ||--o{ PRICING_APPROVAL_AUTHORITIES : "explicit purpose permission"
  USERS ||--o{ PRICING_REGISTRY_VERSIONS : "drafts"
  PRICING_REGISTRY_VERSIONS ||--o{ PRICING_REGISTRY_APPROVALS : "policy dataset pilot"
  USERS ||--o{ PRICING_REGISTRY_APPROVALS : "separately approves"
  PRICING_REGISTRY_VERSIONS o|--o| PRICING_REGISTRY_DEPLOYMENT : "disabled by default"
  USERS ||--o| PRICING_PILOT_ADMISSIONS : "customer enrollment"
  PRICING_REGISTRY_VERSIONS ||--o{ PRICING_PILOT_ADMISSIONS : "exact version"
```

`PRICING_REGISTRY_INSTALLATION` is an empty singleton-origin binding without business FKs. No authority, installation, version, approval or enrollment is seeded. Only the disabled deployment singleton exists. New demand events additionally record ingestion time; old availability remains unknown.
