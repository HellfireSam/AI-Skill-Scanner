"""Aggregation policy for repeated model runs (Repeat Count N > 1).

See docs/adr/0007-repeat-runs.md:
- tokens: summed across runs (Token Efficiency's budget covers all N runs)
- agentDurationMs: mean across runs (Execution Time is a per-run measurement)
- rubric values: consensus — median for counts, majority for booleans
- evidence: taken from a run whose value matches the consensus
- agentOutput: taken from the run closest to the consensus verdicts
"""

from __future__ import annotations

from statistics import mean


def _median(values: list[float]) -> float:
    ordered = sorted(values)
    count = len(ordered)
    if count == 0:
        return 0.0
    middle = count // 2
    if count % 2 == 1:
        return float(ordered[middle])
    return (ordered[middle - 1] + ordered[middle]) / 2.0


def _aggregate_judgements(runs: list[dict], key: str) -> dict:
    field_keys: list[str] = []
    for run in runs:
        for field_key in run.get(key) or {}:
            if field_key not in field_keys:
                field_keys.append(field_key)

    aggregated: dict = {}
    for field_key in field_keys:
        entries = [
            run[key][field_key]
            for run in runs
            if run.get(key) and field_key in run[key]
        ]
        if not entries:
            continue
        values = [entry.get("value") for entry in entries]
        if any(isinstance(value, bool) for value in values):
            truthy = sum(1 for value in values if value is True)
            consensus = truthy * 2 >= len(values)
        else:
            numeric = [
                float(value)
                for value in values
                if isinstance(value, (int, float)) and not isinstance(value, bool)
            ]
            consensus = int(round(_median(numeric))) if numeric else 0
        matching = next((entry for entry in entries if entry.get("value") == consensus), entries[0])
        aggregated[field_key] = {"value": consensus, "evidence": matching.get("evidence", "")}
    return aggregated


def _best_run(runs: list[dict], output_values: dict, prompt_values: dict) -> dict:
    def mismatch(run: dict) -> int:
        total = 0
        for key, aggregate in (("outputValues", output_values), ("promptValues", prompt_values)):
            for field_key, judgement in aggregate.items():
                actual = (run.get(key) or {}).get(field_key)
                if actual is None or actual.get("value") != judgement.get("value"):
                    total += 1
        return total

    return min(runs, key=mismatch)


def aggregate_runs(runs: list[dict]) -> dict:
    if not runs:
        raise ValueError("No runs to aggregate.")
    if len(runs) == 1:
        return dict(runs[0])

    output_values = _aggregate_judgements(runs, "outputValues")
    prompt_values = _aggregate_judgements(runs, "promptValues")
    tokens = {
        key: sum(int((run.get("tokens") or {}).get(key) or 0) for run in runs)
        for key in ("input", "output", "total")
    }
    durations = [int(run.get("agentDurationMs") or 0) for run in runs]
    best = _best_run(runs, output_values, prompt_values)
    return {
        "agentOutput": best.get("agentOutput", ""),
        "outputValues": output_values,
        "promptValues": prompt_values,
        "tokens": tokens,
        "agentDurationMs": int(round(mean(durations))) if durations else 0,
        "model": best.get("model") or runs[0].get("model"),
    }
