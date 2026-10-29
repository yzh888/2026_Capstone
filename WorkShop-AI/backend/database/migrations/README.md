# Migrations

Database V1 uses ordered PostgreSQL SQL files. Run them from `backend/` with:

```powershell
npm run db:migrate
```

With `backend/docker-compose.yml`, the API service runs migrations before seeding and starting the server. The migrations directory is copied into the API image, so rebuild that image after adding a migration; the running container does not see new SQL files through a bind mount.

The runner:

- sorts files by their three-digit prefix;
- takes a PostgreSQL advisory lock;
- applies each pending file in its own transaction;
- records its SHA-256 checksum in `schema_migrations`;
- refuses to continue if an already-applied file changed or disappeared locally.

Never edit an applied migration. Add the next numbered migration instead.

Migration order:

1. `001_foundation.sql`
2. `002_identity_and_auth.sql`
3. `003_marketplace.sql`
4. `004_requests_quotes_bookings.sql`
5. `005_communication_and_support.sql`
6. `006_ai_data_foundation.sql`
7. `007_indexes_and_integrity.sql`
8. `008_provider_profile_extensions.sql`
9. `009_bookings_allow_rebooking_after_cancel.sql`
10. `010_service_request_targeting.sql`
11. `011_service_request_attachments.sql`
12. `012_service_request_provider_responses.sql`
13. `013_request_clarification_conversations.sql`
14. `014_customer_reference_requests.sql`
15. `015_notification_dedupe.sql`
16. `016_review_analyses.sql`
17. `017_user_profile_image.sql`
18. `018_location_external_identity_and_privacy.sql`
19. `019_ai_v3_foundation.sql`
20. `020_provider_verification_submissions.sql`
21. `021_provider_verification_snapshots.sql`
22. `022_customer_account_auth_version.sql`
23. `023_provider_operational_status.sql`
24. `024_feedback.sql`
25. `025_push_notifications.sql`
26. `026_service_admin_removal.sql`
27. `027_campaigns.sql`
28. `028_pricing_declarations.sql`
29. `029_pricing_observations_and_authority.sql`
30. `030_service_request_decline_reason.sql`
31. `031_pricing_foreign_key_indexes.sql`
32. `032_sensitive_field_encryption.sql`
33. `033_quote_time_confirmation.sql`

Migration `023` adds `providers.operational_status` with an `active` default, an `active`/`suspended` check, and an index for management queries. It marks Providers whose existing `verification_status` is `suspended` as operationally suspended, while leaving their verification status unchanged. The earlier verification result is not inferred.

Migration `025` adds device registration and delivery records for mobile push notifications.

Migration numbers must be unique and increasing; unused numbers are allowed. The runner rejects an earlier unapplied migration when a later migration has already been applied. For example, applying `025` before adding `020`-`024` causes a migration-history gap once those earlier files appear. Keep the complete shared migration set and apply pending files in order.

Migration `026` adds nullable `services.admin_removed_at` and `services.admin_removal_reason`. Both fields must be null or both present; a reason must be non-blank and at most 1000 characters; a removed Service must be `inactive`. The Service and its historical references remain.

Migration `027` adds `campaigns`, `campaign_categories`, and `campaign_services` for Campaign Management. A Campaign targets one or more Categories or one or more Services, never both. Typed composite foreign keys prevent mixing target modes, and deferred constraint triggers require at least one target of the selected type at transaction commit, so an application can replace all targets in one transaction. Category and Service references use `ON DELETE RESTRICT`; target rows cascade only if their Campaign is deleted at the database level. The migration also adds administrator/public lookup indexes and the shared `updated_at` trigger. Publication defaults to false; public display eligibility is evaluated by application queries using the current database time and existing public Service rules, rather than stored lifecycle states.

Migration `030` adds nullable `service_requests.provider_response_reason`. It holds the preset code a provider chose when declining (`unavailable_time`, `service_area`, `service_scope`, `agreement` or `other`) and may only be set while the response is `declined`. Existing rows and note-only declines keep a null reason, so their notes are shown as stored.

Migrations `028` and `029` belong to the Pricing team (source commit `612d0e7` on `delivery/shuxuan-v3-pricing-main-20261025`) and are kept byte-identical. `028` adds `pricing_declarations`. `029` adds the append-only observation events and their triggers, the coverage markers, and the dormant registry tables; it enables no Pricing feature.

Migration `031` belongs to the Pricing team (`d622460` on `integrate/pricing-into-develop`, kept byte-identical). It adds twelve leading indexes for the Pricing foreign keys that had none:

- `pricing_declarations`: `category_id`, `confirmed_by`, `reviewed_by` (partial, non-null)
- `pricing_declaration_events`: `quote_id` (partial), `provider_id`, `category_id` (partial)
- `pricing_registry_versions.created_by`
- `pricing_registry_approvals.approved_by`
- `pricing_registry_deployment`: `version_id`, `changed_by`
- `pricing_pilot_admissions`: `version_id`, `admitted_by`

Static check (`npm run db:validate`, `tests/database-static.test.js`): the checker reads unnamed table `CHECK`/`PRIMARY KEY` constraints, inline `REFERENCES`, `ALTER TABLE ... ADD CONSTRAINT` foreign keys, `CREATE FUNCTION`, and indexes written as `ON table(columns)`. With 001–031 it parses 51 tables, 107 foreign keys, 118 explicit indexes, 17 functions and 44 triggers, matching the PostgreSQL catalog of a schema built from the same files. Every foreign key has a leading index.

Database V1 is forward-only. No automated destructive rollback/reset command is provided. During local development, recreating the Docker volume is possible but permanently deletes its data and must be an explicit manual decision.

Migration `033` stores quote time confirmation without changing existing rows. New quotes with a complete time window freeze that window in `proposed_start_at` / `proposed_end_at` and set `time_window_confirmed`. A provider may set `outside_availability_confirmed` only after explicitly agreeing to the entire partially overlapping window. No overlap cannot be overridden. Booking creation and confirmation preserve conflict checks. Existing quotes keep both flags false and retain the previous scheduling behaviour. Migration `032` is unchanged.
