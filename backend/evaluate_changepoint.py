"""Evaluate degradation change-point detection on simulated telemetry with known onset points.

Usage:
    py backend/evaluate_changepoint.py                 # held-out seeds, writes backend/reports/changepoint/
    py backend/evaluate_changepoint.py --split tuning  # seeds used while choosing thresholds (no file written)

Telemetry follows the demo generator's machine profiles in backend/seed.py: one reading per minute,
a slow temperature wave, uniform sensor noise. Onsets are known because they are injected.

Definitions (per run):
- false positive: an alarm before the true onset, or any alarm in a run without degradation.
- false negative: a degradation run with no alarm by the end of the window.
- late detection: alarm more than LATE_MINUTES after the onset (counted as a missed detection
  for the maintenance budget even though the change was eventually found).
- detection delay: alarm minute minus true onset minute, over true detections.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.changepoint import DEFAULT_CONFIG, METHOD, detect_degradation, legacy_detect_change_point  # noqa: E402
from backend.app.ml import build_features  # noqa: E402
from backend.seed import TYPE_PROFILE  # noqa: E402

WINDOW = 150
LATE_MINUTES = 30
REPORT_DIR = ROOT / "backend" / "reports" / "changepoint"
SPLITS = {"tuning": range(0, 60), "heldout": range(1000, 1200)}
SCENARIOS = ("normal", "gradual", "sudden", "spikes", "missing_normal", "missing_gradual", "noisy_gradual")


def simulate(scenario: str, seed: int) -> tuple[list[dict], int | None]:
    rng = random.Random(f"{scenario}-{seed}")
    machine_type = rng.choice(sorted(TYPE_PROFILE))
    p = TYPE_PROFILE[machine_type]
    degrading = scenario in ("gradual", "sudden", "missing_gradual", "noisy_gradual")
    onset = rng.randint(50, 100) if degrading else None
    ramp = rng.uniform(20, 60)
    step = rng.uniform(0.35, 0.8)
    phase = rng.uniform(0, 2 * math.pi)
    start = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    spikes = set(rng.sample(range(35, WINDOW), 5)) if scenario in ("spikes", "noisy_gradual") else set()
    gap_start = rng.randint(60, 120)
    rows = []
    for minute in range(WINDOW):
        level = 0.0
        if onset is not None and minute >= onset:
            level = step if scenario == "sudden" else (minute - onset) / ramp
        temp = p["temp"] + math.sin(minute / 8 + phase) * 0.5 + rng.uniform(-0.45, 0.45) + level * 6.4
        vib = p["vib"] + rng.uniform(-0.08, 0.08) + level * 0.72
        anomaly = 0
        if minute in spikes:
            vib += rng.uniform(1.0, 3.0)
            temp += rng.uniform(6.0, 14.0)
            anomaly = 1
        ts = start + timedelta(minutes=minute)
        row = {"ts": ts.isoformat(timespec="seconds"), "time": ts.strftime("%H:%M"),
               "temp": round(temp, 2), "vibration": round(max(0.1, vib), 3), "anomaly": anomaly,
               "load": p["load"], "energy": p["energy"]}
        if scenario.startswith("missing") and (rng.random() < 0.2 or gap_start <= minute < gap_start + 10):
            row["temp"] = None if rng.random() < 0.8 else float("nan")
            row["vibration"] = None
        rows.append(row)
    return rows, onset


def _summary(delays: list[int]) -> dict:
    if not delays:
        return {"median": None, "p90": None, "max": None}
    ordered = sorted(delays)
    return {"median": median(ordered), "p90": ordered[min(len(ordered) - 1, math.ceil(0.9 * len(ordered)) - 1)],
            "max": ordered[-1]}


def evaluate(split: str) -> dict:
    results = {}
    for scenario in SCENARIOS:
        stats = {name: {"runs": 0, "detected": 0, "falsePositives": 0, "falseNegatives": 0, "late": 0, "delays": []}
                 for name in ("robust_cusum_v1", "legacy")}
        onset_errors, impaired_end, impaired_normal = [], 0, 0
        for seed in SPLITS[split]:
            rows, onset = simulate(scenario, seed)
            result = detect_degradation(rows)
            features = build_features(rows)
            alarms = {"robust_cusum_v1": result["alarmIndex"],
                      "legacy": legacy_detect_change_point(rows, features["vibration_slope"], features["temp_slope"])}
            if onset is None and result["level"] == "Impaired":
                impaired_normal += 1
            if onset is not None and result["level"] == "Impaired":
                impaired_end += 1
            for name, alarm in alarms.items():
                s = stats[name]
                s["runs"] += 1
                if alarm is None:
                    s["falseNegatives"] += onset is not None
                elif onset is None or alarm < onset:
                    s["falsePositives"] += 1
                else:
                    s["detected"] += 1
                    s["delays"].append(alarm - onset)
                    s["late"] += (alarm - onset) > LATE_MINUTES
                    if name == "robust_cusum_v1":
                        onset_errors.append(abs(result["onsetIndex"] - onset))
        for name, s in stats.items():
            s["delayMinutes"] = _summary(s.pop("delays"))
        stats["robust_cusum_v1"]["onsetErrorMinutes"] = _summary(onset_errors)
        stats["robust_cusum_v1"]["impairedAtEnd"] = impaired_end if scenario in ("gradual", "sudden", "missing_gradual", "noisy_gradual") else impaired_normal
        results[scenario] = stats
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--split", choices=sorted(SPLITS), default="heldout")
    args = parser.parse_args()
    results = evaluate(args.split)
    report = {
        "method": METHOD,
        "config": DEFAULT_CONFIG.__dict__,
        "split": args.split,
        "seeds": [SPLITS[args.split].start, SPLITS[args.split].stop - 1],
        "windowMinutes": WINDOW,
        "lateThresholdMinutes": LATE_MINUTES,
        "data": "Simulated minute telemetry from backend/seed.py machine profiles with injected onsets; not field data.",
        "results": results,
    }
    for scenario, stats in results.items():
        for name, s in stats.items():
            print(f"{scenario:16s} {name:16s} runs={s['runs']:3d} det={s['detected']:3d} FP={s['falsePositives']:3d} "
                  f"FN={s['falseNegatives']:3d} late={s['late']:3d} delay={s['delayMinutes']}"
                  + (f" impaired={s['impairedAtEnd']}" if "impairedAtEnd" in s else ""))
    if args.split == "heldout":
        REPORT_DIR.mkdir(parents=True, exist_ok=True)
        (REPORT_DIR / "evaluation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote {REPORT_DIR / 'evaluation.json'}")


if __name__ == "__main__":
    main()
