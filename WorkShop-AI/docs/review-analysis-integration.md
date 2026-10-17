# Review analysis integration

Owner of this backend module: Backend Member B. The analysis model belongs to
the model owner, the review/rating foundation to Member A, and the provider
trust score to Member C.

Status: the backend workflow is implemented and the model-owner service now
implements the same strict Contract 1.0. Automated integration still uses mock
model responses; a real-model smoke test and combined deployment require the
team's OpenAI key, privacy decision and runtime configuration. Migration
`016_review_analyses.sql` creates the analysis table through the normal
migration runner. The feature remains off by default.

## Files

| Area | File |
| --- | --- |
| Table migration | `backend/database/migrations/016_review_analyses.sql` |
| Enqueue, processing, queries | `backend/src/services/review-analysis.service.js` |
| HTTP client for the analysis service | `backend/src/services/ai-review-client.service.js` |
| SQL | `backend/src/repositories/review-analysis.repository.js` |
| Background worker | `backend/src/jobs/review-analysis.js` |
| Response and route validation | `backend/src/validators/review-analysis.validators.js` |
| Admin endpoints | `backend/src/routes/review-analysis.routes.js`, `backend/src/controllers/review-analysis.controller.js` |
| Tests | `backend/tests/review-analysis.unit.test.js`, `backend/tests/review-analysis.integration.test.js` |

## Configuration

The feature is off by default (`REVIEW_ANALYSIS_ENABLED=false`); only the exact
lowercase value `true` turns it on. While it is off, `enqueueReviewAnalysis`
returns `{ outcome: 'disabled' }` without touching the database, the worker
does not start, and `getReviewAnalysis`, `getProviderAnalysisSummary` and the
admin endpoints fail with `404 REVIEW_ANALYSIS_DISABLED`. This keeps startup and
review creation working before migration `016` is applied. Run `npm run db:migrate`
from `backend/` before turning the flag on: once it is on, a missing table makes review
creation fail, because the task insert is part of the review transaction.

When enabled, these must be set explicitly (see `backend/.env.example`):

| Variable | Meaning |
| --- | --- |
| `REVIEW_ANALYSIS_SERVICE_URL` | Full `http` or `https` URL of the analysis endpoint; other schemes are rejected at startup. No default; nothing is invented. |
| `REVIEW_ANALYSIS_TIMEOUT_MS` | Per-request timeout, default 10000. Independent of `AI_SERVICE_TIMEOUT_MS`. |
| `REVIEW_ANALYSIS_RISK_THRESHOLD` | Number from 0 to 1, trimmed first; missing, empty and whitespace-only values are rejected. No production value has been agreed. |
| `REVIEW_ANALYSIS_RISK_POLICY_VERSION` | Label stored with every result, for example `example-policy-1`. |
| `REVIEW_ANALYSIS_POLL_INTERVAL_MS`, `REVIEW_ANALYSIS_BATCH_SIZE`, `REVIEW_ANALYSIS_LEASE_MS` | Worker pacing. The lease must be at least the timeout plus 5 s. |

## Draft contract 1.0

Request, built only from saved database rows:

```json
{
  "contractVersion": "1.0",
  "reviewId": "uuid",
  "reviewText": "The provider arrived on time and communicated well.",
  "ratings": {
    "overall": 5,
    "serviceQuality": 5,
    "communication": 5,
    "priceSatisfaction": 4,
    "punctuality": 5
  },
  "signals": {
    "minutesAfterBookingCompletion": null,
    "reviewerPreviousReviewCount": 3,
    "providerReviewsLast24Hours": 2
  }
}
```

Response:

```json
{
  "contractVersion": "1.0",
  "reviewId": "the same uuid",
  "sentiment": "positive",
  "sentimentScore": 0.91,
  "complaints": [],
  "strengths": ["punctuality", "communication"],
  "fakeRiskScore": 0.08,
  "suspicious": false,
  "suspiciousReasons": [],
  "modelVersion": "review-analysis-v1"
}
```

Validation before anything is saved:

- `contractVersion` must be a supported version (currently `1.0`), otherwise
  `UNSUPPORTED_CONTRACT_VERSION`.
- `reviewId` must equal the review that was sent, otherwise `REVIEW_ID_MISMATCH`.
- `sentiment` is one of `positive`, `negative`, `neutral`, `mixed`.
- `sentimentScore` is the classification confidence; it and `fakeRiskScore`
  must be finite numbers from 0 to 1.
- `complaints` and `strengths`: at most 20 non-empty strings of up to 100
  characters. `suspiciousReasons`: at most 20 non-empty strings of up to 300.
- `suspicious` is a boolean; `modelVersion` is a non-empty string of up to 100.
- Unknown fields are rejected (strict object).

### Signals

- `reviewerPreviousReviewCount`: reviews by the same customer with
  `created_at` strictly earlier than this review's `created_at`.
- `providerReviewsLast24Hours`: reviews of the same provider with `created_at`
  in `[review.created_at - 24 hours, review.created_at)`.
- Both exclude the review itself. Reviews with exactly the same `created_at`
  (for example several rows in one transaction, since `NOW()` is the
  transaction start time) are not counted, so the value never depends on
  insertion order. A review from a concurrent transaction that started earlier
  but commits later can be missed; this is accepted for the first version.
- `minutesAfterBookingCompletion` is always `null`. Bookings have `ends_at`
  (the planned end) but no actual completion time, and `updated_at` changes for
  unrelated reasons. It stays null until the booking owner provides a reliable
  completion timestamp.
- The request is stored in `input_payload` when the task is created, so every
  retry sends exactly the same input. Behaviour signals are never taken from
  the HTTP request.

### Privacy requirements before real-service use

The payload contains no customer name, email, address, customer ID or booking
ID. `reviewText` is still free text written by a customer and may itself
contain names, phone numbers or addresses. Before connecting a real service the
team needs to agree:

- whether the service is hosted by the team or by a third party, and where the
  text is processed and logged;
- what text preparation is applied (for example masking obvious contact
  details) and who owns it; a simple regular expression does not anonymise
  free text and must not be described as doing so;
- how long the service and the `input_payload` column keep the text;
- whether `suspiciousReasons` may quote the review text (they are stored and
  shown to admins);
- how the service authenticates the backend (the current client sends no
  credentials; HTTP 401/403 are treated as terminal configuration errors).

Mocks and tests use synthetic text only.

## Decisions to confirm

With the model owner:

1. Adding `reviewId` to the response, echoed exactly as sent.
2. The field limits above, strict rejection of unknown fields, and whether
   `complaints` and `strengths` come from a fixed label list.
3. `sentimentScore` meaning classification confidence.
4. Ownership of the suspicious decision: the backend sets `is_suspicious` as
   `fakeRiskScore >= REVIEW_ANALYSIS_RISK_THRESHOLD`. The service's
   `suspicious` field is stored as `service_reported_suspicious` for reference
   only and never creates a second decision rule. Each result records the
   `risk_threshold` and `risk_policy_version` used.
5. The endpoint URL, authentication and expected latency.

With Member A and Member C:

1. The extra status `skipped` with `skip_reason = NO_REVIEW_TEXT`. Rating-only
   reviews are allowed by the API; they are not sent for analysis and get no
   sentiment or risk value. They are reported in `skippedCount`.
2. The production threshold and policy version.
3. How C's trust score treats `REVIEW_ANALYSIS_DISABLED`, low coverage and
   results from more than one policy version.

## Task lifecycle

`review_analyses` holds one row per review (unique `review_id`).

```
enqueue ─▶ pending ─claim─▶ processing ─valid response─▶ completed
   │          ▲                 │
   │          └─retryable error─┤  (attempts left, next_attempt_at set)
   │                            └─permanent error / no attempts left─▶ failed
   └─ no review text ─▶ skipped (NO_REVIEW_TEXT)
```

- Enqueueing an existing review leaves the existing row untouched, including a
  completed result.
- A `skipped` row must have `skip_reason = 'NO_REVIEW_TEXT'`; every other
  status must have no skip reason. The CHECK rejects a skipped row with a null
  reason.
- The worker claims a bounded batch in one statement using
  `FOR UPDATE SKIP LOCKED`, sets a lease and a new `claim_token`, and commits
  before calling the service.
- Every result, retry or failure update requires `status = 'processing'` and
  the same `claim_token`, so a late response from an older attempt changes
  nothing.
- Expired processing rows are claimed again. Expired rows that already used
  all attempts become `failed` with `LEASE_EXPIRED`.
- At most 3 attempts, including the first. Retry delays are 30 s and then
  120 s, or `Retry-After` when the service sends it, capped at 10 minutes.
- Retried: network errors, timeouts, HTTP 408/429/500/502/503/504 and invalid
  JSON. Not retried: invalid fields, mismatched review ID, unsupported contract
  version, HTTP 401/403 and other 4xx responses, redirects
  (`REDIRECT_NOT_ALLOWED`) and oversized responses (`RESPONSE_TOO_LARGE`).
- For an unsuccessful HTTP status the client cancels the response body before
  reporting the error, so the connection is released. The body is never read
  or logged, and a failed cleanup does not replace the original error.
- Redirects are never followed (`redirect: 'error'`), so the review text cannot
  be forwarded to another address. A redirect fails the task with
  `REDIRECT_NOT_ALLOWED`. Node reports a refused redirect as a network error
  whose cause is `unexpected redirect`; the client relies on that message, and
  a unit test against a local HTTP server checks it on each Node upgrade.
- A successful response body is read as a stream and limited to 128 KiB
  (`MAX_RESPONSE_BYTES`). With the draft field limits, the largest expected
  response is about 61 KB even if every character is `\u`-escaped, so the limit
  leaves about twice that. Reading stops as soon as the limit is passed: the stream is
  cancelled, nothing more is buffered, JSON is not parsed, and the task fails
  with `RESPONSE_TOO_LARGE`.
- On success, the result fields and `completed` are written in one update and
  `last_error_code` is cleared.
- `sentiment_score`, `fake_risk_score` and `risk_threshold` are unconstrained
  `NUMERIC` (still limited to 0–1), so each stored value is exactly the value
  the decision used and `is_suspicious` always equals
  `fake_risk_score >= risk_threshold`. With `NUMERIC(5,4)`, a score of 0.69996
  against a threshold of 0.7 would be stored as 0.7000 next to
  `is_suspicious = false`. Single-review results are returned unrounded; only
  the provider summary rounds its ratios and average to 4 decimal places.
- On shutdown the worker stops scheduling batches, cancels in-flight requests,
  returns those tasks to `pending` without using an attempt, and only then lets
  the server close the database pool. If shutdown starts after a batch has
  begun but before its claim statement, that batch still claims tasks and
  releases them straight away without calling the service (see follow-up
  items).

## Review creation hook (Member A)

Member A has integrated the hook: `createReview` in `support.service.js`
saves the review and its analysis task in one transaction, keeping A's
validation and error handling:

```js
const { withTransaction } = require('../config/database');
const { enqueueReviewAnalysis } = require('./review-analysis.service');

const created = await withTransaction(async (client) => {
  const saved = await supportRepository.createReview(booking, review, client);
  await enqueueReviewAnalysis(saved.id, client);
  return saved;
});
```

If the task insert fails, the review insert is rolled back and the normal
database error reaches the caller. The analysis call itself happens later in
the worker, after this transaction has committed. While the feature is
disabled the call writes nothing.

The hook must pass the **same transaction client** that inserted the review.
Without it, the call runs on another pool connection, cannot see the
uncommitted review and throws `404 REVIEW_NOT_FOUND`, which rolls the new review
back. The `client` argument stays optional only for backfilling reviews that
are already committed, for example `await enqueueReviewAnalysis(reviewId)` in a
one-off script; that call is safe to repeat because an existing task is never
changed.

## Query use for Member C

Inside the backend:

```js
const { getProviderAnalysisSummary } = require('./review-analysis.service');

let summary = null;
try {
  summary = await getProviderAnalysisSummary(providerId);
} catch (error) {
  if (error.code !== 'REVIEW_ANALYSIS_DISABLED') throw error;
  // Analysis is switched off: C decides how the trust score treats this.
}
```

While the feature is disabled, `getProviderAnalysisSummary` (and
`getReviewAnalysis`) throws an `AppError` with `statusCode` 404 and `code`
`REVIEW_ANALYSIS_DISABLED`, before touching the database. Because the feature
is off by default, C's code must handle this error rather than let it fail a
provider page. An unknown provider throws `404 PROVIDER_NOT_FOUND`.

Fields: `totalReviewCount`, `completedCount`, `pendingCount`,
`processingCount`, `failedCount`, `skippedCount`, `notQueuedCount`,
`analysisCoverage`, `sentimentCounts`, `sentimentRatios`, `suspiciousCount`,
`suspiciousRatio`, `averageFakeRiskScore`, `ratioDenominator` and `versions`.

- Sentiment ratios, `suspiciousRatio` and `averageFakeRiskScore` use
  `completedCount` as the denominator. With no completed analyses they are
  `null`, not 0. These aggregates, and `analysisCoverage`, are rounded to 4
  decimal places.
- `analysisCoverage = completedCount / totalReviewCount` (null with no reviews).
- Pending, processing, failed, skipped and not-queued reviews are only counted
  in their own fields and are never treated as low-risk.
- `versions` lists contract, model and risk-policy versions behind the
  completed analyses, so C can see when results come from different policies.

The trust-score formula stays with Member C.

Admin HTTP endpoints (authenticated, `admin` role only):

- `GET /api/v1/review-analyses/reviews/{reviewId}`
- `GET /api/v1/review-analyses/providers/{providerId}/summary`

## Remaining before real-model integration

1. Confirm the draft contract and the decisions listed above.
2. Agree the privacy and text-preparation requirements.
3. Apply pending migrations with `npm run db:migrate` from `backend/` before
   enabling the feature. This includes `016_review_analyses.sql`; the ERD,
   schema validation and static test counts are updated with it.
4. Configure the real endpoint, authentication, threshold and policy version,
   then run an end-to-end check against the real service.
5. Decide how existing reviews (`notQueuedCount`) are backfilled.

## Follow-up items

Optional improvements that are not needed for the mocked workflow:

1. Read the provider summary in one snapshot (one query, or one read-only
   transaction). Today the counts and `versions` are two queries, so while the
   worker is completing tasks the `versions` totals can briefly differ from
   `completedCount`.
2. Add a CHECK that completed rows satisfy
   `is_suspicious = (fake_risk_score >= risk_threshold)`. The worker already
   writes them this way; the CHECK would also protect manual SQL.
3. Check whether the worker is stopping just before its claim statement, so a
   shutdown that starts mid-batch does not claim and immediately release tasks.
   Those tasks are not sent and keep their attempts, but their previous
   `last_error_code` is replaced by `WORKER_SHUTDOWN`.
4. The response `reviewId` is compared exactly as text, so the service should
   echo it unchanged (lowercase), as part of the contract.
