# Experimental Fake Review Risk V1 model card

Version `risk-exp1`: offline, deterministic, hand-authored evidence indicators,
not a trained classifier. Intended only for internal research/code review.
No moderation, penalties, trust-score changes or marketplace writes. Backend
production threshold/persistence decisions remain separate.

Artifact: risk_artifacts/experimental_v1.json.
SHA-256: `4a6bb6029f1e64a288a03f78a12c7ee9d559a271e61fb8050588e659e783caf5`.
Loader reads at most 4097 bytes, checks the reviewed digest and parses fixed
parameters before creating workers. Missing, altered or oversized artifacts
fail unavailable. No pickle, downloaded weights, training data or dynamic code.
Changes require reviewed code/artifact/version updates.

## Features and scoring

Only original validated reviewText, maximum 5000 UTF-16 units, is used. Frozen
preprocessing: NFKC, casefold, whitespace normalization. Ratings, sentiment,
NLP confidence and available counts are unused. Completion time is not inferred.

| Indicator | Bounded evidence rule | Weight | Meaning |
|---|---|---:|---|
| Self-reported commissioned nonuse | Entire first-person clause matches `I was paid to write/post this review without using/receiving the/this/any service`, or `I [have] never used this/the service but [I] was paid to write/post this review/five stars/a five star review` | 0.8 | Unverified self-report, not verified fraud |
| Instruction/placeholder pair | Fixed provider placeholder AND fixed review-writing instruction co-occur | 0.2 | Template anomaly, not fraud evidence |

Separators: `. ! ? ;`, newline/CR and the listed Chinese equivalents in code.
Whole-clause matching rejects ordinary negated, third-party and conditional
prefixes. Any straight/curly quote or guillemet in the text makes the self-report
rule abstain, including multiline quotes, sacrificing recall. Template matching
can still flag quoted template examples at low weight.

Placeholders: `[insert company name]`, `[provider name]`, `<provider_name>`.
Instructions: `write a five star review`, `post a five star review`.
Each indicator contributes once regardless of repetitions. Score is
`min(1.0, 0.8 * self_report + 0.2 * template_pair)`. Reasons are fixed strings,
never review excerpts. Artifact cutoff 0.8 sets `suspicious` for research advisory
use only. Weights/cutoff are authorized experimental engineering choices, with
no statistical calibration, probability interpretation or production status.

## Execution and safety

BoundedRisk.assess(request, *, timeout_seconds) runs off the ASGI event loop.
Default two actual unfinished computations; no extra waiting queue. Saturation
returns retryable 503. Total HTTP deadline includes body, NLP, risk and assembly.
Timeout is 504. Cancelling an asyncio waiter does not stop a running thread or
release its capacity; only actual completion does. Shutdown stops admissions,
waits a finite budget and reports unfinished work. Threads cannot be forcibly
terminated. Composition closes risk/NLP; callers injecting adapters directly
manage their lifecycle, as with existing NLP injection.

Strict HTTP validation rejects malformed risk output. Error/log messages are
fixed codes without raw text or exception details. No network inference, file
writes, downloads or shared mutable per-review output. UUIDs remain independent.

## Evidence and limitations

No usable legally verified labelled package was obtained (DATA_PROVENANCE.md).
There is no training, held-out fraud accuracy, precision, recall, FPR, confusion
matrix or calibrated threshold result. Synthetic positives are rule fixtures,
not deceptive customers. Published research does not validate these rules or
weights. Zero means no matched rule, never authentic or safe.

Coverage is narrow English grammar with Unicode normalization, not arbitrary
intent or multilingual deception understanding. Chinese/Turkish/Arabic inputs
are accepted but generally abstain. Paraphrases, misspellings, implicit incentives,
realistic fabrication and coordinated accounts are usually missed. Quote, irony,
fiction, historical/reporting scope cannot be reliably understood. A self-report
may itself be false; template residue may be an innocent example. Rules are easy
to evade. No identities, verified bookings or duplicate history are available.

Production use requires representative legally approved labels, language/domain
evaluation, calibration, privacy/policy approval and Backend-owned acceptance.
Xinglong's NLP is unchanged; its known `not on time` extraction defect remains.
