# Recommendation interaction logging contract

## Purpose

Recommendation events provide the link between what Personnel 2 ranked and what
a user did afterward. They can support later offline evaluation, data-quality
analysis, and development of a learning-to-rank system. This module only defines
and stores validated events; it does not train or run an ML ranker.

Each event represents one provider within one recommendation request. An
impression should be recorded for every provider actually shown. Later actions
reuse the `request_id`, `provider_id`, `displayed_rank`, `final_score`, and
`ranking_version` from that impression so they can be attributed correctly.

## Event types and label strength

| Event | Meaning | Possible future label use |
| --- | --- | --- |
| `recommendation_impression` | Provider was actually displayed | Exposure record and denominator; not a positive label by itself |
| `profile_click` | User opened the provider profile | Weak positive interest signal |
| `favorite` | User saved the provider | Medium positive intent signal |
| `message` | User initiated provider contact | Stronger positive engagement signal |
| `quote_request` | User requested a quote | Strong commercial-intent signal |
| `booking` | User completed a booking attributed to the result | Strongest positive outcome in the current schema |

An absence of interaction must not automatically become a negative label. A user
may not have seen lower-ranked items, may complete the task elsewhere, or may
return after the attribution window. Cancellations, completed work, repeat use,
and satisfaction are not represented yet and would require separately versioned
event types.

## Schema

`RecommendationEvent` is an immutable Pydantic model with:

- `schema_version`: event contract version, currently `1.0`;
- `event_id`: globally unique idempotency key;
- `request_id`: originating recommendation request;
- `user_id`: optional pseudonymous identifier;
- `provider_id`: impressed or selected provider;
- `displayed_rank`: original one-based rank;
- `final_score`: original Personnel 2 score in `[0,1]`;
- `event_type`: one of the six supported funnel events;
- `timestamp`: timezone-aware event time, generated in UTC by default;
- `ranking_version`: policy that produced the recommendation;
- `factor_scores`: optional seven-factor snapshot; and
- `distance_km`: optional ranking-time distance.

The factor snapshot is strongly recommended on impressions. Provider ratings,
availability, prices, and other source data can change after ranking; capturing
the actual factors prevents future training from joining against newer values
and introducing temporal leakage.

## Logging interface

```python
from app.interactions import (
    EventType,
    JsonLinesEventRepository,
    log_recommendation_event,
)

repository = JsonLinesEventRepository("data/local_interactions.jsonl")
event = log_recommendation_event(
    repository,
    request_id="REQ-2026-00042",
    user_id="user_8f15a2",
    provider_id="P001",
    displayed_rank=1,
    final_score=0.91,
    event_type=EventType.PROFILE_CLICK,
    ranking_version="recommendation-v2",
    distance_km=2.4,
)
```

The service validates the event, appends it, and returns the stored model. When
omitted, `event_id` is a UUID and `timestamp` is the current UTC time. Duplicate
IDs raise `DuplicateEventError`.

`InMemoryEventRepository` is for tests and prototypes.
`JsonLinesEventRepository` writes one UTF-8 JSON object per line for local
development and reproducible experiments. It detects duplicate IDs within a
file, but it is not a multi-process transactional store and is not a production
database.

## Future ML use

A future data pipeline could group impression and action events by
`request_id`/`provider_id`, apply a documented attribution window, and derive
graded labels such as click < favorite < message < quote request < booking.
Training rows could use ranking-time factor snapshots, request context from a
separately governed source, the ranking version, and the derived outcome label.

Evaluation should use temporal train/validation/test splits so future outcomes
or provider state cannot leak into training. Position bias needs explicit
treatment because high-ranked providers receive more exposure. Possible methods
include randomized exploration under controlled safeguards, propensity weighting,
or click models. Models should be compared with the transparent V2 baseline and
evaluated by category, geography, price band, availability state, and provider
cohorts rather than by a single aggregate metric.

## Privacy and governance

- Use a rotating or access-controlled pseudonymous `user_id`; never store names,
  email addresses, phone numbers, message text, or free-form request text here.
- `request_id`, provider choices, exact timestamps, and repeated interactions can
  still be linkable. Treat them as personal or sensitive data where applicable.
- Collect only events needed for stated recommendation purposes, provide required
  notice or consent, and define a short retention policy.
- Restrict raw-event access, encrypt storage and transport, audit access, and
  support deletion or de-identification requests across derived datasets.
- Keep development, analytics, and production data separate. Never place real
  interaction logs in the repository.
- Review label definitions for feedback loops and disparate exposure. Booking and
  click behavior can reflect ranking position, price, access, or historical bias,
  rather than provider quality alone.

Legal, privacy, and security owners should approve collection and retention
before production logging is enabled.
