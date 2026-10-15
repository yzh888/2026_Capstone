# Week 3 Backend API V1

## Status and conventions

Backend API V1 is implemented under `/api/v1` using Express, PostgreSQL, Zod, and the existing JWT/RBAC architecture. JSON keys use camelCase; PostgreSQL remains snake_case internally. List endpoints return the named collection plus:

```json
{
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

Use `Authorization: Bearer <access-token>` for protected endpoints. `401` means no valid authentication; `403` means the authenticated account lacks permission. Ownership checks apply in addition to roles. Request bodies and query strings reject unknown fields.

Money is represented as integer minor units, such as `14500` for AUD 145.00. Currency uses uppercase three-letter codes. Times use ISO 8601 strings with offsets; weekly availability uses `HH:mm` local time and an explicit IANA time zone.

File-upload endpoints use `multipart/form-data` with a binary field named `file`. The default upload limit is 5 MiB. Public provider media and private credential documents use separate storage areas; private credentials are never served from the public `/uploads` route.

## Health, authentication, accounts, and provider profiles

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Process liveness. |
| `POST` | `/auth/register` | Public | Create a password customer account and token pair. |
| `POST` | `/auth/login` | Public | Authenticate with email/password. |
| `POST` | `/auth/refresh` | Refresh token in body | Rotate the refresh token and issue a new pair. |
| `POST` | `/auth/logout` | Refresh token in body | Revoke the supplied refresh token. |
| `GET` | `/auth/me` | Authenticated | Current user and roles. |
| `GET` | `/users/me` | Authenticated | Current account profile. |
| `PATCH` | `/users/me` | Authenticated | Update `displayName` and/or `phone`. |
| `GET` | `/providers` | Public | Paginated public provider profiles; optional filters: `verificationStatus` and `minRating`. |
| `POST` | `/providers` | Authenticated | Create the caller's provider profile and assign the provider role. |
| `GET` | `/providers/me` | Provider | Return the authenticated provider's own profile. |
| `PATCH` | `/providers/me` | Provider | Update the authenticated provider's own profile. |
| `GET` | `/providers/:id` | Public | Public provider profile. |
| `PATCH` | `/providers/:id` | Provider or admin | Update an owned provider profile; admin may override ownership. |
| `PUT` | `/providers/:id/avatar` | Provider owner or admin | Upload or replace the public provider avatar. |
| `DELETE` | `/providers/:id/avatar` | Provider owner or admin | Remove the current provider avatar. |

`GET /providers/me` and `PATCH /providers/me` identify the current provider from the `userId` contained in the caller's JWT access token. The backend uses this user ID to find the provider row associated with `providers.user_id`; the client does not send a `providerId` in the path or request body.

The frontend therefore does not need to permanently store or restore a `providerId` before opening the provider dashboard. It can call `GET /providers/me` after authentication. The returned provider object still contains an `id`, which may be used when calling public or provider-specific resources such as `/providers/:providerId/availability`.

The current-provider endpoints require a valid access token containing the `provider` role. A missing or invalid access token returns `401`. An authenticated account without the `provider` role returns `403`. If the token contains the provider role but no provider profile can be found for its `userId`, the endpoint returns `404` with the error code `PROVIDER_PROFILE_NOT_FOUND`.

Example response when no provider profile is associated with the authenticated user:

```json
{
  "error": {
    "code": "PROVIDER_PROFILE_NOT_FOUND",
    "message": "The authenticated user does not have a provider profile."
  }
}
```

Creating a profile through `POST /providers` assigns the `provider` role in the database, but it does not change an access token that has already been issued. After successful provider creation, the client must either refresh the token through `POST /auth/refresh` or log in again before calling provider-role-protected endpoints such as `/providers/me`.

Provider responses include `profileImageUrl`, which is either a fully qualified public URL or `null`. The internal `profileImageStorageKey` is never returned. Avatar uploads accept JPEG, PNG, and WebP. Replacing an avatar removes the old file; deleting it removes the current file and returns `profileImageUrl: null`. Missing files return `400 FILE_REQUIRED`, unsupported types return `415 UNSUPPORTED_MEDIA_TYPE`, and oversized files return `413 FILE_TOO_LARGE`.

## Provider credentials

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/providers/:providerId/credentials` | Public with optional authentication | Owners/admins receive the management view; other callers receive verified public credentials only. |
| `POST` | `/providers/:providerId/credentials` | Provider owner or admin | Upload a private document and create a pending credential. |
| `GET` | `/providers/:providerId/credentials/:credentialId/file` | Provider owner or admin | Download the private document using its original filename. |
| `PATCH` | `/providers/:providerId/credentials/:credentialId` | Provider owner or admin | Update safe credential metadata. |
| `DELETE` | `/providers/:providerId/credentials/:credentialId` | Provider owner or admin | Delete the credential row and exact stored file. |

Credential creation accepts JPEG, PNG, WebP, and PDF through the `file` multipart field. `credentialTypeCode` is required. Optional fields are `categoryId`, `credentialName`, `issuer`, `credentialNumber`, `issueDate`, `expiryDate`, and `isPublic`. Dates use `YYYY-MM-DD`, and `expiryDate` cannot be earlier than `issueDate`. New credentials have `verificationStatus: "pending"`.

Anonymous and unrelated callers see a credential only when it is both verified and explicitly public. Their responses omit `credentialNumber`, `rejectionReason`, `originalFilename`, `mimeType`, `sizeBytes`, and every storage key. Owners/admins receive the management metadata but still never receive `documentStorageKey`.

PATCH accepts only `categoryId`, `credentialName`, `issuer`, `credentialNumber`, `issueDate`, `expiryDate`, and `isPublic`. Credential type, verification fields, file metadata, and storage keys are system-managed.

Credential documents have no public URL. The authenticated download response uses `Content-Disposition` with the original filename. DELETE returns `204 No Content`. Provider/category/date validation and failed authorization do not leave orphaned uploaded files.

Credential-specific errors include `FILE_REQUIRED`, `INVALID_CATEGORY`, `INVALID_CREDENTIAL_DATES`, `CREDENTIAL_NOT_FOUND`, `FILE_TOO_LARGE`, and `UNSUPPORTED_MEDIA_TYPE`, in addition to the shared authentication, authorization, and validation errors.

## Categories and services

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/categories` | Public | Paginated categories; optional `active=true` or `false`. |
| `GET` | `/categories/:id` | Public | Category detail. |
| `POST` | `/services` | Provider | Create a service for the caller's provider profile. |
| `GET` | `/services` | Public for active; provider owner/admin for unpublished | Paginated services; filters: `categoryId`, `providerId`, `status`. Defaults to active. |
| `GET` | `/services/:id` | Public for active; provider owner/admin for unpublished | Service detail and best-effort view logging. Unauthorized unpublished detail is returned as `404` to avoid disclosing it. |
| `PATCH` | `/services/:id` | Provider owner or admin | Update validated service fields. |
| `DELETE` | `/services/:id` | Provider owner or admin | Safely deactivate the service rather than deleting history. |

Create a service:

```json
{
  "categoryId": "00000000-0000-0000-0000-000000000000",
  "title": "Residential Electrical Repair",
  "description": "Safe residential electrical repairs.",
  "priceMinor": 12500,
  "currency": "AUD",
  "skills": ["switchboards", "fault finding"],
  "status": "active"
}
```

Service statuses are `draft`, `active`, `inactive`, and `archived`. Active services are public. A non-active status filter requires authentication: providers are restricted to their own records, while admins may inspect any provider. Supplying an invalid bearer token to either read endpoint returns `401`.

## Locations, service areas, and availability

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/location-suggestions` | Public | Search Geoapify autocomplete candidates. Each result includes an opaque short-lived `selectionToken`; no database row is created yet. |
| `POST` | `/locations` | Provider or admin | Create a shared public location without external geocoding, primarily for provider service areas. |
| `POST` | `/locations/resolve` | Customer | Verify a Geoapify `selectionToken` and create or reuse a customer-owned private location. |
| `GET` | `/locations` | Public | Paginated public locations only; filters: `countryCode`, `city`. Private customer addresses are excluded. |
| `GET` | `/locations/:id` | Public | Public location detail. Private customer addresses are not exposed here. |
| `PATCH` | `/locations/:id` | Admin | Update shared public location data. |
| `POST` | `/providers/:providerId/service-areas` | Provider owner or admin | Add a location/radius coverage area. |
| `GET` | `/providers/:providerId/service-areas` | Public | Paginated provider service areas. |
| `PATCH` | `/provider-service-areas/:id` | Provider owner or admin | Update `radiusKm`. |
| `DELETE` | `/provider-service-areas/:id` | Provider owner or admin | Remove a service area. |
| `POST` | `/providers/:providerId/availability` | Provider owner or admin | Create a weekly availability window. |
| `GET` | `/providers/:providerId/availability` | Public | Paginated windows; optional `available=true | false`. |
| `PATCH` | `/availability/:id` | Provider owner or admin | Update an owned availability window. |
| `DELETE` | `/availability/:id` | Provider owner or admin | Remove an availability window. |

For a new customer service address, the frontend first calls `GET /location-suggestions?q=...`, lets the customer choose a candidate, and then sends only that candidate's `selectionToken` to `POST /locations/resolve`:

```json
{
  "selectionToken": "v1.opaque-payload.opaque-signature"
}
```

A newly persisted private location returns `201` with `created: true`. Resolving the same Geoapify place again for the same customer returns `200` with `created: false`. Both responses contain a normal `location` object whose `id` is submitted as `locationId` when creating the Service Request:

```json
{
  "location": {
    "id": "00000000-0000-0000-0000-000000000000",
    "countryCode": "TR",
    "city": "Istanbul",
    "district": "Beyoglu",
    "address": "Selected normalized address",
    "latitude": 41.03,
    "longitude": 28.97
  },
  "created": true
}
```

The resolve endpoint does not accept client-supplied address fields or coordinates. The server verifies the signed token and persists the normalized Geoapify values. Private locations belong to the authenticated customer and are not returned by public location list/detail endpoints.

Manually created public Location coordinates must be supplied as a latitude/longitude pair. Private Geoapify coordinates come from the verified selection token and cannot be overridden by the client. Service-area radius must be positive. Creating availability requires an explicit IANA `timezone`; the provider UI starts with the device zone and lets the provider choose another zone. Weekly hours remain in the provider's selected zone, while dated availability and bookings may be rendered in the viewer's device zone. Overnight availability should be represented by two rows because `endTime` must be later than `startTime`.

## Service requests and quotes

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/service-requests` | Customer | Create a request; `rawQuery` is stored unchanged. |
| `GET` | `/service-requests` | Authenticated | Customers see their own; providers see discoverable requests without `customerId`; admins see all. |
| `GET` | `/service-requests/:id` | Owner, eligible provider, or admin | Request detail with the same disclosure rules. |
| `PATCH` | `/service-requests/:id` | Customer owner | Update safe structured fields or allowed status. `rawQuery` is immutable. |
| `POST` | `/service-requests/:requestId/quotes` | Provider | Submit one quote per provider/request. |
| `GET` | `/service-requests/:requestId/quotes` | Request customer, quoting provider, or admin | Customer sees all request quotes; provider sees only their own. |
| `PATCH` | `/service-requests/:id/provider-response` | Addressed provider | Decline an open request; the request becomes closed and the customer is notified. |
| `GET` | `/quotes` | Provider | List the authenticated provider's own quotes with request summaries. |
| `GET` | `/quotes/:id` | Request customer, quote provider, or admin | Quote detail. |
| `PATCH` | `/quotes/:id` | Request customer, quote provider, or admin | Provider edits/withdraws pending quote; customer accepts/rejects it. |

An addressed provider may decline only an `open` service request. Declining sets `providerResponseStatus` to `declined`, records the optional provider note and response timestamp, changes the request status to `closed`, and creates one `request_declined` notification for the customer. Repeating the decline is idempotent. A declined request cannot receive a quote; selecting another provider requires creating a new service request.

Create a service request:

```json
{
  "rawQuery": "Need an electrician for a recurring circuit fault",
  "description": "The kitchen circuit trips intermittently.",
  "categoryId": "00000000-0000-0000-0000-000000000000",
  "locationId": "00000000-0000-0000-0000-000000000000",
  "budgetMinMinor": 10000,
  "budgetMaxMinor": 20000,
  "currency": "AUD",
  "preferredStartAt": "2030-01-10T09:00:00+11:00",
  "preferredEndAt": "2030-01-10T12:00:00+11:00",
  "urgency": "normal"
}
```

`locationId` may identify an existing public location or a private location
owned by the authenticated customer. Existing clients continue to submit
`locationId` exactly as before. Service Request responses retain `locationId`
and additionally include the resolved `location` object, so providers involved
in the request do not need to query the public Location endpoint for a private
address.

No AI parsing is performed. Customer request transitions are intentionally limited. Pending quotes can be edited by their provider, withdrawn by their provider, or accepted/rejected by the request customer. Accepting a quote rejects other pending quotes for the request.

When a quote includes a proposed time, `proposedStartAt` and `proposedEndAt` must be supplied together. The window must be fully covered by the provider's published availability and must not overlap a pending, confirmed, or in-progress booking. Providers without published availability may still quote, but existing booking conflicts are always checked. Updating either proposed time revalidates the final merged window.

## Bookings

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/bookings` | Request customer | Create a booking from an accepted quote. |
| `GET` | `/bookings` | Authenticated participant or admin | Paginated participant bookings; optional `status`. |
| `GET` | `/bookings/:id` | Customer, involved provider, or admin | Booking detail. |
| `PATCH` | `/bookings/:id` | Customer, involved provider, or admin | Apply a safe status transition. |

Booking creation accepts only `quoteId`, `locationId`, `startsAt`, and `endsAt`. The location may be public or privately owned by the booking customer; another customer's private location is rejected. Customer, provider, service, request, amount, and currency are derived from the accepted quote and checked by service logic plus Database V1 triggers. Booking responses retain `locationId` and additionally include the resolved `location` object.

Provider transitions are `pending → confirmed → in_progress → completed`, with cancellation allowed from pending/confirmed. Customers may cancel pending or confirmed bookings.

## Favorites

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/favorites/:providerId` | Customer | Add a provider; duplicates return `409`. |
| `GET` | `/favorites` | Customer | Paginated current-user favorites. |
| `DELETE` | `/favorites/:providerId` | Customer | Remove the favorite. |

## Conversations and messages

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/conversations` | Customer | Start a provider conversation, optionally linked to an owned request/booking. |
| `GET` | `/conversations` | Authenticated participant | Paginated current-user conversations; optional `sort=recent` (default) or `sort=created`. |
| `GET` | `/conversations/:id/messages` | Participant or admin | Paginated REST message history. |
| `POST` | `/conversations/:id/messages` | Participant | Send a message. |

`GET /conversations` accepts an optional `sort` parameter. `sort=recent` (the default) orders by `updated_at DESC, id DESC`, so a conversation moves towards the top whenever a message is saved; reading page after page in this order can skip a conversation that moved between two requests. `sort=created` orders by `created_at ASC, id ASC`; `created_at` never changes, so a client that reads every page in sequence does not skip conversations that already existed when it started. Creation order is not transaction commit order and successive pages are not one database snapshot: a conversation committed while pages are being read may be missed until the next pass, and an item on a page boundary can appear twice, so clients merge pages by id. Example recovery read: `GET /conversations?sort=created&limit=100&page=1`, then `page=2` and so on while `page < pagination.totalPages`. Ordering is the only difference; visibility rules and the response shape are unchanged.

Messages are created and read through REST. After a message is committed, the API also pushes it live over Socket.IO on the same HTTP server: clients connect with `auth: { token: <accessToken> }`, subscribe with `conversation:subscribe { conversationId }` (same read access as message history), and receive `message:new { conversationId, message }` and `conversation:created { conversation }`. Every connection also receives messages addressed to its user in a personal room, without a subscription. This is live delivery only: history and anything missed while disconnected are read through `GET /conversations/:id/messages`; reconnect recovery and send-retry protection are later work. There are no typing indicators or online presence.

## Reviews

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/bookings/:bookingId/reviews` | Booking customer | Review the involved provider after completion. |
| `GET` | `/providers/:providerId/reviews` | Public | Paginated provider reviews. |

All five rating dimensions are required integers from 1 to 5: `overallRating`, `serviceQualityRating`, `communicationRating`, `priceSatisfactionRating`, and `punctualityRating`. Database triggers verify booking/customer/provider consistency and update the provider rating summary.

## Payments foundation

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/bookings/:bookingId/payments` | Booking customer | Create a pending internal mock lifecycle record using booking amount/currency. |
| `GET` | `/payments` | Booking participant or admin | Paginated visible payment records; optional `status`. |

Every payment response includes `mode: "mock_lifecycle_only"`. No money is processed, no external payment ID is generated, and no payment status-success endpoint is exposed. Real gateway integration is deferred to Week 11.

## Notifications

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/notifications` | Authenticated owner | Paginated notifications; optional `unread=true | false`. |
| `PATCH` | `/notifications/:id/read` | Authenticated owner | Idempotently mark an owned notification read. |

Quote, booking, and message flows create in-database notifications. Push, email, and SMS delivery are not included.

## Week 8 extension: customer references

These endpoints extend the Week 3 API under `/api/v1`. All require a bearer token. The `:requestId` and `:id` path values must be UUIDs.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/service-requests/:requestId/reference-requests` | Owning customer | Request a previous-customer reference; body `{ "message": "..." }` is optional (nullable, 1–2000 characters when supplied). Returns `{ "referenceRequest": ... }` with `201`. |
| `GET` | `/reference-requests?scope=sent\|received&status=pending\|accepted\|declined\|answered&page=1&limit=20` | Customer | List only the caller's sent or received requests. `scope` is required; `status` is optional; pagination defaults to page 1 and limit 20 (maximum 100). Returns `referenceRequests` and `pagination`. |
| `GET` | `/reference-requests/:id` | Requester, previous customer, or admin | Return one permitted request as `{ "referenceRequest": ... }`; others receive `404`. |
| `PATCH` | `/reference-requests/:id/decision` | Selected previous customer | Body `{ "decision": "accepted" }` or `{ "decision": "declined" }`; only a `pending` request may change. Returns the updated request with `200`. |
| `POST` | `/reference-requests/:id/response` | Selected previous customer | Body `{ "responseText": "..." }` (1–5000 characters); only an `accepted` request may be answered once. Returns the updated request with `200`. |

The server selects the previous customer; the caller never supplies a previous-customer or booking ID. Eligibility requires an active previous customer with a completed booking for the same provider, different from the requester and not already selected for this service request. The service request must belong to the caller, target a provider, and be `open` or `quoted`. At most three reference requests may be created for one service request. If no eligible previous customer exists, creation returns `409`.

The status paths are `pending → accepted → answered` and `pending → declined`. Responses expose `id`, `providerId`, `requestMessage`, `responseText`, `status`, `decisionAt`, `answeredAt`, `createdAt`, and `updatedAt`; `serviceRequestId` is exposed only to the requester or admin. The previous customer's identity and booking are never in the response. A provider cannot read a reference merely because it concerns their business.

Each successful transition writes a notification in the same database transaction, using one of `reference_request_received`, `reference_request_accepted`, `reference_request_declined`, or `reference_response_received`. Each reference notification's metadata is `{ "referenceRequestId": "uuid", "providerId": "uuid" }`, with no customer identity or booking ID. The notification deduplication key is `<type>:<referenceRequestId>`. The existing `GET /notifications` and `PATCH /notifications/:id/read` endpoints support polling and read state; this feature does not add WebSocket delivery.

## Admin Customer Management V1

The original Week 11 requirement says administrators should manage Customers. The team-selected V1 scope is a paginated Customer list, limited management detail, and account suspension/reactivation. These endpoints are under `/api/v1` and require a current, active `admin` role. A Customer may also have the `provider` role; accounts with an `admin` role are excluded from Customer Management.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/admin/customers` | Admin | List Customer accounts with pagination, name/email search, and account-status filtering. |
| `GET` | `/admin/customers/:customerId` | Admin | Read limited management details for one Customer account. |
| `PATCH` | `/admin/customers/:customerId/status` | Admin | Suspend or reactivate an eligible Customer account. |

`GET /admin/customers` accepts optional `page` (default `1`), `limit` (default `20`, maximum `100`), `status` (`pending`, `active`, `suspended`, or `closed`), and `q` (trimmed, 1–200 characters). Search matches a case-insensitive part of `displayName` or email. Results are ordered by `createdAt` descending, then `id` descending. For example, `GET /admin/customers?page=1&limit=20&status=active&q=Alex` returns:

```json
{
  "customers": [
    {
      "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "displayName": "Alex Chen",
      "accountStatus": "active",
      "roles": ["customer"],
      "createdAt": "2026-10-01T00:00:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

The list does not return email, phone, password hashes, refresh tokens, addresses, private conversations, payment details, or booking counts. `GET /admin/customers/:customerId` returns `{ "customer": ... }` with the list fields plus `email` and `updatedAt`. The PATCH response uses the same detail shape.

The status request body accepts only:

```json
{
  "accountStatus": "suspended"
}
```

The supported transitions are `active → suspended` and `suspended → active`. Sending the account's current `active` or `suspended` status again succeeds without another status change. `pending` and `closed` accounts cannot be changed through this V1 endpoint and return `409 INVALID_STATUS_TRANSITION`. An invalid UUID, query, or request body returns `400 VALIDATION_ERROR`. Missing or invalid authentication returns `401`; an authenticated non-admin returns `403`. A missing account, an account without the Customer role, or an account with the Admin role returns `404 CUSTOMER_NOT_FOUND`.

Suspension applies to the whole user account, including any Provider role. Existing refresh tokens are revoked, access tokens issued before suspension stay invalid after reactivation, and connected sockets are disconnected. After reactivation the user must log in again. Booking, Review, and other historical records remain stored.

## Internal interaction logging

There is no public interaction endpoint. Services record the existing controlled events `view_provider`, `view_service`, `favorite_provider`, `request_quote`, `accept_quote`, `booking`, and `review` on a best-effort basis. Logging failures do not fail critical marketplace operations.

`recommendation_logs` remains internal and unused. Backend API V1 includes no recommendations, AI parsing, ML models, embeddings, or vector search.

## Errors and validation

Errors use this shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [
      { "field": "body.locationId", "message": "Invalid UUID" }
    ]
  }
}
```

Normal validation and authorization errors never include SQL, stack traces, secrets, credential hashes, or raw refresh-token records.

## Local verification

From `backend/`:

```powershell
npm run db:validate
npm run db:status
npm test
npm audit
npm start
```

The PostgreSQL integration suites create uniquely named temporary schemas, install all ordered migrations and seed SQL, and drop only those schemas during cleanup. `provider-avatar.integration.test.js` and `credential.integration.test.js` provide 17 focused tests for provider-file behavior, including failed-upload cleanup and exact-file deletion.

Latest complete backend verification for the location-resolution change: 39 test suites passed, 787 tests passed, and 0 tests failed.
