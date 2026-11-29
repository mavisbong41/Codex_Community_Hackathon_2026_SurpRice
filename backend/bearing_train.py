"""Train and evaluate the real-data bearing RUL model on the XJTU-SY run-to-failure dataset.

Usage:
    py backend/bearing_train.py [--data backend/data/xjtu_sy/extracted]

Data: the authors' official archive (see README "Real measured bearing data"), extracted locally; raw files
are never committed. Lifetimes (number of one-per-minute recordings) are checked against Table 3 of
Lei et al. 2019 before anything else runs.

Labels: recording k of a bearing with N recordings has RUL = N - k accelerated-test minutes. The test
stops at the documented failure threshold (max amplitude > 10x the normal-operation maximum), so the last
recording is the failure endpoint.

Protocol (fixed before results were seen):
- Split by whole bearings only. Within each operating condition, each bearing is held out in turn
  (nested leave-one-bearing-out): the candidate is chosen by an inner leave-one-bearing-out over the other
  four bearings (lowest mean RMSE), refitted on those four, and scored on every recording of the held-out
  bearing from its 10th recording on (the first 10 define its own baseline).
- Cross-condition generalisation is reported separately: train on all bearings of two conditions (inner
  leave-one-bearing-out selection), test on the five bearings of the third condition.
- The application model is the condition-1 model fitted on Bearing1_1, 1_2, 1_4, 1_5; Bearing1_3 is
  never used for fitting or selection and is the bearing replayed in the application.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sklearn.base import clone  # noqa: E402
from sklearn.dummy import DummyRegressor  # noqa: E402
from sklearn.ensemble import GradientBoostingRegressor  # noqa: E402
from sklearn.linear_model import Ridge  # noqa: E402
from sklearn.pipeline import make_pipeline  # noqa: E402
from sklearn.preprocessing import StandardScaler  # noqa: E402

from backend.app import bearing  # noqa: E402
from backend.evaluation import scores  # noqa: E402

DATA = ROOT / "backend" / "data" / "xjtu_sy" / "extracted"
CACHE = ROOT / "backend" / "data" / "xjtu_sy" / "features.json"
REPORT_DIR = ROOT / "backend" / "reports" / "xjtu_sy"
MODEL_PATH = ROOT / "backend" / "models" / "xjtu_bearing_c1_v1.joblib"
REPLAY_BEARING = "Bearing1_3"
SEED = 31
# Table 3, Lei et al. 2019: number of recordings (= minutes) and failure location.
TABLE3 = {
    "Bearing1_1": (1, 123, "outer race"), "Bearing1_2": (1, 161, "outer race"), "Bearing1_3": (1, 158, "outer race"),
    "Bearing1_4": (1, 122, "cage"), "Bearing1_5": (1, 52, "inner and outer race"),
    "Bearing2_1": (2, 491, "inner race"), "Bearing2_2": (2, 161, "outer race"), "Bearing2_3": (2, 533, "cage"),
    "Bearing2_4": (2, 42, "outer race"), "Bearing2_5": (2, 339, "outer race"),
    "Bearing3_1": (3, 2538, "outer race"), "Bearing3_2": (3, 2496, "inner race, ball, cage, outer race"),
    "Bearing3_3": (3, 371, "inner race"), "Bearing3_4": (3, 1515, "inner race"), "Bearing3_5": (3, 114, "outer race"),
}


# Recordings that could not be extracted intact. Each one is re-checked: it must still fail validation,
# otherwise the run stops. Excluded recordings are skipped (never interpolated or replaced) and listed in
# the report; labels use each recording's own sequence number, so a gap does not shift any label.
UNREADABLE = {
    ("Bearing3_4", 1105): "Last file of RAR volume 5, continued in volume 6. libarchive (Windows tar 3.8.9) could "
                          "not cross the part05/part06 boundary; only ~3,616 of 32,768 rows were written, then NUL bytes.",
}


AgeBaseline = bearing.AgeBaseline  # defined in the app module so saved models load in the API process


def candidates() -> dict:
    return {
        "Age baseline (median life - elapsed)": AgeBaseline,
        "Median RUL": lambda: DummyRegressor(strategy="median"),
        "Ridge(alpha=1)": lambda: make_pipeline(StandardScaler(), Ridge(alpha=1.0)),
        "Ridge(alpha=10)": lambda: make_pipeline(StandardScaler(), Ridge(alpha=10.0)),
        "GBR(depth=2,n=200)": lambda: GradientBoostingRegressor(n_estimators=200, learning_rate=0.05, max_depth=2, random_state=SEED),
        "GBR(depth=3,n=200)": lambda: GradientBoostingRegressor(n_estimators=200, learning_rate=0.05, max_depth=3, random_state=SEED),
    }


def fit(name, x, y, lives):
    model = candidates()[name]()
    if isinstance(model, AgeBaseline):
        return model.fit(x, y, lives)
    return model.fit(x, y)


# ---------------------------------------------------------------- data
def bearing_dirs(data: Path) -> dict[str, Path]:
    found = {}
    for path in data.rglob("Bearing*_*"):
        if path.is_dir() and re.fullmatch(r"Bearing\d_\d", path.name) and (path / "1.csv").exists():
            found[path.name] = path
    return dict(sorted(found.items()))


def _file_features(args):
    path, sequence = args
    raw = Path(path).read_bytes()
    horizontal, vertical = bearing.read_xjtu_csv(path)
    m = bearing.validate_measurement(sequence, horizontal, vertical, bearing.SAMPLING_HZ, bearing.UNIT)
    return {**bearing.record_features(m), "sha256": hashlib.sha256(raw).hexdigest()}


def extract(data: Path) -> dict:
    if CACHE.exists():
        return json.loads(CACHE.read_text(encoding="utf-8"))
    dirs = bearing_dirs(data)
    if set(dirs) != set(TABLE3):
        raise FileNotFoundError(f"Expected 15 XJTU-SY bearing folders under {data}; found {sorted(dirs)}")
    out = {}
    with ProcessPoolExecutor() as pool:
        for name, path in dirs.items():
            files = sorted(path.glob("*.csv"), key=lambda p: int(p.stem))
            numbers = [int(p.stem) for p in files]
            if numbers != list(range(1, len(files) + 1)):
                raise ValueError(f"{name}: recordings are not numbered 1..N contiguously")
            if len(files) != TABLE3[name][1]:
                raise ValueError(f"{name}: {len(files)} recordings, Table 3 says {TABLE3[name][1]}")
            excluded = sorted(seq for (bearing_name, seq) in UNREADABLE if bearing_name == name)
            for seq in excluded:
                try:
                    _file_features((str(path / f"{seq}.csv"), seq))
                except ValueError:
                    continue
                raise RuntimeError(f"{name}/{seq}.csv is listed as unreadable but now validates; remove it from UNREADABLE")
            usable = [(str(p), int(p.stem)) for p in files if int(p.stem) not in excluded]
            rows = list(pool.map(_file_features, usable, chunksize=8))
            manifest = hashlib.sha256("".join(r.pop("sha256") for r in rows).encode()).hexdigest()
            out[name] = {"condition": TABLE3[name][0], "records": rows, "manifestSha256": manifest,
                         "folder": str(path.relative_to(data)), "totalRecordings": len(files),
                         "excludedRecordings": {str(seq): UNREADABLE[(name, seq)] for seq in excluded}}
            print(f"{name}: {len(rows)} recordings", flush=True)
    CACHE.write_text(json.dumps(out), encoding="utf-8")
    return out


def bearing_matrix(rows: list[dict], total: int | None = None) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Model vectors from the BASELINE_RECORDS-th usable recording on, using only past recordings.

    RUL label = total recordings - this recording's sequence number (the last recording is the failure
    endpoint), so an excluded recording leaves a gap but never shifts labels.
    """
    rows = sorted(rows, key=lambda row: row["sequence"])
    n = total or rows[-1]["sequence"]
    xs, ys, minutes = [], [], []
    for k in range(bearing.BASELINE_RECORDS, len(rows) + 1):
        vector = bearing.model_vector(rows[:k])
        sequence = rows[k - 1]["sequence"]
        xs.append([vector[name] for name in bearing.MODEL_FEATURES])
        ys.append(float(n - sequence))
        minutes.append(sequence - 1)
    return np.array(xs), np.array(ys), np.array(minutes)


# ---------------------------------------------------------------- evaluation
def select(names: list[str], mats: dict, lives: dict) -> tuple[str, dict]:
    """Inner leave-one-bearing-out over ``names``; returns best candidate and its mean RMSE table."""
    table = {}
    for cand in candidates():
        rmses = []
        for val in names:
            train = [b for b in names if b != val]
            x = np.vstack([mats[b][0] for b in train])
            y = np.concatenate([mats[b][1] for b in train])
            model = fit(cand, x, y, [lives[b] for b in train])
            rmses.append(scores(mats[val][1], model.predict(mats[val][0]))["rmse"])
        table[cand] = round(float(np.mean(rmses)), 3)
    return min(table, key=table.get), table


def _r(m):
    return {k: round(float(v), 4) for k, v in m.items()}


def first_alert(pred: np.ndarray, x: np.ndarray, minutes: np.ndarray, life_ref: float, priority: str):
    for p, row, minute in zip(pred, x, minutes):
        hi = max(row[0], row[1])
        frac = max(p, 0) / life_ref
        hit = (hi >= bearing.CRITICAL_HI or frac <= bearing.CRITICAL_FRACTION) if priority == "critical" else \
              (hi >= bearing.DUE_SOON_HI or frac <= bearing.DUE_SOON_FRACTION)
        if hit:
            return int(minute)
    return None


def evaluate(features: dict) -> dict:
    mats = {name: bearing_matrix(item["records"], item["totalRecordings"]) for name, item in features.items()}
    lives = {name: item["totalRecordings"] for name, item in features.items()}
    by_condition = {c: [n for n in TABLE3 if TABLE3[n][0] == c] for c in (1, 2, 3)}

    within, pooled_true, pooled_pred = {}, [], []
    for condition, names in by_condition.items():
        for held in names:
            train = [b for b in names if b != held]
            chosen, table = select(train, mats, lives)
            x = np.vstack([mats[b][0] for b in train])
            y = np.concatenate([mats[b][1] for b in train])
            xt, yt, minutes = mats[held]
            results = {}
            for cand in candidates():
                model = fit(cand, x, y, [lives[b] for b in train])
                results[cand] = model.predict(xt)
            pred = results[chosen]
            life_ref = float(np.median([lives[b] for b in train]))
            within[held] = {
                "condition": condition, "lifeMinutes": lives[held], "failure": TABLE3[held][2],
                "selected": chosen, "innerCvRmse": table, "points": int(len(yt)),
                "selectedMetrics": _r(scores(yt, pred)),
                "normalizedMae": round(float(np.mean(np.abs(yt - pred)) / lives[held]), 4),
                "allCandidates": {c: _r(scores(yt, p)) for c, p in results.items()},
                "firstDueSoonAlertMinute": first_alert(pred, xt, minutes, life_ref, "dueSoon"),
                "firstCriticalAlertMinute": first_alert(pred, xt, minutes, life_ref, "critical"),
            }
            # Vibration-only view: when does RMS / own baseline first cross each threshold?
            hi = np.maximum(xt[:, 0], xt[:, 1])
            for label, threshold in (("hiDueSoon", bearing.DUE_SOON_HI), ("hiCritical", bearing.CRITICAL_HI)):
                hits = np.flatnonzero(hi >= threshold)
                minute = int(minutes[hits[0]]) if hits.size else None
                within[held][f"{label}LeadMinutes"] = None if minute is None else lives[held] - 1 - minute
                within[held][f"{label}InFirstHalf"] = minute is not None and minute < lives[held] / 2
            for key in ("firstDueSoonAlertMinute", "firstCriticalAlertMinute"):
                minute = within[held][key]
                within[held][key.replace("Minute", "LeadMinutes")] = None if minute is None else lives[held] - 1 - minute
            pooled_true.append(yt)
            pooled_pred.append(pred)
            print(f"{held}: selected {chosen} {within[held]['selectedMetrics']}", flush=True)

    per_condition = {}
    for condition, names in by_condition.items():
        yt = np.concatenate([mats[n][1] for n in names])
        yp = np.concatenate([pooled_pred[list(TABLE3).index(n)] for n in names])
        per_condition[str(condition)] = {"bearings": len(names), "points": int(len(yt)), **_r(scores(yt, yp)),
                                         "meanNormalizedMae": round(float(np.mean([within[n]["normalizedMae"] for n in names])), 4)}

    cross = {}
    for test_condition in (1, 2, 3):
        train = [n for n in TABLE3 if TABLE3[n][0] != test_condition]
        chosen, table = select(train, mats, lives)
        x = np.vstack([mats[b][0] for b in train])
        y = np.concatenate([mats[b][1] for b in train])
        model = fit(chosen, x, y, [lives[b] for b in train])
        yt = np.concatenate([mats[n][1] for n in by_condition[test_condition]])
        yp = np.concatenate([model.predict(mats[n][0]) for n in by_condition[test_condition]])
        cross[str(test_condition)] = {"trainConditions": sorted({TABLE3[b][0] for b in train}), "selected": chosen,
                                      "innerCvRmse": table, "testBearings": by_condition[test_condition],
                                      "points": int(len(yt)), **_r(scores(yt, yp))}
        print(f"cross-condition test {test_condition}: {chosen} {cross[str(test_condition)]}", flush=True)
    return {"withinCondition": within, "perCondition": per_condition, "crossCondition": cross}


def train_application_model(features: dict) -> dict:
    import joblib

    train = [n for n in TABLE3 if TABLE3[n][0] == 1 and n != REPLAY_BEARING]
    mats = {name: bearing_matrix(features[name]["records"], features[name]["totalRecordings"]) for name in train}
    lives = {name: features[name]["totalRecordings"] for name in train}
    chosen, table = select(train, mats, lives)
    x = np.vstack([mats[b][0] for b in train])
    y = np.concatenate([mats[b][1] for b in train])
    model = fit(chosen, x, y, [lives[b] for b in train])
    artifact = {
        "version": "xjtu-sy-bearing-c1-v1", "model": model, "selected": chosen, "innerCvRmse": table,
        "features": bearing.MODEL_FEATURES, "conditions": [1], "targetUnit": bearing.RUL_UNIT,
        "rulBasis": bearing.RUL_BASIS, "trainingBearings": train, "excludedReplayBearing": REPLAY_BEARING,
        "referenceLifeMinutes": {"1": float(np.median(list(lives.values())))},
        "dataset": "XJTU-SY bearing run-to-failure tests, condition 1 (2100 rpm, 12 kN)",
    }
    joblib.dump(artifact, MODEL_PATH)
    return {k: v for k, v in artifact.items() if k != "model"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data", type=Path, default=DATA)
    args = parser.parse_args()
    started = time.time()
    features = extract(args.data)
    report = {
        "dataset": "XJTU-SY rolling element bearing accelerated life tests (15 LDK UER204 bearings, 3 conditions)",
        "citation": "B. Wang, Y. Lei, N. Li, N. Li, IEEE Trans. Reliability 69(1):401-412, 2020, DOI 10.1109/TR.2018.2882682; "
                    "Y. Lei et al., J. Mech. Eng. 55(16), 2019, DOI 10.3901/JME.2019.16.001",
        "measurement": {"samplingHz": bearing.SAMPLING_HZ, "samplesPerRecord": bearing.SAMPLES_PER_RECORD,
                        "recordIntervalMinutes": bearing.RECORD_INTERVAL_MINUTES, "unit": bearing.UNIT,
                        "channels": list(bearing.CHANNELS), "sensor": "PCB 352C33 accelerometers"},
        "operatingConditions": bearing.OPERATING_CONDITIONS,
        "bearings": {n: {"condition": f["condition"], "recordings": f["totalRecordings"], "usableRecordings": len(f["records"]), "excludedRecordings": f["excludedRecordings"], "failure": TABLE3[n][2],
                         "manifestSha256": f["manifestSha256"]} for n, f in features.items()},
        "rulUnit": bearing.RUL_UNIT, "features": bearing.MODEL_FEATURES, "baselineRecords": bearing.BASELINE_RECORDS,
        "protocol": __doc__.split("Protocol (fixed before results were seen):")[1].strip(),
        "seed": SEED,
    }
    report.update(evaluate(features))
    report["applicationModel"] = train_application_model(features)
    report["runtimeSeconds"] = round(time.time() - started, 1)
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    (REPORT_DIR / "evaluation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    write_plots(report, features)
    print("Overall per condition:", json.dumps(report["perCondition"]))


def write_plots(report: dict, features: dict) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    mats = {name: bearing_matrix(item["records"], item["totalRecordings"]) for name, item in features.items()}
    lives = {name: item["totalRecordings"] for name, item in features.items()}
    fig, axes = plt.subplots(3, 5, figsize=(22, 12), constrained_layout=True)
    for ax, name in zip(axes.flat, TABLE3):
        item = report["withinCondition"][name]
        condition = TABLE3[name][0]
        train = [b for b in TABLE3 if TABLE3[b][0] == condition and b != name]
        x = np.vstack([mats[b][0] for b in train])
        y = np.concatenate([mats[b][1] for b in train])
        model = fit(item["selected"], x, y, [lives[b] for b in train])
        xt, yt, minutes = mats[name]
        ax.plot(minutes, yt, "k-", linewidth=1, label="true RUL")
        ax.plot(minutes, model.predict(xt), "-", linewidth=1, label="predicted")
        ax.set_title(f"{name} (cond {condition}, {item['failure']})\n{item['selected']} | MAE {item['selectedMetrics']['mae']:.0f} min",
                     fontsize=8)
        ax.set_xlabel("Elapsed test minutes", fontsize=7)
        ax.set_ylabel("RUL (test minutes)", fontsize=7)
        ax.tick_params(labelsize=6)
    axes.flat[0].legend(fontsize=7)
    fig.suptitle("XJTU-SY held-out bearings, nested leave-one-bearing-out within condition (real measured data)")
    fig.savefig(REPORT_DIR / "held_out_bearings.png", dpi=110)
    plt.close(fig)

    fig, axes = plt.subplots(3, 5, figsize=(22, 12), constrained_layout=True)
    for ax, name in zip(axes.flat, TABLE3):
        rows = features[name]["records"]
        base_h = np.median([r["h_rms"] for r in rows[:bearing.BASELINE_RECORDS]])
        base_v = np.median([r["v_rms"] for r in rows[:bearing.BASELINE_RECORDS]])
        ax.plot([r["h_rms"] / base_h for r in rows], linewidth=1, label="horizontal")
        ax.plot([r["v_rms"] / base_v for r in rows], linewidth=1, label="vertical")
        ax.axhline(bearing.DUE_SOON_HI, color="orange", linestyle="--", linewidth=0.8)
        ax.axhline(bearing.CRITICAL_HI, color="red", linestyle="--", linewidth=0.8)
        ax.set_title(f"{name}: RMS / own baseline", fontsize=8)
        ax.tick_params(labelsize=6)
    axes.flat[0].legend(fontsize=7)
    fig.suptitle("XJTU-SY vibration RMS relative to each bearing's first 10 recordings (measured data)")
    fig.savefig(REPORT_DIR / "health_indicator.png", dpi=110)
    plt.close(fig)


if __name__ == "__main__":
    main()
