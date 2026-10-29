import os
import unittest
from unittest.mock import Mock, patch

import embeddings


class EmbeddingScoringTest(unittest.TestCase):
    def test_openai_batches_query_and_candidates_and_returns_cosine_scores(self):
        response = Mock()
        response.raise_for_status.return_value = None
        response.json.return_value = {
            "data": [
                {"index": 0, "embedding": [1.0, 0.0]},
                {"index": 1, "embedding": [1.0, 0.0]},
                {"index": 2, "embedding": [0.0, 1.0]},
            ]
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "embeddings.httpx.post", return_value=response
        ) as post:
            scores = embeddings.score_candidate_texts(
                "leaking pipe", ["pipe repair", "office cleaning"]
            )

        self.assertEqual(scores, [1.0, 0.0])
        self.assertEqual(post.call_count, 1)
        self.assertEqual(
            post.call_args.kwargs["json"]["input"],
            ["leaking pipe", "pipe repair", "office cleaning"],
        )
        self.assertEqual(
            post.call_args.kwargs["json"]["model"],
            "text-embedding-3-small",
        )

    def test_no_api_key_uses_lightweight_lexical_fallback(self):
        with patch.dict(os.environ, {}, clear=True), patch("embeddings.httpx.post") as post:
            scores = embeddings.score_candidate_texts(
                "kitchen pipe leaking",
                ["kitchen pipe leak repair", "office cleaning"],
            )

        self.assertGreater(scores[0], scores[1])
        post.assert_not_called()

    def test_invalid_openai_response_falls_back_without_breaking_contract(self):
        response = Mock()
        response.raise_for_status.return_value = None
        response.json.return_value = {"data": []}
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "embeddings.httpx.post", return_value=response
        ):
            scores = embeddings.score_candidate_texts(
                "bedroom painting",
                ["bedroom wall paint", "plumbing repair"],
            )

        self.assertEqual(len(scores), 2)
        self.assertGreater(scores[0], scores[1])
        self.assertTrue(all(0.0 <= score <= 1.0 for score in scores))

    def test_semantic_search_preserves_ranked_provider_contract(self):
        with patch.dict(os.environ, {}, clear=True):
            results = embeddings.semantic_search("power socket stopped working", top_k=3)

        self.assertEqual(len(results), 3)
        self.assertEqual(results[0]["id"], "SP003")
        self.assertIn("similarity_score", results[0])


if __name__ == "__main__":
    unittest.main()
