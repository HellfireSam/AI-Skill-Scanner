"""Shared LLM client and agent harness for question pipelines.

Pipelines are standard-library-only Python 3 scripts. Each one reads a single
JSON request from stdin and writes a single JSON response to stdout. This module
keeps model access, response caching and token accounting in one place.

Environment-free by design: all configuration arrives in request["llm"].
"""

from __future__ import annotations

import hashlib
import json
import os
import socket
import sys
import time
import urllib.error
import urllib.request

# The protocol is UTF-8 JSON. Windows consoles default to cp1252, so force UTF-8.
for _stream in (sys.stdin, sys.stdout):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8")


class LlmError(Exception):
    """Raised when the model cannot be reached or returns an unusable response."""


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class LlmClient:
    def __init__(self, config: dict | None):
        config = config or {}
        self.base_url = str(config.get("baseUrl") or "https://api.deepseek.com").rstrip("/")
        self.api_key = str(config.get("apiKey") or "")
        self.model = str(config.get("model") or "deepseek-flash")
        self.reasoning_effort = str(config.get("reasoningEffort") or "low")
        self.cache_enabled = bool(config.get("cacheEnabled", True))
        self.cache_dir = str(config.get("cacheDir") or os.path.join(os.getcwd(), ".cache", "llm"))
        self.max_calls = int(config.get("maxCalls") or 4)
        self.timeout = float(config.get("timeoutMs") or 45000) / 1000.0
        self.calls = 0
        self.input_tokens = 0
        self.output_tokens = 0
        if self.cache_enabled:
            os.makedirs(self.cache_dir, exist_ok=True)

    # ------------------------------------------------------------------ usage
    def usage(self) -> dict:
        return {
            "input": self.input_tokens,
            "output": self.output_tokens,
            "total": self.input_tokens + self.output_tokens,
        }

    def _accumulate(self, usage: dict | None) -> None:
        if not usage:
            return
        self.input_tokens += int(usage.get("input") or 0)
        self.output_tokens += int(usage.get("output") or 0)

    # ------------------------------------------------------------------- chat
    def chat(
        self,
        messages: list[dict],
        max_tokens: int = 1200,
        temperature: float = 0.0,
        json_mode: bool = False,
        use_cache: bool = True,
    ) -> dict:
        """Return {"content", "usage", "model", "elapsedMs", "cached"}."""
        if self.calls >= self.max_calls:
            raise LlmError(f"Evaluation exceeded the {self.max_calls}-call model budget.")

        payload: dict = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "reasoning_effort": self.reasoning_effort,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}

        cache_key = _sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False))
        cache_path = os.path.join(self.cache_dir, f"{cache_key}.json")
        if use_cache and self.cache_enabled and os.path.exists(cache_path):
            with open(cache_path, "r", encoding="utf-8") as handle:
                cached = json.load(handle)
            if isinstance(cached, dict) and cached.get("content"):
                self.calls += 1
                self._accumulate(cached.get("usage"))
                return {
                    "content": cached["content"],
                    "usage": cached.get("usage") or {},
                    "model": cached.get("model") or self.model,
                    "elapsedMs": int(cached.get("elapsedMs") or 1),
                    "cached": True,
                }

        if not self.api_key:
            raise LlmError("LLM_API_KEY is not configured. Add it to .env.local to run live evaluations.")

        self.calls += 1
        started = time.time()
        try:
            data = self._post(payload)
        except LlmError:
            raise
        elapsed_ms = max(int((time.time() - started) * 1000), 1)

        try:
            message = data["choices"][0]["message"]
            content = message.get("content") or ""
        except (KeyError, IndexError, TypeError) as error:
            raise LlmError(f"Unexpected model response shape: {error}") from error
        if not content.strip():
            raise LlmError("The model returned an empty response.")

        usage_raw = data.get("usage") or {}
        usage = {
            "input": int(usage_raw.get("prompt_tokens") or 0),
            "output": int(usage_raw.get("completion_tokens") or 0),
            "total": int(usage_raw.get("total_tokens") or 0),
        }
        record = {
            "content": content,
            "usage": usage,
            "model": data.get("model") or self.model,
            "elapsedMs": elapsed_ms,
        }
        if use_cache and self.cache_enabled:
            try:
                with open(cache_path, "w", encoding="utf-8") as handle:
                    json.dump(record, handle, ensure_ascii=False)
            except OSError:
                pass  # caching is an optimisation, never fatal
        self._accumulate(usage)
        return {**record, "cached": False}

    def _post(self, payload: dict) -> dict:
        url = f"{self.base_url}/chat/completions"
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        request = urllib.request.Request(
            url,
            data=body,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", "replace")[:600]
            if "response_format" in payload:
                # Some deployments reject JSON mode; retry once without it.
                fallback = dict(payload)
                fallback.pop("response_format", None)
                return self._post(fallback)
            raise LlmError(f"Model HTTP {error.code}: {detail}") from error
        except (urllib.error.URLError, socket.timeout, TimeoutError) as error:
            raise LlmError(f"Model request failed: {error}") from error


def run_agent(
    client: LlmClient,
    system_prompt: str,
    user_message: str,
    max_tokens: int = 1400,
) -> dict:
    """Execute the Agent Under Test: examinee prompt as system, data as first user message."""
    return client.chat(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        max_tokens=max_tokens,
        temperature=0.0,
    )


def emit(response: dict) -> None:
    print(json.dumps(response, ensure_ascii=False))
