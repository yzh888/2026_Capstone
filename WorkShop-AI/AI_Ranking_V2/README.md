# Recommendation Engine V2 — Personnel 2

An independent Python 3.10+ weighted-ranking engine for the CS-23 WorkShop AI
Capstone. V2 adds structured availability matching, differentiated price fit,
explicit distance, and deterministic ranking reasons to the transparent V1
baseline. Pydantic 2 models can be used directly in a compatible FastAPI
application; this package does not require a web server.

## Ownership and integration

- **Personnel 1** owns LLM/NLP request parsing, embeddings, and semantic search.
  They provide structured request fields, candidate provider records, and a
  required request-specific `semantic_score` between 0 and 1 for each provider.
- **Personnel 2** owns candidate filtering, feature scoring, weighted ranking,
  final Top-K selection, and recommendation evaluation. This module calculates
  its own final ordering, regardless of the order of the supplied candidates.

There is no parser, embedding model, dependency on Personnel 1's ranking logic,
or learned ranker. Neither `sentence-transformers` nor `torch` is needed.

## Internal FastAPI endpoint

`POST /ai/rank-providers` exposes the V2 engine to Personnel 1. Its body contains
`job_request`, `provider_candidates`, optional `k` (default 5), and optional
`require_availability` (default `true`). It returns a JSON array of
`RankingResult` objects. Empty input or a fully filtered candidate set returns
`200 OK` with `[]`; invalid model data returns `422`.

The endpoint is defined as a reusable router. Personnel 1 can add it to the
existing orchestration service without copying ranking code:

```python
from app.api import router as ranking_router

personnel_1_app.include_router(ranking_router)
```

The router already has the `/ai` prefix. It does not define or replace Personnel
1's `POST /ai/recommendations`. For local TestClient use, `app.main:app` is a
small standalone composition containing only the internal ranking router.

Swagger and OpenAPI include descriptions, validation bounds, and complete request
and response examples. FastAPI is a runtime dependency; `httpx2` is used only by
Starlette's TestClient in API tests.

## V2 entry point

Use `recommend_v2(...)` for new integrations. It preserves the seven factors and
configurable weights, but returns `RankingResult` objects containing
`distance_km`, the explicit `location_score`, and factual `ranking_reasons`.
Personnel 2 still calculates the final scores, order, and Top-K.

`recommend(...)` remains the V1 compatibility entry point. It keeps the old
price formula, Boolean availability factor, and serialized `Recommendation`
shape so current callers and fixtures do not break. Both paths retain the same
category, service-radius, and default availability filters.

## V2 availability formula

Providers may add `available_slots`; each slot has an ISO date and same-day local
`start_time`/`end_time`. `None` means no structured data exists and falls back to
the legacy `available` Boolean. An empty list means structured availability was
provided but contains no available slot. `available=false` always scores 0.

`preferred_time` accepts `HH:MM` or `HH:MM-HH:MM`:

- A point time scores 1 when `slot_start <= requested_time < slot_end`.
- A time range scores `overlap_seconds / requested_range_seconds` using the best
  eligible slot. Full containment scores 1, partial overlap scores between 0 and
  1, and no overlap scores 0.
- When `preferred_date` is supplied, only slots on that date are eligible. With
  no time, any slot on the requested date scores 1. With no date or time, any
  structured slot scores 1.
- When `require_availability=true`, the hard filter removes a candidate whose
  match score is 0. Partial overlaps remain eligible.

A legacy Boolean cannot prove a time-specific match. V2 preserves its score for
compatibility but labels its explanation as general availability.

## V2 price formula

For a two-sided budget `[Bmin, Bmax]` and provider price `[Pmin, Pmax]`:

```text
intersection = max(0, min(Pmax, Bmax) - max(Pmin, Bmin))
overlap      = intersection / min(Pmax - Pmin, Bmax - Bmin)
closeness    = clip(1 - |provider_midpoint - budget_midpoint|
                         / max(budget_width, budget_midpoint, 1), 0, 1)
above_gap    = max(0, Pmin - Bmax)
above_factor = 1 - clip(above_gap / max(Bmax, 1), 0, 1)
price_score  = clip((0.6 × overlap + 0.4 × closeness) × above_factor, 0, 1)
```

A zero-width range has overlap 1 when its point lies in the other range, else 0.
This separates providers whose intervals merely overlap: overlap quality carries
60%, midpoint closeness carries 40%, and a range wholly above the budget gets an
additional multiplicative penalty. With no budget, the score is 1. With only a
minimum, the score is `clip(Pmax / Bmin, 0, 1)` (or 1 for a zero minimum). With
only a maximum, the method treats the lower budget bound as 0 and uses the full
formula.

## Shared filtering and ranking rules

1. Keep case-insensitive exact category matches. Surrounding whitespace is
   stripped by the models; category aliases must be standardized upstream.
2. Calculate Haversine distance in kilometres. Exclude providers when the job
   is beyond **that provider's** service radius; the radius boundary is included.
3. Exclude unavailable providers by default. Call with
   `require_availability=False` to retain them with an availability score of 0.
4. Compute normalized factors and `final_score = sum(weight * factor_score)`.
5. Sort by full-precision final score descending, break ties by `provider_id`
   ascending, and return at most K records with consecutive ranks starting at 1.

| Factor | Baseline weight | Score |
| --- | ---: | --- |
| semantic | 0.30 | Supplied upstream score |
| location | 0.20 | `clip(1 - distance / service_radius, 0, 1)` |
| availability | 0.20 | V2 best slot overlap; legacy Boolean fallback |
| rating | 0.10 | Rating / 5 |
| price | 0.10 | V2 range overlap, midpoint closeness, and above-budget penalty |
| experience | 0.05 | `min(experience_years / 10, 1)` |
| verification | 0.05 | Verified = 1, unverified = 0 |

These are initial baseline weights, **not optimized weights**. Defaults live in
`app/recommendation/config.py`. Pass a `RankingWeights(...)` instance to
`recommend_v2` (or the V1 `recommend`) to configure them. All weights must be finite, between 0 and 1, and
sum to 1 (absolute floating-point tolerance `1e-9`). They are immutable after
validation. Returned scores remain within [0, 1].

## Design assumptions and V1 compatibility

- Budgets and provider prices use the same currency and pricing basis. Mock
  values represent indicative AUD job quotes, not live prices.
- The retained V1 `recommend` price score is a soft preference. Any overlap,
  including a shared endpoint, scores
  1 because at least one quoted price fits. Otherwise the nearest gap between
  the intervals is penalized as `max(0, 1 - gap / scale)`, where
  `scale = max(budget_max if supplied else budget_min, 1 monetary unit)`.
  For example, a $250-300 quote against a $100-200 budget scores 0.75.
  A quote entirely below `budget_min` also incurs a gap penalty: the lower
  bound is treated as a preference. Missing bounds are open; no budget scores
  1 for everyone. A zero budget is supported without dividing by zero.
- Location scores are relative to each provider's own radius. A zero-radius
  provider can serve only the same coordinate and receives a location score
  of 1 there. Haversine measures straight-line distance, not road travel time.
- `preferred_time` is an optional string and `urgency` is low/normal/high. V2
  parses the documented time formats; urgency remains metadata.
- The V1 Boolean path gives all available providers the full availability
  contribution. V2 partial matches receive only their overlap score. Neither
  path redistributes weights after filtering.
- Ratings use a 0-5 scale; experience saturates at 10 years. Coordinates,
  ranges, and all numerical inputs are validated, including rejecting NaN and
  infinity. Extra model fields are rejected to surface integration mistakes.
- K must be a positive integer. Empty candidate sets return `[]`. Duplicate
  provider IDs raise `ValueError` to avoid duplicate recommendations.
- The 15 fictional Sydney-area providers cover plumbing, electrical, cleaning,
  and gardening. Their **mock** semantic scores correspond to an example
  plumbing request and must be replaced upstream for other requests. Scores
  are not permanent attributes of a provider in a production catalogue.

## Setup and tests

From this folder using Python 3.10+ (Windows PowerShell):

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
```

Runtime requires Pydantic 2 and FastAPI; pytest and httpx2 are development
dependencies. The tests
cover filtering, score formulas and bounds, weight validation, final ordering,
Top-K, ties, invalid inputs, and the mock-data integration. They verify baseline
correctness, not recommendation quality. Offline relevance evaluation (such as
Precision@K or NDCG@K) needs labeled job/provider judgments that are not supplied
in V1. No empirical recommendation quality is claimed.

## Offline recommendation evaluation

Run the deterministic 40-request synthetic benchmark separately from pytest:

```powershell
.\.venv\Scripts\python.exe -B -m evaluation.evaluate
```

It compares semantic-only, rating-only, distance-only, an early three-factor
hybrid, and the production `recommend_v2` ranker using Precision@K, Recall@K, and
NDCG@K. The command writes `results/evaluation_results.json`. See
`docs/evaluation.md` for methodology, current results, and limitations. The data
and manual labels are synthetic and do not establish production accuracy.

## Optional interaction logging

`app.interactions` defines versioned Pydantic events for impressions, profile
clicks, favorites, messages, quote requests, and bookings. Use
`log_recommendation_event(...)` with the in-memory repository or the local JSON
Lines repository. No production database or ML training dependency is included.

See `docs/interaction_logging.md` for event semantics, possible future labels,
learning-to-rank use, position-bias cautions, and privacy requirements. Real user
interaction logs must never be committed to this repository.

## Example

Run this Python code from the project root. Change `recommend` to `recommend_v2`
for the V2 output and availability/price behavior:

```python
import json
from pathlib import Path

from app.schemas import JobRequest, Provider
from app.recommendation import recommend

providers = [
    Provider.model_validate(record)
    for record in json.loads(Path("data/providers.json").read_text(encoding="utf-8"))
]
job = JobRequest(
    category="plumbing",
    latitude=-33.8688,
    longitude=151.2093,
    budget_min=100,
    budget_max=250,
    urgency="normal",
)
results = recommend(job, providers, k=3)
print(json.dumps([result.model_dump() for result in results], indent=2))
```

Every result has `provider_id`, `name`, `rank`, `final_score`, and nested
`factor_scores`. V2 additionally returns `distance_km`, `location_score`, and
`ranking_reasons`; a FastAPI route can use `list[RankingResult]` as its response
model.
