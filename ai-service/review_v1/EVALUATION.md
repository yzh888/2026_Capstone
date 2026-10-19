# Local evaluation — 2026-10-19

## Independent verdicts

| Dimension | Verdict |
|---|---|
| Functional risk inference | PASS: deterministic nonconstant offline rules |
| Contract 1.0 compatibility | PASS: exact ten fields, identity, original Backend client/validator |
| Offline evidence/evaluation | LIMITED: synthetic signal fixtures, no legally verified labelled package |
| Full combined service regressions | PASS: 387 passed, 0 failed, 2 XFAIL |
| Feature-branch code review | YES: independently validated delivery package |
| Production fraud decisions | NO |

Before implementation, new tests ran: 44 failed due to missing implementation/
composition API, one expected-failure marker (not then interpreted as NLP
evidence). After implementation the independent risk suite is 62 PASS / 0 FAIL /
1 strict known NLP XFAIL. No original API/adapter assertion was weakened.

Research worktree command, from ai-service (existing dependencies only):

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
# NODE_PATH points to the existing approved Backend node_modules installation
python -X utf8 -B -m pytest review_v1/tests -q -p no:cacheprovider --tb=short
```

Result: 387 PASS / 0 FAIL / 2 XFAIL, 20.68 seconds. The two XFAILs reproduce the
same pinned NLP defect in historical and portable suites, not two distinct
defects. The original full assessment suite remains unchanged in research;
delivery excludes its quarantined fixtures and saved output dependencies.

Separate clean delivery suite: **279 PASS / 0 FAIL / 1 strict known NLP XFAIL**,
15.06 seconds, using the same pytest command from the new feature-ancestry
delivery worktree. No skipped tests or missing fixture substitutions.

## Behavioral coverage

- Ordinary positive, negative and mixed criticism: score 0, no advisory flag.
- Short review, five-star/negative-text mismatch, zero or maximum reviewer and
  provider counts: no fraud signal. Missing timing remains null, not invented.
- Exact commissioned-nonuse self-report: 0.8, fixed unverified-self-report reason.
- Instruction plus provider placeholder: 0.2, template reason, advisory flag false.
- Both: 1.0; repeating evidence never amplifies a rule beyond its single weight.
- Negation, third party, quoted/multiline quoted, conditional, legitimate actual
  service incentive examples: no self-report signal for tested wording.
- Chinese/Turkish/Arabic/emoji and maximum-length unusual Unicode accepted;
  no general multilingual fraud claim. Empty/malformed/overlength rejected.
- Deterministic repeated inference; bounded score/reasons; corrupt/missing
  artifact and invalid config never become successful zero-risk results.
- Two actual worker slots, no waiting queue; timeout/cancellation retains actual
  capacity; same-worker recovery after completion/error; bounded shutdown reports
  unfinished work and rejects new admissions. ASGI deadline returns 504.
- Strict output rejects bool/string/out-of-range/nonfinite risk numbers.
- Captured logs/stdio contain no raw sentinel, review text or exception details.
- No external inference, DB import/write, automated penalty or customer data.

Actual localhost Uvicorn tests bind a reserved OS-selected socket to 127.0.0.1,
use the original Backend requestReviewAnalysis and parseAnalysisResponse, then
verify shutdown, refused connection and successful port rebind. New experimental
risk runner checks five real NLP/risk responses (0,0,0.2,0.8,1), invalid request
rejection and caller cancellation (7 checks). Existing default-mode localhost
runner checks five real NLP responses. Existing scripted failure runner checks
15 HTTP groups including invalid input/output, missing NLP, exception, timeout,
503/Retry-After, cancellation and concurrency. No paid model is called.

## Performance, not fraud accuracy

Python 3.12.10, 500 synchronous risk inferences per case. Final implementation:

| Input | P50 ms | P95 ms | Max ms |
|---|---:|---:|---:|
| Ordinary | 0.0181 | 0.0216 | 0.4473 |
| Self-report | 0.0195 | 0.0215 | 0.1369 |
| Template | 0.0192 | 0.0220 | 0.1506 |
| 5000 ASCII characters | 0.0957 | 0.1454 | 0.3335 |
| 5000 U+FDFA characters, NFKC expansion | 15.4728 | 16.2993 | 19.1941 |

100 sequential combined offline NLP+risk ASGI requests: P50 2.4589 ms,
P95 3.1838 ms, max 24.7826 ms. This local microbenchmark is not production
capacity, statistical acceptance or real HTTP deployment latency. Threads do
not make arbitrary heavy Python work safe; future models need isolation review.

## Known limits and blocked checks

One distinct known Xinglong defect: `The provider was not on time.` may extract
punctuality as a strength. Algorithm unchanged, strict XFAIL retained. The
historical 16-case synthetic NLP assessment remains separate from risk evidence.

Three dependency-limited scopes: real OpenAI SDK/provider execution (SDK absent,
no paid call authorized); upstream pytest-asyncio tests (plugin absent); full
Backend application tests (socket.io absent). Owned portable tests do not need
these and are not presented as replacements for those scopes. No packages were
installed. No PostgreSQL/E2E persistence verification was attempted or claimed.

No fraud-labelled data were trained/evaluated. Fraud confusion matrix, precision,
recall, FPR, calibration and held-out threshold sensitivity: NOT VERIFIED / N/A.
Production policy, authentication, representative labels, false-positive
acceptance and Backend persistence/penalties remain separate team decisions.

## Cross-platform packaging

Local .gitattributes fixes LF for digest-pinned artifact and NLP source bytes.
Git whitespace check reports only preserved extra EOF blank lines in the two
pinned NLP models.py files; all other whitespace checks pass. Source bytes are
retained rather than editing Personnel1 algorithm files to remove this warning.
