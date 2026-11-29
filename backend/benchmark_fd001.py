"""Independent evaluation on the official NASA CMAPSS FD001 test trajectories.

Usage:
    py backend/benchmark_fd001.py [--data backend/data/cmapss_official]

The data directory (or zip) must contain the official ``test_FD001.txt`` and ``RUL_FD001.txt``; the
training file is read through ``backend.train_model`` exactly as in Batch 1.

Protocol (fixed before any test label was read):
- One prediction per official test engine, made from the last 48 observed cycles (the training window).
  Engines with fewer than 48 observed cycles use all of their cycles and are flagged and also reported
  separately. Ground truth is ``RUL_FD001.txt``: remaining cycles after the last observed cycle.
- Every model, preprocessing step and the RUL target cap is fitted or selected on the 100 training
  engines only (Batch 1 engine-disjoint train/validation partitions). Test labels are read once, by
  ``score_official_test``, after all models are fixed, and are never passed to fitting code.
- Metrics use the uncapped official RUL labels. RUL is in cycles of a simulated turbofan, not hours of
  a rice-mill machine.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import sys
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sklearn.base import clone  # noqa: E402

from backend.evaluation import SEED, candidate_models, grouped_partitions, scores  # noqa: E402
from backend.train_model import CMAPSS_MODEL_PATH, make_cmapss_dataset, parse_cmapss, window_features  # noqa: E402

WINDOW = 48
DEFAULT_DATA = ROOT / "backend" / "data" / "cmapss_official"
REPORT_DIR = ROOT / "backend" / "reports" / "FD001_official"
# SHA-256 of the train_FD001.txt used in Batch 1 (mirror copy, cross-checked against a second mirror).
BATCH1_TRAIN_SHA256 = "963b5e22825b34d8b21c69e1aeb4af3e647050eb672ee8834ba4b5d91d2de0f8"
CAP_CANDIDATES = (None, 100, 115, 125, 135, 150)
# Common piecewise-linear RUL convention in CMAPSS literature; evaluated as a labelled sensitivity check.
SENSITIVITY_CAP = 125
RUL_BINS = ((0, 25), (25, 50), (50, 75), (75, 100), (100, 125), (125, 150), (150, 10_000))
OFFICIAL_SOURCE = {
    "publisher": "NASA Prognostics Center of Excellence (PCoE) data repository",
    "dataset": "Turbofan Engine Degradation Simulation Data Set (C-MAPSS), Saxena & Goebel 2008",
    "url": "https://phm-datasets.s3.amazonaws.com/NASA/6.+Turbofan+Engine+Degradation+Simulation+Data+Set.zip",
    "landingPage": "https://www.nasa.gov/intelligent-systems-division/discovery-and-systems-health/pcoe/pcoe-data-set-repository/",
    "citation": "A. Saxena, K. Goebel, D. Simon, N. Eklund, 'Damage Propagation Modeling for Aircraft Engine "
                "Run-to-Failure Simulation', PHM 2008.",
}


def _find_member(data: Path, suffix: str) -> tuple[bytes, str]:
    """Return bytes of the first file ending in ``suffix`` in a directory, zip, or zip nested in a zip."""
    def from_zip(zf: zipfile.ZipFile, label: str):
        for name in zf.namelist():
            if name.endswith(suffix):
                return zf.read(name), f"{label}!{name}"
        for name in zf.namelist():
            if name.lower().endswith(".zip"):
                with zipfile.ZipFile(__import__("io").BytesIO(zf.read(name))) as inner:
                    found = from_zip(inner, f"{label}!{name}")
                    if found:
                        return found
        return None

    if data.is_file() and data.suffix.lower() == ".zip":
        with zipfile.ZipFile(data) as zf:
            found = from_zip(zf, data.name)
    else:
        found = None
        direct = data / suffix
        if direct.exists():
            found = (direct.read_bytes(), direct.name)
        else:
            for archive in sorted(data.glob("*.zip")):
                with zipfile.ZipFile(archive) as zf:
                    found = from_zip(zf, archive.name)
                if found:
                    break
    if not found:
        raise FileNotFoundError(f"{suffix} not found under {data}")
    return found


def load_official_test(data: Path) -> tuple[dict, list[int], dict]:
    """Parse and validate the official test trajectories and ground-truth labels."""
    test_bytes, test_name = _find_member(data, "test_FD001.txt")
    rul_bytes, rul_name = _find_member(data, "RUL_FD001.txt")
    trajectories = parse_cmapss(test_bytes)
    labels = [int(float(line.split()[0])) for line in rul_bytes.decode("utf-8").splitlines() if line.strip()]
    engines = sorted(trajectories)
    if engines != list(range(1, len(engines) + 1)):
        raise ValueError("Test engine IDs must be contiguous from 1")
    if len(labels) != len(engines):
        raise ValueError(f"{len(labels)} RUL labels for {len(engines)} test engines")
    if any(label < 0 for label in labels):
        raise ValueError("RUL labels must be non-negative")
    provenance = {
        "testFile": test_name, "rulFile": rul_name,
        "testSha256": hashlib.sha256(test_bytes).hexdigest(),
        "rulSha256": hashlib.sha256(rul_bytes).hexdigest(),
        "testRows": sum(len(rows) for rows in trajectories.values()),
    }
    return trajectories, labels, provenance


def last_windows(trajectories: dict) -> tuple[np.ndarray, list[int], list[int]]:
    """Features from the last WINDOW observed cycles of every test engine (no labels involved)."""
    features, engine_ids, observed = [], [], []
    for engine_id in sorted(trajectories):
        rows = trajectories[engine_id]
        features.append(window_features(engine_id, rows[-WINDOW:]))
        engine_ids.append(engine_id)
        observed.append(len(rows))
    return np.asarray(features, dtype=float), engine_ids, observed


def _capped(y: np.ndarray, cap: int | None) -> np.ndarray:
    return y if cap is None else np.minimum(y, cap)


def bias_by_bin(y_true: np.ndarray, y_pred: np.ndarray) -> list[dict]:
    rows = []
    for low, high in RUL_BINS:
        mask = (y_true >= low) & (y_true < high)
        if mask.any():
            residual = y_true[mask] - y_pred[mask]
            rows.append({"bin": f"{low}-{high if high < 10_000 else 'max'}", "n": int(mask.sum()),
                         "meanResidual": round(float(residual.mean()), 2),
                         "mae": round(float(np.abs(residual).mean()), 2)})
    return rows


def select_caps(x: np.ndarray, y: np.ndarray, groups: np.ndarray) -> dict:
    """Choose each model's RUL target cap by validation RMSE against uncapped labels. Training data only."""
    train_idx, val_idx, _ = grouped_partitions(x, y, groups)
    selection = {}
    for name, estimator in candidate_models().items():
        if name == "Median baseline":
            continue
        trials = []
        for cap in CAP_CANDIDATES:
            model = clone(estimator).fit(x[train_idx], _capped(y[train_idx], cap))
            predictions = model.predict(x[val_idx])
            trials.append({"cap": cap, **{k: round(v, 4) for k, v in scores(y[val_idx], predictions).items()},
                           "biasByBin": bias_by_bin(y[val_idx], predictions)})
        best = min(trials, key=lambda trial: trial["rmse"])
        selection[name] = {"selectedCap": best["cap"], "criterion": "lowest validation RMSE vs uncapped RUL",
                           "trials": trials}
    return selection


def fit_models(x: np.ndarray, y: np.ndarray, groups: np.ndarray, caps: dict) -> dict:
    """Fit every evaluated variant on training-engine windows only."""
    train_idx, val_idx, test_idx = grouped_partitions(x, y, groups)
    batch1_idx = np.concatenate((train_idx, val_idx))
    all_idx = np.arange(len(y))
    models = {}
    for name, estimator in candidate_models().items():
        models[f"{name} (Batch 1 partition, uncapped)"] = clone(estimator).fit(x[batch1_idx], y[batch1_idx])
        models[f"{name} (all 100 training engines, uncapped)"] = clone(estimator).fit(x, y)
        cap = caps.get(name, {}).get("selectedCap")
        if cap is not None:
            models[f"{name} (all 100 training engines, cap {cap})"] = clone(estimator).fit(x[all_idx], _capped(y, cap))
        if name != "Median baseline" and cap != SENSITIVITY_CAP:
            # Pre-registered sensitivity analysis only; not selected by validation and not a deployment candidate.
            models[f"{name} (all 100 training engines, cap {SENSITIVITY_CAP}, sensitivity only)"] = clone(estimator).fit(
                x[all_idx], _capped(y, SENSITIVITY_CAP))
    return models, {"batch1Windows": int(len(batch1_idx)), "batch1Engines": int(len(np.unique(groups[batch1_idx]))),
                    "allWindows": int(len(y)), "allEngines": int(len(np.unique(groups))),
                    "batch1InternalTestEnginesUnused": int(len(np.unique(groups[test_idx])))}


def nasa_score(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """PHM08 asymmetric score: late predictions (pred > true) are penalised more than early ones."""
    d = y_pred - y_true
    return float(np.sum(np.where(d < 0, np.exp(-d / 13) - 1, np.exp(d / 10) - 1)))


def paired_bootstrap(y_true: np.ndarray, pred_a: np.ndarray, pred_b: np.ndarray, n: int = 5000, seed: int = SEED) -> dict:
    """95% CI of (A − B) for MAE and RMSE, resampling test engines with replacement."""
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(y_true), size=(n, len(y_true)))
    err_a, err_b = y_true[idx] - pred_a[idx], y_true[idx] - pred_b[idx]
    mae = np.abs(err_a).mean(axis=1) - np.abs(err_b).mean(axis=1)
    rmse = np.sqrt((err_a ** 2).mean(axis=1)) - np.sqrt((err_b ** 2).mean(axis=1))
    ci = lambda values: [round(float(np.percentile(values, 2.5)), 2), round(float(np.percentile(values, 97.5)), 2)]
    return {"maeDiff95": ci(mae), "rmseDiff95": ci(rmse), "resamples": n,
            "probAHasLowerMae": round(float((mae < 0).mean()), 3)}


def score_official_test(predictions: dict, labels: list[int], observed: list[int]) -> dict:
    """The only place official test labels are used: score already-fixed predictions."""
    y_true = np.asarray(labels, dtype=float)
    short = np.asarray(observed) < WINDOW
    results = {}
    for name, y_pred in predictions.items():
        entry = {k: round(v, 4) for k, v in scores(y_true, y_pred).items()}
        entry["nasaScore"] = round(nasa_score(y_true, y_pred), 1)
        entry["meanResidual"] = round(float((y_true - y_pred).mean()), 2)
        entry["biasByBin"] = bias_by_bin(y_true, y_pred)
        if short.any() and (~short).any():
            entry["fullWindowEngines"] = {k: round(v, 4) for k, v in scores(y_true[~short], y_pred[~short]).items()}
            entry["shortEngines"] = {k: round(v, 4) for k, v in scores(y_true[short], y_pred[short]).items()}
        results[name] = entry
    return results


def _plots(report: dict, labels: list[int], predictions: dict, output_dir: Path) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    y_true = np.asarray(labels, dtype=float)
    shown = [name for name in predictions if "Median" not in name and "Saved" not in name and "Batch 1 partition" not in name]
    fig, axes = plt.subplots(2, len(shown), figsize=(4.2 * len(shown), 8), constrained_layout=True, squeeze=False)
    for col, name in enumerate(shown):
        y_pred = predictions[name]
        metric = report["officialTest"][name]
        axes[0][col].scatter(y_true, y_pred, s=14, alpha=0.7)
        axes[0][col].plot([0, 160], [0, 160], "k--", linewidth=1)
        axes[0][col].set(title=f"{name}\nMAE {metric['mae']:.1f}, RMSE {metric['rmse']:.1f}, R² {metric['r2']:.2f}",
                         xlabel="True RUL (cycles)", ylabel="Predicted RUL (cycles)", xlim=(0, 160), ylim=(0, 220))
        axes[0][col].title.set_fontsize(8)
        axes[1][col].scatter(y_true, y_true - y_pred, s=14, alpha=0.7)
        axes[1][col].axhline(0, color="black", linestyle="--", linewidth=1)
        axes[1][col].set(xlabel="True RUL (cycles)", ylabel="True minus predicted (cycles)", xlim=(0, 160))
    fig.suptitle("Official CMAPSS FD001 test set: 100 engines, last observed cycle")
    fig.savefig(output_dir / "official_test_predictions.png", dpi=150)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(8, 4), constrained_layout=True)
    gbr = report["capSelection"]["GradientBoostingRegressor"]["trials"]
    for trial in gbr:
        bins = [row["bin"] for row in trial["biasByBin"]]
        ax.plot(bins, [row["meanResidual"] for row in trial["biasByBin"]], marker="o",
                label=f"cap {trial['cap']} (val RMSE {trial['rmse']:.1f})")
    ax.axhline(0, color="black", linewidth=1)
    ax.set(title="GBR validation engines: mean residual (true − predicted) by true RUL bin",
           xlabel="True RUL bin (cycles)", ylabel="Mean residual (cycles)")
    ax.legend(fontsize=7)
    fig.savefig(output_dir / "validation_bias_by_rul.png", dpi=150)
    plt.close(fig)


def run(data: Path, output_dir: Path = REPORT_DIR) -> dict:
    import joblib

    # 1. Training data only: build windows, select caps, fit models.
    x, y, groups, _ = make_cmapss_dataset(WINDOW)
    caps = select_caps(x, y, groups)
    models, fit_info = fit_models(x, y, groups, caps)

    # 2. Test features only (no labels) and predictions from fixed models.
    trajectories, labels, provenance = load_official_test(data)
    x_test, engine_ids, observed = last_windows(trajectories)
    predictions = {name: model.predict(x_test) for name, model in models.items()}

    saved = joblib.load(CMAPSS_MODEL_PATH)
    if saved.get("targetUnit") != "cycles":
        raise ValueError("Saved CMAPSS artifact must be cycle-based")
    predictions["Saved Batch 1 artifact (GradientBoostingRegressor)"] = saved["model"].predict(x_test)
    artifact_matches = bool(np.allclose(predictions["Saved Batch 1 artifact (GradientBoostingRegressor)"],
                                        predictions["GradientBoostingRegressor (Batch 1 partition, uncapped)"]))

    # 3. Labels are read for scoring only.
    train_text, _ = _find_member(data, "train_FD001.txt")
    report = {
        "dataset": "NASA CMAPSS FD001 (simulated turbofan run-to-failure), official test split",
        "source": OFFICIAL_SOURCE,
        "provenance": {
            **provenance,
            "officialTrainSha256": hashlib.sha256(train_text).hexdigest(),
            "batch1TrainSha256": BATCH1_TRAIN_SHA256,
            "officialTrainMatchesBatch1Training": hashlib.sha256(train_text).hexdigest() == BATCH1_TRAIN_SHA256,
        },
        "targetUnit": "cycles",
        "protocol": __doc__.split("Protocol (fixed before any test label was read):")[1].strip(),
        "testEngines": len(engine_ids),
        "testEnginesShorterThanWindow": int(sum(o < WINDOW for o in observed)),
        "observedCycles": {"min": int(min(observed)), "max": int(max(observed))},
        "trueRul": {"min": int(min(labels)), "max": int(max(labels)), "mean": round(float(np.mean(labels)), 2)},
        "training": fit_info,
        "seed": SEED,
        "savedArtifactMatchesBatch1Refit": artifact_matches,
        "capSelection": caps,
        "officialTest": score_official_test(predictions, labels, observed),
        "gbrMinusRidge": {
            setting: paired_bootstrap(np.asarray(labels, dtype=float),
                                      predictions[f"GradientBoostingRegressor ({setting})"],
                                      predictions[f"Ridge baseline ({setting})"])
            for setting in ("Batch 1 partition, uncapped", "all 100 training engines, uncapped")
        },
        "limitation": "FD001 is simulated turbofan data mapped to illustrative factory-style channels. These metrics "
                      "measure benchmark performance in cycles; they do not establish rice-factory accuracy and are "
                      "not comparable to the hour-based synthetic dashboard model.",
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "evaluation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    with (output_dir / "official_test_predictions.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        names = list(predictions)
        writer.writerow(["engine_id", "observed_cycles", "true_rul_cycles", *[f"pred: {n}" for n in names]])
        for i, engine_id in enumerate(engine_ids):
            writer.writerow([engine_id, observed[i], labels[i], *[round(float(predictions[n][i]), 3) for n in names]])
    _plots(report, labels, predictions, output_dir)
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate CMAPSS FD001 models on the official test set.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA)
    args = parser.parse_args()
    report = run(args.data)
    print(f"Test engines: {report['testEngines']} ({report['testEnginesShorterThanWindow']} shorter than {WINDOW} cycles)")
    print(f"Saved artifact matches Batch 1 refit: {report['savedArtifactMatchesBatch1Refit']}")
    for name, sel in report["capSelection"].items():
        print(f"Validation-selected cap for {name}: {sel['selectedCap']}")
    for name, metric in report["officialTest"].items():
        print(f"{name:62s} MAE {metric['mae']:7.2f} RMSE {metric['rmse']:7.2f} R2 {metric['r2']:6.3f} "
              f"score {metric['nasaScore']:>10} bias {metric['meanResidual']:6.2f}")


if __name__ == "__main__":
    main()
