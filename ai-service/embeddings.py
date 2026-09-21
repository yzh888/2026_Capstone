from threading import Lock

from sentence_transformers import SentenceTransformer, util

from providers import PROVIDERS


MODEL_NAME = "all-MiniLM-L6-v2"

model = SentenceTransformer(MODEL_NAME)
model_lock = Lock()


provider_texts = []

for provider in PROVIDERS:
    combined_text = (
        f"{provider['category']} "
        f"{provider['location']} "
        f"{provider['description']}"
    )

    provider_texts.append(combined_text)


provider_embeddings = model.encode(
    provider_texts,
    convert_to_tensor=True
)


def semantic_search(query: str, top_k: int = 3) -> list[dict]:
    # SentenceTransformer uses PyTorch/Metal on Apple Silicon. Serialising
    # inference avoids crashes when FastAPI handles simultaneous requests.
    with model_lock:
        query_embedding = model.encode(
            query,
            convert_to_tensor=True
        )

        similarity_scores = util.cos_sim(
            query_embedding,
            provider_embeddings
        )[0]

        number_of_results = min(top_k, len(PROVIDERS))

        top_results = similarity_scores.topk(
            k=number_of_results
        )

    results = []

    for score, index in zip(top_results.values, top_results.indices):
        provider = PROVIDERS[index.item()].copy()
        provider["similarity_score"] = round(score.item(), 4)
        results.append(provider)

    return results

# // add: to connect real DB

def score_candidate_texts(
    query: str,
    candidate_texts: list[str]
) -> list[float]:
    """Calculate one request-specific semantic score per candidate."""
    if not candidate_texts:
        return []

    with model_lock:
        query_embedding = model.encode(
            query,
            convert_to_tensor=True
        )

        candidate_embeddings = model.encode(
            candidate_texts,
            convert_to_tensor=True
        )

        similarity_scores = util.cos_sim(
            query_embedding,
            candidate_embeddings
        )[0]

        return [
            round(max(0.0, min(1.0, score.item())), 6)
            for score in similarity_scores
        ]


if __name__ == "__main__":
    test_query = (
        "I need an urgent plumber in Parramatta "
        "because my kitchen pipe is leaking"
    )

    matches = semantic_search(test_query)

    for match in matches:
        print(
            match["name"],
            "- similarity:",
            match["similarity_score"]
        )
