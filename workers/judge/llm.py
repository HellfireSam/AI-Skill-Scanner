"""Shared LLM client for the judge-only worker (protocol versions 2 and 4).

The worker is standard-library-only Python 3. All configuration arrives in the
request's ``llm`` object, so this module reads no environment variables. Response
caching and token accounting are kept from the legacy client: judging is
deterministic at temperature 0, and validation replays should not re-buy tokens.
"""

from __future__ import annotations

import hashlib
import json
import os
import socket
import time
import urllib.error
import urllib.request


class LlmError(Exception):
    """Raised when the model cannot be reached or returns an unusable response.

    `retryable` distinguishes a transient transport/provider failure (a timeout, an
    empty reply, a 429/5xx) that another call may recover from, from a configuration
    failure (no key, a rejected request) that a retry cannot fix.
    """

    def __init__(self, message: str, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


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
        headers = config.get("headers") or {}
        self.headers = {
            str(name): str(value)
            for name, value in (headers.items() if isinstance(headers, dict) else [])
        }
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
    def _payload(self, messages: list[dict], max_tokens: int, temperature: float, json_mode: bool) -> dict:
        payload: dict = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "reasoning_effort": self.reasoning_effort,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        return payload

    def _cache_path(self, payload: dict) -> str:
        return os.path.join(self.cache_dir, f"{_sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False))}.json")

    def drop_cache(
        self,
        messages: list[dict],
        max_tokens: int = 1200,
        temperature: float = 0.0,
        json_mode: bool = False,
    ) -> None:
        """Forgets a cached reply so the next call re-rolls instead of replaying it.

        The queue retries a failed judging job with the same request; replaying the
        exact reply that failed the contract would make the failure permanent.
        """
        if not self.cache_enabled:
            return
        try:
            os.remove(self._cache_path(self._payload(messages, max_tokens, temperature, json_mode)))
        except OSError:
            pass  # no entry to drop

    def chat(
        self,
        messages: list[dict],
        max_tokens: int = 1200,
        temperature: float = 0.0,
        json_mode: bool = False,
        use_cache: bool = True,
    ) -> dict:
        """Return {"content", "usage", "model", "elapsedMs", "finishReason", "cached"}."""
        if self.calls >= self.max_calls:
            raise LlmError(f"Judging exceeded the {self.max_calls}-call model budget.")

        payload = self._payload(messages, max_tokens, temperature, json_mode)
        cache_path = self._cache_path(payload)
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
                    "finishReason": cached.get("finishReason"),
                    "cached": True,
                }

        if not self.api_key:
            raise LlmError("LLM_API_KEY is not configured. The judge needs a provider key or fixture mode.")

        self.calls += 1
        started = time.time()
        try:
            data = self._post(payload)
        except LlmError:
            raise
        elapsed_ms = max(int((time.time() - started) * 1000), 1)

        try:
            choice = data["choices"][0]
            message = choice["message"]
            content = message.get("content") or ""
        except (KeyError, IndexError, TypeError) as error:
            raise LlmError(f"Unexpected model response shape: {error}") from error
        # A reasoning model can spend its whole completion allowance thinking and
        # return no text. That is transient (`finish_reason: length`) and is worth
        # one retry at a larger allowance, unlike a rejected request.
        finish_reason = choice.get("finish_reason") if isinstance(choice, dict) else None
        if not content.strip():
            raise LlmError(
                f"The model returned an empty response (finish_reason: {finish_reason or 'unknown'}).",
                retryable=True,
            )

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
            "finishReason": finish_reason,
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
        # Provider-configured headers (e.g. OpenRouter attribution) come first so a
        # catalog entry can never override the credential-bearing Authorization header.
        headers = {**self.headers, "Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"}
        request = urllib.request.Request(url, data=body, headers=headers, method="POST")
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
            # Rate limits and provider-side faults are transient; a rejected request
            # (bad model, auth) is not worth burning the retry allowance on.
            retryable = error.code in {408, 409, 425, 429, 500, 502, 503, 504}
            raise LlmError(f"Model HTTP {error.code}: {detail}", retryable=retryable) from error
        except (urllib.error.URLError, socket.timeout, TimeoutError) as error:
            raise LlmError(f"Model request failed: {error}", retryable=True) from error
