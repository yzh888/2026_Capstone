# Week 10 AI Review validation

## Delivered

- OpenAI Responses API adapter with Pydantic Structured Outputs.
- Environment-controlled provider selection (`lexicon` or `openai`) without
  changing Backend Contract 1.0.
- Server-owned model provenance and fixed complaint/strength labels.
- Best-effort contact-detail masking before hosted-model transmission.
- Provider-error mapping that avoids returning SDK diagnostics to callers.
- A one-request real-model smoke command using synthetic text.
- A repeatable 16-case sentiment and aspect evaluation.

## Verification completed locally

| Check | Result |
| --- | --- |
| Python automated tests | 35 passed |
| Existing backend contract/unit tests | 139 passed |
| Local FastAPI HTTP smoke test | `/health` and `/analyze` returned 200 |
| OpenAI SDK adapter signature | `model`, `input`, `text_format`, `store` verified |
| Offline evaluation cases | 16 |
| Offline sentiment accuracy | 0.875 |
| Offline aspect precision | 0.9667 |
| Offline aspect recall | 0.9062 |
| Offline aspect F1 | 0.9355 |

The evaluation set is synthetic and intentionally small. It supports repeatable
regression testing, not a claim about real-customer accuracy.

## Still requires team/external configuration

1. Choose the shared OpenAI account, model and secret-management method.
2. Confirm privacy, retention and consent rules for free-text reviews. Regex
   masking reduces obvious disclosure but does not anonymise arbitrary text.
3. Run `scripts/smoke_openai.py` with a real API key; no key is stored here.
4. Start the FastAPI service and Node backend together, apply migration 016,
   submit a synthetic completed-booking review, and verify the worker stores a
   completed analysis.
5. Confirm the production fake-risk threshold and policy-version string with
   the backend and trust-score owners.

## Local service configuration

FastAPI service:

```dotenv
AI_REVIEW_NLP_BACKEND=openai
OPENAI_API_KEY=<secret supplied at deployment>
AI_REVIEW_OPENAI_MODEL=gpt-4o-mini
AI_REVIEW_REDACT_CONTACT_DETAILS=true
AI_REVIEW_NLP_TIMEOUT_SECONDS=8
AI_REVIEW_RISK_THRESHOLD=0.7
```

Node backend:

```dotenv
REVIEW_ANALYSIS_ENABLED=true
REVIEW_ANALYSIS_SERVICE_URL=http://127.0.0.1:8001/analyze
REVIEW_ANALYSIS_TIMEOUT_MS=10000
REVIEW_ANALYSIS_RISK_THRESHOLD=<team decision>
REVIEW_ANALYSIS_RISK_POLICY_VERSION=<team decision>
```
