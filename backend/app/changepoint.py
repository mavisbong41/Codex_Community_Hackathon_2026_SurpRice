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

METHOD = "robust_cusum_v2"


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
# Candidate extra evidence evaluated in Batch 5B; not used unless validation justifies it.
EXTENDED_SIGNALS = SIGNALS + (
    SignalConfig("load", "Load", "%", 1.0),
    SignalConfig("energy", "Energy", "kWh", 0.2),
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
    baseline_trend_z: float = 4.0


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


def _theil_sen_slope(values: list[float]) -> float:
    pairs = [(values[j] - values[i]) / (j - i) for i in range(len(values)) for j in range(i + 1, len(values))]
    return median(pairs) if pairs else 0.0


def _trend_z(values: list[float], floor: float) -> float:
    """Total rise across ``values`` in robust deviations of the detrended residuals.

    Normalising by the residual spread (not the raw spread) matters: a pure ramp's raw spread grows with
    its slope, which would make every ramp look the same size.
    """
    if len(values) < 3:
        return 0.0
    slope = _theil_sen_slope(values)
    residuals = [v - slope * i for i, v in enumerate(values)]
    return slope * (len(values) - 1) / _robust_sigma(residuals, floor)


def _signal_scan(values: list[float | None], signal: SignalConfig, cfg: DetectorConfig,
                 reference: dict | None = None) -> dict | None:
    valid_idx = [i for i, v in enumerate(values) if v is not None]
    baseline_trend = 0.0
    if reference is not None:
        if len(valid_idx) < cfg.min_monitor_size:
            return None
        center, sigma = float(reference["center"]), float(reference["sigma"])
        base_end = valid_idx[0] - 1
        history: list[float] = [center] * cfg.hampel_window
    else:
        if len(valid_idx) < cfg.baseline_size + cfg.min_monitor_size:
            return None
        base_end = valid_idx[cfg.baseline_size - 1]
        baseline = [values[i] for i in valid_idx[: cfg.baseline_size]]
        center = median(baseline)
        sigma = _robust_sigma(baseline, signal.min_sigma)
        history = list(baseline[-cfg.hampel_window:])
        # Rise across the baseline segment itself, in robust deviations (degradation already under way?).
        baseline_trend = _trend_z(baseline, signal.min_sigma)

    s = 0.0
    last_zero = base_end
    alarm = None
    onset = None
    peak = 0.0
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
            onset = next(j for j in range(max(last_zero + 1, 0), i + 1) if values[j] is not None)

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
        "baselineTrend": baseline_trend,
    }


def calibrate_healthy_reference(rows: list[dict], signals: tuple[SignalConfig, ...] = SIGNALS,
                                config: DetectorConfig = DEFAULT_CONFIG, source: str = "operator_confirmed_window") -> dict:
    """Build a machine-specific healthy reference from telemetry an operator confirms as healthy.

    Refuses (ValueError) when a signal has too few valid readings, rises across the window, or the
    window itself contains a sustained shift. A degrading window must never become the healthy reference.
    """
    reference = {}
    for signal in signals:
        values = [v for v in (_value(row, signal.key) for row in rows) if v is not None]
        if len(values) < config.baseline_size:
            raise ValueError(f"{signal.label}: need at least {config.baseline_size} valid readings, got {len(values)}")
        center = median(values)
        sigma = _robust_sigma(values, signal.min_sigma)
        trend = _trend_z(values[-config.baseline_size * 2:], signal.min_sigma)
        if trend > config.baseline_trend_z:
            raise ValueError(f"{signal.label} rises by {trend:.1f} robust deviations across the window; "
                             "not a stable healthy period")
        reference[signal.key] = {"center": round(center, 4), "sigma": round(sigma, 4), "samples": len(values)}
    check = detect_degradation(rows, config, signals=signals)
    if check["detected"]:
        raise ValueError(f"Calibration window contains a sustained shift ({check['summary']})")
    return {"method": METHOD, "source": source, "signals": reference,
            "from": str(rows[0].get("ts") or _label(rows[0])), "to": str(rows[-1].get("ts") or _label(rows[-1]))}


def detect_degradation(rows: list[dict], config: DetectorConfig = DEFAULT_CONFIG, reference: dict | None = None,
                       signals: tuple[SignalConfig, ...] = SIGNALS) -> dict:
    """Return the degradation assessment for chronologically ordered telemetry rows.

    With ``reference`` (from ``calibrate_healthy_reference``) every reading is compared with the machine's
    confirmed healthy state, so a window that is already degraded is detected. Without it, the first
    readings of the window are the baseline, and "no change" can only be reported as ``unverified``.
    """
    total = len(rows)
    scans = []
    missing = {}
    ref_signals = (reference or {}).get("signals", {})
    for signal in signals:
        values = [_value(row, signal.key) for row in rows]
        missing[signal.key] = sum(1 for v in values if v is None)
        signal_ref = ref_signals.get(signal.key) if reference is not None else None
        if reference is not None and signal_ref is None:
            continue
        scan = _signal_scan(values, signal, config, signal_ref)
        if scan is not None and missing[signal.key] / max(total, 1) <= config.max_missing_ratio:
            scans.append(scan)
    missing_ratio = round(max(missing.values(), default=0) / max(total, 1), 3) if total else 1.0
    base = {
        "method": METHOD, "samples": total, "missingRatio": missing_ratio,
        "onsetIndex": None, "alarmIndex": None,
        "baselineSource": "machine_reference" if reference is not None else "window_start",
    }
    if not scans:
        return {**base, "status": "insufficient_data", "level": "Unknown", "detected": False,
                "onset": "None", "detectedAt": "None", "signals": [],
                "summary": "Not enough valid telemetry to assess degradation."}

    alarmed = [scan for scan in scans if scan["alarm"] is not None]
    signal_rows = [{
        "signal": scan["signal"].key, "label": scan["signal"].label, "unit": scan["signal"].unit,
        "alarm": scan["alarm"] is not None,
        "baseline": round(scan["baseline"], 3),
        "shift": round(scan["recentShift"] * scan["sigma"], 3),
        "shiftSigma": round(scan["recentShift"], 2),
        "statistic": scan["statistic"],
    } for scan in scans]
    if not alarmed:
        names = " or ".join(signal.label.lower() for signal in signals)
        if reference is not None:
            return {**base, "status": "stable", "level": "Healthy", "detected": False,
                    "onset": "None", "detectedAt": "None", "signals": signal_rows,
                    "summary": f"No sustained rise in {names} versus the calibrated healthy reference."}
        if any(scan["baselineTrend"] > config.baseline_trend_z for scan in scans):
            return {**base, "status": "uncertain_baseline", "level": "Uncertain", "detected": False,
                    "onset": "None", "detectedAt": "None", "signals": signal_rows,
                    "summary": "Readings were already rising at the start of the window, so degradation cannot be "
                               "ruled out. Calibrate a healthy reference for this machine."}
        return {**base, "status": "unverified", "level": "Unverified", "detected": False,
                "onset": "None", "detectedAt": "None", "signals": signal_rows,
                "summary": f"No change in {names} within this window. Without a calibrated healthy reference, "
                           "degradation that began before the window cannot be ruled out."}

    first = min(alarmed, key=lambda scan: scan["alarm"])
    onset_index = min(scan["onset"] for scan in alarmed)
    impaired = len(alarmed) == len(scans) and len(scans) > 1 or any(scan["recentShift"] >= config.impaired_z for scan in alarmed)
    level = "Impaired" if impaired else "Watch"
    names = " and ".join(scan["signal"].label.lower() for scan in sorted(alarmed, key=lambda scan: scan["alarm"]))
    lead = max(alarmed, key=lambda scan: scan["recentShift"])
    shift = lead["recentShift"] * lead["sigma"]
    versus = "healthy reference" if reference is not None else "window baseline"
    return {
        **base, "status": "degrading", "level": level, "detected": True,
        "onsetIndex": onset_index, "alarmIndex": first["alarm"],
        "onset": _label(rows[onset_index]), "detectedAt": _label(rows[first["alarm"]]),
        "signals": signal_rows,
        "summary": f"Sustained {names} rise since {_label(rows[onset_index])} (+{shift:.2f} {lead['signal'].unit} vs {versus}).",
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
