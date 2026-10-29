# WorkShop AI Recommendation Prototype

This directory contains an early AI recommendation prototype for the CS-23
WorkShop AI project.

## Current features

- Rule-based extraction of service category, urgency, location, budget and time.
- Rule-based provider filtering by category and location.
- Semantic provider search using `all-MiniLM-L6-v2` sentence embeddings.
- A unified hybrid recommendation endpoint with ranked Top-3 results.
- Recommendation explanations and low-confidence clarification handling.
- Evaluation scripts for request parsing, semantic search and hybrid ranking.
- A transparent seasonal demand-forecasting demo using the privacy-safe
  Gaziantep GİKOM aggregate proxy dataset.

## Main endpoint

```http
POST /ai/recommendations
Content-Type: application/json
```

Example request:

```json
{
  "text": "I need an urgent plumber in Parramatta because my pipe is leaking"
}
```

The response contains the parsed request, recommendation method, clarification
status and ranked provider results.

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload
```

Open <http://127.0.0.1:8000/docs> to test the endpoints.

Demand forecasting is available at
`GET /ai/demand-forecast?category=plumbing&region=Gaziantep&days=7`.
`GET /ai/demand-forecast/catalogue` lists supported inputs. The response marks
the data as a proxy and must not be presented as real WorkShop customer demand.

## Run evaluations

```bash
python test_parser.py
python test_semantic_search.py
python test_hybrid_recommendation.py
```

## Current limitations

- Provider records are mock data from `providers.py`.
- The prototype is not yet connected to the shared backend or database.
- It uses a sentence-embedding model, not a generative LLM.
- The current evaluation data is small and manually labelled, so its results
  must not be interpreted as production accuracy.

The mock provider source will be replaced by the main backend data source during
integration.
