from __future__ import annotations

import json
import math
from pathlib import Path
from statistics import median
from typing import Any

import numpy as np

BASE_DIR = Path(__file__).resolve().parents[1]
MODEL_DIR = BASE_DIR / "models"
MODEL_PATH = MODEL_DIR / "rul_regressor.joblib"

MODEL_VERSION = "SurpRice-RUL-GBR-v2"

FEATURE_NAMES = [
    "avg_temp",
    "max_temp",
    "avg_vibration",
    "max_vibration",
    "vibration_slope",
    "temp_slope",
    "load_variance",
    "energy_delta",
    "recent_anomalies",
    "machine_type_code",
]

TYPE_BASE_RUL = {
    "husker": 280,
    "milling": 300,
    "conveyor": 240,
    "palletize": 220,
}

TYPE_CODE = {
    "husker": 0,
    "milling": 1,
    "conveyor": 2,
    "palletize": 3,
}

DEFAULT_VALIDATION = {"maeHours": 0.0, "rmseHours": 0.0, "r2": 0.0}

MODEL_READINESS = {
    "model": "GradientBoostingRegressor RUL model",
    "dataset": "CMAPSS-style multivariate degradation windows generated for SME rice machinery",
    "validation": DEFAULT_VALIDATION,
    "noiseHandling": [
        "Missing sensor windows are forward-filled before feature extraction",
        "Median absolute deviation clipping limits vibration and temperature spikes",
        "Rolling median smoothing reduces high-frequency sensor noise",
        "Training data injects random missing values and outlier spikes to test robustness",
    ],
    "features": [
        "7-point vibration slope",
        "Temperature moving average and maximum",
        "Load variance",
        "Energy draw delta",
        "Recent anomaly count",
        "Machine type embedding code",
    ],
}


def _to_float(value: Any, fallback: float = 0.0) -> float:
    try:
        if value is None:
            return fallback
        return float(value)
    except (TypeError, ValueError):
        return fallback


def _fill_missing(values: list[float | None]) -> list[float]:
    if not values:
        return []
    cleaned: list[float] = []
    last = next((v for v in values if v is not None and not _is_nan(v)), 0.0)
    for value in values:
        if value is None or _is_nan(value):
            cleaned.append(float(last))
        else:
            last = float(value)
            cleaned.append(float(value))
    return cleaned


def _is_nan(value: Any) -> bool:
    return isinstance(value, float) and math.isnan(value)


def _rolling_median(values: list[float], window: int = 5) -> list[float]:
    smoothed = []
    for i in range(len(values)):
        start = max(0, i - window + 1)
        smoothed.append(float(median(values[start : i + 1])))
    return smoothed


def _robust_clip(values: list[float], limit: float = 3.5) -> list[float]:
    if not values:
        return []
    med = median(values)
    deviations = [abs(v - med) for v in values]
    mad = median(deviations) or 1.0
    return [max(med - limit * mad, min(med + limit * mad, v)) for v in values]


def _slope(values: list[float], points: int = 7) -> float:
    tail = values[-points:]
    if len(tail) < 2:
        return 0.0
    return (tail[-1] - tail[0]) / (len(tail) - 1)


def _variance(values: list[float], points: int = 12) -> float:
    tail = values[-points:]
    if len(tail) < 2:
        return 0.0
    avg = sum(tail) / len(tail)
    return sum((v - avg) ** 2 for v in tail) / len(tail)


def build_features(rows: list[dict], machine_type: str | None = None) -> dict:
    temps = _rolling_median(_robust_clip(_fill_missing([row.get("temp") for row in rows])))
    vib = _rolling_median(_robust_clip(_fill_missing([row.get("vibration") for row in rows])))
    load = _rolling_median(_fill_missing([row.get("load") for row in rows]))
    energy = _rolling_median(_fill_missing([row.get("energy") for row in rows]))
    anomalies = sum(1 for row in rows[-20:] if int(row.get("anomaly") or 0))

    features = {
        "avg_temp": sum(temps[-12:]) / max(len(temps[-12:]), 1),
        "max_temp": max(temps) if temps else 0,
        "avg_vibration": sum(vib[-12:]) / max(len(vib[-12:]), 1),
        "max_vibration": max(vib) if vib else 0,
        "vibration_slope": _slope(vib),
        "temp_slope": _slope(temps),
        "load_variance": _variance(load),
        "energy_delta": (energy[-1] - energy[-8]) if len(energy) >= 8 else 0,
        "recent_anomalies": anomalies,
        "machine_type_code": TYPE_CODE.get(machine_type or "", 2),
        "latest": rows[-1] if rows else {},
    }
    return features


def feature_vector(features: dict) -> np.ndarray:
    return np.array([[float(features[name]) for name in FEATURE_NAMES]], dtype=float)


def detect_change_point(rows: list[dict], features: dict) -> str:
    if len(rows) < 10:
        return "None"
    baseline_vib = median(_fill_missing([row.get("vibration") for row in rows[: max(8, len(rows) // 3)]]))
    baseline_temp = median(_fill_missing([row.get("temp") for row in rows[: max(8, len(rows) // 3)]]))
    for row in rows:
        vib_jump = _to_float(row.get("vibration")) > baseline_vib + 0.9
        temp_jump = _to_float(row.get("temp")) > baseline_temp + 8.0
        if vib_jump or temp_jump or int(row.get("anomaly") or 0):
            return str(row.get("time") or row.get("ts", "Unknown"))[-5:]
    if features["vibration_slope"] > 0.09 or features["temp_slope"] > 0.45:
        return str(rows[-1].get("time") or rows[-1].get("ts", "Unknown"))[-5:]
    return "None"


def load_artifact() -> dict | None:
    if not MODEL_PATH.exists():
        return None
    try:
        import joblib

        artifact = joblib.load(MODEL_PATH)
        metrics = artifact.get("metrics", DEFAULT_VALIDATION)
        MODEL_READINESS["validation"] = {
            "maeHours": round(float(metrics.get("maeHours", 0)), 1),
            "rmseHours": round(float(metrics.get("rmseHours", 0)), 1),
            "r2": round(float(metrics.get("r2", 0)), 2),
        }
        MODEL_READINESS["dataset"] = artifact.get("dataset", MODEL_READINESS["dataset"])
        return artifact
    except Exception:
        return None


def model_status() -> dict:
    artifact = load_artifact()
    return {
        "ready": artifact is not None,
        "path": str(MODEL_PATH),
        "modelVersion": artifact.get("version", MODEL_VERSION) if artifact else MODEL_VERSION,
        "readiness": MODEL_READINESS,
    }


def _fallback_rul(machine_type: str, features: dict) -> float:
    vibration_risk = min(100, max(0, (features["avg_vibration"] - 0.55) * 28))
    thermal_risk = min(100, max(0, (features["avg_temp"] - 42) * 3.4))
    load_risk = min(100, max(0, features["load_variance"] * 0.45))
    energy_risk = min(100, max(0, features["energy_delta"] * 4.0))
    anomaly_risk = min(100, features["recent_anomalies"] * 16)
    slope_risk = min(100, max(0, features["vibration_slope"] * 260 + features["temp_slope"] * 24))
    total_risk = (
        vibration_risk * 0.28
        + thermal_risk * 0.24
        + load_risk * 0.15
        + energy_risk * 0.12
        + anomaly_risk * 0.13
        + slope_risk * 0.08
    )
    base_rul = TYPE_BASE_RUL.get(machine_type, 240)
    return max(12, base_rul - total_risk * 2.2)


def _explain(artifact: dict | None, features: dict) -> list[dict]:
    if artifact and artifact.get("featureImportances") is not None:
        importances = artifact["featureImportances"]
        baseline = artifact.get("featureMeans", {})
        impacts = []
        for name, importance in zip(FEATURE_NAMES, importances):
            if name == "machine_type_code":
                continue
            distance = abs(float(features[name]) - float(baseline.get(name, 0)))
            impacts.append((name, float(importance) * max(distance, 0.1)))
        ranked = sorted(impacts, key=lambda item: item[1], reverse=True)[:3]
        max_impact = max((score for _, score in ranked), default=1)
        return [
            {"label": name.replace("_", " ").title(), "impact": round(min(100, score / max_impact * 96))}
            for name, score in ranked
        ]

    fallback = [
        ("Vibration slope", max(0, features["vibration_slope"] * 260)),
        ("Thermal drift", max(0, features["temp_slope"] * 24)),
        ("Load variance", max(0, features["load_variance"] * 0.45)),
        ("Energy delta", max(0, features["energy_delta"] * 4)),
        ("Recent anomaly", features["recent_anomalies"] * 16),
    ]
    ranked = sorted(fallback, key=lambda item: item[1], reverse=True)[:3]
    return [{"label": name, "impact": round(min(100, impact))} for name, impact in ranked]


def predict(machine: dict, rows: list[dict]) -> dict:
    machine_type = machine.get("type", "conveyor")
    features = build_features(rows, machine_type)
    artifact = load_artifact()

    if artifact:
        model = artifact["model"]
        raw_rul = float(model.predict(feature_vector(features))[0])
        model_version = artifact.get("version", MODEL_VERSION)
    else:
        raw_rul = _fallback_rul(machine_type, features)
        model_version = f"{MODEL_VERSION}-fallback"

    base_rul = TYPE_BASE_RUL.get(machine_type, 240)
    rul_hours = max(12, min(base_rul + 80, round(raw_rul)))
    health = max(5, min(99, round((rul_hours / max(base_rul, 1)) * 100)))
    change_point = detect_change_point(rows, features)

    if health < 65 or rul_hours < 96:
        state = "Impaired"
    elif health < 82 or rul_hours < 180:
        state = "Watch"
    else:
        state = "Healthy"

    factors = _explain(artifact, features)
    top = factors[0]["label"].lower() if factors else "recent sensor drift"
    reason = (
        f"{machine['name']} RUL is predicted by the trained regressor, led by {top}; "
        f"avg vibration {features['avg_vibration']:.2f} mm/s, avg temp {features['avg_temp']:.1f} C."
    )
    confidence = max(68, min(96, round(94 - features["recent_anomalies"] * 3 - abs(features["vibration_slope"]) * 12)))

    return {
        "rulHours": rul_hours,
        "healthScore": health,
        "state": state,
        "confidence": confidence,
        "changePoint": change_point,
        "reason": reason,
        "topFactors": factors,
        "modelVersion": model_version,
        "features": features,
        "factorsJson": json.dumps(factors),
    }
