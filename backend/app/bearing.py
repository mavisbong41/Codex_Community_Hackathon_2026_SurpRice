"""Real measured bearing data: validation, vibration features and RUL inference (XJTU-SY test rig).

Source: XJTU-SY rolling element bearing accelerated life tests (Lei et al., J. Mech. Eng. 2019,
DOI 10.3901/JME.2019.16.001; Wang et al., IEEE Trans. Reliability 2020, DOI 10.1109/TR.2018.2882682).
Two PCB 352C33 accelerometers (horizontal, vertical) on LDK UER204 bearings; 25.6 kHz, 32,768 samples
(1.28 s) recorded once per minute; values in g. A test stops when the maximum amplitude on either axis
exceeds 10x the maximum amplitude observed during normal operation.

RUL here is **remaining minutes of the accelerated laboratory test at the bearing's own test condition**
(unit ``accelerated_test_minutes``). It is not factory operating time and is never converted to hours.
Only vibration is measured: temperature, load, speed and energy are unavailable for these assets.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

SAMPLING_HZ = 25_600
SAMPLES_PER_RECORD = 32_768
RECORD_INTERVAL_MINUTES = 1
UNIT = "g"
CHANNELS = ("horizontal", "vertical")
RUL_UNIT = "accelerated_test_minutes"
RUL_BASIS = "xjtu_sy_bearing"
BASELINE_RECORDS = 10
BANDS_HZ = ((0, 1_000), (1_000, 3_000), (3_000, 6_000), (6_000, 12_800))
OPERATING_CONDITIONS = {
    1: {"rpm": 2100, "shaftHz": 35.0, "radialLoadKN": 12.0},
    2: {"rpm": 2250, "shaftHz": 37.5, "radialLoadKN": 11.0},
    3: {"rpm": 2400, "shaftHz": 40.0, "radialLoadKN": 10.0},
}
MEASURED_CHANNELS = {"vibration_horizontal": "g", "vibration_vertical": "g"}
UNAVAILABLE_CHANNELS = ("temp", "load", "speed", "energy")


class IncompatibleMeasurement(ValueError):
    """Raised instead of converting or accepting data that does not match the bearing profile."""


@dataclass(frozen=True)
class Measurement:
    sequence: int  # 1-based recording index; one recording per minute on the XJTU-SY rig
    horizontal: np.ndarray
    vertical: np.ndarray

    @property
    def elapsed_minutes(self) -> int:
        return (self.sequence - 1) * RECORD_INTERVAL_MINUTES


def validate_measurement(sequence, horizontal, vertical, sampling_rate_hz, unit,
                         expected_samples: int = SAMPLES_PER_RECORD) -> Measurement:
    if unit != UNIT:
        raise IncompatibleMeasurement(f"unit must be '{UNIT}' (acceleration); got '{unit}'. No unit conversion is applied.")
    if sampling_rate_hz != SAMPLING_HZ:
        raise IncompatibleMeasurement(f"sampling rate must be {SAMPLING_HZ} Hz; got {sampling_rate_hz}. Resampling is not applied.")
    if not isinstance(sequence, int) or isinstance(sequence, bool) or sequence < 1:
        raise IncompatibleMeasurement("sequence must be a positive integer recording index")
    arrays = []
    for name, values in (("horizontal", horizontal), ("vertical", vertical)):
        try:
            array = np.asarray(values, dtype=float)
        except (TypeError, ValueError):
            raise IncompatibleMeasurement(f"{name} channel must be numeric") from None
        if array.ndim != 1 or array.size != expected_samples:
            raise IncompatibleMeasurement(f"{name} channel must have exactly {expected_samples} samples; got {array.size}")
        if not np.isfinite(array).all():
            raise IncompatibleMeasurement(f"{name} channel contains non-finite values")
        if np.ptp(array) == 0:
            raise IncompatibleMeasurement(f"{name} channel is constant; sensor disconnected?")
        arrays.append(array)
    return Measurement(sequence, arrays[0], arrays[1])


def read_xjtu_csv(path) -> tuple[np.ndarray, np.ndarray]:
    """Read one XJTU-SY recording: a header row, then horizontal and vertical columns in g."""
    data = np.loadtxt(path, delimiter=",", skiprows=1, dtype=float)
    if data.ndim != 2 or data.shape[1] != 2:
        raise IncompatibleMeasurement(f"{path}: expected two columns (horizontal, vertical)")
    return data[:, 0], data[:, 1]


def parse_xjtu_csv_bytes(body: bytes) -> tuple[np.ndarray, np.ndarray]:
    """Parse an uploaded XJTU-SY-format CSV (header + two numeric columns). Values are kept as recorded."""
    import io

    try:
        text = body.decode("utf-8")
    except UnicodeDecodeError:
        raise IncompatibleMeasurement("CSV must be UTF-8 text") from None
    lines = text.strip().splitlines()
    if len(lines) < 2:
        raise IncompatibleMeasurement("CSV needs a header row and data rows")
    try:
        data = np.loadtxt(io.StringIO("\n".join(lines[1:])), delimiter=",", dtype=float, ndmin=2)
    except ValueError:
        raise IncompatibleMeasurement("CSV data rows must be two numeric columns: horizontal,vertical") from None
    if data.shape[1] != 2:
        raise IncompatibleMeasurement("CSV must have exactly two columns: horizontal,vertical")
    return data[:, 0], data[:, 1]


def _channel_features(signal: np.ndarray) -> dict:
    centered = signal - signal.mean()
    std = float(centered.std())
    rms = float(math.sqrt(float(np.mean(signal ** 2))))
    peak = float(np.max(np.abs(signal)))
    z = centered / std if std > 0 else centered
    spectrum = np.abs(np.fft.rfft(centered)) ** 2
    freqs = np.fft.rfftfreq(signal.size, d=1.0 / SAMPLING_HZ)
    total = float(spectrum.sum()) or 1.0
    features = {
        "rms": rms, "std": std, "peak": peak,
        "kurtosis": float(np.mean(z ** 4)), "skewness": float(np.mean(z ** 3)),
        "crest": peak / rms if rms > 0 else 0.0,
        "centroid_hz": float((freqs * spectrum).sum() / total),
    }
    for low, high in BANDS_HZ:
        mask = (freqs >= low) & (freqs < high)
        features[f"band_{low}_{high}"] = float(spectrum[mask].sum() / total)
    return features


def record_features(measurement: Measurement) -> dict:
    """Per-recording features (the documented preprocessing). Raw waveforms are not stored."""
    out = {"sequence": measurement.sequence, "elapsedMinutes": measurement.elapsed_minutes}
    for name, signal in (("h", measurement.horizontal), ("v", measurement.vertical)):
        for key, value in _channel_features(signal).items():
            out[f"{name}_{key}"] = round(value, 6)
    return out


MODEL_FEATURES = [
    "h_rms_ratio", "v_rms_ratio", "h_kurtosis", "v_kurtosis", "h_crest", "v_crest",
    "h_centroid_ratio", "v_centroid_ratio", "h_band_high", "v_band_high",
    "h_rms_ratio_mean10", "v_rms_ratio_mean10", "h_rms_ratio_max", "v_rms_ratio_max",
    "log_rms_slope30", "elapsed_minutes",
]


def model_vector(history: list[dict]) -> dict | None:
    """Model inputs at the latest recording, using only recordings up to and including it.

    Ratios are relative to the bearing's own first BASELINE_RECORDS recordings (available at inference
    time). Returns None while fewer than BASELINE_RECORDS recordings exist.
    """
    rows = sorted(history, key=lambda row: row["sequence"])
    if len(rows) < BASELINE_RECORDS:
        return None
    base = rows[:BASELINE_RECORDS]
    current = rows[-1]

    def base_median(key):
        return float(np.median([row[key] for row in base])) or 1e-9

    h_rms0, v_rms0 = base_median("h_rms"), base_median("v_rms")
    h_c0, v_c0 = base_median("h_centroid_hz"), base_median("v_centroid_hz")
    h_ratio = np.array([row["h_rms"] / h_rms0 for row in rows])
    v_ratio = np.array([row["v_rms"] / v_rms0 for row in rows])
    tail = np.log(np.maximum(np.maximum(h_ratio, v_ratio)[-30:], 1e-9))
    slope = float(np.polyfit(np.arange(tail.size), tail, 1)[0]) if tail.size >= 3 else 0.0
    return {
        "h_rms_ratio": float(h_ratio[-1]), "v_rms_ratio": float(v_ratio[-1]),
        "h_kurtosis": current["h_kurtosis"], "v_kurtosis": current["v_kurtosis"],
        "h_crest": current["h_crest"], "v_crest": current["v_crest"],
        "h_centroid_ratio": current["h_centroid_hz"] / h_c0, "v_centroid_ratio": current["v_centroid_hz"] / v_c0,
        "h_band_high": current["h_band_6000_12800"], "v_band_high": current["v_band_6000_12800"],
        "h_rms_ratio_mean10": float(h_ratio[-10:].mean()), "v_rms_ratio_mean10": float(v_ratio[-10:].mean()),
        "h_rms_ratio_max": float(h_ratio.max()), "v_rms_ratio_max": float(v_ratio.max()),
        "log_rms_slope30": slope, "elapsed_minutes": float(current["elapsedMinutes"]),
    }


class AgeBaseline:
    """RUL = median training-bearing life minus elapsed minutes (a reliability-style baseline).

    Lives here (not in the training script) so a saved model unpickles in the API process.
    """

    def fit(self, x, y, lives=None):
        self.life_ = float(np.median(lives))
        return self

    def predict(self, x):
        elapsed = np.asarray(x)[:, MODEL_FEATURES.index("elapsed_minutes")]
        return np.maximum(self.life_ - elapsed, 0.0)


def health_indicator(vector: dict) -> float:
    """Current RMS relative to the bearing's own healthy baseline, worst axis."""
    return round(max(vector["h_rms_ratio"], vector["v_rms_ratio"]), 3)


# Batch 5C provisional thresholds, kept only so backend/bearing_train.py reproduces its historical report.
# Application recommendations use the held-out-evaluated warning detector instead (evidence_recommendation).
CRITICAL_HI, DUE_SOON_HI = 4.0, 2.0
CRITICAL_FRACTION, DUE_SOON_FRACTION = 0.10, 0.25


def evidence_recommendation(evidence: dict) -> dict:
    """Inspection recommendation from measured vibration evidence only; never from the RUL estimate.

    Manual inspection records are always allowed (operator-confirmed date). No failure date or deadline is
    produced.
    """
    status = evidence.get("status")
    common = {"canSchedule": True, "requiresOperatorDate": True, "basis": "vibration_warning",
              "validatedLimit": False, "rule": evidence.get("rule")}
    if status == "insufficient_data":
        return {**common, "priority": "review", "inspectionRecommended": False,
                "summary": f"Not enough recordings to establish this bearing's healthy baseline "
                           f"({BASELINE_RECORDS} needed). No warning can be assessed yet; a manual inspection can still be recorded."}
    if status == "detector_unavailable":
        return {**common, "priority": "review", "inspectionRecommended": False,
                "summary": "No evaluated warning detector is installed; run backend/bearing_warning_eval.py. "
                           "A manual inspection can still be recorded."}
    if status == "warning":
        return {**common, "priority": "dueSoon", "inspectionRecommended": True,
                "summary": (f"Provisional vibration warning since test-minute {evidence['firstAlarmMinute']}: "
                            f"{evidence['rule']} (HI now {evidence['currentHi']}x the healthy baseline). An inspection is "
                            "recommended; choose a date. This is a provisional laboratory-derived warning, not a validated "
                            "operating limit, and it does not imply a failure date.")}
    return {**common, "priority": "planned", "inspectionRecommended": False,
            "summary": (f"No vibration warning: {evidence.get('rule')} has not occurred (HI now {evidence.get('currentHi')}x "
                        "the healthy baseline). Continue monitoring; a manual inspection can still be recorded.")}


def predict(artifact: dict | None, history: list[dict], condition: int | None) -> dict:
    """RUL inference for a bearing asset from its stored feature history (no future data, no labels)."""
    common = {"rulUnit": RUL_UNIT, "rulBasis": RUL_BASIS, "records": len(history),
              "modelVersion": artifact.get("version") if artifact else None}
    if artifact is None:
        return {**common, "status": "model_unavailable", "rulValue": None,
                "summary": "No trained bearing model is installed; run backend/bearing_train.py."}
    if condition not in artifact["conditions"]:
        return {**common, "status": "unsupported", "rulValue": None,
                "summary": f"Operating condition {condition} is not covered by model {artifact['version']} "
                           f"(trained for condition(s) {artifact['conditions']})."}
    vector = model_vector(history)
    if vector is None:
        return {**common, "status": "insufficient_data", "rulValue": None,
                "summary": f"Need at least {BASELINE_RECORDS} recordings to establish this bearing's baseline; "
                           f"have {len(history)}."}
    x = np.array([[vector[name] for name in artifact["features"]]])
    estimate = max(0.0, float(artifact["model"].predict(x)[0]))
    return {
        **common, "status": "ok", "rulValue": int(round(estimate)),
        "elapsedMinutes": int(vector["elapsed_minutes"]), "healthIndicator": health_indicator(vector),
        "referenceLifeMinutes": artifact["referenceLifeMinutes"][str(condition)],
        "estimateBasis": "age" if isinstance(artifact["model"], AgeBaseline) else "vibration_features",
        "estimateKind": "statistical_lifetime_baseline" if isinstance(artifact["model"], AgeBaseline) else "learned_regression",
        "reliability": "unreliable",
        "summary": ("Statistical lifetime baseline, not a vibration-based prediction: median life of the training "
                    "bearings minus elapsed test-minutes. Held-out RUL evaluation was unreliable (see README), so this "
                    "number never sets an inspection date."
                    if isinstance(artifact["model"], AgeBaseline) else
                    "Remaining accelerated-test minutes from vibration features. Held-out RUL evaluation was unreliable, "
                    "so this number never sets an inspection date."),
    }
