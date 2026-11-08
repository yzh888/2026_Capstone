# WorkShop AI

WorkShop AI is a university local-service marketplace for customers, providers, and administrators. The repository contains a Node.js/Express REST API, a PostgreSQL database, a React web app, an Expo mobile app, and supporting AI modules. The original Week 3 backend and database foundation has since gained marketplace workflows, messaging, administration, and optional integrations. This README describes the current checkout rather than a single milestone.

## Repository layout

| Path | Contents |
| --- | --- |
| [`backend/`](backend/) | Express API under `/api/v1`, SQL migrations, seeds, and Jest tests |
| [`frontend/`](frontend/) | React, TypeScript, and Vite web app |
| [`mobile/`](mobile/) | Expo/React Native customer and provider app |
| [`AI_Ranking_V2/`](AI_Ranking_V2/) | Standalone Python provider-ranking component |
| [`AI_Review_NLP/`](AI_Review_NLP/) | Python review-analysis service with offline and opt-in hosted-model modes |
| [`chat-client/`](chat-client/) | Reusable REST and Socket.IO chat client |
| [`docs/`](docs/) | Project requirements PDF and the implemented database ERD |

## What is implemented

- Password registration and login, rotating JWT refresh tokens, customer/provider accounts, and Google sign-in when OAuth credentials are configured.
- Service and category listings, provider profiles and verification, availability, location search, customer requests, quotes, bookings, reviews, favorites, and messaging.
- Saved chat history through REST and live message delivery through Socket.IO.
- In-app notifications; Expo push delivery can be enabled separately.
- Customer/provider web and mobile flows, plus web administration for customers, providers, services, verification, feedback, analytics, and payments.
- Internal mock payment records. Stripe PaymentIntents and refunds are available when Stripe is configured; without a Stripe secret, Stripe endpoints are unavailable.
- Search and recommendations, an optional external AI recommendation service, an optional AI V3 assistant, provider description generation, and optional review analysis. These integrations have separate configuration and availability requirements.

The web app supports English and Turkish. Features exposed by a route may still depend on a configured external service; see the environment files and module READMEs before enabling an integration.

## Prerequisites

- Node.js 22 or newer and npm
- PostgreSQL 16 or newer, installed locally or run through Docker
- Docker Desktop with Compose if using the database container
- Python only for the optional AI modules (see their own READMEs)

The backend, frontend, and mobile packages each have a lockfile. Run `npm ci` inside each package you intend to use.

## Local setup

The commands below run PostgreSQL in Docker and the API and web app on the host. From the repository root:

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

Edit `backend/.env` before starting. Set `DB_PASSWORD`, two **different** random values of at least 32 characters for `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`, and `FIELD_ENCRYPTION_KEY` (32 random bytes in canonical Base64). The API checks the field encryption key at startup. Keep `FIELD_ENCRYPTION_KEY_ID` paired with that key. For an existing database, retain its original field encryption key and ID so encrypted values remain readable.

Replace or clear the example Google and Geoapify credential placeholders according to the integrations you use; the placeholders are not working credentials.

You can generate the field encryption key locally with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

The tracked [`backend/docker-compose.yml`](backend/docker-compose.yml) binds PostgreSQL to `127.0.0.1` on the host port set by `DB_PORT` (default **5433**) and uses port 5432 inside Docker. The named volume `workshop-ai_workshop_ai_postgres_data` is created automatically on a fresh setup; the explicit name also preserves an existing volume. Keep `DB_HOST=127.0.0.1` in `backend/.env`, then start only the database:

```powershell
Set-Location backend
docker compose -f docker-compose.yml up -d db
npm ci
npm run db:validate
npm run db:migrate
npm run db:seed
npm run db:status
npm run dev
```

Use `-f docker-compose.yml` to run the tracked configuration without a machine-specific override file. If PostgreSQL is already installed, instead set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` for that instance, then run the same `npm ci`, database, and API commands without Docker. The configured database user must have permission to apply migrations.

`db:migrate` and `db:seed` are both necessary on a new database: migrations create tables, while the seed inserts baseline roles and categories. The seed does **not** create demo or administrator accounts. Migrations are ordered and checksum-checked; add a new migration instead of editing one already applied. See [migration notes](backend/database/migrations/README.md) and [seed notes](backend/database/seeds/README.md).

In a second terminal, start the web app:

```powershell
Set-Location frontend
npm ci
npm run dev
```

Vite serves the web app at <http://localhost:3000> and proxies `/api` and `/socket.io` to the backend at <http://localhost:3001>. The default `VITE_API_BASE_URL=/api/v1` works with this local proxy.

## Optional mobile app

Copy [`mobile/.env.example`](mobile/.env.example) to `mobile/.env.local`. Set `EXPO_PUBLIC_API_BASE_URL` to an API URL reachable by the device: `http://10.0.2.2:3001/api/v1` for an Android emulator, `http://localhost:3001/api/v1` for an iOS simulator, or the development computer's LAN address for a physical device.

```powershell
Set-Location mobile
Copy-Item .env.example .env.local
npm ci
npm start
```

Google sign-in and Stripe use native packages and require a development build rather than Expo Go. Set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` and/or `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` only when the matching backend integration is configured. See [mobile setup](mobile/README.md).

## Configuration and integrations

Environment files are local configuration, not source files to commit. The checked-in examples are [backend](backend/.env.example), [frontend](frontend/.env.example), [mobile](mobile/.env.example), and [AI Review](AI_Review_NLP/.env.example). Do not place secrets in `VITE_*` or `EXPO_PUBLIC_*` variables; they are included in client builds.

| Feature | Backend configuration | Other configuration |
| --- | --- | --- |
| Database and sessions | `DB_*`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FIELD_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_KEY_ID` | PostgreSQL user and database |
| Geoapify location search | `GEOAPIFY_API_KEY`, `LOCATION_SELECTION_TOKEN_SECRET` | Geoapify account key |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Mobile Web client ID must match `GOOGLE_CLIENT_ID` |
| Stripe payments | `STRIPE_SECRET_KEY`; optional `STRIPE_PUBLISHABLE_KEY` and `STRIPE_WEBHOOK_SECRET` | Mobile publishable key from the same Stripe mode |
| AI recommendation service | `AI_SERVICE_URL` | A separate service implementing the backend's AI endpoints; `AI_Ranking_V2` alone is not that service |
| AI V3 assistant | `AI_V3_ENABLED=true`, a supported provider/model, `AI_V3_REFERENCE_SECRET`, and that provider's API key | Disabled by default |
| Provider description generation | `AI_DESCRIPTION_ENABLED=true` and `AI_DESCRIPTION_API_KEY` or `AI_V3_API_KEY` | Disabled by default |
| Review analysis | `REVIEW_ANALYSIS_ENABLED=true`, service URL, risk threshold, and policy version | Run `AI_Review_NLP`; its OpenAI mode needs `OPENAI_API_KEY` |
| Expo push | `PUSH_NOTIFICATIONS_ENABLED=true`; `EXPO_ACCESS_TOKEN` only if Expo Enhanced security is enabled | Disabled by default; in-app notifications still work |

The AI Review service defaults to its offline `lexicon` mode. See [AI Review setup](AI_Review_NLP/README.md) and [ranking component notes](AI_Ranking_V2/README.md). The external AI recommendation orchestration service referenced by `AI_SERVICE_URL` is not included in this repository.

## API and database

The API listens on <http://localhost:3001> by default. Check process liveness with:

```powershell
Invoke-RestMethod http://localhost:3001/api/v1/health
```

The health endpoint reports API process liveness; it does not verify database connectivity. Run `npm run db:status` from `backend/` to check the database and migration state.

Interactive OpenAPI documentation is served at <http://localhost:3001/api-docs> when `NODE_ENV` is not `production`. The source specification is [`backend/docs/openapi.yaml`](backend/docs/openapi.yaml). Protected routes require a bearer access token. Google OAuth redirects must be opened in a browser rather than called from Swagger UI.

The explicit PostgreSQL schema is defined by numbered files in [`backend/database/migrations/`](backend/database/migrations/). The implemented relationship diagram is [`docs/week3-erd.md`](docs/week3-erd.md). Public uploads are served under `/uploads`; private credential and request-attachment files require authorized API access.

## Tests and checks

Run the relevant checks from each package directory:

```powershell
# backend/
npm run db:validate
npm test

# frontend/
npm test
npm run build

# mobile/
npm test
npm run lint
```

`db:validate` is a repository-only schema/ERD check. Backend integration tests require a reachable PostgreSQL instance; they use temporary schemas. AI module tests and setup commands are documented in their respective READMEs.
