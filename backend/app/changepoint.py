"""Robust degradation change-point detection for minute-level machine telemetry.

Method (``robust_cusum_v1``):

1. Baseline: the first ``baseline_size`` valid readings of the history window give a median and a
   robust spread (1.4826 x MAD), floored so a very quiet baseline cannot make tiny drifts look large.
2. Spike suppression: a Hampel filter replaces a reading that sits more than ``spike_z`` robust
   deviations from the trailing median of the previous readings. A single outlier therefore never
   reaches the detector, while a sustained shift passes once the trailing median catches up.
3. Evidence: each reading becomes a standardised residual ``z`` that is clipped to ``z_clip``, so one
   extreme value can add at most ``z_clip - k`` to the statistic.
4. One-sided upper CUSUM ``S = max(0, S + z - k)`` per signal. An alarm is raised when ``S > h``; the
   onset estimate is the reading after ``S`` last equalled zero (the standard CUSUM change estimate).
5. Missing readings (None/NaN) add no evidence and are counted. Too few valid readings yield
   ``insufficient_data`` rather than a guess.

Only upward drift is treated as degradation: rising vibration and temperature. The detector works on
raw sensor units and is independent of the RUL model, its unit (hours or cycles) and its basis.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from statistics import median
from typing import Any

METHOD = "robust_cusum_v1"


@dataclass(frozen=True)
class SignalConfig:
    key: str
    label: str
    unit: str
    min_sigma: float


SIGNALS = (
    SignalConfig("vibration", "Vibration", "mm/s", 0.03),
    SignalConfig("temp", "Temperature", "°C", 0.5),
)


@dataclass(frozen=True)
class DetectorConfig:
    baseline_size: int = 30
    min_monitor_size: int = 10
    max_missing_ratio: float = 0.5
    hampel_window: int = 7
    spike_z: float = 4.0
    z_clip: float = 3.0
    k: float = 1.25
    h: float = 12.0
    impaired_z: float = 6.0
    recent_window: int = 10


DEFAULT_CONFIG = DetectorConfig()


def _value(row: dict, key: str) -> float | None:
    value = row.get(key)
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(number) or math.isinf(number) else number


def _label(row: dict | None) -> str:
    if not row:
        return "None"
    if row.get("time"):
        return str(row["time"])
    ts = str(row.get("ts") or "")
    return ts[11:16] if len(ts) >= 16 else (ts or "Unknown")


def _robust_sigma(values: list[float], floor: float) -> float:
    med = median(values)
    mad = median(abs(v - med) for v in values)
    return max(1.4826 * mad, floor, abs(med) * 0.01)


def _signal_scan(values: list[float | None], signal: SignalConfig, cfg: DetectorConfig) -> dict | None:
    valid_idx = [i for i, v in enumerate(values) if v is not None]
    if len(valid_idx) < cfg.baseline_size + cfg.min_monitor_size:
        return None
    base_end = valid_idx[cfg.baseline_size - 1]
    baseline = [values[i] for i in valid_idx[: cfg.baseline_size]]
    center = median(baseline)
    sigma = _robust_sigma(baseline, signal.min_sigma)

    s = 0.0
    last_zero = base_end
    alarm = None
    onset = None
    peak = 0.0
    history: list[float] = list(baseline[-cfg.hampel_window:])
    z_series: list[float | None] = [None] * len(values)
    for i in range(base_end + 1, len(values)):
        raw = values[i]
        if raw is None:
            continue
        trailing = median(history[-cfg.hampel_window:])
        filtered = trailing if abs(raw - trailing) > cfg.spike_z * sigma else raw
        history.append(raw)
        z = max(-cfg.z_clip, min(cfg.z_clip, (filtered - center) / sigma))
        z_series[i] = (filtered - center) / sigma
        s = max(0.0, s + z - cfg.k)
        peak = max(peak, s)
        if s == 0.0:
            last_zero = i
        if alarm is None and s > cfg.h:
            alarm = i
            onset = next(j for j in range(last_zero + 1, i + 1) if values[j] is not None)

    recent = [z for z in z_series[-cfg.recent_window * 2:] if z is not None][-cfg.recent_window:]
    recent_shift = median(recent) if recent else 0.0
    return {
        "signal": signal,
        "alarm": alarm,
        "onset": onset,
        "statistic": round(s, 2),
        "peak": round(peak, 2),
        "baseline": center,
        "sigma": sigma,
        "recentShift": recent_shift,
    }


def detect_degradation(rows: list[dict], config: DetectorConfig = DEFAULT_CONFIG) -> dict:
    """Return the degradation assessment for chronologically ordered telemetry rows."""
    total = len(rows)
    scans = []
    missing = {}
    for signal in SIGNALS:
        values = [_value(row, signal.key) for row in rows]
        missing[signal.key] = sum(1 for v in values if v is None)
        scan = _signal_scan(values, signal, config)
        if scan is not None and missing[signal.key] / max(total, 1) <= config.max_missing_ratio:
            scans.append(scan)
    missing_ratio = round(max(missing.values(), default=0) / max(total, 1), 3) if total else 1.0
    base = {
        "method": METHOD, "samples": total, "missingRatio": missing_ratio,
        "onsetIndex": None, "alarmIndex": None,
    }
    if not scans:
        return {**base, "status": "insufficient_data", "level": "Unknown", "detected": False,
                "onset": "None", "detectedAt": "None", "signals": [],
                "summary": "Not enough valid telemetry to assess degradation."}

    alarmed = [scan for scan in scans if scan["alarm"] is not None]
    signals = [{
        "signal": scan["signal"].key, "label": scan["signal"].label, "unit": scan["signal"].unit,
        "alarm": scan["alarm"] is not None,
        "baseline": round(scan["baseline"], 3),
        "shift": round(scan["recentShift"] * scan["sigma"], 3),
        "shiftSigma": round(scan["recentShift"], 2),
        "statistic": scan["statistic"],
    } for scan in scans]
    if not alarmed:
        return {**base, "status": "stable", "level": "Healthy", "detected": False,
                "onset": "None", "detectedAt": "None", "signals": signals,
                "summary": "No sustained rise in vibration or temperature."}

    first = min(alarmed, key=lambda scan: scan["alarm"])
    onset_index = min(scan["onset"] for scan in alarmed)
    impaired = len(alarmed) == len(scans) and len(scans) > 1 or any(scan["recentShift"] >= config.impaired_z for scan in alarmed)
    level = "Impaired" if impaired else "Watch"
    names = " and ".join(scan["signal"].label.lower() for scan in sorted(alarmed, key=lambda scan: scan["alarm"]))
    lead = max(alarmed, key=lambda scan: scan["recentShift"])
    shift = lead["recentShift"] * lead["sigma"]
    return {
        **base, "status": "degrading", "level": level, "detected": True,
        "onsetIndex": onset_index, "alarmIndex": first["alarm"],
        "onset": _label(rows[onset_index]), "detectedAt": _label(rows[first["alarm"]]),
        "signals": signals,
        "summary": (f"Sustained {names} rise since {_label(rows[onset_index])} "
                    f"(+{shift:.2f} {lead['signal'].unit} vs baseline)."),
    }


def worse_state(a: str, b: str) -> str:
    order = {"Healthy": 0, "Watch": 1, "Impaired": 2}
    return a if order.get(a, -1) >= order.get(b, -1) else b


def legacy_detect_change_point(rows: list[dict[str, Any]], vibration_slope: float, temp_slope: float) -> int | None:
    """Index form of the pre-Batch-4 detector, kept only for the evaluation comparison."""
    if len(rows) < 10:
        return None

    def filled(key: str) -> list[float]:
        out, last = [], next((v for v in (_value(r, key) for r in rows) if v is not None), 0.0)
        for row in rows:
            value = _value(row, key)
            last = last if value is None else value
            out.append(last)
        return out

    head = max(8, len(rows) // 3)
    baseline_vib = median(filled("vibration")[:head])
    baseline_temp = median(filled("temp")[:head])
    for i, row in enumerate(rows):
        vib = _value(row, "vibration") or 0.0
        temp = _value(row, "temp") or 0.0
        if vib > baseline_vib + 0.9 or temp > baseline_temp + 8.0 or int(row.get("anomaly") or 0):
            return i
    if vibration_slope > 0.09 or temp_slope > 0.45:
        return len(rows) - 1
    return None
