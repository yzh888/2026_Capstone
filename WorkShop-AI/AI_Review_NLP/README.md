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

## Tests

Python 3.11+ is required because the public timeout uses `asyncio.timeout`.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m pytest -q
```

Tests cover the response schema, positive/negative/neutral/mixed examples,
aspect extraction, empty input, timeout, cancellation, and backend injection.
