# Demo data reset

`scripts/reset-demo-data.js` deletes **all** marketplace data in the configured
database and loads a moderate, realistic demo dataset from `dataset.js`.

- Two markets: Sydney (AUD, `Australia/Sydney`) and Istanbul (TRY, `Europe/Istanbul`).
- Dates are relative to the day you run it, so there is always past, current and upcoming work.
- All names, numbers, licences and documents are invented. Emails use the reserved `.test` domain.
- Tax numbers, MERSIS numbers and credential numbers are stored encrypted (`FIELD_ENCRYPTION_KEY`).
- Every account uses the password you pass in `DEMO_PASSWORD`; it is never stored in the repository.

## What is kept and what is rebuilt

| Kept | Rebuilt | Deleted |
|---|---|---|
| Schema and `schema_migrations`, `roles`, Pricing installation identity | Roles and the six categories (from `database/seeds`), Pricing deployment singleton and coverage start | Every other table: users, providers, requests, bookings, payments, AI conversations, Pricing history, notifications ... |

It runs in one transaction: if anything fails, nothing changes. Uploaded files
of the deleted data stay in `uploads/`; placeholder credential PDFs
(`uploads/private/credential/demo-*.pdf`) are written after the commit.

## Relationship to the existing seeds

- `database/seeds/001_roles_and_categories.sql` (`npm run db:seed`) runs on every API container start. It is repeatable and compatible: the demo uses the same six categories.
- The demo is deliberately **not** in `database/seeds/`: the static check expects one seed file, and the container would otherwise reload the demo on every start.
- Do **not** run `database/scripts/seed-search-providers.js` afterwards. It adds 26 providers without login accounts and extra copies of Sydney suburbs.

## Run it (Docker)

```powershell
# 1. Rebuild the API image so it contains scripts/ (run in backend/)
docker compose -p <project> up -d --build api

# 2. Optional: back up the current data first
docker exec <db-container> pg_dump -U workshop_ai -d workshop_ai -Fc -f /tmp/before-demo.dump
docker cp <db-container>:/tmp/before-demo.dump .\before-demo.dump

# 3. Reset and load
docker exec -e DEMO_PASSWORD='<password>' <api-container> node scripts/reset-demo-data.js --confirm

# 4. Restart the API and sign out in every browser/app
docker restart <api-container>
```

Without Docker: `DEMO_PASSWORD='<password>' npm run db:demo-reset -- --confirm` from `backend/`.

## Contents

| Area | Count | Notes |
|---|---|---|
| Accounts | 21 | 1 admin, 8 providers (4 Sydney, 4 Istanbul), 12 customers (6 + 6) |
| Providers | 8 | 6 verified, 1 verification pending (Beyaz Eşya Servis Merkezi), 1 unverified (CoolAir Appliance Care) |
| Services | 25 | 21 active, 2 draft, 2 inactive |
| Locations | 16 | 8 Sydney suburbs, 8 Istanbul districts (public, with coordinates) |
| Service areas / availability rows | 20 / 47 | |
| Credentials / verification submissions | 10 / 7 | |
| Service requests | 30 | 17 booked, 3 open (1 waiting for customer details), 3 quoted, 1 matched, 4 closed (3 cancelled bookings, 1 declined), 2 cancelled |
| Quotes | 25 | 18 accepted, 3 pending, 3 expired, 1 withdrawn |
| Bookings | 20 | 9 completed, 1 in progress, 4 confirmed, 3 pending, 3 cancelled |
| Payments | 13 | 12 succeeded, 1 refunded (recorded sandbox payments, not real Stripe intents) |
| Reviews | 7 | Ratings 3-5; provider ratings are computed by the database trigger |
| Conversations / messages | 8 / 19 | |
| Notifications | 120 | 45 unread |
| Favorites / feedback / campaigns | 10 / 3 / 2 | |

Demo highlights:

- Pay with Stripe test cards: Isla Roberts (Sydney, confirmed plumbing booking) and Emre Öztürk (Istanbul, confirmed sofa cleaning) have unpaid confirmed bookings.
- Provider confirmation: Noah Taylor, Can Yıldız and Emre Öztürk each have a booking awaiting confirmation.
- Accept a quote: Jack Wilson, Selin Koç and Elif Çelik have pending quotes.
- Leave a review: Jack Wilson and Deniz Aydın have completed bookings without a review.
- Admin review queue: Beyaz Eşya Servis Merkezi has a pending verification submission.

The seeded payments use made-up `pi_demo_...` ids, so refunding one through
Stripe fails. Payments made during the demo are real Stripe test payments.
