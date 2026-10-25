import type { PricingResponse } from '../types/aiV3';
// Captured from the owned disposable PostgreSQL technical test. All records are synthetic.
export const syntheticPricingResponse = {
  "status": "pricing_analysis",
  "message": "Synthetic demonstration only. Comparable published listing reference: provider-balanced median TRY 200.00 for 1 job, with an empirical middle-half provider interval of TRY 150.00–TRY 250.00. Based on 3 listings from 3 provider profiles serving the confirmed location. This is not a final job quote or a paid-market average.",
  "pricing": {
    "method": {
      "median_method": "exact-middle-v1",
      "policy_version": "fixture-policy-v1",
      "quantile_method": "linear-rank-nminus1-v1",
      "rounding_method": "minor-half-even-v1",
      "algorithm_version": "provider-balanced-listing-v1"
    },
    "context": {
      "geography": {
        "city": "Synthetic city",
        "district": null,
        "match_basis": "published_provider_service_area",
        "country_code": "TR",
        "input_precision": "area_centre",
        "population_claim": "eligible_serviceable_listing_subset"
      },
      "categories": [
        {
          "id": "00000000-0000-4000-8000-000000000001",
          "label": "Synthetic plumbing package"
        }
      ],
      "comparison": {
        "basis": {
          "unit": "job",
          "quantity": "1",
          "price_kind": "fixed"
        },
        "scope": {
          "label": "Synthetic standard job",
          "scope_key": "synthetic.standard-job",
          "terms_key": "synthetic.standard-terms",
          "inclusions": {
            "tax": "included",
            "labor": "included",
            "travel": "included",
            "materials": "excluded"
          },
          "scope_version": "fixture-scope-v1",
          "terms_version": "fixture-terms-v1"
        },
        "currency": {
          "code": "TRY",
          "fraction_digits": 2,
          "registry_version": "fixture-currencies-v1"
        }
      }
    },
    "outcome": "ok",
    "reasons": [],
    "freshness": {
      "source_read_at": "2026-10-22T06:11:47.811Z",
      "newest_price_verified_at": "2026-10-22T06:11:44.251Z",
      "oldest_price_verified_at": "2026-10-22T06:11:43.502Z"
    },
    "accounting": {
      "cohort_state": "complete",
      "counts_state": "exact",
      "sample_count": 3,
      "excluded_count": 0,
      "candidate_count": 3,
      "distribution_unit": "provider_median",
      "geographic_exclusions": null,
      "independent_provider_count": 3
    },
    "expires_at": "2026-10-22T06:16:47.815Z",
    "statistics": {
      "lower_minor": "15000",
      "upper_minor": "25000",
      "median_minor": "20000",
      "interval_label": "empirical middle-half provider interval"
    },
    "computed_at": "2026-10-22T06:11:47.815Z",
    "data_source": {
      "basis": "provider_listing",
      "claim": "provider_reported_listing_reference",
      "population": "synthetic_fixture"
    },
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
    "schema_version": "pricing-insight-public-v1a"
  },
  "metadata": {
    "validated_at": "2026-10-22T06:11:50.786Z",
    "prompt_version": "ai-v3-pricing-prompt-v1a",
    "schema_version": "ai-v3-pricing-response-v1a",
    "location_authority": {
      "status": "active",
      "revision": 1
    }
  },
  "quotation": {
    "claim": "difference_from_provider_listed_reference_not_fairness_verdict",
    "status": "compared",
    "message": "Your current quotation is TRY 250.00. The signed difference from the provider-listed median is 5000/1 minor units. This is a listing comparison, not an overpriced or fairness verdict.",
    "currency": {
      "code": "TRY",
      "fraction_digits": 2,
      "registry_version": "fixture-currencies-v1"
    },
    "quote_id": "00000000-0000-4000-8000-000000001b5a",
    "amount_minor": "25000",
    "difference_from_median": {
      "numerator": "5000",
      "denominator": "1"
    },
    "reference_median_exact": {
      "numerator": "20000",
      "denominator": "1"
    }
  },
  "next_action": "review_price_reference",
  "clarification": null,
  "task_revision": 1,
  "product_version": "pricing-product-v1"
} as PricingResponse;
