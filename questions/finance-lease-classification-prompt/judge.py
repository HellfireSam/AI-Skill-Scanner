"""Judging Pipeline for this Question Key (protocol version 2, judge-only).

Uses the shared generic judging engine: the examinee's prompt and the agent's
recorded output are judged by the Rubric Fields pinned in the configuration.

Standard-library-only Python 3. Shared judging helpers live in `workers/judge/`
and are imported from the worker's script directory.
"""

from judge_engine import judge_request


def judge(request: dict) -> dict:
    """Judge every recorded agent output for this question; return protocol v2 data."""
    return judge_request(request)
