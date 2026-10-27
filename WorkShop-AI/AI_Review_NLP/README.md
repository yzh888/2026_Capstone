# AI Review NLP

Independent NLP core for the WorkShop AI review-analysis service. It implements
the interface agreed with the AI Review service owner:

```python
async def analyze(review_text: str, *, timeout_seconds: float) -> NLPResult
```

The result contains only the five NLP-owned fields: `sentiment`,
`sentimentScore`, `complaints`, `strengths`, and `modelVersion`. The surrounding
FastAPI/Fake Risk service remains responsible for `reviewId`, contract metadata,
risk scoring and the complete Backend Contract 1.0 response.

This folder now also contains that standalone FastAPI/Fake Risk wrapper, so it
can be run end to end while preserving the NLP boundary above.

## Current implementation

`LexiconNLPBackend` is a deterministic, offline baseline. It is useful for local
integration and automated tests without sharing review text with a third party.
It is **not a trained language model and is not the final quality target**. The
public service accepts any asynchronous backend implementing `NLPBackend`, so a
team-approved hosted or local model can replace it without changing FastAPI or
the backend contract.

The baseline supports:

- `positive`, `negative`, `neutral`, and `mixed` sentiment;
- a bounded classification-confidence score;
- fixed, contract-safe complaint and strength labels;
- basic English plus a small number of Chinese review cues;
- cooperative timeout and caller cancellation.

Week 10 adds an opt-in `OpenAINLPBackend` for real-model analysis. It uses the
OpenAI Responses API with Structured Outputs, so sentiment and aspect labels
must match the Pydantic schema before they enter Backend Contract 1.0. The
adapter sets `modelVersion` itself, disables response storage for the request,
and masks obvious email, URL and phone patterns before transmitting review
text. That masking is data minimisation, **not complete anonymisation**.

## Usage

```python
from ai_review_nlp import analyze

result = await analyze(
    "The provider arrived on time and explained the repair clearly.",
    timeout_seconds=5,
)
payload = result.to_contract_dict()
```

To use a selected model later:

```python
from ai_review_nlp import ReviewNLPAnalyzer

analyzer = ReviewNLPAnalyzer(team_model_backend)
result = await analyzer.analyze(review_text, timeout_seconds=5)
```

The injected backend must expose `async analyze(review_text)` and return an
`NLPResult` or a dictionary matching its five-field schema. Do not catch
`asyncio.CancelledError` in an adapter unless it is immediately re-raised.

## AI Review API

Start the service on port 8001:

```bash
uvicorn ai_review_nlp.api:app --host 127.0.0.1 --port 8001
```

Configure the Node backend with the full endpoint URL:

```dotenv
REVIEW_ANALYSIS_ENABLED=true
REVIEW_ANALYSIS_SERVICE_URL=http://127.0.0.1:8001/analyze
```

`POST /analyze` accepts Backend Contract 1.0 and echoes the same `reviewId`.
It combines the five NLP fields with `fakeRiskScore`, `suspicious`, and
`suspiciousReasons`. `GET /health` returns a lightweight readiness response.

The Fake Risk V1 baseline uses only contract facts:

- rating/sentiment conflict;
- inconsistency between overall and detailed ratings;
- new-reviewer and 24-hour provider-review counts;
- an available very-fast-submission signal;
- short, repetitive, or strongly promotional text.

The risk score is a screening signal, not proof of fraud. The service threshold
controls only its reported `suspicious` Boolean. The Node backend remains the
authoritative decision maker using `REVIEW_ANALYSIS_RISK_THRESHOLD` and stores
the service Boolean only for comparison.

Environment variables:

| Name | Default | Purpose |
| --- | ---: | --- |
| `AI_REVIEW_NLP_TIMEOUT_SECONDS` | `8` | Internal NLP timeout, greater than zero |
| `AI_REVIEW_RISK_THRESHOLD` | `0.7` | Service-reported suspicious threshold in `[0, 1]` |
| `AI_REVIEW_NLP_BACKEND` | `lexicon` | `lexicon` for offline development or `openai` for real-model analysis |
| `OPENAI_API_KEY` | none | Required only for the OpenAI backend; never commit it |
| `AI_REVIEW_OPENAI_MODEL` | `gpt-4o-mini` | OpenAI model used by the structured review analyser |
| `AI_REVIEW_REDACT_CONTACT_DETAILS` | `true` | Best-effort masking before hosted-model calls |

### Real-model smoke test

Install dependencies, export the key locally, and run one synthetic request:

```bash
export AI_REVIEW_NLP_BACKEND=openai
export OPENAI_API_KEY="your-key-from-your-secret-manager"
export AI_REVIEW_OPENAI_MODEL=gpt-4o-mini
python scripts/smoke_openai.py
```

The smoke script never reads the project database and uses synthetic text. A
successful result proves API connectivity and schema parsing; it does not by
itself establish model accuracy.

## Week 10 evaluation

The repository includes 16 synthetic, manually labelled English and Chinese
review cases. Run the same evaluation against either backend:

```bash
# Offline repeatable baseline
AI_REVIEW_NLP_BACKEND=lexicon python scripts/evaluate.py

# Real model (uses 16 API requests)
AI_REVIEW_NLP_BACKEND=openai OPENAI_API_KEY=... python scripts/evaluate.py
```

The current offline baseline produces sentiment accuracy `0.875` and aspect
F1 `0.9355` on this controlled set. These figures are regression evidence only;
the dataset is too small and synthetic to support a production-quality claim.

For a containerized local run:

```bash
docker build -t workshop-ai-review .
docker run --rm -p 8001:8001 workshop-ai-review
```

## Tests

Python 3.11+ is required because the public timeout uses `asyncio.timeout`.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m pytest -q
```

Tests cover the response schema, positive/negative/neutral/mixed examples,
aspect extraction, empty input, timeout, cancellation, backend selection,
OpenAI schema parsing, provider failures, contact-detail masking and evaluation
metrics. Hosted calls are replaced by a fake OpenAI client in automated tests;
the explicit smoke command above is the real-service check.
