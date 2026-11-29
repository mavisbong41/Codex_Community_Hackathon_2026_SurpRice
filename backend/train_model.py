from __future__ import annotations

import argparse
import hashlib
import math
import random
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app import profiles
from backend.app.ml import FEATURE_NAMES, MODEL_DIR, MODEL_PATH, MODEL_VERSION, TYPE_CODE, build_features
from backend.evaluation import evaluate, save_evaluation

DATA_DIR = ROOT / "backend" / "data"
CMAPSS_ZIP = DATA_DIR / "CMAPSSData.zip"
CMAPSS_TXT = DATA_DIR / "train_FD001.txt"
CMAPSS_MODEL_PATH = MODEL_DIR / "cmapss_fd001_regressor.joblib"
DATASET_NAME = "NASA CMAPSS FD001"
RANDOM_SEED = 17

# Synthetic rice-machinery profiles from backend/config/machine_profiles.json (order is significant:
# the legacy CMAPSS benchmark maps engine_id % 4 onto this order).
PROFILES = {
    name: {"temp": float(p["demoTelemetry"]["temp"]), "vibration": float(p["demoTelemetry"]["vib"]),
           "load": float(p["demoTelemetry"]["load"]), "energy": float(p["demoTelemetry"]["energy"]),
           "base_rul": p["baseRulHours"]}
    for name, p in profiles.machine_types().items()
}


def noisy(value: float, scale: float) -> float:
    return value + random.gauss(0, scale)


def maybe_missing(value: float, missing_rate: float = 0.035) -> float | None:
    return None if random.random() < missing_rate else value


def generate_window(machine_type: str, age_ratio: float, window: int = 48) -> list[dict]:
    profile = PROFILES[machine_type]
    rows: list[dict] = []
    degradation = max(0.0, age_ratio - 0.25) / 0.75
    nonlinear = degradation**1.7

    for i in range(window):
        local = i / max(window - 1, 1)
        wave = math.sin(i / 5.5) * 0.45
        anomaly = int(degradation > 0.62 and random.random() < 0.08 + degradation * 0.08)

        temp = noisy(profile["temp"] + wave + nonlinear * 18 + local * degradation * 4, 0.65)
        vibration = noisy(profile["vibration"] + nonlinear * 2.2 + local * degradation * 0.7, 0.11)
        load = noisy(profile["load"] + math.sin(i / 4.8) * 2.4 + degradation * 7, 1.25)
        energy = noisy(profile["energy"] + nonlinear * 3.0 + local * degradation * 0.8, 0.32)

        if random.random() < 0.025:
            vibration += random.uniform(1.0, 2.8)
        if random.random() < 0.02:
            temp += random.uniform(7.0, 15.0)

        rows.append(
            {
                "temp": maybe_missing(round(temp, 3)),
                "vibration": maybe_missing(round(max(0.05, vibration), 3)),
                "load": maybe_missing(round(max(0.0, load), 3)),
                "energy": maybe_missing(round(max(0.0, energy), 3)),
                "anomaly": anomaly,
            }
        )
    return rows


def _sensor_row_to_telemetry(values: list[float]) -> dict:
    # NASA CMAPSS sensors are anonymized. These normalized channels are mapped to
    # equivalent factory signals for the rice-mill dashboard feature pipeline.
    temp = 38 + (values[7] - 550) * 0.055
    vibration = 0.45 + abs(values[11] - 47) * 0.12
    load = 62 + (values[2] - 1580) * 0.055
    energy = 7.8 + (values[20] - 38) * 0.18
    anomaly = int(vibration > 2.8 or temp > 65)
    return {
        "temp": round(temp, 3),
        "vibration": round(max(0.05, vibration), 3),
        "load": round(max(0, load), 3),
        "energy": round(max(0, energy), 3),
        "anomaly": anomaly,
    }


def parse_cmapss(source_bytes: bytes) -> dict[int, list[tuple[int, list[float]]]]:
    """Parse a CMAPSS train/test text file into cycle-sorted (cycle, 21 sensors) rows per engine."""
    by_engine: dict[int, list[tuple[int, list[float]]]] = {}
    for line in source_bytes.decode("utf-8", errors="strict").splitlines():
        parts = line.strip().split()
        if len(parts) < 26:
            continue
        engine_id = int(float(parts[0]))
        cycle = int(float(parts[1]))
        sensors = [float(value) for value in parts[5:26]]
        by_engine.setdefault(engine_id, []).append((cycle, sensors))
    return {engine_id: sorted(rows, key=lambda item: item[0]) for engine_id, rows in by_engine.items()}


def window_features(engine_id: int, rows: list[tuple[int, list[float]]]) -> list[float]:
    """Feature vector for one window of (cycle, sensors) rows, identical for training and testing."""
    machine_types = list(PROFILES)
    machine_type = machine_types[engine_id % len(machine_types)]
    features = build_features([_sensor_row_to_telemetry(sensors) for _, sensors in rows], machine_type)
    return [float(features[name]) for name in FEATURE_NAMES]


def make_cmapss_dataset(window: int = 48) -> tuple[np.ndarray, np.ndarray, np.ndarray, str]:
    if not CMAPSS_ZIP.exists() and not CMAPSS_TXT.exists():
        raise FileNotFoundError(
            f"CMAPSS dataset not found at {CMAPSS_ZIP} or {CMAPSS_TXT}. "
            "Place the official CMAPSSData.zip there, or explicitly pass --dataset synthetic."
        )

    if CMAPSS_ZIP.exists():
        with zipfile.ZipFile(CMAPSS_ZIP) as zf:
            candidates = [name for name in zf.namelist() if name.endswith("train_FD001.txt")]
            if not candidates:
                raise ValueError("CMAPSS archive has no train_FD001.txt")
            source_bytes = zf.read(candidates[0])
    else:
        source_bytes = CMAPSS_TXT.read_bytes()
    by_engine = parse_cmapss(source_bytes)

    xs: list[list[float]] = []
    ys: list[float] = []
    groups: list[int] = []
    for engine_id, sequence in by_engine.items():
        max_cycle = sequence[-1][0]
        for idx in range(window, len(sequence) + 1, 3):
            xs.append(window_features(engine_id, sequence[idx - window : idx]))
            ys.append(max(0.0, float(max_cycle - sequence[idx - 1][0])))
            groups.append(engine_id)

    if len(xs) < 100 or len(set(groups)) < 6:
        raise ValueError("CMAPSS FD001 needs at least 100 windows from 6 engines")
    return (
        np.asarray(xs, dtype=float),
        np.asarray(ys, dtype=float),
        np.asarray(groups, dtype=int),
        "NASA CMAPSS FD001 turbofan degradation benchmark mapped to SME machine telemetry features",
    )


def make_generated_dataset(samples_per_type: int = 620) -> tuple[np.ndarray, np.ndarray, np.ndarray, str]:
    random.seed(RANDOM_SEED)
    np.random.seed(RANDOM_SEED)
    xs = []
    ys = []
    groups = []
    for machine_type, profile in PROFILES.items():
        for _ in range(samples_per_type):
            age_ratio = random.random()
            rows = generate_window(machine_type, age_ratio)
            features = build_features(rows, machine_type)
            true_rul = profile["base_rul"] * max(0.04, 1 - age_ratio)
            true_rul -= max(0, features["recent_anomalies"] - 1) * 7
            true_rul -= max(0, features["vibration_slope"]) * 18
            true_rul += random.gauss(0, 8)
            xs.append([float(features[name]) for name in FEATURE_NAMES])
            ys.append(max(12.0, true_rul))
            groups.append(len(groups))  # Each generated window is an independent simulated asset.
    return (
        np.asarray(xs, dtype=float),
        np.asarray(ys, dtype=float),
        np.asarray(groups, dtype=int),
        "Generated noisy SME rice machinery degradation benchmark with missing values and outlier spikes",
    )


def split_by_engine(x: np.ndarray, y: np.ndarray, groups: np.ndarray):
    from sklearn.model_selection import GroupShuffleSplit

    if len(x) != len(y) or len(x) != len(groups):
        raise ValueError("Features, labels, and engine IDs must have equal lengths")
    if len(np.unique(groups)) < 3:
        raise ValueError("At least 3 distinct engines are required for a grouped split")
    splitter = GroupShuffleSplit(n_splits=1, test_size=0.22, random_state=RANDOM_SEED)
    train_idx, test_idx = next(splitter.split(x, y, groups))
    if not set(groups[train_idx]).isdisjoint(set(groups[test_idx])):
        raise AssertionError("Engine IDs overlap between training and test sets")
    return train_idx, test_idx


def train(dataset: str = "cmapss") -> dict:
    try:
        import joblib
    except ImportError as exc:
        raise SystemExit(
            "Training requires scikit-learn and joblib. Run: py -m pip install -r backend\\requirements.txt"
        ) from exc

    if dataset == "cmapss":
        x, y, groups, dataset_name = make_cmapss_dataset()
    elif dataset == "synthetic":
        x, y, groups, dataset_name = make_generated_dataset()
    else:
        raise ValueError(f"Unknown dataset: {dataset}")
    if dataset == "cmapss":
        if CMAPSS_ZIP.exists():
            with zipfile.ZipFile(CMAPSS_ZIP) as zf:
                member = next(name for name in zf.namelist() if name.endswith("train_FD001.txt"))
                source_bytes = zf.read(member)
        else:
            source_bytes = CMAPSS_TXT.read_bytes()
    else:
        source_bytes = Path(__file__).read_bytes()
    source_sha256 = hashlib.sha256(source_bytes).hexdigest()
    target_unit = "cycles" if dataset == "cmapss" else "simulated_hours"
    model, report, train_val_idx, test_idx, preds = evaluate(
        x, y, groups, dataset_name, target_unit, source_sha256
    )
    report["sourceUrl"] = (
        "https://data.nasa.gov/docs/legacy/CMAPSSData.zip" if dataset == "cmapss" and CMAPSS_ZIP.exists()
        else "https://github.com/DemetraAS/C-MAPSS/blob/main/train_FD001.txt" if dataset == "cmapss"
        else "generated locally by backend/train_model.py"
    )
    report["windowCycles"] = 48 if dataset == "cmapss" else None
    report["windowStrideCycles"] = 3 if dataset == "cmapss" else None
    report["features"] = FEATURE_NAMES
    if dataset == "cmapss":
        report["limitation"] = (
            "FD001 is simulated turbofan data, not rice-factory telemetry. Its anonymized sensors are "
            "mapped to illustrative factory-style channels; RUL is measured in cycles, not hours. "
            "The 100 FD001 training trajectories are split internally; the official FD001 test trajectories "
            "are not used. This model is saved separately and is not loaded by the current dashboard API."
        )
    else:
        report["limitation"] = (
            "Each generated window is an independent simulated sample, not a real engine or factory asset. "
            "The group counts in this report refer to those independent generated windows. "
            "Its metrics are demo-only and do not establish real-world RUL accuracy."
        )
    result = report["comparison"]["GradientBoostingRegressor"]["test"]
    metric_suffix = "Cycles" if dataset == "cmapss" else "Hours"
    metrics = {f"mae{metric_suffix}": result["mae"], f"rmse{metric_suffix}": result["rmse"], "r2": result["r2"]}
    output_dir = ROOT / "backend" / "reports" / ("FD001" if dataset == "cmapss" else "synthetic")
    save_evaluation(report, y[test_idx], preds, output_dir)
    model_path = CMAPSS_MODEL_PATH if dataset == "cmapss" else MODEL_PATH
    artifact = {
        "version": MODEL_VERSION,
        "model": model,
        "featureNames": FEATURE_NAMES,
        "featureImportances": model.feature_importances_.tolist(),
        "featureMeans": {name: float(x[train_val_idx, i].mean()) for i, name in enumerate(FEATURE_NAMES)},
        "metrics": metrics,
        "dataset": dataset_name,
        "targetUnit": target_unit,
        "evaluation": report,
        "trainedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "typeCode": TYPE_CODE,
    }
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(artifact, model_path)
    return artifact


def main() -> None:
    parser = argparse.ArgumentParser(description="Train a RUL model on CMAPSS FD001 or explicitly selected synthetic data.")
    parser.add_argument("--dataset", choices=("cmapss", "synthetic"), default="cmapss")
    args = parser.parse_args()
    artifact = train(dataset=args.dataset)
    metrics = artifact["metrics"]
    unit = artifact["targetUnit"]
    path = CMAPSS_MODEL_PATH if args.dataset == "cmapss" else MODEL_PATH
    metric_suffix = "Cycles" if args.dataset == "cmapss" else "Hours"
    print(
        "Trained "
        f"{artifact['version']} -> {path} "
        f"(MAE {metrics[f'mae{metric_suffix}']:.1f} {unit}, "
        f"RMSE {metrics[f'rmse{metric_suffix}']:.1f} {unit}, R2 {metrics['r2']:.2f})"
    )


if __name__ == "__main__":
    main()
