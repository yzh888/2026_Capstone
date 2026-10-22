# Demand Forecasting Dataset

## Turkish proxy (recommended for the current demo)

`turkey_gikom_daily_demand_2024_2025.csv` is prepared from the official Gaziantep Metropolitan Municipality GİKOM citizen request/complaint datasets for [2024](https://acikveri.gaziantep.bel.tr/dataset/gaziantep-iletisim-koordinasyon-merkezi-2024-verileri-aylik) and [2025](https://acikveri.gaziantep.bel.tr/dataset/gaziantep-iletisim-koordinasyon-merkezi-2025-verileri-aylik).

It uses the same directly usable schema shown below and covers nine Gaziantep districts. The builder reads only creation date, request topic and district. Source demographic columns such as gender, education and date of birth are discarded before aggregation; the repository contains no row-level source records.

The source supports defensible proxy mappings for cleaning, plumbing, electrician and air-conditioner maintenance. It does not contain sufficient evidence for home-appliance repair or locksmith demand. Those two catalogue categories remain in the complete grid with zero source observations and are explicitly marked unsupported in `turkey_gikom_metadata.json`; they must not be interpreted as real zero demand.

Build and validate it from `ai-service`:

```bash
python3 demand_forecasting/build_gikom_dataset.py
python3 demand_forecasting/validate_dataset.py \
  --input data/demand_forecasting/turkey_gikom_daily_demand_2024_2025.csv \
  --metadata data/demand_forecasting/turkey_gikom_metadata.json \
  --report data/demand_forecasting/turkey_gikom_baseline_metrics.json
python3 -m unittest demand_forecasting/test_gikom_dataset.py
```

This is still municipal-service proxy data from Gaziantep, not commercial marketplace orders or Istanbul demand. Replace or recalibrate it with WorkShop transaction history when enough requests and bookings exist.

## NYC proxy (earlier baseline)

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
