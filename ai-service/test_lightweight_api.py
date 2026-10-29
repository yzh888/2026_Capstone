import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app


class LightweightAiApiTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_score_candidates_contract_works_without_local_model_or_api_key(self):
        with patch.dict(os.environ, {}, clear=True):
            response = self.client.post(
                "/score-candidates",
                json={
                    "text": "kitchen pipe leaking",
                    "candidate_texts": ["pipe leak repair", "office cleaning"],
                },
            )

        self.assertEqual(response.status_code, 200)
        scores = response.json()["scores"]
        self.assertEqual(len(scores), 2)
        self.assertGreater(scores[0], scores[1])

    def test_candidate_limit_is_preserved(self):
        response = self.client.post(
            "/score-candidates",
            json={"text": "repair", "candidate_texts": ["candidate"] * 101},
        )
        self.assertEqual(response.status_code, 422)

    def test_demand_forecast_remains_available(self):
        response = self.client.get(
            "/ai/demand-forecast",
            params={"category": "plumbing", "region": "Şahinbey", "days": 7},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["forecast"]), 7)


if __name__ == "__main__":
    unittest.main()
