# WorkShop AI Review V1 — experimental offline risk integration

Shuxuan owns FastAPI, Contract 1.0, execution safety and Fake Risk. Xinglong owns
the selectively imported NLP algorithms. Backend owns persistence and final
production policy. This package is for feature-branch review, not production
fraud decisions. See MODEL_CARD.md, DATA_PROVENANCE.md and EVALUATION.md.

## Run locally using existing dependencies

From `ai-service/`, explicitly select the experimental combined composition:

```powershell
$env:AI_REVIEW_NLP_BACKEND = 'lexicon'
$env:AI_REVIEW_RISK_MODE = 'experimental_v1'
python -m uvicorn review_v1.week10_app:app --host 127.0.0.1 --port 8001 --no-access-log
```

POST `/ai/reviews/analyze`; exact schema and errors: API_OPERATIONS.md. Eight
seconds total budget. No hosted model, database or download is needed.
DEPENDENCIES.md lists the existing runtime and testing dependencies.

`review_v1.app:app` remains unavailable without injected NLP (503). Week10 risk
mode defaults to `disabled`, retaining the historical zero evidence baseline;
zero never certifies authenticity. Only explicit `experimental_v1` selects the
functional detector. Invalid mode or missing/corrupt pinned artifact returns a
retryable error, never a successful zero-risk fallback.

The five-field `ReviewNLP.analyze(review_text, *, timeout_seconds)` contract and
ten-field HTTP response are unchanged. Experimental responses identify
`risk-exp1/<actual NLP version>` and use predefined research-only reasons.
`suspicious` is a research advisory marker. No production threshold or penalty
has been approved or enabled. Do not wire this mode to marketplace actions.

Actual Week10 lexicon work and risk inference run in bounded worker threads.
Hosted source is included with attribution, but real SDK/provider execution is
not verified or required. No live model call was made. Contact masking is not
full anonymization. No raw review or exception detail is logged.

## Portable tests

```powershell
# From ai-service/, using existing dependencies only
python -X utf8 -B -m pytest review_v1/tests -q -p no:cacheprovider -ra
```

Localhost tests use the repository's original Backend client and Zod validator,
without loading its application or database. Existing Node and Zod are required;
use NODE_PATH for an approved existing installation if necessary. Missing optional
dependencies are BLOCKED/skipped, never installed. Tests need no assessment
fixtures, saved outputs, Git history, OpenAI SDK or pytest-asyncio. Synthetic
risk tests establish rule behavior, not real-world fraud accuracy. The known NLP
quality XFAIL is retained: "not on time" yields a punctuality strength.

SOURCE_PROVENANCE.md documents exact selective imports and test selection.
