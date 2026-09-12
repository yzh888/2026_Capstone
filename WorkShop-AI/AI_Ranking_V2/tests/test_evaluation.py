from math import log2
from types import SimpleNamespace

import pytest

import evaluation.baselines as baselines
from app.recommendation.candidate_filter import filter_candidates
from evaluation.evaluate import (
    evaluate,
    load_dataset,
    load_provider_catalog,
    providers_for_case,
)
from evaluation.metrics import ndcg_at_k, precision_at_k, recall_at_k


def test_metrics_on_known_binary_ranking():
    ranked = ["A", "B", "C", "D"]
    relevant = {"A", "C"}
    assert precision_at_k(ranked, relevant, 1) == 1
    assert precision_at_k(ranked, relevant, 3) == pytest.approx(2 / 3)
    assert recall_at_k(ranked, relevant, 1) == 0.5
    assert recall_at_k(ranked, relevant, 3) == 1
    expected_ndcg = (1 + 1 / log2(4)) / (1 + 1 / log2(3))
    assert ndcg_at_k(ranked, relevant, 3) == pytest.approx(expected_ndcg)


def test_metric_edge_cases_are_explicit():
    assert precision_at_k([], {"A"}, 3) == 0
    assert recall_at_k(["A"], set(), 3) == 0
    assert ndcg_at_k(["A"], set(), 3) == 0
    with pytest.raises(ValueError, match="positive integer"):
        precision_at_k(["A"], {"A"}, 0)
    with pytest.raises(ValueError, match="unique"):
        ndcg_at_k(["A", "A"], {"A"}, 2)


def test_current_baseline_delegates_to_production_engine(monkeypatch):
    calls = []

    def fake_recommend(job, providers, *, k, require_availability):
        calls.append((job, list(providers), k, require_availability))
        return [SimpleNamespace(provider_id="P002")]

    monkeypatch.setattr(baselines, "recommend_v2", fake_recommend)
    result = baselines.current_personnel2_hybrid(
        SimpleNamespace(), [SimpleNamespace()], 3, False
    )
    assert result == ["P002"]
    assert calls[0][2:] == (3, False)


def test_synthetic_dataset_is_balanced_and_labels_are_eligible():
    dataset = load_dataset()
    catalog = load_provider_catalog()
    assert len(dataset.requests) == 40
    categories = [case.job_request.category for case in dataset.requests]
    assert {category: categories.count(category) for category in set(categories)} == {
        "plumbing": 10,
        "electrical": 10,
        "cleaning": 10,
        "gardening": 10,
    }
    assert dataset.data_classification == "synthetic_manual_labels"
    for case in dataset.requests:
        providers = providers_for_case(case, catalog)
        eligible = {
            provider.provider_id
            for provider in filter_candidates(
                case.job_request,
                providers,
                require_availability=case.require_availability,
            )
        }
        assert case.relevant_provider_ids.issubset(eligible)


def test_evaluation_is_deterministic_and_reports_all_methods():
    dataset = load_dataset()
    catalog = load_provider_catalog()
    first = evaluate(dataset, catalog)
    second = evaluate(dataset, catalog)
    assert first == second
    assert first["request_count"] == 40
    assert {row["method"] for row in first["summary"]} == set(baselines.RANKERS)
    for row in first["summary"]:
        for metric, value in row.items():
            if metric != "method":
                assert 0 <= value <= 1
    assert first["limitations"]
