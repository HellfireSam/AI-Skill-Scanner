# Repeat Count stays for Open-Ended Prompt and leaves Conversation

**Status:** accepted (2026-12-02).

Repeat Count N (1–5) exists to damp single-run variance: the same prompt is executed N times and quality verdicts are consensus, Execution Time is the mean and Token Efficiency sums the tokens. For a multi-turn conversation "N independent runs of the same conversation" has no meaning, and the direction review flagged the invariant as needing revisiting. We considered retiring Repeat Count entirely (breaks a documented, admin-visible feature and silently changes existing scores), moving repetition into the judge only (cheaper, but changes what the number means), and keeping N for Open-Ended Prompt while defining Conversation consistency across Sessions (chosen). For Open-Ended Prompt the Session Engine makes N agent calls for the single Turn, the judge worker judges each output, and aggregation reproduces `pipelines/_shared/runs.py` exactly. Conversation questions have no Repeat Count; the Assessment framework (designed in ADR-0036) measures consistency across a person's Sessions instead. Consequences: the config hash still includes N, the admin UI exposes N only for Open-Ended and Multiple Choice types, and the port must pass a fixture-parity test on the aggregation math.

**Supersedes:** ADR-0007.
