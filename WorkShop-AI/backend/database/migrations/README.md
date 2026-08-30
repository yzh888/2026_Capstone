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

Database V1 is forward-only. No automated destructive rollback/reset command is provided. During local development, recreating the Docker volume is possible but permanently deletes its data and must be an explicit manual decision.
