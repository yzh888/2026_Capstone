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
20. `025_push_notifications.sql`

Numbers 020-024 belong to migrations on other team branches and are not in this
branch yet. Numbering rules:

- `npm run db:validate` only requires migration numbers to be unique and
  increasing. Gaps are allowed (this rule used to require consecutive numbers;
  it was relaxed so 025 could leave 020-024 free).
- `npm run db:migrate` does not fail just because a number is missing. It
  fails when a database has already applied a later migration and an earlier,
  unapplied one appears afterwards. For example, if 025 runs first and
  020-024 are merged later, the runner stops with "Migration history has a gap".
- For the shared database, merge all migration files first, then apply them
  in order: 020 -> 024 -> 025.

Database V1 is forward-only. No automated destructive rollback/reset command is provided. During local development, recreating the Docker volume is possible but permanently deletes its data and must be an explicit manual decision.
