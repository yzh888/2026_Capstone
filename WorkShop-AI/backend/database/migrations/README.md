# Migrations

Database V1 uses ordered PostgreSQL SQL files. Run them from `backend/` with:

```powershell
npm run db:migrate
```

With `backend/docker-compose.yml`, the API service runs migrations before seeding and starting the server. The migrations directory is copied into the API image, so rebuild that image after adding a migration; the running container does not see new SQL files through a bind mount.

The runner:

- sorts files by their three-digit prefix;
- allows numeric gaps but rejects duplicate or out-of-order prefixes;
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

Migration `023` adds `providers.operational_status` with an `active` default, an `active`/`suspended` check, and an index for management queries. It marks Providers whose existing `verification_status` is `suspended` as operationally suspended, while leaving their verification status unchanged. The earlier verification result is not inferred.

Migration `025` adds device registration and delivery records for mobile push notifications.

Migration numbers must be unique and increasing; unused numbers are allowed. The runner rejects an earlier unapplied migration when a later migration has already been applied. For example, applying `025` before adding `020`-`024` causes a migration-history gap once those earlier files appear. Keep the complete shared migration set and apply pending files in order.

Migration `026` adds nullable `services.admin_removed_at` and `services.admin_removal_reason`. Both fields must be null or both present; a reason must be non-blank and at most 1000 characters; a removed Service must be `inactive`. The Service and its historical references remain.

Migration `027` adds `campaigns`, `campaign_categories`, and `campaign_services` for Campaign Management. A Campaign targets one or more Categories or one or more Services, never both. Typed composite foreign keys prevent mixing target modes, and deferred constraint triggers require at least one target of the selected type at transaction commit, so an application can replace all targets in one transaction. Category and Service references use `ON DELETE RESTRICT`; target rows cascade only if their Campaign is deleted at the database level. The migration also adds administrator/public lookup indexes and the shared `updated_at` trigger. Publication defaults to false; public display eligibility is evaluated by application queries using the current database time and existing public Service rules, rather than stored lifecycle states.

28. `028_pricing_declarations.sql`
29. `029_pricing_observations_and_authority.sql`
31. `031_pricing_foreign_key_indexes.sql` (030 is reserved by another team member)

Migration `028` adds `pricing_declarations` for explicitly confirmed provider listing/quote terms, current source amount/currency/category/revision, confirmation time and a separate reviewer/evidence reference. It performs no legacy backfill and grants no production Pricing capability. Exactly one service or quote is referenced; reconfirmation and review are authorized Backend transactions. Test this migration only on a new disposable database before any separately authorized deployment. See `docs/pricing-product-development.md` for collection/API and policy boundaries.

Migration `029` first adds prospective, append-only declaration/review/invalidation events and first-open-submission demand events. It backfills no prices or requests. Source deletion cascades remove dependent events and advance the appropriate coverage marker, invalidating earlier completeness claims. Category redaction has the same conservative coverage effect. This grants no production flag, retention duration, comparison or forecasting policy approval. See `docs/pricing-functional-contract.md`.

The remainder of migration `029` supplies dormant versioned configuration/approval, installation-origin binding, explicit approval-authority, disabled deployment and pilot-enrollment storage. No authority, installation or approved policy/data is seeded. Version/approval content is immutable except one-way revocation. It then adds nullable demand ingestion time without backfill and advances demand coverage because earlier ingestion availability is unknown. The observation tables/functions/triggers precede this authority/ingestion extension in the same atomic migration. It enables no feature and is tested only on new disposable databases.

Only **028, 029 and 031** are allocated to Pricing; 030 belongs to another team member. Until that file is merged, the sequence is the team's 001–027 plus Pricing 028, 029 and 031 (30 files, with a gap at 030, which the runner allows). The runner still rejects changed/missing applied history and pending migrations before an already-applied later file. Validate on a fresh disposable database; this does not authorize filling gaps in preserved databases.

Migration `031` adds leading indexes for the twelve Pricing foreign keys from `028`/`029` that had none (declaration category/confirmer/reviewer, event quote/provider/category, registry version author, approver, deployment version/actor, pilot version/admitter), matching the rule that every foreign key has a leading index. It is additive only and safe on databases that already applied `028`/`029`.

`db:validate` now understands the Pricing SQL style: unnamed table-level `CHECK`/`PRIMARY KEY` constraints, inline column `REFERENCES ... ON DELETE`, `CREATE FUNCTION` without `OR REPLACE`, and `CREATE INDEX name ON table(...)` without a space. The four Pricing JSONB columns are on the approved JSONB list, and the Pricing tables are in the main ERD. The whole-schema validator and `tests/database-static.test.js` pass with 30 migration files.

Migration `023` adds `providers.operational_status` with an `active` default, an `active`/`suspended` check, and an index for management queries. It marks Providers whose existing `verification_status` is `suspended` as operationally suspended, while leaving their verification status unchanged. The earlier verification result is not inferred.

Database V1 is forward-only. No automated destructive rollback/reset command is provided. During local development, recreating the Docker volume is possible but permanently deletes its data and must be an explicit manual decision.
