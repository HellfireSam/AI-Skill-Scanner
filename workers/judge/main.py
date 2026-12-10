#!/usr/bin/env python3
"""Judge worker entrypoint (protocol versions 2 and 4, judge-only).

Reads one JSON request from stdin and writes one JSON response to stdout. The
Session Engine has already executed the Agent Under Test and recorded its
outputs; this worker only judges them. It never calls the agent and never builds
the examinee's system prompt.

Usage (the queue handler does this through `src/lib/judge/worker.ts`):

    python3 workers/judge/main.py < request.json

A Question may carry a custom `questions/<question-key>/judge.py` that exposes
`judge(request) -> response`; when it does, that pipeline overrides. When it does
not, the shared generic judging engine (`judge_engine.judge_request`) judges the
request — the default self-service path. Shared helpers live in this directory
(`llm.py`, `judge_engine.py`).

Reportable failures are returned as `{"protocolVersion":2,"ok":false,"error":...}`
with exit code 0: the queue records the failure, retries with backoff and
dead-letters poison jobs instead of losing evidence.
"""

from __future__ import annotations

import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

# The protocol is UTF-8 JSON. Windows consoles default to cp1252, so force UTF-8.
for _stream in (sys.stdin, sys.stdout):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8")

QUESTIONS_DIR = os.path.abspath(os.environ.get("PFE_QUESTIONS_DIR") or os.path.join(os.getcwd(), "questions"))


class WorkerError(Exception):
    """A reportable request/pipeline failure."""


def emit(response: dict) -> None:
    print(json.dumps(response, ensure_ascii=False))


def fail(message: str, protocol_version: int = 2) -> None:
    emit({"protocolVersion": protocol_version, "ok": False, "error": message})


def load_pipeline(question_key: str):
    """Loads the optional custom Judging Pipeline; None means use the generic engine."""
    if not isinstance(question_key, str) or not question_key or "/" in question_key or "\\" in question_key:
        raise WorkerError("questionKey must be a plain Question Key.")
    pipeline_path = os.path.join(QUESTIONS_DIR, question_key, "judge.py")
    if not os.path.isfile(pipeline_path):
        return None
    spec = importlib.util.spec_from_file_location(f"judge_{question_key.replace('-', '_')}", pipeline_path)
    if spec is None or spec.loader is None:
        raise WorkerError(f"Could not load questions/{question_key}/judge.py.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    judge = getattr(module, "judge", None)
    if not callable(judge):
        raise WorkerError(f"questions/{question_key}/judge.py must expose judge(request).")
    return judge


def main() -> int:
    try:
        raw = sys.stdin.read()
        request = json.loads(raw or "{}")
    except json.JSONDecodeError as error:
        fail(f"Invalid request JSON: {error}")
        return 0
    if not isinstance(request, dict):
        fail("The request must be a JSON object.")
        return 0
    protocol_version = request.get("protocolVersion")
    if protocol_version not in (2, 4, 5):
        fail(f"Unsupported protocol version: {protocol_version!r}; this worker speaks versions 2, 4 and 5.")
        return 0
    try:
        if protocol_version in (4, 5):
            # Conversation assessment (ADR-0036, #176): the shared generic engine
            # judges the pinned Active Path and Submission and returns the
            # per-field commentary the Session report renders. A per-Question
            # judge.py overrides only the v2 Open-Ended pipeline in this phase; v4
            # stays one shared vendor-neutral judge so calibration is meaningful.
            from judge_engine import judge_conversation_request

            response = judge_conversation_request(request)
        else:
            judge = load_pipeline(request.get("questionKey"))
            if judge is None:
                # No custom Judging Pipeline: the shared generic engine is the default
                # self-service path (ADR-0025). It receives the same request contract.
                from judge_engine import judge_request

                response = judge_request(request)
            else:
                response = judge(request)
        if not isinstance(response, dict):
            raise WorkerError("The Judging Pipeline did not return a JSON object.")
        response.setdefault("protocolVersion", protocol_version)
        emit(response)
    except Exception as error:  # noqa: BLE001 - the protocol reports failures as data
        detail = str(error).strip() or type(error).__name__
        fail(detail, protocol_version)
    return 0


if __name__ == "__main__":
    sys.exit(main())
