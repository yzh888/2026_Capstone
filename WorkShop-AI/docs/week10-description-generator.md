# Week 10 AI Description Generator

Providers can request an editable service-description draft from the service form. The draft is generated from the selected category, service name, skills and optional existing description. Generation never creates or updates a service record; the provider reviews the text and saves it through the existing service endpoint.

## Endpoint

`POST /api/v1/services/generate-description` requires a provider access token.

```json
{
  "categoryName": "Plumbing",
  "title": "Blocked drain repair",
  "skills": ["drain repair", "plumbing"],
  "tone": "professional",
  "language": "en"
}
```

The response contains `description`, `language`, `modelVersion` and `promptVersion` under `draft`. Supported languages are `en` and `tr`. Supported tones are `professional`, `friendly` and `concise`.

## Configuration

```dotenv
AI_DESCRIPTION_ENABLED=true
AI_DESCRIPTION_MODEL=gpt-6-luna
AI_DESCRIPTION_MODERATION_MODEL=omni-moderation-latest
AI_DESCRIPTION_TIMEOUT_MS=20000
AI_DESCRIPTION_API_KEY=
```

If `AI_DESCRIPTION_API_KEY` is empty, the generator reuses `AI_V3_API_KEY`. Keys remain server-side and must not be committed. Both provider input and generated output pass through the configured moderation model. Model output is structured, bounded, and instructed to use only provider-supplied facts.

The service form keeps generated text in a separate preview. Providers can regenerate, discard or explicitly copy the draft into the editable description field. Saving the service remains a separate action, so AI output is never published automatically.

## Data and close-out scope

This feature does not train a local model and therefore needs no training dataset. A small test matrix of categories, titles and skills is enough for workflow and output-quality checks. The OpenAI call is the only generation dependency.

To support the 1 November close-out target, the MVP ends at: authenticated provider input, editable AI draft, explicit provider review, and save through the existing service API. Template history, automatic publishing, bulk generation and model fine-tuning are out of scope unless the group reopens development.

Demand forecasting is different: it needs historical or synthetic, time-stamped demand data. Candidate project sources are `service_requests`, accepted `bookings`, searches in `user_interactions`, category, location and creation time. The group should agree which events are sufficiently complete before forecasting work starts.
