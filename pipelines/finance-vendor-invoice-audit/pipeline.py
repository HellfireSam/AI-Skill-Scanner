#!/usr/bin/env python3
"""Finance question pipeline: audit an AI-drafted summary against invoice lines.

The examinee's prompt becomes the Agent Under Test's system prompt; the audit
pack (summary plus invoice line items) becomes its first user message. The
shared judge scores the agent output against the rubric fields and scores the
prompt itself.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "_shared"))

from llm import LlmClient, emit, run_agent  # noqa: E402
from judge import judge_output, judge_prompt  # noqa: E402


def main() -> None:
    try:
        request = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError as error:
        emit({"protocolVersion": 1, "ok": False, "error": f"Invalid request JSON: {error}"})
        return

    try:
        client = LlmClient(request.get("llm") or {})
        output_fields = request.get("outputFields") or []
        prompt_fields = request.get("promptFields") or []
        test_case = request["testCase"]

        agent = run_agent(
            client,
            system_prompt=request["prompt"],
            user_message=test_case["input"],
            max_tokens=5000,
        )
        output_values = judge_output(client, test_case["input"], agent["content"], output_fields)
        prompt_values = judge_prompt(client, request["prompt"], prompt_fields) if prompt_fields else {}
        total = client.usage()
        emit(
            {
                "protocolVersion": 1,
                "ok": True,
                "agentOutput": agent["content"],
                "outputValues": output_values,
                "promptValues": prompt_values,
                "tokens": agent["usage"],
                "judgeTokens": {
                    "input": total["input"] - agent["usage"]["input"],
                    "output": total["output"] - agent["usage"]["output"],
                    "total": total["total"] - agent["usage"]["total"],
                },
                "agentDurationMs": agent["elapsedMs"],
                "model": agent["model"],
            }
        )
    except Exception as error:  # noqa: BLE001 - the protocol reports all failures as data
        emit({"protocolVersion": 1, "ok": False, "error": str(error)})


if __name__ == "__main__":
    main()
