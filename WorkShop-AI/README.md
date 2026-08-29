# WorkShop AI

WorkShop AI is a university project for a local-service marketplace that connects customers with service providers. Week 3 now includes the Node.js/Express Backend API V1, Database V1, password authentication, JWT sessions, customer/provider accounts, marketplace catalog and request flows, and REST foundations for support modules.

AI functionality, OAuth flows, real payment gateways, WebSocket messaging, and notification delivery providers are intentionally deferred. The payment API in this milestone stores internal mock-lifecycle records only and never processes money.

## Prerequisites

- Node.js 20 or newer
- npm 10 or newer
- PostgreSQL 16 or newer, either installed locally or run with Docker
- Docker Desktop and Docker Compose are optional

## Backend setup

From the repository root, create the environment file used by both Docker Compose and the backend:

```powershell
Copy-Item backend/.env.example .env
```

Edit `.env` and replace the local database password and both JWT placeholders. The access and refresh secrets must be different random values of at least 32 characters. Google and Apple values may remain empty because those integrations are pending external credentials.

One PowerShell option for generating each JWT secret is:

```powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

Install backend packages:

```powershell
Set-Location backend
npm install
Set-Location ..
```

For a fresh Docker-based setup, the complete command sequence from the repository root is:

```powershell
Copy-Item backend/.env.example .env
# Edit .env and replace DB_PASSWORD and both JWT secret placeholders.
docker compose up -d
cd backend
npm install
npm run db:validate
npm run db:migrate
npm run db:seed
npm run db:status
npm run dev
```

Use a second terminal in `backend/` to run `npm test` while the development server is running.

## Start PostgreSQL with Docker

Run this from the repository root after creating `.env`:

```powershell
docker compose up -d
docker compose ps
```

The Compose service exposes PostgreSQL only on `127.0.0.1` and persists its data in the `workshop_ai_postgres_data` volume.

## Start PostgreSQL manually

If Docker is unavailable, install PostgreSQL 16 or newer and create a local database/user matching these `.env` variables:

- `DB_HOST`
- `DB_PORT`
- `DB_NAME`
- `DB_USER`
- `DB_PASSWORD`

Ensure PostgreSQL is running and that the configured user owns or can connect to the configured database.

## Apply Database V1 locally

After PostgreSQL is healthy, run from `backend/`:

```powershell
npm run db:validate
npm run db:migrate
npm run db:seed
npm run db:status
```

- `db:validate` performs repository-only consistency checks and does not connect to PostgreSQL.
- `db:migrate` applies pending migrations transactionally and records SHA-256 checksums.
- `db:seed` safely upserts the three baseline roles and six initial categories.
- `db:status` verifies connectivity, prints the PostgreSQL version, and lists applied/pending migrations.

Verify the Docker database itself from the repository root:

```powershell
docker compose ps
docker compose exec postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

The PostgreSQL service should report `healthy`, `pg_isready` should report that it is accepting connections, and `npm run db:status` should report seven applied migrations with zero pending.

## Database troubleshooting

### Docker is not installed

Install Docker Desktop and enable Docker Compose, or use a manual PostgreSQL 16+ installation. With manual PostgreSQL, create the configured role/database using an administrator account, then run the same `db:migrate`, `db:seed`, and `db:status` commands.

### Port 5432 is already occupied

Find the listener:

```powershell
Get-NetTCPConnection -LocalPort 5432 -State Listen
```

Either stop the conflicting local service or change `DB_PORT` in `.env` to an unused host port such as `5433`, then rerun `docker compose up -d`. PostgreSQL remains on port 5432 inside the container.

### Database credentials are incorrect

Confirm `DB_NAME`, `DB_USER`, and `DB_PASSWORD` in `.env` match the database. PostgreSQL Docker initialization variables only apply when its data volume is first created. If the volume already contains data, restore the original credentials or update the role from PostgreSQL. Recreating the volume with `docker compose down -v` permanently deletes the local database and should only be used when that data is disposable.

## Run the API

From `backend/`:

```powershell
npm run dev
```

The default server address is `http://localhost:3001`. Check process health with:

```powershell
Invoke-RestMethod http://localhost:3001/api/v1/health
```

Expected response:

```json
{
  "status": "ok",
  "service": "workshop-ai-api",
  "apiVersion": "v1"
}
```

This endpoint is a process-liveness check only. It does not claim that PostgreSQL is reachable.

## Authentication and accounts

All request and response bodies use JSON. Protected routes require the access token returned by registration, login, or refresh:

```http
Authorization: Bearer <access-token>
Content-Type: application/json
```

Registering creates one `users` row, one Argon2id-backed password `auth_accounts` row, the `customer` role assignment, and a hashed refresh-token record in a single transaction:

```powershell
$session = Invoke-RestMethod -Method Post `
  -Uri http://localhost:3001/api/v1/auth/register `
  -ContentType 'application/json' `
  -Body '{"name":"Alex Customer","email":"alex@example.com","password":"use-a-long-unique-password"}'
```

Login and use a protected current-user endpoint:

```powershell
$session = Invoke-RestMethod -Method Post `
  -Uri http://localhost:3001/api/v1/auth/login `
  -ContentType 'application/json' `
  -Body '{"email":"alex@example.com","password":"use-a-long-unique-password"}'

$headers = @{ Authorization = "Bearer $($session.tokens.accessToken)" }
Invoke-RestMethod http://localhost:3001/api/v1/users/me -Headers $headers
```

Rotate a refresh token or revoke it on logout:

```powershell
$refreshBody = @{ refreshToken = $session.tokens.refreshToken } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post `
  -Uri http://localhost:3001/api/v1/auth/refresh `
  -ContentType 'application/json' `
  -Body $refreshBody

$logoutBody = @{ refreshToken = $session.tokens.refreshToken } | ConvertTo-Json
Invoke-RestMethod -Method Post `
  -Uri http://localhost:3001/api/v1/auth/logout `
  -ContentType 'application/json' `
  -Body $logoutBody
```

Refresh tokens are one-time tokens: a successful refresh revokes the supplied token and returns a replacement. Access tokens contain only the user ID, roles, token type, and standard JWT timing/issuer/audience claims. Creating a provider profile adds the `provider` role in the database; refresh or log in again before calling a provider-role-protected route so the new access token contains the updated role.

### Authentication/account endpoints

| Method | Endpoint | Authentication | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Public | Create a customer password account and token pair. |
| `POST` | `/api/v1/auth/login` | Public | Authenticate by email/password and return a token pair. |
| `POST` | `/api/v1/auth/refresh` | Refresh token in body | Rotate a refresh token and return a new token pair. |
| `POST` | `/api/v1/auth/logout` | Refresh token in body | Revoke the supplied refresh token. |
| `GET` | `/api/v1/auth/me` | Bearer access token | Return the authenticated user. |
| `GET` | `/api/v1/users/me` | Bearer access token | Return the current customer/account profile. |
| `PATCH` | `/api/v1/users/me` | Bearer access token | Update only `displayName` and/or `phone`. |
| `POST` | `/api/v1/providers` | Bearer access token | Create the caller's provider profile and assign the provider role. |
| `GET` | `/api/v1/providers/:id` | Public | Return the public provider profile. |
| `PATCH` | `/api/v1/providers/:id` | Provider/admin bearer token | Update an owned provider profile; admins are architecture-ready. |

Registration accepts `name`, `email`, and a password of 12–128 characters. Provider create/update accepts `businessName`, `profileDescription`, and `experienceYears`; verification and rating fields are system-managed. Validation and API errors use a consistent `{ "error": { "code", "message", "details" } }` shape, with `details` present only when appropriate.

## Backend API V1

The complete request fields, status rules, ownership behavior, examples, response conventions, and known boundaries are documented in [docs/week3-api.md](docs/week3-api.md).

| Module | Endpoints | Access summary |
| --- | --- | --- |
| Categories | `GET /categories`, `GET /categories/:id` | Public. |
| Services | `POST/GET /services`, `GET/PATCH/DELETE /services/:id` | Active reads are public; unpublished reads and writes are provider-owner/admin scoped; delete deactivates. |
| Locations | `POST/GET /locations`, `GET/PATCH /locations/:id` | Public reads; authenticated creation; admin update. |
| Service areas | `POST/GET /providers/:providerId/service-areas`, `PATCH/DELETE /provider-service-areas/:id` | Public list; provider-owner/admin writes. |
| Availability | `POST/GET /providers/:providerId/availability`, `PATCH/DELETE /availability/:id` | Public list; provider-owner/admin writes. |
| Service requests | `POST/GET /service-requests`, `GET/PATCH /service-requests/:id` | Authenticated, with customer ownership and provider discovery rules. |
| Quotes | `POST/GET /service-requests/:requestId/quotes`, `GET/PATCH /quotes/:id` | Request customer, quoting provider, or admin as appropriate. |
| Bookings | `POST/GET /bookings`, `GET/PATCH /bookings/:id` | Booking participants/admin. |
| Favorites | `POST/DELETE /favorites/:providerId`, `GET /favorites` | Authenticated customer. |
| Messages | `POST/GET /conversations`, `GET/POST /conversations/:id/messages` | Conversation participants/admin. REST only. |
| Reviews | `POST /bookings/:bookingId/reviews`, `GET /providers/:providerId/reviews` | Booking customer writes; public reads. |
| Payments | `POST /bookings/:bookingId/payments`, `GET /payments` | Booking participants/admin; mock lifecycle only. |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read` | Authenticated owner only. |

All routes above are under `/api/v1`. Growing list endpoints use `?page=1&limit=20` pagination and controlled module-specific filters.

Example provider service creation:

```powershell
$body = @{
  categoryId = '<category-uuid>'
  title = 'Residential Electrical Repair'
  description = 'Safe residential electrical repairs.'
  priceMinor = 12500
  currency = 'AUD'
  skills = @('switchboards', 'fault finding')
  status = 'active'
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://localhost:3001/api/v1/services `
  -Headers @{ Authorization = 'Bearer <provider-access-token>' } `
  -ContentType 'application/json' `
  -Body $body
```

### OAuth status

Google Sign-In and Apple Sign-In are **PENDING EXTERNAL CREDENTIALS**. The existing `auth_accounts` model and the placeholders in `backend/.env.example` prepare for those providers, but there are intentionally no OAuth endpoints or simulated successful flows in this phase. Required future values include Google client ID/secret and Apple client, team, key, and private-key values.

## Run tests

From `backend/`:

```powershell
npm test
```

The auth/account and Backend API V1 integration suites each run against a uniquely named temporary PostgreSQL schema, apply the real seven migrations and seed SQL, and drop only that schema after the suite. They do not modify normal development data.

Final Week 3 audit result: 5 test suites passed, 59 tests passed, and 0 tests failed.

## Current structure

```text
backend/
  database/
    migrations/
    scripts/
    seeds/
  src/
    config/
    controllers/
    middleware/
    repositories/
    routes/
    services/
    utils/
    validators/
    app.js
    server.js
  tests/
  .env.example
  package.json
docs/
  WEEK3_COMPLETION_CHECKLIST.md
  week3-api.md
  week3-database-dictionary.md
  week3-database-plan.md
  week3-erd.md
AGENTS.md
docker-compose.yml
```

## Database design status

The implemented schema, constraints, deletion rules, index strategy, migration order, and later pgvector extension path are documented in [docs/week3-database-plan.md](docs/week3-database-plan.md). The matching Mermaid diagram is in [docs/week3-erd.md](docs/week3-erd.md), and the concise table reference is [docs/week3-database-dictionary.md](docs/week3-database-dictionary.md). Final requirement-by-requirement evidence is recorded in [docs/WEEK3_COMPLETION_CHECKLIST.md](docs/WEEK3_COMPLETION_CHECKLIST.md).

Database V1 has been validated locally against PostgreSQL 16.15: seven migrations applied, zero pending, and the repeatable seed/status commands succeeded.
