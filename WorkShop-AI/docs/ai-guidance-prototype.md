# Week 10 early prototype: service-search guidance

This is a small, deterministic input-guidance layer for the existing customer
search page. It is not a generative LLM chatbot and does not replace semantic
search or provider ranking.

## Behaviour

`POST /api/v1/recommendations/guide` accepts `{ "text": "..." }` without a
location. It returns an `intent`, a user-facing `message`, and example queries.

| Input | Intent | Result |
| --- | --- | --- |
| `hi` | `greeting` | Greet the customer and suggest example service requests. |
| `Something is wrong at home.` | `needs_detail` | Ask for one more detail. |
| `What is the weather tomorrow?` | `out_of_scope` | Explain that this feature finds local services. |
| `Water is dripping under my kitchen sink.` | `service_request` | Continue through the existing search/recommendation flow. |

The frontend calls this endpoint before searching. If the endpoint is
unavailable, the original search flow remains available. The response for a
service request does **not** contain providers; the existing recommendation
endpoint still owns provider retrieval and ranking.

## Optional location and semantic preview

The customer search form now offers an optional dropdown of suburbs from the
database. With a selected location, the existing `/recommendations` endpoint
applies service-area and distance filtering plus the V2 multi-factor ranking.
Without a selected location, the frontend calls
`POST /api/v1/recommendations/preview` with `{ "text": "...", "k": 10 }`.
That endpoint scores active database services with the MiniLM sentence model,
returns semantic matches, and explicitly says they have **not** been filtered
by distance. It never invents a user location. The preview considers at most
100 active services; a larger catalogue will need indexed retrieval.

## Current limits

Intent routing uses explicit patterns, so it does not understand every greeting
or unrelated topic. A sentence not matched by those patterns continues to the
existing semantic recommendation flow, where low-confidence requests may be
clarified. This prototype does not preserve multi-turn conversation context,
generate repair advice, estimate prices, or use an external LLM.

The next quality step is to build a labelled intent test set and measure false
recommendations, missed service requests, and clarification accuracy before
expanding the patterns or introducing a model-based intent classifier.
