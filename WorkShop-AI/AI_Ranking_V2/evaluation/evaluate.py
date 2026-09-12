"""Run the deterministic synthetic recommendation-quality benchmark."""

from __future__ import annotations

import json
from collections.abc import Sequence
from pathlib import Path
from statistics import fmean
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas import JobRequest, Provider, Score
from evaluation.baselines import RANKERS
from evaluation.metrics import ndcg_at_k, precision_at_k, recall_at_k


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DATASET = PROJECT_ROOT / "data" / "evaluation_requests.json"
DEFAULT_PROVIDERS = PROJECT_ROOT / "data" / "providers.json"
DEFAULT_RESULTS = PROJECT_ROOT / "results" / "evaluation_results.json"


class EvaluationCase(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    request_id: str = Field(min_length=1)
    job_request: JobRequest
    candidate_ids: tuple[str, ...] = Field(min_length=1)
    semantic_scores: dict[str, Score]
    relevant_provider_ids: frozenset[str] = Field(min_length=1)
    require_availability: bool = True
    provider_overrides: dict[str, dict[str, Any]] = Field(default_factory=dict)
    notes: str = Field(min_length=1)

    @model_validator(mode="after")
    def validate_references(self) -> "EvaluationCase":
        candidate_set = set(self.candidate_ids)
        if len(candidate_set) != len(self.candidate_ids):
            raise ValueError("candidate_ids must be unique")
        if set(self.semantic_scores) != candidate_set:
            raise ValueError("semantic_scores must contain every candidate ID exactly once")
        if not self.relevant_provider_ids.issubset(candidate_set):
            raise ValueError("relevant_provider_ids must be candidate IDs")
        if not set(self.provider_overrides).issubset(candidate_set):
            raise ValueError("provider_overrides must refer to candidate IDs")
        return self


class EvaluationDataset(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    dataset_name: str
    version: int
    data_classification: str
    description: str
    requests: tuple[EvaluationCase, ...]


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def load_dataset(path: Path = DEFAULT_DATASET) -> EvaluationDataset:
    return EvaluationDataset.model_validate(_load_json(path))


def load_provider_catalog(path: Path = DEFAULT_PROVIDERS) -> dict[str, Provider]:
    providers = [Provider.model_validate(item) for item in _load_json(path)]
    return {provider.provider_id: provider for provider in providers}


def providers_for_case(
    case: EvaluationCase, catalog: dict[str, Provider]
) -> list[Provider]:
    missing = set(case.candidate_ids).difference(catalog)
    if missing:
        raise ValueError(f"unknown provider IDs: {sorted(missing)}")
    providers = []
    for provider_id in case.candidate_ids:
        data = catalog[provider_id].model_dump(mode="json")
        data["semantic_score"] = case.semantic_scores[provider_id]
        data.update(case.provider_overrides.get(provider_id, {}))
        providers.append(Provider.model_validate(data))
    return providers


def evaluate(
    dataset: EvaluationDataset,
    catalog: dict[str, Provider],
    ks: Sequence[int] = (1, 3, 5),
) -> dict[str, Any]:
    if set(ks) != {1, 3, 5}:
        raise ValueError("this report requires K values 1, 3, and 5")

    per_request: dict[str, dict[str, dict[str, float | list[str]]]] = {}
    aggregate: dict[str, dict[str, list[float]]] = {
        method: {
            "precision_at_1": [],
            "precision_at_3": [],
            "recall_at_3": [],
            "ndcg_at_3": [],
            "ndcg_at_5": [],
        }
        for method in RANKERS
    }

    for case in dataset.requests:
        providers = providers_for_case(case, catalog)
        relevant = case.relevant_provider_ids
        per_request[case.request_id] = {}
        for method, ranker in RANKERS.items():
            ranked = ranker(
                case.job_request,
                providers,
                max(ks),
                case.require_availability,
            )
            values = {
                "ranked_provider_ids": ranked,
                "precision_at_1": precision_at_k(ranked, relevant, 1),
                "precision_at_3": precision_at_k(ranked, relevant, 3),
                "recall_at_3": recall_at_k(ranked, relevant, 3),
                "ndcg_at_3": ndcg_at_k(ranked, relevant, 3),
                "ndcg_at_5": ndcg_at_k(ranked, relevant, 5),
            }
            per_request[case.request_id][method] = values
            for metric in aggregate[method]:
                aggregate[method][metric].append(float(values[metric]))

    summary = [
        {
            "method": method,
            **{
                metric: fmean(values)
                for metric, values in method_metrics.items()
            },
        }
        for method, method_metrics in aggregate.items()
    ]
    return {
        "dataset_name": dataset.dataset_name,
        "dataset_version": dataset.version,
        "data_classification": dataset.data_classification,
        "request_count": len(dataset.requests),
        "averaging": "macro average across requests",
        "relevance": "manual binary provider relevance",
        "metric_definitions": {
            "precision_at_k": "relevant providers in top K divided by K",
            "recall_at_k": "relevant providers in top K divided by all relevant providers",
            "ndcg_at_k": "binary relevance DCG divided by ideal DCG through K",
        },
        "limitations": [
            "All requests, providers, semantic scores, and labels are synthetic.",
            "Manual labels encode the authors' rules rather than observed user outcomes.",
            "Forty cases are too few to estimate production performance.",
            "The dataset is not an independent test set for tuning ranking weights.",
        ],
        "summary": summary,
        "per_request": per_request,
    }


def format_table(results: dict[str, Any]) -> str:
    headers = ("Method", "Precision@1", "Precision@3", "Recall@3", "NDCG@3", "NDCG@5")
    rows = [
        (
            item["method"],
            f'{item["precision_at_1"]:.4f}',
            f'{item["precision_at_3"]:.4f}',
            f'{item["recall_at_3"]:.4f}',
            f'{item["ndcg_at_3"]:.4f}',
            f'{item["ndcg_at_5"]:.4f}',
        )
        for item in results["summary"]
    ]
    widths = [max(len(str(row[i])) for row in [headers, *rows]) for i in range(len(headers))]

    def render(row: tuple[str, ...]) -> str:
        return " | ".join(str(value).ljust(widths[i]) for i, value in enumerate(row))

    return "\n".join((render(headers), "-+-".join("-" * width for width in widths), *(render(row) for row in rows)))


def main() -> None:
    dataset = load_dataset()
    results = evaluate(dataset, load_provider_catalog())
    DEFAULT_RESULTS.parent.mkdir(parents=True, exist_ok=True)
    DEFAULT_RESULTS.write_text(
        json.dumps(results, indent=2, sort_keys=False) + "\n", encoding="utf-8"
    )
    print(
        "Synthetic/manual benchmark only; results are not production accuracy.\n"
    )
    print(format_table(results))
    print(f"\nSaved machine-readable results to {DEFAULT_RESULTS}")


if __name__ == "__main__":
    main()
