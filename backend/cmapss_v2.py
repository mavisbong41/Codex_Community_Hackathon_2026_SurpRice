"""CMAPSS RUL model v2: corrected features, truncated engine-disjoint validation, robustness experiments.

Usage:
    py backend/cmapss_v2.py select       # CV model selection on 80 engines + one untouched 20-engine holdout
    py backend/cmapss_v2.py robustness   # perturbation and transfer experiments for the selected config

Design (fixed before results were seen):
- Features: the factory-mapped channel features used since Batch 1 WITHOUT ``machine_type_code`` (it was
  ``engine_id % 4`` and has no physical meaning for turbofans). Optional extra set: per raw sensor, the
  mean of the last 10 cycles and the least-squares slope over the window. Sensors that are constant in the
  fitting data are dropped inside each fit. Missing values propagate as NaN and are median-imputed by a
  fitted imputer, so corrupted inputs never silently become fixed constants.
- Inference-like validation: each validation engine is truncated at TRUNCATIONS_PER_ENGINE random cycles
  (uniform between MIN_HISTORY and its last cycle). The model sees only cycles up to the truncation point
  (at most WINDOW of them) and is scored against the true remaining cycles, uncapped.
- Partitions: OUTER_HOLDOUT_ENGINES training engines are set aside (seeded) before any selection and are
  scored exactly once with the selected configuration. Selection uses GroupKFold over the other engines.
- Selection criterion: lowest mean fold RMSE on truncated validation points. Official FD001 test labels
  are never used here; the FD001 test was already observed in Batch 5A, so any later FD001 test score is
  exploratory only. FD002-FD004 test sets are used only as transfer checks (different operating conditions
  or fault modes), never for selection.
"""

from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import math
import sys
import time
import zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sklearn.base import clone  # noqa: E402
from sklearn.ensemble import GradientBoostingRegressor  # noqa: E402
from sklearn.impute import SimpleImputer  # noqa: E402
from sklearn.linear_model import Ridge  # noqa: E402
from sklearn.model_selection import GroupKFold, GroupShuffleSplit  # noqa: E402
from sklearn.pipeline import make_pipeline  # noqa: E402
from sklearn.preprocessing import StandardScaler  # noqa: E402

from backend.app.ml import FEATURE_NAMES, build_features  # noqa: E402
from backend.benchmark_fd001 import DEFAULT_DATA, _find_member, nasa_score  # noqa: E402
from backend.evaluation import scores  # noqa: E402
from backend.train_model import parse_cmapss  # noqa: E402

SEED = 23
WINDOW = 48
MIN_HISTORY = 30
STRIDE = 3
TRUNCATIONS_PER_ENGINE = 5
OUTER_HOLDOUT_ENGINES = 20
FOLDS = 5
RAW_TAIL = 10
REPORT_DIR = ROOT / "backend" / "reports" / "FD001_v2"
MODEL_PATH = ROOT / "backend" / "models" / "cmapss_fd001_v2.joblib"
FACTORY_FEATURES = [name for name in FEATURE_NAMES if name != "machine_type_code"]
RAW_FEATURES = [f"s{i + 1}_{kind}" for i in range(21) for kind in ("tail_mean", "slope")]
CAPS = (None, 100, 115, 125, 135, 150)
FEATURE_SETS = ("factory", "factory+raw")
MODELS = {
    "Ridge(alpha=1)": lambda: Ridge(alpha=1.0),
    "Ridge(alpha=10)": lambda: Ridge(alpha=10.0),
    "GBR(depth=3,n=200)": lambda: GradientBoostingRegressor(n_estimators=200, learning_rate=0.05, max_depth=3, random_state=SEED),
    "GBR(depth=2,n=400)": lambda: GradientBoostingRegressor(n_estimators=400, learning_rate=0.05, max_depth=2, random_state=SEED),
}


# ---------------------------------------------------------------- features
def map_row(sensors: list[float]) -> dict:
    """Batch 1 factory-channel mapping, but a missing source sensor yields a missing channel (None)."""
    def ok(i):
        return sensors[i] is not None and not math.isnan(sensors[i])
    temp = 38 + (sensors[7] - 550) * 0.055 if ok(7) else None
    vibration = max(0.05, 0.45 + abs(sensors[11] - 47) * 0.12) if ok(11) else None
    load = max(0.0, 62 + (sensors[2] - 1580) * 0.055) if ok(2) else None
    energy = max(0.0, 7.8 + (sensors[20] - 38) * 0.18) if ok(20) else None
    anomaly = int((vibration or 0) > 2.8 or (temp or 0) > 65)
    return {"temp": temp, "vibration": vibration, "load": load, "energy": energy, "anomaly": anomaly}


def _nan_slope(values: np.ndarray) -> float:
    mask = ~np.isnan(values)
    if mask.sum() < 2:
        return float("nan")
    t = np.arange(len(values))[mask]
    return float(np.polyfit(t, values[mask], 1)[0])


def window_vector(rows: list[tuple[int, list[float]]]) -> np.ndarray:
    """All candidate features for one history window (factory features first, then raw features)."""
    telemetry = [map_row(sensors) for _, sensors in rows]
    factory = build_features(telemetry)
    matrix = np.array([[np.nan if v is None else v for v in sensors] for _, sensors in rows], dtype=float)
    raw = []
    for i in range(21):
        column = matrix[:, i]
        tail = column[-RAW_TAIL:]
        raw.append(float(np.nanmean(tail)) if (~np.isnan(tail)).any() else float("nan"))
        raw.append(_nan_slope(column))
    return np.array([float(factory[name]) for name in FACTORY_FEATURES] + raw, dtype=float)


def history(sequence, cut: int, max_len: int = WINDOW):
    """Rows observed up to and including the cut-th cycle, at most ``max_len`` of them."""
    return sequence[max(0, cut - max_len):cut]


def training_windows(trajectories: dict, engines) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    xs, ys, gs = [], [], []
    for engine in engines:
        seq = trajectories[engine]
        for cut in range(MIN_HISTORY, len(seq) + 1, STRIDE):
            xs.append(window_vector(history(seq, cut)))
            ys.append(float(len(seq) - cut))
            gs.append(engine)
    return np.array(xs), np.array(ys), np.array(gs)


def truncation_points(trajectories: dict, engines, seed: int = SEED) -> list[tuple[int, int, int]]:
    """(engine, cut, true RUL) inference-like points; deterministic per engine."""
    points = []
    for engine in engines:
        life = len(trajectories[engine])
        rng = np.random.default_rng([seed, int(engine)])
        for cut in sorted(rng.integers(MIN_HISTORY, life + 1, size=TRUNCATIONS_PER_ENGINE)):
            points.append((int(engine), int(cut), int(life - cut)))
    return points


def point_matrix(trajectories: dict, points, transform=None, max_len: int = WINDOW) -> np.ndarray:
    rows = []
    for engine, cut, _ in points:
        window = history(trajectories[engine], cut, max_len)
        if transform is not None:
            window = transform(engine, cut, window)
        rows.append(window_vector(window))
    return np.array(rows)


# ---------------------------------------------------------------- models
def feature_columns(feature_set: str) -> np.ndarray:
    n_factory = len(FACTORY_FEATURES)
    if feature_set == "factory":
        return np.arange(n_factory)
    return np.arange(n_factory + len(RAW_FEATURES))


class ConfiguredModel:
    """Column selection, constant-column removal, median imputation, (scaling for Ridge), capped target."""

    def __init__(self, feature_set: str, model_name: str, cap: int | None):
        self.feature_set, self.model_name, self.cap = feature_set, model_name, cap

    def fit(self, x: np.ndarray, y: np.ndarray):
        cols = feature_columns(self.feature_set)
        data = x[:, cols]
        spread = np.nanstd(data, axis=0)
        self.columns_ = cols[np.nan_to_num(spread) > 1e-8]
        steps = [SimpleImputer(strategy="median")]
        if self.model_name.startswith("Ridge"):
            steps.append(StandardScaler())
        self.pipeline_ = make_pipeline(*steps, MODELS[self.model_name]())
        target = y if self.cap is None else np.minimum(y, self.cap)
        self.pipeline_.fit(x[:, self.columns_], target)
        return self

    def predict(self, x: np.ndarray) -> np.ndarray:
        return self.pipeline_.predict(x[:, self.columns_])

    def describe(self) -> dict:
        return {"featureSet": self.feature_set, "model": self.model_name, "cap": self.cap}


def configurations():
    return [ConfiguredModel(f, m, c) for f, m, c in itertools.product(FEATURE_SETS, MODELS, CAPS)]


def partition(engines: list[int]):
    engines = np.array(sorted(engines))
    splitter = GroupShuffleSplit(n_splits=1, test_size=OUTER_HOLDOUT_ENGINES, random_state=SEED)
    inner_idx, holdout_idx = next(splitter.split(engines, groups=engines))
    return sorted(int(e) for e in engines[inner_idx]), sorted(int(e) for e in engines[holdout_idx])


def _r(metrics: dict) -> dict:
    return {k: round(float(v), 4) for k, v in metrics.items()}


def load_split(data: Path, name: str):
    text, member = _find_member(data, name)
    return parse_cmapss(text), member, hashlib.sha256(text).hexdigest()


def load_labels(data: Path, name: str) -> list[int]:
    text, _ = _find_member(data, name)
    return [int(float(line.split()[0])) for line in text.decode().splitlines() if line.strip()]


# ---------------------------------------------------------------- selection
def select(data: Path = DEFAULT_DATA) -> dict:
    import joblib

    started = time.time()
    trajectories, member, sha = load_split(data, "train_FD001.txt")
    inner, holdout = partition(list(trajectories))
    x, y, groups = training_windows(trajectories, inner)
    folds = list(GroupKFold(n_splits=FOLDS).split(x, y, groups))
    fold_points, fold_x = [], []
    for _, val_idx in folds:
        val_engines = sorted(set(groups[val_idx].tolist()))
        pts = truncation_points(trajectories, val_engines)
        fold_points.append(pts)
        fold_x.append(point_matrix(trajectories, pts))

    results = []
    for config in configurations():
        fold_rmse, fold_mae = [], []
        for (train_idx, _), pts, xv in zip(folds, fold_points, fold_x):
            model = clone_config(config).fit(x[train_idx], y[train_idx])
            truth = np.array([p[2] for p in pts], dtype=float)
            m = scores(truth, model.predict(xv))
            fold_rmse.append(m["rmse"])
            fold_mae.append(m["mae"])
        results.append({**config.describe(), "cvRmse": round(float(np.mean(fold_rmse)), 3),
                        "cvRmseStd": round(float(np.std(fold_rmse)), 3), "cvMae": round(float(np.mean(fold_mae)), 3)})
        print(f"{config.describe()} cvRMSE {results[-1]['cvRmse']:.2f} cvMAE {results[-1]['cvMae']:.2f}", flush=True)
    results.sort(key=lambda r: r["cvRmse"])
    best = results[0]
    chosen = ConfiguredModel(best["featureSet"], best["model"], best["cap"])

    # Untouched holdout: fit on all inner engines, score once.
    final_inner = clone_config(chosen).fit(x, y)
    hold_pts = truncation_points(trajectories, holdout)
    hold_x = point_matrix(trajectories, hold_pts)
    hold_truth = np.array([p[2] for p in hold_pts], dtype=float)
    hold_pred = final_inner.predict(hold_x)
    reference = clone_config(ConfiguredModel("factory", "GBR(depth=3,n=200)", None)).fit(x, y)
    batch1_like = reference.predict(hold_x)

    # Final model on all 100 training engines (holdout included only after it has been scored).
    x_all, y_all, _ = training_windows(trajectories, sorted(trajectories))
    final = clone_config(chosen).fit(x_all, y_all)
    report = {
        "design": __doc__.split("Design (fixed before results were seen):")[1].strip(),
        "source": {"file": member, "sha256": sha},
        "seed": SEED, "window": WINDOW, "minHistory": MIN_HISTORY, "truncationsPerEngine": TRUNCATIONS_PER_ENGINE,
        "innerEngines": len(inner), "holdoutEngines": holdout, "folds": FOLDS,
        "trainingWindowsInner": int(len(y)), "trainingWindowsAll": int(len(y_all)),
        "configurationsCompared": len(results), "selected": best, "ranking": results,
        "untouchedHoldout": {
            "points": len(hold_pts), "engines": len(holdout),
            "trueRulRange": [int(hold_truth.min()), int(hold_truth.max())],
            "selected": {**_r(scores(hold_truth, hold_pred)), "nasaScore": round(nasa_score(hold_truth, hold_pred), 1)},
            "referenceFactoryGbrUncapped": {**_r(scores(hold_truth, batch1_like)),
                                            "nasaScore": round(nasa_score(hold_truth, batch1_like), 1),
                                            "note": "Not selected; shown for comparison with the Batch 1 style model."},
        },
        "featureCorrection": "machine_type_code (engine_id % 4) removed from all CMAPSS v2 features.",
        "runtimeSeconds": round(time.time() - started, 1),
    }
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    (REPORT_DIR / "selection.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    joblib.dump({"model": final, "config": chosen.describe(), "targetUnit": "cycles", "version": "cmapss-fd001-v2",
                 "featureNames": FACTORY_FEATURES + RAW_FEATURES, "selection": "5-fold truncated CV, see selection.json",
                 "dataset": "NASA CMAPSS FD001 training engines (all 100)"}, MODEL_PATH)
    return report


def clone_config(config: ConfiguredModel) -> ConfiguredModel:
    return ConfiguredModel(config.feature_set, config.model_name, config.cap)


# ---------------------------------------------------------------- robustness
def _sensor_std(trajectories: dict, engines) -> np.ndarray:
    matrix = np.array([s for e in engines for _, s in trajectories[e]], dtype=float)
    return matrix.std(axis=0)


def perturbations(std: np.ndarray) -> dict:
    """name -> (description, transform(engine, cut, rows, rng) -> rows, max history)."""
    def edit(rows, fn):
        return [(c, fn(np.array(s, dtype=float))) for c, s in rows]

    def missing(p):
        return lambda e, c, rows, rng: [(cy, [float("nan")] * 21 if rng.random() < p else s) for cy, s in rows]

    def noise(k):
        return lambda e, c, rows, rng: edit(rows, lambda s: list(s + rng.normal(0, k * std)))

    def spikes(p, k=6.0):
        def apply(e, c, rows, rng):
            out = []
            for cy, s in rows:
                s = list(s)
                if rng.random() < p:
                    j = int(rng.integers(21))
                    s[j] = s[j] + k * std[j] * rng.choice([-1, 1])
                out.append((cy, s))
            return out
        return apply

    def offset(k):
        return lambda e, c, rows, rng: edit(rows, lambda s: list(s + k * std))

    def drift(k):
        return lambda e, c, rows, rng: [(cy, list(np.array(s) + k * std * (i + 1) / len(rows))) for i, (cy, s) in enumerate(rows)]

    identity = lambda e, c, rows, rng: rows  # noqa: E731
    return {
        "clean": ("No perturbation", identity, WINDOW),
        "missing_10pct": ("10% of cycles lose all sensor values", missing(0.10), WINDOW),
        "missing_30pct": ("30% of cycles lose all sensor values", missing(0.30), WINDOW),
        "noise_0.5sd": ("Gaussian noise, 0.5 x per-sensor training std", noise(0.5), WINDOW),
        "noise_1sd": ("Gaussian noise, 1 x per-sensor training std", noise(1.0), WINDOW),
        "spikes_2pct": ("2% of cycles: one random sensor +/-6 std", spikes(0.02), WINDOW),
        "spikes_10pct": ("10% of cycles: one random sensor +/-6 std", spikes(0.10), WINDOW),
        "history_10": ("Only the last 10 cycles observed", identity, 10),
        "history_20": ("Only the last 20 cycles observed", identity, 20),
        "history_30": ("Only the last 30 cycles observed", identity, 30),
        "offset_+1sd": ("Calibration offset +1 std on every sensor", offset(1.0), WINDOW),
        "drift_+2sd": ("Linear sensor drift reaching +2 std at the window end", drift(2.0), WINDOW),
    }


def robustness(data: Path = DEFAULT_DATA) -> dict:
    import joblib

    trajectories, _, _ = load_split(data, "train_FD001.txt")
    selection = json.loads((REPORT_DIR / "selection.json").read_text(encoding="utf-8"))
    best = selection["selected"]
    chosen = ConfiguredModel(best["featureSet"], best["model"], best["cap"])
    inner, holdout = partition(list(trajectories))
    x, y, groups = training_windows(trajectories, inner)
    folds = list(GroupKFold(n_splits=FOLDS).split(x, y, groups))
    std = _sensor_std(trajectories, inner)

    # Out-of-fold models on the 80 selection engines: perturbation decisions are never made from the holdout.
    fold_models, fold_points = [], []
    for train_idx, val_idx in folds:
        fold_models.append(clone_config(chosen).fit(x[train_idx], y[train_idx]))
        fold_points.append(truncation_points(trajectories, sorted(set(groups[val_idx].tolist()))))

    experiments = {}
    for name, (description, transform, max_len) in perturbations(std).items():
        truth, pred = [], []
        for k, (model, pts) in enumerate(zip(fold_models, fold_points)):
            rng = np.random.default_rng([SEED, k, zlib.crc32(name.encode())])
            xv = point_matrix(trajectories, pts, lambda e, c, rows: transform(e, c, rows, rng), max_len)
            pred.extend(model.predict(xv))
            truth.extend(p[2] for p in pts)
        truth_a, pred_a = np.array(truth, float), np.array(pred, float)
        experiments[name] = {"description": description, "points": len(truth), **_r(scores(truth_a, pred_a)),
                             "nasaScore": round(nasa_score(truth_a, pred_a), 1)}
        print(name, experiments[name], flush=True)
    clean = experiments["clean"]
    for entry in experiments.values():
        entry["rmseChangeVsClean"] = round(entry["rmse"] - clean["rmse"], 3)

    # Transfer checks on official test sets never used before (labels read only for scoring).
    final = joblib.load(MODEL_PATH)["model"]
    transfer = {}
    for subset, note in (("FD001", "EXPLORATORY: FD001 test labels were already observed in Batch 5A"),
                         ("FD003", "Untouched: same single operating condition, two fault modes (HPC + fan)"),
                         ("FD002", "Untouched: six operating conditions (sensor distribution shift), HPC fault"),
                         ("FD004", "Untouched: six operating conditions and two fault modes")):
        try:
            tests, member, sha = load_split(data, f"test_{subset}.txt")
            labels = load_labels(data, f"RUL_{subset}.txt")
        except FileNotFoundError as exc:
            transfer[subset] = {"status": "missing", "error": str(exc)}
            continue
        engines = sorted(tests)
        xt = np.array([window_vector(history(tests[e], len(tests[e]))) for e in engines])
        truth_a = np.array(labels, float)
        pred_a = final.predict(xt)
        transfer[subset] = {"note": note, "engines": len(engines), "testSha256": sha,
                            "trueRulRange": [int(truth_a.min()), int(truth_a.max())],
                            **_r(scores(truth_a, pred_a)), "nasaScore": round(nasa_score(truth_a, pred_a), 1),
                            "meanResidual": round(float((truth_a - pred_a).mean()), 2)}
        print(subset, transfer[subset], flush=True)

    report = {"selectedConfig": best, "seed": SEED, "evaluation": "Out-of-fold predictions on 80 selection engines, "
              f"{TRUNCATIONS_PER_ENGINE} seeded truncation points each; perturbations applied to raw sensors before features.",
              "perturbations": experiments, "transfer": transfer,
              "limitation": "CMAPSS is simulated turbofan data in cycles; robustness here says nothing about rice-machine hours."}
    (REPORT_DIR / "robustness.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("command", choices=("select", "robustness"))
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA)
    args = parser.parse_args()
    if args.command == "select":
        report = select(args.data)
        print("Selected:", report["selected"])
        print("Untouched holdout:", report["untouchedHoldout"])
    else:
        robustness(args.data)


if __name__ == "__main__":
    main()
