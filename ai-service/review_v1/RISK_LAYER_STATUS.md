# Risk Layer status

**Functional experimental Fake Review Risk V1: IMPLEMENTED.** The new explicit
authorization permits publishing a conservative research heuristic when usable
labelled data cannot be obtained. The previous policy-only delivery block is
superseded for experimental code review, not for production decisions.

- `disabled` (default): historical risk.py, score 0, false, empty reasons.
- `experimental_v1`: experimental_risk.py plus digest-pinned artifact, scores
  0 / 0.2 / 0.8 / 1.0, bounded predefined reasons. Neither zero nor a nonzero
  score establishes genuine/fraudulent status.
- Missing/invalid artifact or mode: unavailable (503), never silent disablement.

Only reviewText is used by the experiment. Ratings, new-reviewer count, provider
volume, NLP confidence and unavailable completion timing are not fraud evidence.
No histories, identities or behavioural metadata are invented. Template anomalies
are distinct from self-reported commissioned nonuse; both are unverified text.

The 0.8 artifact cutoff controls a research advisory flag, not an approved
Backend/production threshold. Backend retains final threshold, persistence and
action policy. No DB write, automatic penalty or worker enablement is included.

Feature-branch review is supported after green tests. Production fraud decisions
are NOT READY: legally approved representative labels, evaluation/calibration,
false-positive acceptance, policy/privacy approval, authentication and Backend
end-to-end validation remain. See MODEL_CARD.md and EVALUATION.md. The working
bounded baseline addresses the required V1 research milestone without claiming
validated real-world detection.
