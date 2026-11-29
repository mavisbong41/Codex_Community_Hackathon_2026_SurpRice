"""Vibration degradation warnings for measured bearings, using only recordings up to the current one.

Health indicator HI = max(horizontal RMS / h0, vertical RMS / v0), where h0 and v0 are the medians of the
bearing's own first BASELINE_RECORDS recordings (its healthy reference, measured at the start of the test).

Detectors (all causal; an alarm latches once raised so an operator must acknowledge it):
- ``threshold``: HI >= T for ``m`` consecutive recordings.
- ``rolling``: median HI over the last ``w`` recordings >= T.
- ``cusum``: one-sided CUSUM on z = log(HI) / s (s = robust spread of log HI over the baseline, floored),
  S = max(0, S + min(z, 3) - k); alarm when S > h.

These are provisional warnings on laboratory data. Thresholds were selected on other bearings; they are not
validated operating limits for any industrial machine.
"""

from __future__ import annotations

import math
from statistics import median

BASELINE_RECORDS = 10
LOG_SPREAD_FLOOR = 0.05


def baseline(records: list[dict]) -> dict | None:
    rows = sorted(records, key=lambda r: r["sequence"])[:BASELINE_RECORDS]
    if len(rows) < BASELINE_RECORDS:
        return None
    return {"hRms": median(r["h_rms"] for r in rows), "vRms": median(r["v_rms"] for r in rows),
            "records": [r["sequence"] for r in rows]}


def hi_series(records: list[dict], base: dict) -> list[tuple[int, float]]:
    rows = sorted(records, key=lambda r: r["sequence"])
    return [(r["sequence"], max(r["h_rms"] / base["hRms"], r["v_rms"] / base["vRms"])) for r in rows]


def evaluate_state(records: list[dict], config: dict) -> dict:
    """Warning state at the latest recording. Returns per-recording alarm flags for evidence display."""
    base = baseline(records)
    if base is None:
        return {"status": "insufficient_data", "alarm": False, "firstAlarmSequence": None, "series": []}
    series = hi_series(records, base)
    kind = config["kind"]
    raw = []  # instantaneous condition per recording
    if kind == "threshold":
        run = 0
        for _, hi in series:
            run = run + 1 if hi >= config["T"] else 0
            raw.append(run >= config["m"])
    elif kind == "rolling":
        w = config["w"]
        for i in range(len(series)):
            window = [hi for _, hi in series[max(0, i - w + 1): i + 1]]
            raw.append(len(window) == w and median(window) >= config["T"])
    elif kind == "cusum":
        logs = [math.log(max(hi, 1e-9)) for _, hi in series[:BASELINE_RECORDS]]
        center = median(logs)
        spread = max(1.4826 * median(abs(v - center) for v in logs), LOG_SPREAD_FLOOR)
        s = 0.0
        for _, hi in series:
            z = (math.log(max(hi, 1e-9)) - center) / spread
            s = max(0.0, s + min(z, 3.0) - config["k"])
            raw.append(s > config["h"])
    else:
        raise ValueError(f"unknown detector kind {kind}")
    # Only recordings after the baseline can raise an alarm.
    raw = [flag if i >= BASELINE_RECORDS else False for i, flag in enumerate(raw)]
    first = next((series[i][0] for i, flag in enumerate(raw) if flag), None)
    after = [flag for (seq, _), flag in zip(series, raw) if first is not None and seq >= first]
    return {
        "status": "warning" if first is not None else "no_warning",
        "alarm": first is not None,
        "firstAlarmSequence": first,
        "persistence": round(sum(after) / len(after), 3) if after else None,
        "currentConditionMet": bool(raw[-1]),
        "baseline": base,
        "currentHi": round(series[-1][1], 4),
        "series": [{"sequence": seq, "hi": round(hi, 4), "conditionMet": bool(flag)} for (seq, hi), flag in zip(series, raw)],
    }


def describe(config: dict) -> str:
    if config["kind"] == "threshold":
        return f"HI >= {config['T']} for {config['m']} consecutive recordings"
    if config["kind"] == "rolling":
        return f"median HI over the last {config['w']} recordings >= {config['T']}"
    return f"CUSUM on log HI with k = {config['k']}, h = {config['h']}"


def trend(records: list[dict], window: int = 30) -> float | None:
    """Least-squares slope of log HI per recording over the last ``window`` recordings."""
    base = baseline(records)
    if base is None:
        return None
    tail = hi_series(records, base)[-window:]
    if len(tail) < 3:
        return None
    xs = list(range(len(tail)))
    ys = [math.log(max(hi, 1e-9)) for _, hi in tail]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    denom = sum((x - mx) ** 2 for x in xs)
    return round(sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / denom, 5) if denom else 0.0
