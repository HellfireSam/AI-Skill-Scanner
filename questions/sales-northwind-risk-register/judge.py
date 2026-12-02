"""Judging Pipeline for this Question Key (protocol version 2, judge-only).

The Session Engine executes the Agent Under Test and records its output(s); this
pipeline receives those recorded outputs and returns judged rubric values. It
never executes the agent and never builds the examinee's system prompt.

Standard-library-only Python 3. Shared judging helpers live in `workers/judge/`
and are imported from the worker's script directory (the worker puts them on
`sys.path` before loading this file).
"""

from judge_engine import judge_request


def judge(request: dict) -> dict:
    """Judge every recorded agent output for a question; return protocol v2 data."""
    return judge_request(request)
