#!/usr/bin/env python3
"""Judge worker entrypoint (protocol version 2, judge-only).

Reads one JSON request from stdin and writes one JSON response to stdout. The
Session Engine has already executed the Agent Under Test and recorded its
outputs; this worker only judges them. It never calls the agent and never builds
the examinee's system prompt.

Usage (the queue handler does this through `src/lib/judge/worker.ts`):

    python3 workers/judge/main.py < request.json

The per-Question judging pipeline is `questions/<question-key>/judge.py`. It is
loaded here and must expose `judge(request) -> response`. Shared helpers live in
this directory (`llm.py`, `judge_engine.py`).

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


def fail(message: str) -> None:
    emit({"protocolVersion": 2, "ok": False, "error": message})


def load_pipeline(question_key: str):
    if not isinstance(question_key, str) or not question_key or "/" in question_key or "\\" in question_key:
        raise WorkerError("questionKey must be a plain Question Key.")
    pipeline_path = os.path.join(QUESTIONS_DIR, question_key, "judge.py")
    if not os.path.isfile(pipeline_path):
        raise WorkerError(f"No Judging Pipeline at questions/{question_key}/judge.py.")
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
    if request.get("protocolVersion") != 2:
        fail(f"Unsupported protocol version: {request.get('protocolVersion')!r}; this worker speaks version 2.")
        return 0
    try:
        judge = load_pipeline(request.get("questionKey"))
        response = judge(request)
        if not isinstance(response, dict):
            raise WorkerError("The Judging Pipeline did not return a JSON object.")
        response.setdefault("protocolVersion", 2)
        emit(response)
    except Exception as error:  # noqa: BLE001 - the protocol reports failures as data
        detail = str(error).strip() or type(error).__name__
        fail(detail)
    return 0


if __name__ == "__main__":
    sys.exit(main())
