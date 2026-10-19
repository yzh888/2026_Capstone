# Selective Week 10 NLP import

Owner: Xinglong Lin (Personnel 1).
Repository: https://github.sydney.edu.au/pyan0640/2026_Capstone.git
Branch: feature/xinglong-week10-real-model
Commit: 590bb85d08dd030c4ecd9495890b8126c948aff4
Original directory: WorkShop-AI/AI_Review_NLP/ai_review_nlp/

backends.py, models.py, errors.py, openai_backend.py and redaction.py are exact
byte imports. No algorithm fixes applied. __init__.py is an inert local file.
The HTTP API, public Contract, risk, deployment and environment service factory
are deliberately excluded from runtime imports. The research-only assessment
source snapshot is excluded from the delivery package.

Shuxuan's week10_adapter.py owns strict validation, execution safety, deadline
and mapping into the authoritative local five-field type. It revalidates parsed
model instances, rejects coercion, limits arrays and generation, and always
enables contact masking. week10_app.py composes Shuxuan's create_app(), now with
optional separately owned experimental risk injection and unchanged wire schema.
The lexicon and hosted backends are explicitly selected modes; provider errors
do not silently fall back to lexicon. Real API execution remains unverified.
