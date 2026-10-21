# WorkShop AI

WorkShop AI is a university project for a local-service marketplace that connects customers with service providers. Week 3 now includes the Node.js/Express Backend API V1, Database V1, password authentication, JWT sessions, customer/provider accounts, marketplace catalog and request flows, provider avatar and credential-document management, and REST foundations for support modules.

AI functionality, OAuth flows, real payment gateways, and notification delivery providers are intentionally deferred. Saved chat messages are also pushed live over Socket.IO (see [Live chat delivery](#live-chat-delivery)); reconnect recovery and send-retry protection are later work. The payment API in this milestone stores internal mock-lifecycle records only and never processes money.

## Prerequisites

- Node.js 22 or newer (required by `openai` and `google-auth-library`)
- npm 10 or newer
- PostgreSQL 16 or newer, either installed locally or run with Docker
- Docker Desktop and Docker Compose are optional

## Backend setup

From the repository root, create the environment file used by both Docker Compose and the backend:

```powershell
Copy-Item backend/.env.example backend/.env
```

Edit `backend/.env` and replace the database password, both JWT secret placeholders, `GEOAPIFY_API_KEY`, and `LOCATION_SELECTION_TOKEN_SECRET`. The access-token, refresh-token, and location-selection secrets should be separate random values of at least 32 characters.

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
Copy-Item backend/.env.example backend/.env
# Edit backend/.env and configure DB_PASSWORD, both JWT secrets,
# GEOAPIFY_API_KEY, and LOCATION_SELECTION_TOKEN_SECRET.
Set-Location backend
docker compose up -d db
npm install
npm run db:validate
npm run db:migrate
npm run db:seed
npm run db:status
npm run dev
```

Use a second terminal in `backend/` to run `npm test` while the development server is running.

## Start PostgreSQL with Docker

Run this from `backend/` after creating `backend/.env`:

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

The PostgreSQL service should report `healthy`, `pg_isready` should report that it is accepting connections, and `npm run db:status` should report every migration in the checkout as applied with zero pending.

**`db:migrate` and `db:seed` are both required.** Migrations create the tables; the seed inserts the baseline roles. Running only `db:migrate` leaves the `roles` table empty, and every registration then fails with a 500 and `Required role is not seeded: customer`. This is easy to hit after resetting the database with `docker compose down -v`, which deletes the volume along with the seeded rows.

Migration files record a SHA-256 checksum once applied. Editing a migration that has already run makes the checksum mismatch and `db:migrate` refuse to proceed. Either reset with `docker compose down -v` before re-running, or add a new numbered migration instead of editing an applied one.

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

## Interactive API documentation

With the development server running, open:
<http://localhost:3001/api-docs>

Swagger UI lists every `/api/v1` endpoint with its request fields, permissions
and error codes, and can send real requests against the local server. To call a
protected endpoint, register or log in first, copy `accessToken` from the
response, click **Authorize** at the top right and paste the token without the
`Bearer` prefix.

The specification lives in `backend/docs/openapi.yaml`. The UI is only mounted
when `NODE_ENV` is not `production`, and it sits outside the rate limiter so
browsing the docs does not consume the API request budget.

Two endpoints cannot be exercised from Swagger UI. `GET /auth/google` returns a
cross-origin redirect that the browser fetch cannot follow, and
`GET /auth/google/callback` needs a one-time code issued by Google. Open
`http://localhost:3001/api/v1/auth/google` directly in a browser instead.

## Google Sign-In setup

Google Sign-In uses the OAuth 2.0 authorization code flow. Running it locally
requires your own Google OAuth client, because credentials are not committed to
this repository.

1. Sign in to the [Google Cloud Console](https://console.cloud.google.com) and
   create a project. Google Cloud now enforces two-step verification, so enable
   it on your account first if you have not already.
2. Under **Google Auth Platform**, complete **Branding** with an application
   name and support email.
3. Under **Audience**, set the user type to External and add your own Google
   address under **Test users**. Only listed accounts can sign in while the app
   is in testing, which is sufficient for this project.
4. Under **Data Access**, add the `openid`, `.../auth/userinfo.email` and
   `.../auth/userinfo.profile` scopes. No other scope is required.
5. Under **Clients**, create an OAuth client of type **Web application** and add
   this authorized redirect URI exactly:
   <http://localhost:3001/api/v1/auth/google/callback>

6. Copy the client ID and client secret into `.env`:
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REDIRECT_URI=<http://localhost:3001/api/v1/auth/google/callback>

Restart the server and open `http://localhost:3001/api/v1/auth/google`. After
consenting you are redirected back and the response contains the same user and
token pair that password login returns.

The client secret must never be committed. `.env` is already ignored by git.

### Behaviour notes

The callback verifies the `state` parameter against an httpOnly cookie before
exchanging the code, which prevents an attacker from completing the flow in
another user's browser.

Google accounts whose email address is unverified are rejected, because the
email is what links a Google identity to an existing account.

If a user already exists with the same verified email, the Google credential is
added to that user instead of creating a second account. The `auth_accounts`
table is designed for this: one user may hold several authentication methods,
and password rows and OAuth rows are kept mutually exclusive by a check
constraint.

New settings can take a few minutes to take effect on Google's side. An
`invalid_client` error immediately after creating credentials usually means you
need to wait rather than that something is misconfigured.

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

Refresh tokens are one-time tokens: a successful refresh revokes the supplied token and returns a replacement. Access tokens contain the user ID, roles, token type, internal `authVersion`, and standard JWT timing/issuer/audience claims. The backend compares the token version and current account status with the database on authenticated requests. Creating a provider profile adds the `provider` role in the database; refresh or log in again before calling a provider-role-protected route so the new access token contains the updated role.

### Authentication, account, and provider-profile endpoints

| Method | Endpoint | Authentication | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Public | Create a customer password account and token pair. |
| `POST` | `/api/v1/auth/login` | Public | Authenticate by email/password and return a token pair. |
| `POST` | `/api/v1/auth/refresh` | Refresh token in body | Rotate a refresh token and return a new token pair. |
| `POST` | `/api/v1/auth/logout` | Refresh token in body | Revoke the supplied refresh token. |
| `GET` | `/api/v1/auth/me` | Bearer access token | Return the authenticated user and roles. |
| `GET` | `/api/v1/users/me` | Bearer access token | Return the current customer/account profile. |
| `PATCH` | `/api/v1/users/me` | Bearer access token | Update only `displayName` and/or `phone`. |
| `GET` | `/api/v1/providers` | Public | Return paginated public provider profiles. |
| `POST` | `/api/v1/providers` | Bearer access token | Create the caller's provider profile and assign the provider role. |
| `GET` | `/api/v1/providers/me` | Provider bearer token | Return the caller's own provider profile. |
| `PATCH` | `/api/v1/providers/me` | Provider bearer token | Update the caller's own provider profile. |
| `GET` | `/api/v1/providers/:id` | Public | Return a public provider profile by provider ID. |
| `PATCH` | `/api/v1/providers/:id` | Provider/admin bearer token | Update an owned provider profile; an admin may override ownership. |
| `PUT` | `/api/v1/providers/:id/avatar` | Provider/admin bearer token | Upload or replace an owned provider avatar. |
| `DELETE` | `/api/v1/providers/:id/avatar` | Provider/admin bearer token | Remove an owned provider avatar. |

The `/api/v1/providers/me` endpoints derive the current provider from the `userId` claim in the caller's JWT access token. The backend uses this value to find the provider profile associated with the authenticated user. The frontend therefore does not need to know or permanently store a `providerId` before retrieving or updating the current provider's profile.

A missing or invalid access token returns `401`. An authenticated user whose access token does not contain the `provider` role receives `403`. If the token contains the provider role but no provider profile is associated with its `userId`, the API returns `404` with the error code `PROVIDER_PROFILE_NOT_FOUND`.

Creating a provider profile adds the `provider` role in the database, but existing access tokens are not modified. After `POST /api/v1/providers` succeeds, refresh the session through `POST /api/v1/auth/refresh` or log in again before calling provider-role-protected endpoints.

Registration accepts `name`, `email`, and a password of 12–128 characters. Provider creation and update accept `businessName`, `profileDescription`, and `experienceYears`; verification and rating fields are system-managed. Provider listing supports pagination and the optional `verificationStatus` and `minRating` filters. Validation and API errors use a consistent `{ "error": { "code", "message", "details" } }` shape, with `details` present only when appropriate.

### Admin Customer Management V1

The original Week 11 requirement asks administrators to manage Customers. The team's V1 exposes these active-admin-only endpoints:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/admin/customers` | Paginated Customer list with name/email search and account-status filter. |
| `GET` | `/api/v1/admin/customers/:customerId` | Limited Customer management detail. |
| `PATCH` | `/api/v1/admin/customers/:customerId/status` | Suspend or reactivate an eligible Customer account. |

The list excludes email, credentials, tokens, addresses, private conversations, payment details, and booking counts. Detail adds email and `updatedAt`. Suspension affects the whole account, including a Provider role, without deleting historical Booking or Review records. See [docs/week3-api.md](docs/week3-api.md) and [backend/docs/openapi.yaml](backend/docs/openapi.yaml) for the request, response, and error contracts.

### Feedback Ticket System V1

Active Customers and Providers can submit a `complaint`, `suggestion`, or `other` feedback ticket with a subject and description, then read only their own tickets and any public Admin response. An active Admin can page through all tickets, filter by status or type, and update the status and public `adminResponse`.

Tickets start as `pending`, may move to `in_progress` or directly to `resolved`, and may move from `in_progress` to `resolved`. `resolved` cannot reopen. Users cannot edit or delete submitted tickets. Feedback handling does not automatically change bookings or other business records. The request, response, and error contracts are in [docs/week3-api.md](docs/week3-api.md) and [backend/docs/openapi.yaml](backend/docs/openapi.yaml).

### Admin Platform Analytics V1

Active Admins can read database-backed platform counts at `GET /api/v1/admin/analytics/overview` and daily new Booking counts at `GET /api/v1/admin/analytics/bookings`. Both accept `?days=7`, `30`, or `90` (default `30`). Booking counts use the most recent UTC calendar days, including today, with an inclusive start and exclusive end; dates without new Bookings return `count: 0`. Customer and Provider totals, pending verification submissions, and unresolved feedback are current totals independent of `days`.

The overview counts distinct users with the Customer role, Provider profiles, verified Providers, Bookings created in the period, pending `provider_verification_submissions`, and `feedback` in `pending` or `in_progress`. Responses contain aggregates only; payment and refund reporting are separate work. See [docs/week3-api.md](docs/week3-api.md) and [backend/docs/openapi.yaml](backend/docs/openapi.yaml) for exact response fields and error behavior.

## Provider avatars and credentials

Avatar and credential creation requests use `multipart/form-data`; the binary field must be named `file`. The default upload limit is 5 MiB and can be changed with `UPLOAD_MAX_BYTES`. `UPLOAD_ROOT` selects the storage directory and `PUBLIC_BASE_URL` is used when composing public media URLs.

Provider avatars accept JPEG, PNG, and WebP. They are stored under the public upload area and provider responses expose a generated `profileImageUrl`, never the internal `profileImageStorageKey`. Uploading a replacement deletes the old avatar file, and deleting the avatar returns a provider with `profileImageUrl: null`.

Credential documents accept JPEG, PNG, WebP, and PDF. They are stored under the private upload area and are never served by the public `/uploads` route. The supported endpoints are:

| Method | Endpoint | Authentication | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/providers/:providerId/credentials` | Public with optional bearer token | Anonymous callers see only verified public credentials; owners/admins see the management view. |
| `POST` | `/api/v1/providers/:providerId/credentials` | Provider/admin bearer token | Upload a private credential document and create a pending credential. |
| `GET` | `/api/v1/providers/:providerId/credentials/:credentialId/file` | Provider/admin bearer token | Download an owned private credential document. |
| `PATCH` | `/api/v1/providers/:providerId/credentials/:credentialId` | Provider/admin bearer token | Update editable credential metadata. |
| `DELETE` | `/api/v1/providers/:providerId/credentials/:credentialId` | Provider/admin bearer token | Delete both the database record and stored document. |

New credentials start with `verificationStatus: "pending"`. Anonymous listing requires both `isPublic: true` and `verificationStatus: "verified"`. Public responses omit credential numbers, rejection reasons, filenames, MIME types, file sizes, and storage keys. Owner responses include management metadata but still never expose `documentStorageKey`.

Upload validation, category/date validation, provider ownership, exact-file deletion, and failed-upload cleanup are covered by the avatar and credential integration suites. Administrative credential approval/rejection is not part of these endpoints.

Binary assets live on the filesystem, not in the database. Only a relative storage key is persisted, and the public URL is composed at response time, so changing host or port needs no data migration.

| Variable | Default | Purpose |
| --- | --- | --- |
| `UPLOAD_ROOT` | `./uploads` | Root directory for uploaded files. |
| `UPLOAD_MAX_BYTES` | `5242880` | Per-file size limit in bytes (5 MB). |
| `PUBLIC_BASE_URL` | `http://localhost:3001` | Origin used to build public asset URLs. |

The upload root is split by visibility, and the split is enforced by where the static mount points:

```text
uploads/
  public/          <- served as static files under /uploads
    portfolio/     jpeg, png, webp
    avatar/        jpeg, png, webp
  private/         <- never served statically
    credential/    jpeg, png, webp, pdf
```

Uploaded files are never given the client-supplied filename; each is stored under a generated UUID, with the original name kept in a database column for download. Files written by a request that then fails are removed automatically, so a rejected upload leaves nothing behind on disk. The `uploads/` directory is git-ignored apart from a `.gitkeep` placeholder — uploaded credentials must never enter version control.

## Backend API V1

The complete request fields, status rules, ownership behavior, examples, response conventions, and known boundaries are documented in [docs/week3-api.md](docs/week3-api.md).

| Module | Endpoints | Access summary |
| --- | --- | --- |
| Providers | `GET/POST /providers`, `GET/PATCH /providers/me`, `GET/PATCH /providers/:id` | Public listing/detail; authenticated creation; current-provider and ownership-protected updates. |
| Portfolio | `GET /providers/:id/portfolio`, `POST /providers/:id/portfolio`, `DELETE /providers/:id/portfolio/:itemId` | Public paginated list; provider-owner/admin writes. Upload is `multipart/form-data` with the file in a field named `file`. |
| Provider avatars | `PUT/DELETE /providers/:id/avatar` | Provider-owner/admin writes; generated avatar URL is public. |
| Provider credentials | `GET/POST /providers/:providerId/credentials`, `GET .../:credentialId/file`, `PATCH/DELETE .../:credentialId` | Filtered public listing; provider-owner/admin management and private download. |
| Categories | `GET /categories`, `GET /categories/:id` | Public. |
| Services | `POST/GET /services`, `GET/PATCH/DELETE /services/:id` | Active reads are public; unpublished reads and writes are provider-owner/admin scoped; delete deactivates. |
| Admin categories | `GET/POST /admin/categories`, `GET/PATCH /admin/categories/:categoryId` | Active Admin creates, searches, renames, reparents and deactivates shared Categories. Inactive ancestors make descendants unavailable publicly without deleting history. |
| Admin content | `GET /admin/services`, `GET /admin/services/:serviceId`, `PATCH /admin/services/:serviceId/remove` | Active Admin inspects all Provider Services and soft-removes a Service with a required reason; the Provider can read the reason but cannot reactivate the listing. |
| Admin campaigns | `GET/POST /admin/campaigns`, `PATCH /admin/campaigns/:campaignId` | Active Admin lists all Campaigns, creates drafts, edits targets and time windows, and publishes or unpublishes them. |
| Public campaigns | `GET /campaigns`, `GET /campaigns/:campaignId`, `GET /campaigns/:campaignId/services` | Public listing and detail show only currently displayable Campaigns; Service cards support pagination and an exact `categoryId` filter. |
| Locations | `GET /location-suggestions`, `POST/GET /locations`, `POST /locations/resolve`, `GET/PATCH /locations/:id` | Geoapify suggestions are public; resolving a signed selection into a private location requires the customer role; manual public-location creation requires provider/admin; public list/detail endpoints exclude private customer addresses; updates require admin. |
| Service areas | `POST/GET /providers/:providerId/service-areas`, `PATCH/DELETE /provider-service-areas/:id` | Public list; provider-owner/admin writes. |
| Availability | `POST/GET /providers/:providerId/availability`, `PATCH/DELETE /availability/:id` | Public list; provider-owner/admin writes. |
| Service requests | `POST/GET /service-requests`, `GET/PATCH /service-requests/:id`, `PATCH /service-requests/:id/provider-response` | Authenticated, with customer ownership, addressed-provider access, provider decline, and disclosure rules. |
| Quotes | `GET /quotes`, `POST/GET /service-requests/:requestId/quotes`, `GET/PATCH /quotes/:id` | Providers list their own quotes; request customers, quoting providers, or admins access request-specific quotes as appropriate. |
| Bookings | `POST/GET /bookings`, `GET/PATCH /bookings/:id` | Booking participants/admin. |
| Favorites | `POST/DELETE /favorites/:providerId`, `GET /favorites` | Authenticated customer. |
| Messages | `POST/GET /conversations`, `GET/POST /conversations/:id/messages` | Conversation participants/admin. `GET /conversations` accepts `sort=recent` (default) or `sort=created` (stable order for reading every page; see [docs/week3-api.md](docs/week3-api.md)). Saved messages are also pushed live over Socket.IO (see [Live chat delivery](#live-chat-delivery)). |
| Reviews | `POST /bookings/:bookingId/reviews`, `GET /providers/:providerId/reviews` | Booking customer writes; public reads. |
| Payments | `POST /bookings/:bookingId/payments`, `GET /payments` | Booking participants/admin; mock lifecycle only. |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read` | Authenticated owner only. |
| Feedback | `POST /feedback`, `GET /feedback/me` | Active Customer/Provider submission and own-ticket list. |
| Admin feedback | `GET /admin/feedback`, `PATCH /admin/feedback/:feedbackId` | Active Admin list with pagination and filters; status and public-response updates. |
| Admin analytics | `GET /admin/analytics/overview`, `GET /admin/analytics/bookings` | Active Admin only; current operational totals and UTC daily Booking counts. |

For a new Service Request address, the client calls `GET /location-suggestions?q=...`, sends the selected candidate's opaque `selectionToken` to `POST /locations/resolve`, and then submits the returned `location.id` through the existing Service Request `locationId` field. Existing clients that already have a valid public `locationId` remain compatible. Service Request and Booking responses retain `locationId` and also
include resolved `location` data.

All routes above are under `/api/v1`. Growing list endpoints use `?page=1&limit=20` pagination and controlled module-specific filters.

The Admin Category, Content and Campaign Management request fields, response shapes, errors and public-visibility rules are detailed in [docs/week3-api.md](docs/week3-api.md). The same contracts are described in the local [OpenAPI specification](backend/docs/openapi.yaml).

Campaign Management V1 promotes either one or more Categories (including descendants) or one or more selected Services. A Campaign starts unpublished. Public Campaigns must be within their time window and contain at least one currently eligible Service; ineligible Services are omitted, and an empty Campaign is hidden. Eligibility follows the existing public Service rules, including Category ancestry, administrator removal, Provider operating status, account and role status, and verification. Campaigns do not change prices or payment calculations. The Campaign tables are added by migration `027_campaigns.sql`; run `npm run db:migrate` from `backend/` against the configured PostgreSQL database before using these endpoints.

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

Google OAuth is implemented for Web and Android development builds.
Apple Sign-In remains pending. Android Google Sign-In has been tested. iOS Google Sign-In configuration and testing remain pending.

## Live chat delivery

After a message is committed, the API also pushes it over Socket.IO on the same HTTP server (default path `/socket.io/`). This is live delivery only: message history, and anything missed while disconnected, is still read through `GET /conversations/:id/messages`. The `chat-client/` package combines both for a client application: it subscribes over the socket and verifies the history it holds against the totals of the REST endpoints (see [chat-client/README.md](chat-client/README.md)). Send-retry protection is later work.

- Connect with the access token in the handshake: `io(apiOrigin, { auth: { token: accessToken } })`. Identity comes only from the verified token. An invalid or expired token is refused with `INVALID_ACCESS_TOKEN`, and a connected socket is disconnected when its token expires, so the client reconnects with a refreshed token.
- Every connection joins the personal room of its user, so messages addressed to that user arrive without a subscription.
- `conversation:subscribe { conversationId }` is acknowledged with `{ ok: true, conversationId }` or `{ ok: false, error: { code } }`. It requires the same read access as message history (participants and administrators). `conversation:unsubscribe` leaves only the conversation room. Conversation ids may be sent in any letter case; acknowledgements and events always carry the lowercase form. If a newer subscribe or unsubscribe for the same conversation arrives while authorization is still pending, the older request is acknowledged with `SUBSCRIPTION_SUPERSEDED` and does not change the subscription. Sending stays on `POST /conversations/:id/messages` with its participant-only rule.
- Server events: `message:new { conversationId, message }` for chat messages and for provider information requests, and `conversation:created { conversation }` when an information request starts a new conversation. A `message:new` whose `conversationId` the client does not know means the client should refresh its conversation list.

## Backend conventions

These hold across the whole backend. Each one is enforced somewhere, so ignoring them surfaces as a confusing failure rather than a review comment.

**Errors.** Throw `new AppError(statusCode, code, message)` from `src/utils/app-error.js`. The central error handler reads `statusCode`; an error carrying only `status` is reported as a 500.

**Migrations and the ERD.** A schema change must be mirrored in [docs/week3-erd.md](docs/week3-erd.md) in the same commit. `database/scripts/validate.js` compares the ERD column-by-column against the SQL and `npm test` fails on any mismatch.

**Migration numbering.** Propose schema changes as files under `database/proposals/`, not `database/migrations/`. The backend lead assigns the migration number so two people cannot claim the same one, and at least one other backend member reviews before it moves into `migrations/`.

**Uploads.** Use `uploadTo('<bucket>')` from `src/middleware/upload.js` rather than configuring multer per route. Buckets and their allowed MIME types are declared in `src/config/storage.js`, and adding a new asset type means adding a bucket there.

## Run tests

From `backend/`:

```powershell
npm test
```

PostgreSQL integration suites run against uniquely named temporary schemas, apply all numbered migrations and the seed SQL, and drop only those schemas after the suite. They do not modify normal development data. File-upload suites also remove only files created during their own run.

Run the focused provider-file suites with:

```powershell
npm test -- --runTestsByPath tests/provider-avatar.integration.test.js tests/credential.integration.test.js
```

These two suites contain 17 tests covering avatar and credential success, authorization, public/private disclosure, validation, download, exact-file deletion, and orphan-file cleanup. Run the complete `npm test` command before submission; the final test total documented in the audit files must match that actual run.

Latest complete backend verification for this change: 9 test suites passed, 98 tests passed, and 0 tests failed.

## Web interface language (Turkish / English)

The web frontend shows English by default. The language selector on the login and registration pages, and in the header after login, switches between English and Turkish; the choice is saved in the browser (`localStorage` key `workshop-ai.language`) and restored on refresh and later visits.

- Configuration: `frontend/src/i18n.ts` (i18next + react-i18next).
- Translations: `frontend/src/locales/tr.json` and `frontend/src/locales/en.json`. Both files must contain the same keys; `frontend/src/i18n.test.ts` checks this.
- In a component: `const { t } = useTranslation();` then `t('login.title')`. Keys are type-checked against `en.json`, so a misspelled key fails `npm run build`.
- Backend error codes (for example `INVALID_CREDENTIALS`) are translated by `frontend/src/utils/errors.ts` from the `errors` section of the translation files; a code without a translation falls back to the backend message.

Currently localised: login, registration, provider registration, Google callback, header navigation and the loading screen. Other pages are still English only.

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
chat-client/
  src/
  README.md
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
