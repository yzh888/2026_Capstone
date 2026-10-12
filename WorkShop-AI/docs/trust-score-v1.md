# Provider Trust Score V1

## Purpose

Provider Trust Score gives each publicly available provider an integer score from 0 to 100 using ratings, review volume, verification, completed bookings, AI sentiment and suspicious-review results.

V1 calculates the score when the API is requested. It does not persist a separate Trust Score value in PostgreSQL.

## Public API

`GET /api/v1/providers/{providerId}/trust-score`

The public response contains only:

- `providerId`;
- `score`;
- `status`;
- `version`.

Internal components, evidence and suspicious-review information are not returned publicly.

Rejected and suspended providers do not expose a public Trust Score. The endpoint returns `404 PROVIDER_NOT_AVAILABLE` for those providers.

## Formula

### Supporting values

- `ratingConfidence = min(reviewCount / 10, 1)`
- `ratingNormalized = reviewCount == 0 ? 0 : (averageRating - 1) / 4`
- `analyzableReviewCount = count(reviews where review_text is not null)`
- `analysisCoverage = analyzableReviewCount == 0 ? 0 : analyzedReviewCount / analyzableReviewCount`

Rating-only reviews still contribute to rating average and total review count. The stored `reviews.review_text` value is the source of truth for AI eligibility: only reviews with non-null text are included in `analyzableReviewCount`. This remains correct even when an analysis task has not been queued. `skippedNoReviewTextCount` is retained only as analysis-task evidence and does not determine the coverage denominator.

### Components

| Component | Calculation | Maximum |
| --- | --- | ---: |
| Rating | `35 x ratingNormalized x ratingConfidence` | 35 |
| Review count | `10 x min(reviewCount / 20, 1)` | 10 |
| Verification | `20 x verificationFactor` | 20 |
| Completed bookings | `30 x min(completedBookingCount / 30, 1)` | 30 |
| Sentiment | `5 x (2 x positiveSentimentRatio - 1) x analysisCoverage x ratingConfidence` | +5 |
| Suspicious-review penalty | `30 x suspiciousReviewRatio x analysisCoverage` | -30 |

Verification factors:

| Status | Factor |
| --- | ---: |
| `unverified` | 0.2 |
| `pending` | 0.5 |
| `verified` | 1 |
| `rejected` | 0 |
| `suspended` | 0 |

When usable AI data is unavailable, the sentiment adjustment and suspicious-review penalty are both neutral.

Final calculation order:

1. Calculate and combine all components.
2. Clamp the result to 0-100.
3. Cap provisional scores at 85.
4. Round with JavaScript `Math.round`.

## Status rules

### `insufficient_data`

Used when the provider has no reviews and no completed bookings. Verification evidence may still produce a non-zero numeric score.

### `provisional`

Used when the score is not `insufficient_data` and any of these conditions is true:

- fewer than 5 total reviews exist;
- fewer than 3 analyzable written reviews exist;
- analyzable review coverage is below 100%;
- no analyzable written review exists;
- review analysis is disabled;
- completed analyses contain mixed contract, model or risk-policy versions.

A provisional score cannot exceed 85.

### `final`

Used only when all these conditions are true:

- at least 5 total reviews exist;
- at least 3 analyzable written reviews exist;
- every analyzable written review has a completed analysis;
- all completed analyses use one contract version, model version, risk-policy version and risk threshold.

The minimum counts are V1 product thresholds, not a statistical guarantee. Rating confidence continues increasing until 10 reviews.

## AI version policy

Week 9 uses one frozen AI contract, model and risk policy.

Results from different versions must not be combined into a final Trust Score.
If multiple versions are detected:

- the status is `provisional`;
- aggregated mixed-version sentiment and risk ratios are not applied;
- AI contributions remain neutral until the data uses one agreed version.

Changing the model, fake-risk threshold or suspicious-review rule requires a new model or risk-policy version. Historical reanalysis is outside Trust Score V1 and requires a separate design.

## Data and error handling

| Situation | Trust Score behavior |
| --- | --- |
| Review analysis disabled | Return a provisional score with neutral AI components |
| Pending, failed or not-queued analyzable reviews | Use actual coverage and keep the score provisional |
| Rating-only review, whether or not a skipped analysis task exists | Exclude it from the AI coverage denominator |
| Mixed AI versions | Ignore mixed AI aggregates and keep the score provisional |
| Provider rejected or suspended | Return `404 PROVIDER_NOT_AVAILABLE` |
| Provider not found | Return `404 PROVIDER_NOT_FOUND` |
| Database, migration or data-integrity failure | Return an API error; do not fabricate a provisional score |

Trust Score reads stored analysis results and does not call the AI model during the provider request. Temporary model-processing failures should therefore appear as incomplete coverage rather than a Trust Score request failure.

## Persistence and updates

Trust Score V1 is calculated on demand. Changes to ratings, verification, completed bookings or analysis results are reflected on the next request.

V1 does not provide score history, persisted snapshots, `calculatedAt`, or database sorting and filtering by Trust Score. Those features require a separate approved design.
