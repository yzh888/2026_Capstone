# Offline ranking evaluation

## Scope

This benchmark compares five transparent ranking methods on 40 fictional service
requests. It is an offline development check for Personnel 2. It is separate
from pytest: pytest verifies software correctness, while these metrics compare
ranked output with manual relevance labels.

All requests, candidates, semantic scores, availability overrides, and labels
are synthetic. No production traffic, clicks, bookings, or user judgments are
included. The results must not be presented as real-world model accuracy or used
to claim that the current weights are optimal.

## Dataset

`data/evaluation_requests.json` contains 10 plumbing, 10 electrical, 10 cleaning,
and 10 gardening cases. Cases vary location, service radius, budget, price,
availability, time-slot overlap, rating, verification, and semantic relevance.
Several cases deliberately include ambiguous or misleading semantic scores.

Each case contains:

- a structured `JobRequest`;
- candidate IDs referring to `data/providers.json`;
- one request-specific `semantic_score` in `[0,1]` for every candidate;
- optional provider availability overrides;
- manually selected relevant provider IDs; and
- a short note stating the scenario behind the label.

Every relevant label is an eligible candidate after the case's category,
service-radius, and hard-availability rules. Relevance is binary: a provider is
either relevant or not relevant. It does not encode degrees of relevance.

## Compared methods

All methods receive the same candidate set and use the same hard candidate
filters. Ties use ascending provider ID.

| Method | Ordering rule |
| --- | --- |
| `semantic_only` | Descending upstream `semantic_score` |
| `rating_only` | Descending provider rating |
| `distance_only` | Ascending Haversine distance |
| `simple_hybrid` | `0.60 × semantic + 0.25 × normalized rating + 0.15 × location` |
| `current_personnel2_hybrid` | Production `recommend_v2` with configured seven-factor weights |

The evaluation adapter calls `recommend_v2` for the current Personnel 2 method;
it does not reproduce production scoring logic.

## Metrics

Metrics are calculated per request and macro-averaged so each request has equal
weight.

- **Precision@K** = relevant providers in the first K positions divided by K.
  Returning fewer than K results is penalized because unfilled positions count
  as non-relevant.
- **Recall@K** = relevant providers in the first K positions divided by all
  relevant providers for that request.
- **NDCG@K** applies a logarithmic discount to relevant results in lower ranks,
  then divides by the ideal binary-relevance ordering. It ranges from 0 to 1;
  higher values mean relevant providers appear earlier.

## Reproduce

From the repository root:

```powershell
.\.venv\Scripts\python.exe -B -m evaluation.evaluate
```

The command prints a table and overwrites
`results/evaluation_results.json` deterministically. That JSON contains aggregate
metrics and each method's ranked IDs and metrics for every request.

## Current synthetic result

| Method | Precision@1 | Precision@3 | Recall@3 | NDCG@3 | NDCG@5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| semantic only | 0.6500 | **0.4250** | **0.9917** | 0.8714 | 0.8765 |
| rating only | 0.7000 | 0.4083 | 0.9542 | 0.8578 | 0.8802 |
| distance only | **0.8500** | **0.4250** | **0.9875** | **0.9365** | **0.9431** |
| simple hybrid | 0.7750 | 0.4167 | 0.9792 | 0.9030 | 0.9147 |
| current Personnel 2 hybrid | 0.8250 | **0.4250** | 0.9875 | 0.9273 | 0.9339 |

`distance_only` is best on Precision@1, NDCG@3, and NDCG@5 in this dataset.
The current Personnel 2 hybrid is second on those measures and ties the best
Precision@3 value. `semantic_only` has the highest Recall@3. The likely reason
for the distance result is dataset construction: manual relevance labels strongly
favor a provider near the request. Before any weight change, evaluation should be
repeated on independently labeled real or held-out data with enough cases for
each category and intent.

This dataset is committed for repeatability and regression monitoring. It is not
an independent test set after being inspected, so tuning weights against it and
then reporting the same scores would overfit the benchmark.
