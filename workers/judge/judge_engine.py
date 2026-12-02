"""Deterministic LLM-as-judge helpers for protocol version 2.

The worker receives recorded agent outputs from the engine. For every requested
rubric field it asks the model for a value plus short evidence, normalises and
clamps the value here, and returns one judged entry per agent output. The worker
never executes the agent, so judging is the whole job.

Values are normalised so the TypeScript scoring engine never sees malformed
judgements. Because the provider is a reasoning model, a truncated or unparseable
JSON response is retried once with a larger token budget and the cache bypassed.
"""

from __future__ import annotations

import json
import time

from llm import LlmClient, LlmError


class JudgeProtocolError(Exception):
    """Raised when a request or the model response cannot produce a judgement."""


def extract_json(text: str) -> dict:
    if not text or not text.strip():
        raise ValueError("Judge returned an empty response.")
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`").strip()
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:].strip()
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("Judge response did not contain a JSON object.")


def _normalise_value(kind: str, raw):
    if isinstance(raw, dict):
        raw = raw.get("value")
    if kind == "boolean":
        if isinstance(raw, bool):
            return raw
        return str(raw).strip().lower() in {"true", "yes", "1", "y"}
    try:
        return max(0, int(round(float(raw))))
    except (TypeError, ValueError):
        return 0


def _evidence(raw) -> str:
    if isinstance(raw, dict):
        raw = raw.get("evidence")
    text = str(raw or "").strip()
    return text[:400]


def _field_specs(fields: list[dict]) -> str:
    return json.dumps(
        [
            {
                "key": field.get("key"),
                "label": field.get("label"),
                "description": field.get("description"),
                "kind": field.get("kind"),
                "target": field.get("target"),
            }
            for field in fields
        ],
        ensure_ascii=False,
        indent=2,
    )


def _call_with_retry(client: LlmClient, messages: list[dict], base_tokens: int) -> dict:
    last_error: Exception | None = None
    for attempt in range(2):
        max_tokens = base_tokens if attempt == 0 else base_tokens + 2500
        result = client.chat(
            messages,
            max_tokens=max_tokens,
            json_mode=True,
            use_cache=attempt == 0,
        )
        try:
            return extract_json(result["content"])
        except (ValueError, json.JSONDecodeError) as error:
            last_error = error
            continue
    raise ValueError(f"Judge returned unusable JSON after a retry: {last_error}")


def judge_output(
    client: LlmClient,
    test_case_input: str,
    agent_output: str,
    output_fields: list[dict],
) -> dict:
    """Score the agent's output against the question's output rubric fields."""
    if not output_fields:
        return {}
    system = (
        "You are a strict, deterministic evaluation judge for an enterprise prompting assessment. "
        "You judge only what the agent output actually shows. Never credit content that is not in the output, "
        "never invent evidence, and follow the rubric definition exactly. "
        "Respond with a single compact JSON object and nothing else."
    )
    user = f"""TEST CASE MATERIAL SUPPLIED TO THE AGENT:
{test_case_input}

AGENT OUTPUT UNDER EVALUATION:
{agent_output}

RUBRIC FIELDS (JSON array):
{_field_specs(output_fields)}

For every rubric field, return:
- "value": an integer count for count fields, or a boolean for boolean fields.
- "evidence": a verbatim quote from the AGENT OUTPUT of at most 20 words, or "not present".

Counting rules:
- count_at_least fields: count distinct qualifying items in the agent output.
- count_at_most fields: count distinct violations of the rule (0 if none).
- boolean fields: true only when the condition is unambiguous.
Keep every evidence quote short so the JSON response stays small.

Respond exactly as:
{{"fields": {{"<field_key>": {{"value": <integer or boolean>, "evidence": "<short quote or 'not present'>"}}}}}}"""

    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]
    parsed = _call_with_retry(client, messages, 5000)
    raw_fields = parsed.get("fields")
    if not isinstance(raw_fields, dict):
        raw_fields = parsed
    judgements: dict = {}
    for field in output_fields:
        key = field.get("key")
        entry = raw_fields.get(key) if isinstance(raw_fields, dict) else None
        if entry is None:
            continue
        judgements[key] = {
            "value": _normalise_value(str(field.get("kind") or "count_at_least"), entry),
            "evidence": _evidence(entry),
        }
    if not judgements:
        raise ValueError("Judge did not return any of the requested rubric fields.")
    return judgements


def judge_prompt(
    client: LlmClient,
    prompt_text: str,
    prompt_fields: list[dict],
) -> dict:
    """Score whether the examinee's prompt includes each required prompt element."""
    if not prompt_fields:
        return {}
    system = (
        "You are a strict, deterministic evaluation judge for an enterprise prompting assessment. "
        "You judge whether a written prompt explicitly includes specific elements. "
        "Credit an element only when it is clearly present in the prompt text; never infer it. "
        "Respond with a single compact JSON object and nothing else."
    )
    user = f"""EXAMINEE PROMPT UNDER EVALUATION:
{prompt_text}

PROMPT ELEMENTS (JSON array):
{_field_specs(prompt_fields)}

For every prompt element, return:
- "value": true only if the prompt explicitly includes that element, otherwise false.
- "evidence": a verbatim quote from the examinee prompt of at most 20 words, or "not present".
Keep every evidence quote short so the JSON response stays small.

Respond exactly as:
{{"fields": {{"<field_key>": {{"value": <true or false>, "evidence": "<short quote or 'not present'>"}}}}}}"""

    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]
    parsed = _call_with_retry(client, messages, 4000)
    raw_fields = parsed.get("fields")
    if not isinstance(raw_fields, dict):
        raw_fields = parsed
    judgements: dict = {}
    for field in prompt_fields:
        key = field.get("key")
        entry = raw_fields.get(key) if isinstance(raw_fields, dict) else None
        if entry is None:
            continue
        judgements[key] = {
            "value": _normalise_value("boolean", entry),
            "evidence": _evidence(entry),
        }
    if not judgements:
        raise ValueError("Judge did not return any of the requested prompt elements.")
    return judgements


def judge_request(request: dict) -> dict:
    """Protocol v2: judge every recorded agent output; return per-run judgements."""
    if not isinstance(request, dict):
        raise JudgeProtocolError("The request must be a JSON object.")
    outputs = request.get("agentOutputs")
    if not isinstance(outputs, list) or len(outputs) == 0:
        raise JudgeProtocolError("At least one agentOutput is required.")
    if len(outputs) > 5:
        raise JudgeProtocolError("Repeat Count cannot exceed 5 judged outputs.")

    test_case = request.get("testCase") or {}
    if not isinstance(test_case, dict):
        raise JudgeProtocolError("testCase must be an object.")
    test_case_input = str(test_case.get("input") or "")

    output_fields = request.get("outputFields") or []
    prompt_fields = request.get("promptFields") or []
    if not isinstance(output_fields, list) or not isinstance(prompt_fields, list):
        raise JudgeProtocolError("outputFields and promptFields must be arrays.")
    if not output_fields and not prompt_fields:
        raise JudgeProtocolError("At least one rubric field must be requested.")

    prompt = str(request.get("prompt") or "")
    llm_config = dict(request.get("llm") or {})
    # The engine already scales `maxCalls` by the number of outputs; honour it and
    # only apply a floor so a direct caller cannot starve the worker.
    llm_config["maxCalls"] = max(int(llm_config.get("maxCalls") or 4), 4)
    client = LlmClient(llm_config)

    judged: list[dict] = []
    warnings: list[str] = []
    for index, output in enumerate(outputs):
        if not isinstance(output, dict):
            raise JudgeProtocolError("Each agentOutput must be an object.")
        agent_output = str(output.get("agentOutput") or "")
        run = output.get("run")
        if not isinstance(run, int):
            run = index
        started = time.time()
        before = client.usage()
        try:
            output_values = judge_output(client, test_case_input, agent_output, output_fields)
            prompt_values = judge_prompt(client, prompt, prompt_fields) if prompt_fields else {}
        except LlmError as error:
            raise JudgeProtocolError(f"run {run}: {error}") from error
        after = client.usage()
        judge_tokens = {key: max(0, int(after[key]) - int(before[key])) for key in ("input", "output", "total")}
        for field in output_fields:
            key = field.get("key")
            if key not in output_values:
                warnings.append(f"run {run}: judge did not return output field {key}")
        for field in prompt_fields:
            key = field.get("key")
            if key not in prompt_values:
                warnings.append(f"run {run}: judge did not return prompt field {key}")
        judged.append(
            {
                "run": run,
                "outputValues": output_values,
                "promptValues": prompt_values,
                "judgeTokens": judge_tokens,
                "judgeDurationMs": max(int((time.time() - started) * 1000), 1),
            }
        )

    return {
        "protocolVersion": 2,
        "ok": True,
        "judged": judged,
        "warnings": warnings,
    }
