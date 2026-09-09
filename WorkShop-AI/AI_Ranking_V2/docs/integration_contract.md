# Personnel 1 → Personnel 2 integration contract

## Purpose and ownership

This document defines the JSON boundary between request understanding and final
recommendation ranking. It applies to Recommendation Engine V2 and uses the
Pydantic models in `app/schemas.py` as the executable field validation rules.

Personnel 1 sends one structured job request and zero or more provider
candidates. Personnel 1 owns natural-language parsing, category identification,
embeddings, semantic retrieval, and the request-specific `semantic_score`.

Personnel 2 validates the payload, filters candidates, computes all factor
scores, applies the configured weights, sorts the results, and selects the final
Top-K. Personnel 2 also owns ranking evaluation. Candidate input order has no
authority over the output order.

The boundary has these non-negotiable rules:

- Personnel 1 must not send `rank`, `final_score`, `factor_scores`,
  `ranking_reasons`, or a preselected final Top-K as candidate fields.
- Personnel 1 supplies `semantic_score` as a finite number in the closed interval
  `[0, 1]`. It expresses semantic relevance only and does not determine rank.
- Personnel 2 calculates every `final_score` and `rank`, selects the final Top-K,
  and generates any `ranking_reasons`.
- Unknown fields are rejected. This prevents an upstream rank or score from
  silently entering Personnel 2's candidate model.
- JSON field names use `snake_case`. Numbers are JSON numbers rather than numeric
  strings. Dates use ISO 8601 `YYYY-MM-DD` strings. Coordinates use decimal
  degrees and distance uses kilometres.
- Prices and budgets must use the same currency and quote basis for one request.
  Currency conversion and request parsing happen before this boundary.

## Input

The logical input envelope is:

```json
{
  "job_request": {},
  "provider_candidates": [],
  "top_k": 3,
  "require_availability": true
}
```

`job_request` validates as `JobRequest`. Every item in `provider_candidates`
validates as `ProviderCandidate`. `top_k` is a positive integer; V2 defaults to
5. `require_availability` is a boolean; V2 defaults to `true`. The envelope
describes transport between components; the V2 Python interface passes these as
`recommend_v2(job, candidates, k=top_k, require_availability=...)` arguments.

The HTTP form of this boundary is `POST /ai/rank-providers`. It is an internal
structured-data endpoint. Personnel 1 should call it only after request parsing,
category identification, semantic retrieval, and per-candidate semantic scoring.
It must not forward a rank or final score. Personnel 1 may either make an internal
JSON HTTP call or include `app.api.router` in the shared FastAPI application and
invoke the same route. The router already supplies the `/ai` prefix.

Successful calls return `200` and the output array documented below. Empty and
fully filtered sets are successful empty arrays. Schema errors, duplicate
provider IDs, non-positive `k`, and invalid structured time syntax return `422`.
The endpoint does not define Personnel 1's public `POST /ai/recommendations`.

### `JobRequest`

| Field | JSON type | Required for new integration | Validation and meaning |
| --- | --- | --- | --- |
| `request_id` | string | Yes | Non-empty upstream correlation ID. The model temporarily accepts omission for V1 callers. It does not affect ranking. |
| `category` | string | Yes | Non-empty canonical category. V1 candidate matching is case-insensitive exact equality. Category aliases must be resolved by Personnel 1. |
| `latitude` | number | Yes | Finite value from -90 through 90. |
| `longitude` | number | Yes | Finite value from -180 through 180. |
| `budget_min` | number or null | No | Finite, non-negative lower preference. Must not exceed `budget_max` when both exist. |
| `budget_max` | number or null | No | Finite, non-negative upper preference. |
| `preferred_date` | string or null | No | ISO 8601 calendar date (`YYYY-MM-DD`). Accepted as metadata in V1. |
| `preferred_time` | string or null | No | `HH:MM` point time or `HH:MM-HH:MM` time range. V2 validates it when matching structured slots. |
| `urgency` | string | No | One of `low`, `normal`, or `high`; defaults to `normal`. Accepted as metadata in V1. |

All strings are trimmed. Dates become `datetime.date` values in Python and
serialize back to ISO 8601 when JSON serialization is used.

## Provider candidates

`ProviderCandidate` is the canonical integration name. It subclasses the
existing `Provider` model without adding fields, so its instances are accepted
by the V1 ranker's `Iterable[Provider]` interface while existing imports and JSON
payloads continue to work.

| Field | JSON type | Required | Validation and meaning |
| --- | --- | --- | --- |
| `provider_id` | string | Yes | Non-empty stable provider identifier; IDs in one call must be unique. |
| `name` | string | Yes | Non-empty display name. |
| `category` | string | Yes | Non-empty canonical service category. |
| `latitude` | number | Yes | Finite value from -90 through 90. |
| `longitude` | number | Yes | Finite value from -180 through 180. |
| `service_radius_km` | number | Yes | Finite and non-negative. Personnel 2 applies the radius filter. |
| `price_min` | number | Yes | Finite and non-negative. Must not exceed `price_max`. |
| `price_max` | number | Yes | Finite and non-negative. |
| `rating` | number | Yes | Finite value from 0 through 5. |
| `available` | boolean | Yes | Coarse availability gate and backward-compatible fallback. `false` always yields availability score 0. |
| `available_slots` | array or null | No | Structured local-time slots. `null`/omitted invokes the Boolean fallback; `[]` explicitly means no slots. |
| `verified` | boolean | Yes | Provider verification status. |
| `experience_years` | number | Yes | Finite and non-negative. Fractional years are permitted. |
| `semantic_score` | number | Yes | Finite value in `[0, 1]`, calculated and supplied by Personnel 1 for this request. It is one weighted feature. |

Each `available_slots` item contains an ISO `date`, `start_time`, and `end_time`.
Times have no UTC offset, apply to the provider's local service timezone, and
must satisfy `start_time < end_time`; overnight slots must be split by date.

The candidate schema intentionally contains no rank or final score. With
`extra="forbid"`, candidate JSON containing those fields fails validation.
Personnel 2 may reject a request containing invalid or duplicate candidate IDs
rather than guessing how to repair it.

## Output

The output is a JSON array containing no more than `top_k` `RankingResult`
objects. An empty eligible set returns `[]`.

| Field | JSON type | Owner | Validation and meaning |
| --- | --- | --- | --- |
| `provider_id` | string | Source ID, selected by Personnel 2 | Matches an input candidate. |
| `name` | string | Source value, selected by Personnel 2 | Provider display name. |
| `rank` | integer | Personnel 2 | Consecutive, starting at 1, after descending final-score sorting. |
| `final_score` | number | Personnel 2 | Finite weighted score in `[0, 1]`. |
| `factor_scores` | object | Personnel 2 | Seven normalized values in `[0, 1]`: `semantic`, `location`, `availability`, `rating`, `price`, `experience`, and `verification`. |
| `distance_km` | number | Personnel 2 | Non-negative Haversine distance from the requested location. |
| `location_score` | number | Personnel 2 | Explicit copy of `factor_scores.location`, in `[0, 1]`, for consumers that need location explainability. |
| `ranking_reasons` | array of strings | Personnel 2 | One or more factual explanations derived from candidate data and factor values. It must never be accepted from Personnel 1 as candidate input. |

The V2 `recommend_v2` function returns `RankingResult`. Reasons use fixed rules
over validated fields and factor values; no LLM participates. They are
explanatory only and never recalculate or override rank. The legacy `recommend`
function retains the five-field `Recommendation` response for V1 callers.

### V2 scoring details

Availability uses the best valid same-date slot. A requested point inside a slot
scores 1. A requested range scores the fraction of its duration overlapped by the
best slot, so containment is 1, partial overlap is between 0 and 1, and no match
is 0. When hard availability is enabled, 0 is filtered and any positive partial
match remains eligible. An omitted `available_slots` falls back to `available`.

Price uses `0.6 × overlap + 0.4 × midpoint_closeness`, then multiplies by an
above-budget factor. `overlap` is the intersection width divided by the smaller
of provider width and budget width. `midpoint_closeness` is
`clip(1 - |Pmid-Bmid| / max(budget_width, Bmid, 1), 0, 1)`. The above-budget
factor is `1 - clip(max(0, Pmin-Bmax) / max(Bmax, 1), 0, 1)`. The final value is
clipped to `[0,1]`. The README specifies zero-width and one-sided-budget cases.

## Example input

The example envelope below represents one call from Personnel 1. The semantic
scores are request-specific upstream results, while `top_k` remains an instruction
to Personnel 2.

```json
{
  "job_request": {
    "request_id": "REQ-2026-00042",
    "category": "plumbing",
    "latitude": -33.8688,
    "longitude": 151.2093,
    "budget_min": 100.0,
    "budget_max": 250.0,
    "preferred_date": "2026-09-12",
    "preferred_time": "09:00-12:00",
    "urgency": "normal"
  },
  "provider_candidates": [
    {
      "provider_id": "P001",
      "name": "Harbour Pipeworks",
      "category": "plumbing",
      "latitude": -33.8688,
      "longitude": 151.2093,
      "service_radius_km": 25.0,
      "price_min": 120.0,
      "price_max": 280.0,
      "rating": 4.8,
      "available": true,
      "available_slots": [
        {
          "date": "2026-09-12",
          "start_time": "09:00",
          "end_time": "14:00"
        }
      ],
      "verified": true,
      "experience_years": 12.0,
      "semantic_score": 0.94
    },
    {
      "provider_id": "P002",
      "name": "Inner West Plumbing Co",
      "category": "plumbing",
      "latitude": -33.898,
      "longitude": 151.179,
      "service_radius_km": 15.0,
      "price_min": 90.0,
      "price_max": 210.0,
      "rating": 4.6,
      "available": true,
      "available_slots": [
        {
          "date": "2026-09-12",
          "start_time": "10:00",
          "end_time": "16:00"
        }
      ],
      "verified": true,
      "experience_years": 7.0,
      "semantic_score": 0.88
    }
  ],
  "top_k": 2,
  "require_availability": true
}
```

No field in either candidate states which provider should rank first.

## Example output

This output uses the current V2 baseline weights and scoring rules. Full-precision
numbers may be returned; rounding below is for presentation only.

```json
[
  {
    "provider_id": "P001",
    "name": "Harbour Pipeworks",
    "rank": 1,
    "final_score": 0.9642857142857143,
    "factor_scores": {
      "semantic": 0.94,
      "location": 1.0,
      "availability": 1.0,
      "rating": 0.96,
      "price": 0.862857142857143,
      "experience": 1.0,
      "verification": 1.0
    },
    "distance_km": 0.0,
    "location_score": 1.0,
    "ranking_reasons": [
      "High semantic relevance",
      "Within service area (0.0 km away)",
      "Available at the requested time",
      "Price closely fits the requested budget",
      "Highly rated and verified provider"
    ]
  },
  {
    "provider_id": "P002",
    "name": "Inner West Plumbing Co",
    "rank": 2,
    "final_score": 0.8064787265802744,
    "factor_scores": {
      "semantic": 0.88,
      "location": 0.7142983948061342,
      "availability": 0.6666666666666666,
      "rating": 0.92,
      "price": 0.8928571428571428,
      "experience": 0.7,
      "verification": 1.0
    },
    "distance_km": 4.285524077907986,
    "location_score": 0.7142983948061342,
    "ranking_reasons": [
      "High semantic relevance",
      "Within service area (4.3 km away)",
      "Partially available during the requested time (67% overlap)",
      "Price closely fits the requested budget",
      "Highly rated and verified provider"
    ]
  }
]
```

## Compatibility and versioning

- Existing construction of `JobRequest` without `request_id` or
  `preferred_date` remains valid. New integration messages should supply a
  unique `request_id`; making it mandatory is reserved for a future major
  contract version.
- Existing `Provider` imports and JSON payloads remain valid. New boundary code
  should use the more explicit `ProviderCandidate` name.
- Existing `Recommendation` construction and serialized field set remain
  unchanged. New API boundaries should call `recommend_v2` and return
  `RankingResult`, which adds distance, explicit location score, and reasons.
- V2 retains the same weights, category and service-radius filters, deterministic
  tie-breaker, and Personnel 2 Top-K ownership. Its availability and price factor
  calculations intentionally improve on V1. No new runtime dependency is introduced.
- V2 adds optional slot data without changing the meaning of V1's required
  `available` Boolean. `available=false` remains a hard negative signal.
