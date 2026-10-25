# Migrations

Database V1 uses ordered PostgreSQL SQL files. Run them from `backend/` with:

```powershell
npm run db:migrate
```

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
24. `028_pricing_declarations.sql`
25. `029_pricing_observations_and_authority.sql`

Migration `028` adds `pricing_declarations` for explicitly confirmed provider listing/quote terms, current source amount/currency/category/revision, confirmation time and a separate reviewer/evidence reference. It performs no legacy backfill and grants no production Pricing capability. Exactly one service or quote is referenced; reconfirmation and review are authorized Backend transactions. Test this migration only on a new disposable database before any separately authorized deployment. See `docs/pricing-product-development.md` for collection/API and policy boundaries.

Migration `029` first adds prospective, append-only declaration/review/invalidation events and first-open-submission demand events. It backfills no prices or requests. Source deletion cascades remove dependent events and advance the appropriate coverage marker, invalidating earlier completeness claims. Category redaction has the same conservative coverage effect. This grants no production flag, retention duration, comparison or forecasting policy approval. See `docs/pricing-functional-contract.md`.

The remainder of migration `029` supplies dormant versioned configuration/approval, installation-origin binding, explicit approval-authority, disabled deployment and pilot-enrollment storage. No authority, installation or approved policy/data is seeded. Version/approval content is immutable except one-way revocation. It then adds nullable demand ingestion time without backfill and advances demand coverage because earlier ingestion availability is unknown. The observation tables/functions/triggers precede this authority/ingestion extension in the same atomic migration. It enables no feature and is tested only on new disposable databases.

Only **028 and 029** are allocated to Pricing. This isolated checkout contains 25 SQL files: 001–023, then 028–029. Teammates' 024–027 are absent, not represented by placeholders, and their integration is unverified. The runner's history-gap check concerns a pending local file before an already-applied local file; it does not require contiguous numbers. Older already-applied Pricing filenames/checksums are not rewritten: the runner refuses missing/changed history. This working-tree correction is for fresh-database verification and later coordinated team integration, not an authorized upgrade of existing databases.

The separate legacy `db:validate` parser already cannot parse Pricing's table-level CHECK constraints; its frozen Week 3 schema/count assertion remains a known pre-existing limitation. Numeric-order validation now shares the runner's gap-tolerant, unique-prefix rule. Fresh PostgreSQL and the guarded Pricing suite provide the Pricing migration evidence; do not claim the legacy whole-schema validator is green.

Migration `023` adds `providers.operational_status` with an `active` default, an `active`/`suspended` check, and an index for management queries. It marks Providers whose existing `verification_status` is `suspended` as operationally suspended, while leaving their verification status unchanged. The earlier verification result is not inferred.

Database V1 is forward-only. No automated destructive rollback/reset command is provided. During local development, recreating the Docker volume is possible but permanently deletes its data and must be an explicit manual decision.
