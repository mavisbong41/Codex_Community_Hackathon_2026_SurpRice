"""Engine-disjoint, reproducible RUL evaluation. Test engines are never used for fitting."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import numpy as np
import sklearn
from sklearn.base import clone
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

SEED = 17


def grouped_partitions(x: np.ndarray, y: np.ndarray, groups: np.ndarray):
    from sklearn.model_selection import GroupShuffleSplit

    if len(x) != len(y) or len(x) != len(groups):
        raise ValueError("Features, labels, and engine IDs must have equal lengths")
    if len(np.unique(groups)) < 6:
        raise ValueError("At least 6 independent engines are required for train/validation/test")
    outer = GroupShuffleSplit(n_splits=1, test_size=0.22, random_state=SEED)
    train_val_idx, test_idx = next(outer.split(x, y, groups))
    inner = GroupShuffleSplit(n_splits=1, test_size=0.20, random_state=SEED + 1)
    inner_train, inner_val = next(inner.split(x[train_val_idx], y[train_val_idx], groups[train_val_idx]))
    train_idx, val_idx = train_val_idx[inner_train], train_val_idx[inner_val]
    engine_sets = [set(groups[idx]) for idx in (train_idx, val_idx, test_idx)]
    if any(engine_sets[i] & engine_sets[j] for i, j in ((0, 1), (0, 2), (1, 2))):
        raise AssertionError("Engine IDs overlap between partitions")
    return train_idx, val_idx, test_idx


def candidate_models() -> dict:
    """Fixed, untuned estimators compared since Batch 1 (unfitted)."""
    return {
        "Median baseline": DummyRegressor(strategy="median"),
        "Ridge baseline": make_pipeline(StandardScaler(), Ridge(alpha=1.0)),
        "GradientBoostingRegressor": GradientBoostingRegressor(
            n_estimators=260, learning_rate=0.045, max_depth=3,
            random_state=SEED, loss="squared_error",
        ),
    }


def scores(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    return {
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "rmse": float(np.sqrt(mean_squared_error(y_true, y_pred))),
        "r2": float(r2_score(y_true, y_pred)),
    }


def evaluate(x: np.ndarray, y: np.ndarray, groups: np.ndarray, dataset: str, unit: str, source_sha256: str):
    train_idx, val_idx, test_idx = grouped_partitions(x, y, groups)
    train_val_idx = np.concatenate((train_idx, val_idx))
    candidates = candidate_models()
    comparisons = {}
    deployed_model = None
    deployed_predictions = None
    for name, estimator in candidates.items():
        validation_model = clone(estimator).fit(x[train_idx], y[train_idx])
        validation = scores(y[val_idx], validation_model.predict(x[val_idx]))
        final_model = clone(estimator).fit(x[train_val_idx], y[train_val_idx])
        predictions = final_model.predict(x[test_idx])
        comparisons[name] = {"validation": validation, "test": scores(y[test_idx], predictions)}
        if name == "GradientBoostingRegressor":
            deployed_model, deployed_predictions = final_model, predictions

    partitions = {}
    for name, idx in (("train", train_idx), ("validation", val_idx), ("test", test_idx)):
        partitions[name] = {"windows": len(idx), "engines": len(np.unique(groups[idx])),
                            "engineIds": sorted(int(v) for v in np.unique(groups[idx]))}
    report = {
        "dataset": dataset,
        "sourceSha256": source_sha256,
        "targetUnit": unit,
        "totalWindows": len(x),
        "totalEngines": len(np.unique(groups)),
        "split": "GroupShuffleSplit by engine ID: 22% test engines, then 20% of remaining engines for validation",
        "seed": SEED,
        "software": {"numpy": np.__version__, "scikitLearn": sklearn.__version__},
        "partitions": partitions,
        "comparison": comparisons,
        "selectionPolicy": "Fixed GradientBoostingRegressor is the evaluated candidate; held-out test metrics do not select or tune a model.",
        "preprocessing": "Window-local missing fill, clipping, and smoothing; Ridge scaling fits only on its training partition.",
    }
    return deployed_model, report, train_val_idx, test_idx, deployed_predictions


def save_evaluation(report: dict, y_test: np.ndarray, predictions: np.ndarray, output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "evaluation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    with (output_dir / "test_predictions.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow((f"actual_{report['targetUnit']}", f"predicted_{report['targetUnit']}", f"residual_{report['targetUnit']}"))
        for actual, predicted in zip(y_test, predictions):
            writer.writerow((float(actual), float(predicted), float(actual - predicted)))

    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, axes = plt.subplots(1, 2, figsize=(11, 4.5), constrained_layout=True)
    axes[0].scatter(y_test, predictions, alpha=0.3, s=12)
    bounds = [min(y_test.min(), predictions.min()), max(y_test.max(), predictions.max())]
    axes[0].plot(bounds, bounds, "k--", linewidth=1)
    axes[0].set(title="Held-out engines: actual vs predicted RUL", xlabel=f"Actual RUL ({report['targetUnit']})", ylabel=f"Predicted RUL ({report['targetUnit']})")
    axes[1].scatter(y_test, y_test - predictions, alpha=0.3, s=12)
    axes[1].axhline(0, color="black", linestyle="--", linewidth=1)
    axes[1].set(title="Held-out engines: residuals", xlabel=f"Actual RUL ({report['targetUnit']})", ylabel=f"Actual minus predicted ({report['targetUnit']})")
    fig.savefig(output_dir / "held_out_predictions.png", dpi=160)
    plt.close(fig)

    names = list(report["comparison"])
    values = [report["comparison"][name]["test"]["mae"] for name in names]
    fig, ax = plt.subplots(figsize=(7, 3.5), constrained_layout=True)
    ax.barh(names, values)
    ax.set(title="Held-out engine MAE by fixed model", xlabel=f"MAE ({report['targetUnit']})")
    fig.savefig(output_dir / "model_comparison.png", dpi=160)
    plt.close(fig)
