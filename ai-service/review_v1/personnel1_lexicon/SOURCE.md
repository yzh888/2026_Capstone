# Personnel 1 lexicon source

Repository: https://github.sydney.edu.au/pyan0640/2026_Capstone.git

Source branch: `feature/xinglong-ai-review-nlp`

Pinned commit: `300eaea4b615901148056cff6c28d6bf0b9d78fe`

`backends.py` and `models.py` are byte-for-byte imports from
`WorkShop-AI/AI_Review_NLP/ai_review_nlp/` at that commit. Algorithm ownership
remains with Personnel 1. No algorithm corrections have been applied.

Only the algorithm and its internal output type are imported. The original
service, HTTP contract, risk scoring, application, tests and deployment files
are not imported. `__init__.py` is a new, inert namespace initializer.

The algorithm version is `review-nlp-lexicon-v1`. It is a deterministic English
lexicon with limited Chinese cues, not a trained model. Its confidence formula
is uncalibrated. See `../EVALUATION.md` for current baseline quality findings.
