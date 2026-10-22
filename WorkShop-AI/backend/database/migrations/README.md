# Migrations

Database V1 uses ordered PostgreSQL SQL files. Run them from `backend/` with:

```powershell
npm run db:migrate
```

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
24. `024_pricing_declarations.sql`

Migration `024` adds `pricing_declarations` for explicitly confirmed provider listing/quote terms, current source amount/currency/category/revision, confirmation time and a separate reviewer/evidence reference. It performs no legacy backfill and grants no production Pricing capability. Exactly one service or quote is referenced; reconfirmation and review are authorized Backend transactions. Test this migration only on a new disposable database before any separately authorized deployment. See `docs/pricing-product-development.md` for collection/API and policy boundaries.

Migration `023` adds `providers.operational_status` with an `active` default, an `active`/`suspended` check, and an index for management queries. It marks Providers whose existing `verification_status` is `suspended` as operationally suspended, while leaving their verification status unchanged. The earlier verification result is not inferred.

Database V1 is forward-only. No automated destructive rollback/reset command is provided. During local development, recreating the Docker volume is possible but permanently deletes its data and must be an explicit manual decision.
