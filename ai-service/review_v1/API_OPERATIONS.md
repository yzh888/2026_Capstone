# AI Review Contract 1.0 and operations

Ownership: Shuxuan owns the service, contract, safe adapters, risk and response.
Xinglong owns the pinned NLP implementation. Backend owns persistence and final
suspicious policy. Frontend does not call this microservice directly.

## Entrypoint and configuration

Run `review_v1.week10_app:app` from `ai-service/` with Uvicorn on an approved
internal interface. The only analysis endpoint is POST `/ai/reviews/analyze`.
Use `--no-access-log`; proxies and any installed SDK must also respect privacy.
The default `review_v1.app:app` still gives 503 until an adapter is injected.

- `AI_REVIEW_RISK_MODE`: `disabled` (default zero evidence) or `experimental_v1`
  (functional uncalibrated offline research indicators). Invalid mode or missing/
  corrupt pinned artifact yields 503 RISK_UNAVAILABLE, never silent fallback.
- `AI_REVIEW_NLP_BACKEND`: `lexicon` (default) or `openai`. Unknown/invalid mode
  is unavailable, not a silent successful offline fallback.
- `AI_REVIEW_OPENAI_MODEL`: hosted model identifier, default `gpt-4o-mini` from
  Xinglong's source. Explicit invalid/empty values are not replaced by defaults.
- Hosted mode always masks obvious email, URL and phone patterns before the
  request, uses fixed system instructions, `store=False` and a 512-token cap.
  This is not anonymization; names/addresses/context may remain.
- A real SDK/client, key handling, privacy approval and real API smoke remain
  BLOCKED/NOT VERIFIED. No credentials are stored in this repository.
- Upstream standalone risk/redaction/timeout switches do not override Shuxuan
  policy. No automatic fallback is performed on hosted failure.

Backend configuration (documentation only; nothing applied): full
`REVIEW_ANALYSIS_SERVICE_URL` ending in `/ai/reviews/analyze`, ordinary timeout
10000 ms, and separately approved threshold/policy version. The current default
Backend batch of five should be reviewed against two adapter capacity slots.
Do not invent a production threshold. Migration, worker enablement, authentication
and persisted end-to-end verification are Backend-owned tasks.

## Exact request

Strict JSON object; duplicate keys and unknown fields are rejected. Require:

- `contractVersion`: exactly `"1.0"`.
- `reviewId`: UUID string, spelling/case preserved exactly.
- `reviewText`: nonempty after JS whitespace check, maximum 5000 UTF-16 units;
  original input is not trimmed. Request body maximum 64 KiB.
- `ratings`: exactly `overall`, `serviceQuality`, `communication`,
  `priceSatisfaction`, `punctuality`; strict integers 1 through 5.
- `signals`: `minutesAfterBookingCompletion` must be null;
  `reviewerPreviousReviewCount` and `providerReviewsLast24Hours` must be strict
  nonnegative integers no greater than 2**53-1. Never infer missing timestamps.

## Exact successful response

No wrapper, precisely ten fields: `contractVersion`, `reviewId`, `sentiment`,
`sentimentScore`, `complaints`, `strengths`, `fakeRiskScore`, `suspicious`,
`suspiciousReasons`, `modelVersion`.

Sentiment is positive/negative/neutral/mixed. Scores are finite numbers [0,1].
NLP score is uncalibrated classification confidence, not positivity or fraud
probability. Labels: at most 20 per list, JS-trimmed nonempty strings up to 100
UTF-16 units. Reasons: at most 20 strings up to 300 units. No null arrays.
NLP model version is at most 80 units; final version at most 100 units.

Versions: disabled risk uses `review-risk-v1.1/<actual NLP version>`;
experimental risk uses `risk-exp1/<actual NLP version>`. Offline NLP is
`review-nlp-lexicon-v1`; optional hosted is `openai:<model>:review-nlp-v1`.
Configured aliases do not identify immutable weights. Experimental scores
0 / 0.2 / 0.8 / 1.0 express predefined self-report/template signals, not calibrated
fraud probabilities. Zero is not authenticity. The 0.8 research advisory cutoff
is not an approved production threshold. Backend production policy is unchanged;
no penalties are enabled. See MODEL_CARD.md, DATA_PROVENANCE.md and EVALUATION.md.

## Errors and resources

422 invalid contract, 413 body too large, 415 JSON required; these are terminal.
Missing/busy NLP or configuration: retryable 503. Missing/busy risk or invalid
artifact/configuration: retryable 503 RISK_UNAVAILABLE. Unexpected adapter failures,
including errors inside strict conversion, are sanitized retryable 503.
An invalid NLP output returned to the HTTP validator is retryable 502.
Deadline expiry is retryable 504. Retryable errors include `Retry-After: 30`.
Responses/logs contain fixed codes, not raw text, validation inputs, exception
strings or tracebacks. Never substitute neutral/empty successful analysis on
failure. The unavailable default entrypoint is intentionally retained.

Total HTTP budget is at most eight seconds, including body read, NLP, risk and response assembly.
The service has 32 request-task slots. Experimental risk and NLP adapters each
separately default to two actual
computation/task slots, no extra review queue. Saturation fails fast. Request
timeout/cancellation is not proof an underlying thread/provider stopped: actual
unfinished work retains its slot until completion; late results are discarded.
TCP abort is not guaranteed to immediately cancel server computation.

Hosted close validates a finite nonnegative budget before mutation and shares
one absolute deadline between outstanding jobs and owned-client closure.
Shutdown timeout returns incomplete, rejects new work and never logs details.
Threads cannot be forcibly stopped; a future heavy/blocking model needs a new
isolation review. Borrowed injected clients remain the caller's responsibility.

## Portable validation

Runtime requires Python >=3.11, FastAPI, Pydantic v2 and Uvicorn; owned tests
also require pytest and HTTPX. This environment used Python 3.12.10, FastAPI
0.141.1, Pydantic 2.13.5, Uvicorn 0.52.4, pytest 9.1.1 and HTTPX 0.28.1.
The parent recommendation service's embedding dependencies are not required.
Xinglong declares optional hosted SDK `openai>=2.0,<3.0`; it is not installed or
verified here. Dependency installation needs separate approval.

No assessment fixtures, Git objects, saved model outputs or DB are needed for:

```powershell
# From ai-service/, using existing installed dependencies only
python -X utf8 -B -m pytest -q -p no:cacheprovider review_v1/tests -ra
```

The portable localhost test imports the repository's unchanged Backend client
and validator; Node and Zod must already exist. If needed, point NODE_PATH at an
approved existing installation. Missing dependencies are reported as blocked/
skipped, never installed. This does not load the full Backend app or connect PG.
The complete local assessment suite additionally needs its quarantined upstream
reference and historical baseline fixtures; those are not a delivery package.

No SDK or pytest-asyncio is required for owned mocked-transport tests. This does
not mean the upstream async suite or real hosted mode is validated without them.
