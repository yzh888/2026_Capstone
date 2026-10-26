import type { PricingResponse } from '../types/aiV3';
// Actual current SQL/controller output. Explicitly synthetic technical evidence only.
export const syntheticExtendedPricingResponse = {
  "status": "pricing_analysis",
  "clarification": null,
  "message": "Synthetic demonstration only. Comparable published listing reference: provider-balanced median TRY 220.00 for 1 job, with an empirical middle-half provider interval of TRY 165.00–TRY 275.00. Based on 3 listings from 3 provider profiles serving the confirmed location. This is not a final job quote or a paid-market average.",
  "next_action": "review_price_reference",
  "task_revision": 1,
  "pricing": {
    "schema_version": "pricing-insight-public-v1a",
    "outcome": "ok",
    "context": {
      "categories": [
        {
          "id": "00000000-0000-4000-8000-000000000001",
          "label": "Synthetic plumbing package"
        }
      ],
      "geography": {
        "country_code": "TR",
        "city": "Synthetic city",
        "district": null,
        "input_precision": "area_centre",
        "match_basis": "published_provider_service_area",
        "population_claim": "eligible_serviceable_listing_subset"
      },
      "comparison": {
        "currency": {
          "code": "TRY",
          "fraction_digits": 2,
          "registry_version": "fixture-currencies-v1"
        },
        "basis": {
          "price_kind": "fixed",
          "unit": "job",
          "quantity": "1"
        },
        "scope": {
          "scope_key": "synthetic.standard-job",
          "scope_version": "fixture-scope-v1",
          "label": "Synthetic standard job",
          "inclusions": {
            "labor": "included",
            "materials": "excluded",
            "tax": "included",
            "travel": "included"
          },
          "terms_key": "synthetic.standard-terms",
          "terms_version": "fixture-terms-v1"
        }
      }
    },
    "data_source": {
      "basis": "provider_listing",
      "population": "synthetic_fixture",
      "claim": "provider_reported_listing_reference"
    },
    "accounting": {
      "candidate_count": 3,
      "sample_count": 3,
      "independent_provider_count": 3,
      "excluded_count": 0,
      "counts_state": "exact",
      "cohort_state": "complete",
      "distribution_unit": "provider_median",
      "geographic_exclusions": null
    },
    "freshness": {
      "source_read_at": "2026-10-22T12:16:44.726Z",
      "oldest_price_verified_at": "2026-10-22T12:16:20.815Z",
      "newest_price_verified_at": "2026-10-22T12:16:21.958Z"
    },
    "statistics": {
      "median_minor": "22000",
      "lower_minor": "16500",
      "upper_minor": "27500",
      "interval_label": "empirical middle-half provider interval"
    },
    "reasons": [],
    "limitations": [
      {
        "code": "LISTING_REFERENCE_NOT_JOB_QUOTE",
        "message": "Published listing prices are references; request a provider quote for the actual work."
      },
      {
        "code": "NOT_PAID_MARKET_DATA",
        "message": "These are published offers, not observed paid job prices."
      },
      {
        "code": "ELIGIBLE_DATABASE_SUBSET_ONLY",
        "message": "This covers the declared eligible marketplace subset, not the whole local market."
      },
      {
        "code": "PROVIDER_PROFILE_COUNT_NOT_STATISTICAL_INDEPENDENCE",
        "message": "The provider count identifies distinct profiles; independent ownership has not been established."
      },
      {
        "code": "PROVIDER_BALANCED_STATISTICS",
        "message": "Each provider contributes the median of its comparable listings."
      },
      {
        "code": "COVERAGE_IS_PROVIDER_REPORTED",
        "message": "Geographic relevance uses published provider service-area coverage."
      },
      {
        "code": "APPROXIMATE_LOCATION",
        "message": "Comparison uses an approximate area centre."
      },
      {
        "code": "DISPLAY_ROUNDED_TO_MINOR_UNIT",
        "message": "Displayed statistics are rounded to the nearest minor unit, ties to even."
      },
      {
        "code": "NO_DEMAND_OR_TIME_ADJUSTMENT",
        "message": "No demand, time surcharge or historical trend adjustment is included."
      },
      {
        "code": "SYNTHETIC_DEMONSTRATION_ONLY",
        "message": "Synthetic demonstration only; these values are not real-market evidence."
      }
    ],
    "method": {
      "algorithm_version": "provider-balanced-listing-v1",
      "median_method": "exact-middle-v1",
      "quantile_method": "linear-rank-nminus1-v1",
      "rounding_method": "minor-half-even-v1",
      "policy_version": "fixture-policy-v1"
    },
    "computed_at": "2026-10-22T12:16:44.727Z",
    "expires_at": "2026-10-22T12:21:44.727Z"
  },
  "metadata": {
    "schema_version": "ai-v3-pricing-response-v1a",
    "prompt_version": "ai-v3-pricing-prompt-v1a",
    "location_authority": {
      "status": "active",
      "revision": 1
    },
    "validated_at": "2026-10-22T12:16:47.340Z"
  },
  "product_version": "pricing-product-v2",
  "quotation": {
    "comparison": {
      "status": "compared",
      "quote_id": "00000000-0000-4000-8000-000000001b5a",
      "amount_minor": "25000",
      "currency": {
        "code": "TRY",
        "fraction_digits": 2,
        "registry_version": "fixture-currencies-v1"
      },
      "reference_median_exact": {
        "numerator": "22000",
        "denominator": "1"
      },
      "difference_from_median": {
        "numerator": "3000",
        "denominator": "1"
      },
      "claim": "difference_from_provider_listed_reference_not_fairness_verdict",
      "message": "Your current quotation is TRY 250.00. The signed difference from the provider-listed median is 3000/1 minor units. This is a listing comparison, not an overpriced or fairness verdict."
    },
    "absolute_difference": {
      "numerator": "3000",
      "denominator": "1"
    },
    "percentage_difference": {
      "numerator": "150",
      "denominator": "11"
    },
    "median_relation": "above",
    "interval_position": "within",
    "message": "Your current quotation is TRY 250.00. It is above the provider-listed median. The absolute difference is TRY 30.00 (exactly 3000/1 minor units). Percentage difference: +13.64%. The quotation is within the observed middle-half interval. This does not establish market-wide fairness."
  },
  "analytics": {
    "schema_version": "pricing-observed-analytics-v1",
    "population": "synthetic_fixture",
    "policy_version": "synthetic-history-demand-v1",
    "history": {
      "status": "observed_changes",
      "periods": [
        {
          "start": "2026-10-22T12:15:52.528Z",
          "end": "2026-10-22T12:16:20.248Z",
          "provider_count": 3,
          "sample_count": 3,
          "median_minor": "20000",
          "median_exact": {
            "numerator": "20000",
            "denominator": "1"
          }
        },
        {
          "start": "2026-10-22T12:16:20.248Z",
          "end": "2026-10-22T12:16:22.560Z",
          "provider_count": 3,
          "sample_count": 3,
          "median_minor": "22000",
          "median_exact": {
            "numerator": "22000",
            "denominator": "1"
          }
        }
      ],
      "change": {
        "numerator": "2000",
        "denominator": "1"
      },
      "claim": "observed_provider_listing_changes_not_market_trend"
    },
    "time": {
      "status": "observed_period_comparison",
      "timezone": "UTC",
      "dynamic_surcharges": "unsupported",
      "message": "Observed confirmation periods do not establish weekend, night, emergency or seasonal surcharges."
    },
    "demand": {
      "status": "observed",
      "definition": "first_submitted_request_including_later_cancellations",
      "timezone": "UTC",
      "buckets": [
        {
          "start": "2026-10-10T00:00:00.000Z",
          "end": "2026-10-11T00:00:00.000Z",
          "count": 2
        },
        {
          "start": "2026-10-11T00:00:00.000Z",
          "end": "2026-10-12T00:00:00.000Z",
          "count": 4
        },
        {
          "start": "2026-10-12T00:00:00.000Z",
          "end": "2026-10-13T00:00:00.000Z",
          "count": 6
        },
        {
          "start": "2026-10-13T00:00:00.000Z",
          "end": "2026-10-14T00:00:00.000Z",
          "count": 2
        },
        {
          "start": "2026-10-14T00:00:00.000Z",
          "end": "2026-10-15T00:00:00.000Z",
          "count": 4
        },
        {
          "start": "2026-10-15T00:00:00.000Z",
          "end": "2026-10-16T00:00:00.000Z",
          "count": 6
        },
        {
          "start": "2026-10-16T00:00:00.000Z",
          "end": "2026-10-17T00:00:00.000Z",
          "count": 2
        },
        {
          "start": "2026-10-17T00:00:00.000Z",
          "end": "2026-10-18T00:00:00.000Z",
          "count": 4
        },
        {
          "start": "2026-10-18T00:00:00.000Z",
          "end": "2026-10-19T00:00:00.000Z",
          "count": 6
        },
        {
          "start": "2026-10-19T00:00:00.000Z",
          "end": "2026-10-20T00:00:00.000Z",
          "count": 2
        },
        {
          "start": "2026-10-20T00:00:00.000Z",
          "end": "2026-10-21T00:00:00.000Z",
          "count": 4
        },
        {
          "start": "2026-10-21T00:00:00.000Z",
          "end": "2026-10-22T00:00:00.000Z",
          "count": 6
        }
      ]
    },
    "forecast": {
      "status": "forecast",
      "method": "seasonal_naive_v1",
      "start": "2026-10-22T00:00:00.000Z",
      "end": "2026-10-23T00:00:00.000Z",
      "predicted_count": 2,
      "holdout_buckets": 3,
      "mae": {
        "numerator": "0",
        "denominator": "1"
      },
      "naive_mae": {
        "numerator": "8",
        "denominator": "3"
      },
      "claim": "baseline_estimate_not_validated_market_accuracy"
    }
  },
  "provider_price": {
    "status": "available",
    "service_id": "00000000-0000-4000-8000-000000000064",
    "provider_id": "00000000-0000-4000-8000-0000000000c8",
    "amount_minor": "11000",
    "currency": {
      "code": "TRY",
      "fraction_digits": 2,
      "registry_version": "fixture-currencies-v1"
    },
    "source_class": "independently_verified",
    "confirmed_at": "2026-10-22T12:16:20.815Z",
    "claim": "current_provider_listing_not_paid_job_price"
  },
  "source": {
    "evidence_version": "pricing-aggregate-evidence-v3",
    "catalogue_version": "synthetic-catalogue-v3",
    "admitted_classes": [
      "provider_declared",
      "independently_verified"
    ]
  },
  "scope_choice": {
    "status": "confirmed",
    "question": null,
    "options": []
  }
} as unknown as PricingResponse;
