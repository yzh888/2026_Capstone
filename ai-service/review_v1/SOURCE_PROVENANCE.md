# Selective ownership and reproducibility

Repository: https://github.sydney.edu.au/pyan0640/2026_Capstone.git

Delivery base: feature/shuxuan-ai-review-v1 commit
6b4c71b2c5ebee5422293fc851d61fe45b93e070. New files are allowlisted into a
separate worktree. No Main history is merged. Original dirty source worktrees
are read-only inputs, never overwritten, staged or committed.

Shuxuan owns API, contract, bounded execution, adapters, risk and tests. Only new
research copies of app.py/week10_app.py add risk injection. contracts.py, risk.py,
NLP adapters and original tests remain byte-preserved.

Xinglong Lin / Personnel 1 imports:

- Week10 feature/xinglong-week10-real-model pinned
  590bb85d08dd030c4ecd9495890b8126c948aff4, original directory
  WorkShop-AI/AI_Review_NLP/ai_review_nlp/. Exact bytes: backends.py, models.py,
  errors.py, openai_backend.py, redaction.py. Portable tests pin byte digests.
- Historical lexicon commit 300eaea4b615901148056cff6c28d6bf0b9d78fe;
  backends.py/models.py remain for the existing common worker import. Week10
  runtime never executes this historical algorithm. Both SOURCE.md files retain
  source attribution. Local package __init__.py files are inert.

No Personnel1 FastAPI, HTTP Contract, risk calculator, deployment, Backend or
environment factory is imported. NLP algorithms, dictionaries and system prompt
bytes are unchanged. Existing hosted safety controls remain Shuxuan-owned.

Portable Week10 tests select unchanged original API/adapter assertions; full
fixture-dependent evaluation and older HTTP orchestration stay unchanged in the
research worktree. Source equality uses pinned digests, not Git objects. Saved
outputs, assessment snapshots, inspection tools/logs, raw datasets and caches
are excluded. The portable suite retains a strict known NLP quality XFAIL.
