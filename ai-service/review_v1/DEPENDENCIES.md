# Existing dependencies

Offline Review: Python >=3.11, fastapi, pydantic v2, uvicorn.
Tests: pytest, httpx. Localhost Backend contract probes: existing Node/Zod.
No database or full Backend app loads. No embeddings, sentence-transformers,
sklearn, numpy or model weights are used by this heuristic. Nothing was installed.

Observed environment: Python 3.12.10; fastapi 0.141.1; pydantic 2.13.5;
uvicorn 0.52.4; pytest 9.1.1; httpx 0.28.1. Other versions not tested.

Optional hosted source declares openai>=2.0,<3.0; SDK absent here. Real hosted
initialization/provider calls: BLOCKED/NOT VERIFIED. Injected transport tests
exercise mapping/redaction/resources without SDK/network. Upstream async tests
need absent pytest-asyncio; owned tests use asyncio.run. Full Backend tests are
blocked by absent socket.io; original client/Zod validator run independently.
No package installation or paid request was used to hide those limitations.
