# Demand Forecasting Dataset

`nyc_311_daily_demand_2024_2025.csv` is a privacy-safe demand proxy prepared from the official [NYC 311 Service Requests from 2020 to Present](https://data.cityofnewyork.us/Social-Services/311-Service-Requests-from-2020-to-Present/erm2-nwe9) dataset.

## Directly usable schema

| Column | Meaning |
| --- | --- |
| `date` | Calendar date in `YYYY-MM-DD` |
| `category` | Existing WorkShop AI category slug |
| `region` | NYC borough used as the forecasting region |
| `request_count` | Number of mapped requests for that date/category/region |

The file is a complete daily grid. Missing source combinations are represented as zero, so forecasting code does not need to fill dates. It contains no customer text, address, coordinates or identifiers.

## Rebuild and validate

From `ai-service`:

```bash
python3 demand_forecasting/build_nyc_311_dataset.py
python3 demand_forecasting/validate_dataset.py
python3 -m unittest demand_forecasting/test_demand_dataset.py
```

The validator checks schema, duplicates, category/region coverage, non-negative counts and complete dates. It also saves a four-week seasonal-naive baseline evaluation to `baseline_metrics.json`.

## Important limitation

This dataset contains government service requests from New York City. It is suitable as proxy data for a university-project demand-forecasting MVP, but it is not evidence of commercial marketplace demand in Sydney or Istanbul. Replace or recalibrate it with WorkShop `service_requests`, `bookings` and `user_interactions` when sufficient production history exists.
