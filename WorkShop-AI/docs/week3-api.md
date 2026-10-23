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
| `GET` | `/providers` | Public | Paginated public profiles of operationally active Providers whose owner account is active, who retain the Provider role, and whose verification status is neither `rejected` nor `suspended`; optional filters: `verificationStatus` and `minRating`. |
| `POST` | `/providers` | Authenticated | Create the caller's provider profile and assign the provider role. |
| `GET` | `/providers/me` | Provider | Return the authenticated provider's own profile. |
| `PATCH` | `/providers/me` | Provider | Update the authenticated provider's own profile. |
| `GET` | `/providers/:id` | Public | Public profile subject to the same eligibility rules; an ineligible Provider returns `404`. |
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

Service statuses are `draft`, `active`, `inactive`, and `archived`; creation defaults to `draft`. An `active` Service is publicly visible only while its Provider meets the public eligibility rules and its Category and every ancestor are active. A non-active status filter requires authentication: Providers are restricted to their own records, while Admins may inspect any Provider. Supplying an invalid bearer token to either read endpoint returns `401`.

`GET /categories` defaults to `active=true` and returns only categories whose entire ancestor chain is active. Explicit `active=false` filters the category's own `isActive` flag; an active child of an inactive parent is therefore not included in either filtered result. `GET /categories/:id` returns `404 CATEGORY_NOT_FOUND` while the category or any ancestor is inactive. The admin category endpoints below expose the stored hierarchy independently of effective public availability.

Service creation and a Service `categoryId` change require an existing Category whose entire ancestor chain is active; otherwise they return `400 INVALID_CATEGORY`. An inactive ancestor hides existing linked Services from public lists, detail, search and recommendations without deleting or changing their historical records. The Provider may move an existing Service to another available Category through `PATCH /services/:id`. If the old Category path becomes available again, public eligibility is reevaluated from the current Service and Provider state.

An operationally suspended Provider may create or edit an unpublished Service, and an existing Service may be moved out of `active`. Creating an `active` Service, publishing or reactivating an existing Service, and editing a Service that remains `active` return `409 PROVIDER_SUSPENDED`. Admin use of the ordinary Service update endpoint does not bypass this rule. An unavailable account is normally rejected by authentication with `401 ACCOUNT_NOT_AVAILABLE`, and a caller without an allowed role receives `403 FORBIDDEN`. If an authorized write reaches the business eligibility check and another eligibility condition fails, it returns `409 PROVIDER_NOT_ELIGIBLE`. These checks and the Service write share a transaction that locks the Provider row. Restoring operating status permits publication only when the other eligibility checks also pass.

Service responses include `adminRemovedAt` and `adminRemovalReason`, both `null` until administrator soft removal. An owning Provider can read their unpublished or removed Service and its reason with the authorized `GET /services/:id`. The ordinary Service update endpoint cannot restore a removed Service to an active status; it returns `409 SERVICE_ADMIN_REMOVED`. Administrator removal is described below.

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

Manually created public Location coordinates must be supplied as a latitude/longitude pair. Private Geoapify coordinates come from the verified selection token and cannot be overridden by the client. Service-area radius must be positive. Creating availability requires an explicit IANA `timezone`; the provider UI starts with the device zone and lets the provider choose another zone. Weekly hours remain in the provider's selected zone, while dated availability and bookings may be rendered in the viewer's device zone. Overnight availability should be represented by two rows because `endTime` must be later than `startTime`. While a Provider is operationally suspended, creating a Service Area or increasing an existing `radiusKm` returns `409 PROVIDER_SUSPENDED`. Reducing a radius or deleting an area remains allowed. Creating an Availability row with `isAvailable: true` (including the default when omitted), or updating a row whose resulting `isAvailable` is true, is blocked with the same error. Creating an unavailable row, setting an existing row to `isAvailable: false`, and deleting a row remain allowed. Authentication and role checks can return `401 ACCOUNT_NOT_AVAILABLE` or `403 FORBIDDEN` before a business write begins. An eligibility failure detected after authorization returns `409 PROVIDER_NOT_ELIGIBLE`. These checks and writes share a transaction that locks the Provider row. Public Service Area and Availability lists remain hidden while the Provider is suspended; stored rows are not automatically deleted.

## Service requests and quotes

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/service-requests` | Customer | Create a request addressed to one Provider; `rawQuery` is stored unchanged. |
| `GET` | `/service-requests` | Authenticated | Customers see their own requests; Providers see requests addressed to them without `customerId`; Admins see all. |
| `GET` | `/service-requests/:id` | Owner, addressed Provider, or Admin | Read request detail under the same disclosure rules. |
| `PATCH` | `/service-requests/:id` | Customer owner | Update allowed fields or status; `rawQuery`, `providerId`, and `serviceId` are immutable. |
| `POST` | `/service-requests/:id/information-requests` | Addressed Provider | Ask the customer for information about an existing request. |
| `PATCH` | `/service-requests/:id/provider-response` | Addressed Provider | Decline an open request or return a request awaiting information to `pending`. |
| `POST` | `/service-requests/:requestId/quotes` | Provider | Submit one quote per Provider and request. |
| `GET` | `/service-requests/:requestId/quotes` | Request customer, quoting Provider, or Admin | Customer sees all request quotes; Provider sees only their own. |
| `GET` | `/quotes` | Provider | List the authenticated Provider's quotes with request summaries. |
| `GET` | `/quotes/:id` | Request customer, quote Provider, or Admin | Read quote detail. |
| `PATCH` | `/quotes/:id` | Request customer, quote Provider, or Admin | Edit or decide a pending quote according to the existing role and status rules. |

A new Service Request requires `providerId`. The selected Provider must have `operational_status = active`, an active owner account, a Provider role, and a qualification status allowed by the existing targeting rules. Those rules still allow `unverified` and `pending`; they exclude `rejected` and qualification `suspended`. An optional `serviceId` must name an active service owned by that Provider. Neither target can be changed after creation. A new request targeting an operationally suspended Provider returns `409 PROVIDER_SUSPENDED`.

An identical retry using an existing `submissionId` returns the original request with `200`, including after the Provider is suspended; it does not create another request. Reusing that key with a different payload returns `409 SUBMISSION_PAYLOAD_MISMATCH`. Opening an existing `draft` request is also blocked with `409 PROVIDER_SUSPENDED` while its targeted Provider is suspended.

An addressed Provider may continue reading requests received before suspension. The Provider may request information or decline an open request. Declining records the optional note, closes the request, and notifies the customer; repeating a decline is idempotent. Returning a request from `needs_information` to `pending` is blocked during operational suspension because it advances the transaction.

Create a service request:

```json
{
  "rawQuery": "Need an electrician for a recurring circuit fault",
  "description": "The kitchen circuit trips intermittently.",
  "categoryId": "00000000-0000-0000-0000-000000000000",
  "locationId": "00000000-0000-0000-0000-000000000000",
  "providerId": "00000000-0000-0000-0000-000000000000",
  "budgetMinMinor": 10000,
  "budgetMaxMinor": 20000,
  "currency": "AUD",
  "preferredStartAt": "2030-01-10T09:00:00+11:00",
  "preferredEndAt": "2030-01-10T12:00:00+11:00",
  "urgency": "normal"
}
```

`locationId` may identify an existing public location or a private location owned by the authenticated customer. Responses retain `locationId` and include the resolved `location` object, allowing involved Providers to read a private request address without querying the public Location endpoint. No AI parsing is performed.

A suspended Provider cannot create a Quote, even for a Request received before suspension. The Provider and Admin cannot change Quote content to form a new commitment, and the customer cannot accept a pending Quote from that Provider. These attempts return `409 PROVIDER_SUSPENDED`. Authorized participants may still read historical Quotes. A Provider may withdraw a pending Quote without changing its content, and a customer may reject one. The existing Quote status transitions remain in effect. Accepting a Quote rejects other pending Quotes for the request.

When a Quote includes a proposed time, `proposedStartAt` and `proposedEndAt` must be supplied together. The window must be fully covered by the Provider's published availability and must not overlap a pending, confirmed, or in-progress Booking. Providers without published availability may still quote when otherwise eligible, but existing Booking conflicts are checked. Updating either proposed time revalidates the final merged window.

## Bookings

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/bookings` | Request customer | Create a Booking from an accepted Quote when its Provider remains eligible for new business. |
| `GET` | `/bookings` | Authenticated participant or Admin | List participant Bookings with optional `status`. |
| `GET` | `/bookings/:id` | Customer, involved Provider, or Admin | Read Booking detail. |
| `PATCH` | `/bookings/:id` | Customer, involved Provider, or Admin | Apply an allowed status transition to an existing Booking. |

Booking creation accepts only `quoteId`, `locationId`, `startsAt`, and `endsAt`. The location may be public or privately owned by the Booking customer; another customer's private location is rejected. Customer, Provider, service, Request, amount, and currency are derived from the accepted Quote and checked by service logic plus Database V1 triggers. Booking responses retain `locationId` and include the resolved `location` object.

An accepted Quote does not bypass a later Provider operating suspension. `POST /bookings` checks the Provider's current operating status, active owner account, Provider role, and existing qualification eligibility in the same transaction as Booking creation. If the Provider is operationally suspended, it returns `409 PROVIDER_SUSPENDED` without creating a Booking or changing the Quote or Request. Other eligibility failures return `409 PROVIDER_NOT_ELIGIBLE`. Restoring operating status permits a new Booking only if all other existing checks still pass.

Operating suspension does not cancel or hide an existing Booking. Authorized participants may read it, and the Provider may confirm and fulfil it. The existing Provider transitions remain `pending → confirmed → in_progress → completed`, with cancellation allowed from pending or confirmed. Customers may cancel pending or confirmed Bookings under the existing cancellation rules.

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

The original Week 3 mock lifecycle remains available for demos. The later Stripe integration also writes to `payments` with `processor = 'stripe'`, synchronizes payment status, and supports full refunds; see `docs/stripe-payment-integration.md`. `GET /payments` lists records from both processors and exposes each record's `processor`.

The list response's `mode` describes only the returned page: it is `mock_lifecycle_only` when the page is non-empty and contains only mock records, and `payment_records` when the page includes Stripe records or is empty. Use each record's `processor` to identify its source.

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

## Admin Category Management V1

All paths in this section are under `/api/v1` and require a currently active account with the `admin` role. These endpoints manage the shared Category tree; they do not delete Categories or rewrite linked historical Services.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/admin/categories` | Paginated list, including inactive Categories. |
| `POST` | `/admin/categories` | Create a root or child Category. |
| `GET` | `/admin/categories/:categoryId` | Read stored Category detail, even when publicly unavailable. |
| `PATCH` | `/admin/categories/:categoryId` | Change name, parent or own active flag. |

`GET /admin/categories` accepts `page` (default `1`), `limit` (default `20`, maximum `100`), `active` (`true` or `false`, checking the row's own `isActive` value), and `q` (trimmed, 1–200 characters, case-insensitive literal match on name or slug). Filters may be combined. Results are ordered by name ascending, then ID ascending. Unlike the public list, this admin list includes active descendants of inactive parents and inactive rows. It returns `{ "categories": [...], "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 } }`; an empty result has `totalPages: 0`. Detail, creation and update return `{ "category": ... }` (HTTP `200`, `201`, and `200` respectively). Each Category has `id`, `parentId`, `name`, `slug`, `isActive`, `createdAt`, and `updatedAt`.

`POST /admin/categories` accepts only `name` (trimmed, 1–100 characters), `slug` (1–120 lowercase ASCII letters/digits with single hyphens between segments), optional `parentId` (UUID or `null`), and optional `isActive` (boolean, default `true`). `PATCH /admin/categories/:categoryId` requires at least one of `name`, `parentId` (UUID or `null`, which moves the Category to the root), and `isActive`. Slug cannot be edited. Parent must exist; the API rejects self-parenting and descendant cycles. An existing inactive parent may be selected, but the child cannot become publicly available until the parent path is active. Repeating an unchanged PATCH succeeds without updating its timestamp.

`isActive` records only the Category's own flag. Effective availability requires it **and every ancestor** to be active. Disabling a parent therefore hides its descendants and linked Services from public discovery without flipping each child's flag or deleting Service, Service Request, Quote, Booking or Review history. Enabling the parent again can restore availability if the descendant, Service and Provider still meet their own rules. Providers may reclassify their own existing Services into an available Category with `PATCH /services/:id`; they cannot create or move a Service into a Category with an inactive ancestor.

Invalid input returns `400 VALIDATION_ERROR`; a missing parent returns `400 INVALID_PARENT_CATEGORY`; a proposed hierarchy cycle returns `400 CATEGORY_PARENT_CYCLE`. Missing/invalid authentication or an inactive account returns `401`; an authenticated non-admin returns `403 FORBIDDEN`. Missing Category detail/update returns `404 CATEGORY_NOT_FOUND`. Duplicate names or slugs return `409 CATEGORY_ALREADY_EXISTS`.

## Admin Content Management V1

Content Management here means administrator moderation of Provider Services. All paths are under `/api/v1` and require a currently active `admin` account. Removal is soft: the Service row and historical references remain.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/admin/services` | Paginated list across all Providers and Service states. |
| `GET` | `/admin/services/:serviceId` | Read Service management detail, including removal metadata. |
| `PATCH` | `/admin/services/:serviceId/remove` | Remove a Service from public discovery and record a reason. |

`GET /admin/services` accepts `page` (default `1`), `limit` (default `20`, maximum `100`), `providerId` (UUID), `status` (`draft`, `active`, `inactive`, `archived`), and `q` (trimmed, 1–200 characters). `q` matches a case-insensitive literal part of Service title, Provider business name or Provider owner's display name. Filters may be combined. Results include removed and otherwise unpublished Services, ordered by creation time descending, then ID descending. The list returns `{ "services": [...], "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 } }`; an empty result has `totalPages: 0`. Detail and removal return `{ "service": ... }` with HTTP `200`.

The admin Service object contains the ordinary Service fields (`id`, `providerId`, `categoryId`, `title`, `description`, `priceMinor`, `currency`, `skills`, `status`, `adminRemovedAt`, `adminRemovalReason`, `createdAt`, `updatedAt`) plus `provider: { "businessName": string, "ownerDisplayName": string }`. The removal fields are `null` before removal. The Provider owner can read a removed Service and its reason through authorized `GET /services/:id`; unrelated public callers receive `404`.

The removal request accepts only a trimmed, nonblank `reason` of at most 1000 characters:

```json
{
  "reason": "Unsafe wiring reported."
}
```

Successful removal sets `status` to `inactive`, sets `adminRemovedAt`, stores the trimmed `adminRemovalReason`, and returns the updated admin Service object. It does not physically delete the Service or its Service Requests, Quotes, Bookings and Reviews. The Service no longer appears in public Service lists, details, search and recommendations. Provider or admin edits through the ordinary `PATCH /services/:id` cannot reactivate it (`409 SERVICE_ADMIN_REMOVED`); V1 has no restoration endpoint. Existing history remains readable according to each module's authorization, but a removed Service cannot be used to create a new business commitment from an old request or accepted Quote.

Invalid UUID, query or reason returns `400 VALIDATION_ERROR`; missing/invalid authentication or an inactive account returns `401`; an authenticated non-admin returns `403 FORBIDDEN`. A missing Service returns `404 SERVICE_NOT_FOUND`. Removing the same Service again returns `409 SERVICE_ALREADY_REMOVED`; a concurrent state change may return `409 SERVICE_STATE_CHANGED`.

## Campaign Management V1

Campaign Management is separate from administrator Service moderation. A Campaign promotes either one or more Categories, including their descendant Categories, or one or more specifically selected Services. The two target types cannot be mixed in one Campaign. Campaigns provide a discovery entry point for a Search screen; V1 does not change Service prices, payment calculations or ordinary search ranking. There are no coupons, discounts, enrolments, rewards, banner uploads, marketing statistics or physical deletion. All paths below are under `/api/v1`.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/admin/campaigns` | Admin | Paginated list of all Campaigns, including drafts, future, current and ended Campaigns. |
| `POST` | `/admin/campaigns` | Admin | Create an unpublished Campaign with Category or Service targets. |
| `PATCH` | `/admin/campaigns/:campaignId` | Admin | Edit content, time window or the complete target set; publish or unpublish. |
| `GET` | `/campaigns` | Public | Paginated list of Campaigns currently eligible for display. |
| `GET` | `/campaigns/:campaignId` | Public | Displayable Campaign detail and current Category filter options. |
| `GET` | `/campaigns/:campaignId/services` | Public | Paginated eligible Service cards in the Campaign, optionally filtered by Category. |

Admin routes require a currently active account with a current `admin` role. Authentication checks account state and role assignments in the database; a historical JWT role alone is insufficient. The public routes require no authentication. `GET /admin/campaigns` and `GET /campaigns` accept only `page` (default `1`) and `limit` (default `20`, maximum `100`). Both return `{ "campaigns": [...], "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 } }`, with `totalPages: 0` when empty. The admin list is ordered by `createdAt` descending, then `id` descending. The public list is ordered by `startsAt` descending, then `id` descending. Pagination totals reflect the eligible rows in the particular list.

`POST /admin/campaigns` accepts `title` (trimmed, 1–160 characters), `description` (trimmed, 1–5000 characters), `startsAt` and `endsAt` (ISO 8601 timestamps with offsets), and exactly one of `categoryIds` or `serviceIds`. The selected field must be a nonempty array of distinct UUIDs; the other field must be omitted. `endsAt` must be later than `startsAt`. `categoryIds` selects Categories and all of their descendants; overlapping selections do not duplicate Services. `serviceIds` selects only those Service rows. The server derives `targetType` (`category` or `service`) from the selected field, obtains `createdBy` from the authenticated administrator, and sets `isPublished` to `false`. None of these server-managed fields can be supplied on creation. The response is `201 { "campaign": ... }`.

`PATCH /admin/campaigns/:campaignId` accepts at least one of `title`, `description`, `startsAt`, `endsAt`, `isPublished`, `categoryIds` or `serviceIds`. Content and time fields use the creation rules, and the resulting time window must remain valid. `isPublished` is a boolean. If either target array is supplied, it must be nonempty and contain distinct UUIDs; the other target array must be omitted. The supplied array **replaces the entire target set** and may switch the Campaign's target type. A content-only or publication-only PATCH preserves the target set. Repeating the current values succeeds without another change. The response is `200 { "campaign": ... }`.

An admin Campaign object contains `id`, `title`, `description`, `targetType`, `categoryIds`, `serviceIds`, `startsAt`, `endsAt`, `isPublished`, `createdBy`, `createdAt` and `updatedAt`. Exactly one target ID array is nonempty; the other is empty. Target IDs are returned in a stable UUID order. A public Campaign object contains `id`, `title`, `description`, `targetType`, `startsAt` and `endsAt`. No scheduled, active or expired status is stored or returned.

The public routes evaluate eligibility using the current database time on every request: `isPublished = true`, `startsAt <=` the database time and the database time `< endsAt`. A Category-targeted Campaign includes Services whose current Category is one of the selected Categories or a descendant; an inactive Category or ancestor excludes that branch. A Service-targeted Campaign includes only selected Services, even if a selected Service later changes Category. In both modes, each Service must satisfy the existing public Service rules: active status, no administrator removal, active Category ancestry, and an operationally active Provider whose owner account is active and still has the provider role. Verification status must be neither `rejected` nor `suspended`; existing public rules allow `unverified` and `pending`. Only eligible Services appear, and a Campaign with no eligible Services is absent from the public list and returns `404` from both public Campaign-specific routes. A Campaign may remain published while temporarily ineligible and reappear if eligibility returns before its end time. Its stored targets and history are retained.

`GET /campaigns/:campaignId` returns `{ "campaign": ..., "categories": [...] }`. `categories` contains the distinct **actual** Categories of currently eligible Campaign Services, each with `id`, `name` and `slug`, ordered by name and then ID ascending. These are the filter choices for the activity screen. `GET /campaigns/:campaignId/services` accepts `page` and `limit` with the same defaults and limits as other lists, plus optional `categoryId` (UUID). The filter matches a Service's current Category exactly, including a descendant Category in a Category-targeted Campaign. A valid Category ID with no matching Campaign Services returns an empty list, not an error. The response is `{ "results": [...], "pagination": ... }`; each result uses the existing public `/search` Service-card fields, including `serviceId`, Category and Provider labels, rating and reference price. Without location input, `distanceKm` and `matchedLocation` are `null`. Results are ordered by Service `createdAt` descending and then Service ID descending, with no duplicate Service cards.

Invalid UUIDs, unknown fields, duplicate or empty target arrays, mixed target types and invalid time windows return `400 VALIDATION_ERROR`. A well-formed Category or Service target ID that does not exist returns `400 INVALID_CAMPAIGN_TARGET`. Missing or invalid authentication, or an inactive admin account, returns `401`; an authenticated non-admin returns `403 FORBIDDEN`. A missing Campaign returns `404 CAMPAIGN_NOT_FOUND`; the same public error is used for an unpublished, out-of-window or empty Campaign so private activity is not disclosed.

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

## Admin Provider Management V1

These endpoints are under `/api/v1` and require a currently active account with the `admin` role. Provider operating status is separate from the owner's account status and the Provider's qualification review status.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/admin/providers` | Admin | List Provider profiles with pagination, search, and status filters. |
| `GET` | `/admin/providers/:providerId` | Admin | Read one Provider's management details, including suspended Providers. |
| `PATCH` | `/admin/providers/:providerId/status` | Admin | Suspend or restore operating eligibility. |

`GET /admin/providers` accepts optional `page` (default `1`), `limit` (default `20`, maximum `100`), `operationalStatus` (`active` or `suspended`), `verificationStatus` (`unverified`, `pending`, `verified`, `rejected`, or `suspended`), `accountStatus` (`pending`, `active`, `suspended`, or `closed`), and `q` (trimmed, 1–200 characters). Search matches a case-insensitive literal part of the business name, owner's display name, or owner's email. Results are ordered by `createdAt` descending, then `id` descending. Admin results include Provider rows even when their operating status or owner account is suspended.

The list response contains `providers` and `pagination`. Each list item has `id`, `userId`, `businessName`, `ownerDisplayName`, `accountStatus`, `hasProviderRole`, `verificationStatus`, `operationalStatus`, and `createdAt`. It does not expose the owner's email. The detail response is `{ "provider": ... }` and additionally includes `ownerEmail`, `profileDescription`, `experienceYears`, `ratingAverage`, `ratingCount`, and `updatedAt`.

The PATCH request body accepts only:

```json
{
  "operationalStatus": "suspended"
}
```

Both `active → suspended` and `suspended → active` are supported. Sending the current status again succeeds without another change. The PATCH response uses the detail shape. This operation changes only `providers.operational_status`: it does not change `users.account_status`, `providers.verification_status`, roles, tokens, or historical records. Restoring `active` does not approve qualifications or activate the owner account.

An invalid UUID, query, or body returns `400 VALIDATION_ERROR`. Missing or invalid authentication returns `401`; an authenticated non-admin returns `403`. A missing Provider returns `404 PROVIDER_NOT_FOUND`. An unexpected state change during the update returns `409 PROVIDER_STATE_CHANGED`.

## Week 11 Feedback Ticket System V1

These endpoints are under `/api/v1`. Customer and Provider accounts must be active to submit or read their own feedback. Admin endpoints require a currently active account with the `admin` role; the role and account status are checked against the current database state.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/feedback` | Customer or Provider | Submit feedback. |
| `GET` | `/feedback/me` | Customer or Provider | List only the authenticated user's feedback and public admin responses. |
| `GET` | `/admin/feedback` | Admin | List all feedback with pagination and optional filters. |
| `PATCH` | `/admin/feedback/:feedbackId` | Admin | Update one feedback status and/or public admin response. |

`POST /feedback` accepts only `type` (`complaint`, `suggestion`, or `other`), `subject` (trimmed, 1–160 characters), and `description` (trimmed, 1–5000 characters). The server takes the submitter's `userId` from authentication, sets the initial status to `pending`, and returns `201` with `{ "feedback": ... }`.

`GET /feedback/me` and `GET /admin/feedback` accept `page` (default `1`) and `limit` (default `20`, maximum `100`). The admin list also accepts optional `status` (`pending`, `in_progress`, or `resolved`) and `type` (`complaint`, `suggestion`, or `other`) filters. Both lists return `{ "feedback": [...], "pagination": { "page": ..., "limit": ..., "total": ..., "totalPages": ... } }`, ordered by `createdAt` descending and then `id` descending.

Customer and Provider feedback objects contain `id`, `type`, `subject`, `description`, `status`, `adminResponse`, `createdAt`, and `updatedAt`. The public `adminResponse` is `null` until an Admin writes one. Admin feedback objects also contain `userId` and `handledBy` (`null` before handling).

`PATCH /admin/feedback/:feedbackId` accepts at least one of `status` (`in_progress` or `resolved`) and `adminResponse` (trimmed, 1–5000 characters). It returns `{ "feedback": ... }` using the Admin object shape. Allowed status changes are `pending → in_progress`, `pending → resolved`, and `in_progress → resolved`; `resolved` cannot reopen. A response-only update preserves the current status, including `resolved`. Repeating the current status without changing the response succeeds without another update. An actual update records the handling Admin in `handledBy` and refreshes `updatedAt`.

An invalid UUID, query, or body returns `400 VALIDATION_ERROR`. Missing or invalid authentication, or an inactive account, returns `401`; an authenticated account without the required role returns `403`. A missing feedback ID returns `404 FEEDBACK_NOT_FOUND`. An illegal status change returns `409 INVALID_STATUS_TRANSITION`; an unexpected concurrent change returns `409 FEEDBACK_STATE_CHANGED`.

Users cannot edit or delete submitted feedback. V1 has no attachments, assignment, internal notes, status history, or links to Booking, Provider, or Review. Updating feedback does not change another business module automatically.

## Week 11 Admin Platform Analytics V1

These read-only endpoints are under `/api/v1` and require a currently active account with the `admin` role. Authentication checks current account status and role assignments in the database. Responses contain aggregate counts only, without personal records or payment amounts.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/admin/analytics/overview?days=30` | Admin | Six operational counts, including Bookings created in the selected period. |
| `GET` | `/admin/analytics/bookings?days=30` | Admin | Daily counts of newly created Bookings. |

Both endpoints accept only the optional `days` query parameter: `7`, `30`, or `90`, defaulting to `30`. A period contains that many UTC calendar dates, including the current UTC date. `period.startAt` is midnight at the beginning of the first date; `period.endAtExclusive` is midnight after the last date. Booking queries use `created_at >= startAt AND created_at < endAtExclusive`. The current date is included even though it may be incomplete.

`GET /admin/analytics/overview` returns `period: { days, startAt, endAtExclusive }` and these non-negative integer fields:

| Field | Database source and rule | Affected by `days`? |
| --- | --- | --- |
| `totalCustomers` | Count `user_roles` assigned to the `customer` role. Each User is counted once even if also a Provider or Admin. Unlike `/admin/customers`, this count includes accounts with the Admin role. | No |
| `totalProviders` | Count all `providers` profiles, regardless of account, operating, or verification status. | No |
| `verifiedProviders` | Count `providers` where `verification_status = 'verified'`. | No |
| `totalBookings` | Count `bookings` created in the period, regardless of status, including cancelled and replacement Bookings. | Yes |
| `pendingVerifications` | Count `provider_verification_submissions` where `status = 'pending'`; Provider verification status alone is not used. | No |
| `unresolvedFeedback` | Count `feedback` where `status` is `pending` or `in_progress`. | No |

`GET /admin/analytics/bookings` returns the same `period` object and `trend`, an ascending array of `{ "date": "YYYY-MM-DD", "count": integer }`. It has exactly `days` entries. Each date is a UTC date derived from `bookings.created_at`; dates with no new Bookings have `count: 0`. Cancelled Bookings remain in the trend.

Both endpoints read the existing PostgreSQL tables. A missing table or database failure is an error, not a zero count. Invalid or extra query parameters return `400 VALIDATION_ERROR`; missing or invalid authentication and inactive accounts return `401`; authenticated non-admin accounts return `403`.

## Admin Financial Reporting V1

Financial Reporting is a separate, read-only view of stored Payment records. It does not change Platform Analytics, Payment, or Booking state. Both endpoints are under `/api/v1` and require a currently active Admin; current account status and role assignments are checked against the database.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/admin/financial/summary?days=30&currency=AUD` | Exact succeeded Payment amount and counts for every Payment status. |
| `GET` | `/admin/financial/trend?days=30&currency=AUD` | Daily succeeded Payment amounts, including zero-amount dates. |

`currency` is required and is one case-insensitive three-letter code, normalized to uppercase. No currency is chosen implicitly, and amounts from different currencies are never added together. `days` accepts only `7`, `30`, or `90` and defaults to `30`. The period contains that many UTC calendar dates, including today: `period.startAt` is inclusive UTC midnight, and `period.endAtExclusive` is the next UTC midnight after the last date. Both queries filter `payments.created_at`, not `paid_at`, so a payment created earlier and settled during the period is excluded.

Summary returns `currency`, `period: { days, startAt, endAtExclusive }`, `succeededAmountMinor`, `succeededCount`, and `statusCounts`. `statusCounts` contains non-negative counts for `pending`, `authorized`, `succeeded`, `failed`, `refunded`, and `cancelled`, including zero for statuses with no records. `succeededAmountMinor` is the exact sum of `amount_minor` for records whose **current** status is `succeeded`, represented as a base-10 integer string (for example, `"13500"` or `"0"`). Failed, pending, authorized, cancelled, and refunded records do not contribute to that amount. `succeededCount` equals `statusCounts.succeeded`.

Trend returns `currency`, the same `period`, and exactly `days` ascending entries of `{ "date": "YYYY-MM-DD", "succeededAmountMinor": "0" }`. Each date comes from Payment `created_at` in UTC. Dates without a currently succeeded Payment have amount `"0"`. Because a Stripe refund changes the Payment's current status to `refunded`, a later refund can change a previously reported summary or trend value; V1 does not reconstruct historical balances.

Both Mock and Stripe Payment records are included. `processor` identifies the source of an individual record, but the table does not distinguish Stripe test mode from live mode. The aggregate response therefore omits `paymentSource` and must not be presented as verified live revenue. Payment Records reuse the existing paginated `GET /payments` endpoint; it accepts `page`, `limit`, and optional `status`, but does not filter by the Financial Reporting `days` or `currency` parameters.

Invalid, missing, duplicate, or extra query parameters return `400 VALIDATION_ERROR`; missing or invalid authentication and inactive accounts return `401`; authenticated non-admin accounts, including former admins whose role was revoked, return `403`. No payment credentials, tokens, or personal records are returned by these aggregate endpoints.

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
