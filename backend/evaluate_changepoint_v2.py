"""Batch 5B change-point evaluation: healthy references, already-degraded windows, extra signals.

Usage:
    py backend/evaluate_changepoint_v2.py                 # held-out seeds 2000-2199, writes evaluation_v2.json
    py backend/evaluate_changepoint_v2.py --split tuning  # seeds 0-59, prints only (decisions are made here)

Simulation follows the demo generator (backend/seed.py profiles): one reading per minute, a slow
temperature wave, uniform noise. Load, energy and speed come from a separate random stream so the
Batch 4 vibration/temperature stream for a given scenario and seed is unchanged. Degradation raises
vibration, temperature, load and energy together, as the demo generator does; that coupling is an
assumption of this simulation, not a measured property of rice machinery.

Scenarios (onset relative to the 150-minute monitored window; known by construction):
- normal, spikes, gradual, sudden, missing_gradual: as in Batch 4.
- pre_degraded_ramp: degradation started 5-40 minutes before the window and keeps rising.
- pre_degraded_step: a step change happened before the window; the window is flat but elevated.
- operating_change: throughput changes (load, energy, speed step) with no degradation.

Modes:
- window: no reference, the window start is the baseline (Batch 4 behaviour).
- reference: a healthy reference calibrated from a separate 60-minute healthy period of the same machine.

Signal sets: core (vibration, temperature) and extended (+ load, energy). The extended set is adopted only
if, on tuning seeds, it improves detection delay without any added false positive (including
operating_change); this rule was fixed before running.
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

from backend.app.changepoint import (  # noqa: E402
    DEFAULT_CONFIG, EXTENDED_SIGNALS, METHOD, SIGNALS, calibrate_healthy_reference, detect_degradation,
)
from backend.seed import TYPE_PROFILE  # noqa: E402

WINDOW = 150
REFERENCE_MINUTES = 60
LATE_MINUTES = 30
SPLITS = {"tuning": range(0, 60), "heldout": range(2000, 2200)}
SCENARIOS = ("normal", "spikes", "gradual", "sudden", "missing_gradual",
             "pre_degraded_ramp", "pre_degraded_step", "operating_change")
DEGRADING = {"gradual", "sudden", "missing_gradual", "pre_degraded_ramp", "pre_degraded_step"}
REPORT = ROOT / "backend" / "reports" / "changepoint" / "evaluation_v2.json"


def _row(p, minute, level, rng, aux, phase, ts, spike=False, operating=0.0):
    temp = p["temp"] + math.sin(minute / 8 + phase) * 0.5 + rng.uniform(-0.45, 0.45) + level * 6.4
    vib = p["vib"] + rng.uniform(-0.08, 0.08) + level * 0.72
    load = p["load"] + math.sin(minute / 6) * 2 + aux.uniform(-0.9, 0.9) + level * 3.6 + operating * 8.0
    energy = p["energy"] + aux.uniform(-0.25, 0.25) + level * 1.2 + operating * 1.8
    speed = p["speed"] * (1 + 0.12 * operating) + aux.uniform(-0.02, 0.02) * p["speed"]
    if spike:
        vib += rng.uniform(1.0, 3.0)
        temp += rng.uniform(6.0, 14.0)
    return {"ts": ts.isoformat(timespec="seconds"), "time": ts.strftime("%H:%M"), "temp": round(temp, 2),
            "vibration": round(max(0.1, vib), 3), "load": round(load, 2), "energy": round(energy, 2),
            "speed": round(speed, 3), "anomaly": int(spike)}


def simulate(scenario: str, seed: int) -> tuple[list[dict], list[dict], int | None]:
    """Return (monitored window, separate healthy reference period, onset index or None).

    For pre-degraded scenarios the onset index is negative: the change began before the window.
    """
    rng = random.Random(f"{scenario}-{seed}")
    aux = random.Random(f"{scenario}-{seed}-aux")
    ref_rng = random.Random(f"{scenario}-{seed}-reference")
    machine_type = rng.choice(sorted(TYPE_PROFILE))
    p = TYPE_PROFILE[machine_type]
    onset = None
    if scenario in ("gradual", "sudden", "missing_gradual"):
        onset = rng.randint(50, 100)
    elif scenario in ("pre_degraded_ramp", "pre_degraded_step"):
        onset = -rng.randint(5, 40)
    change = rng.randint(50, 100) if scenario == "operating_change" else None
    ramp = rng.uniform(20, 60)
    step = rng.uniform(0.35, 0.8)
    phase = rng.uniform(0, 2 * math.pi)
    spikes = set(rng.sample(range(35, WINDOW), 5)) if scenario == "spikes" else set()
    gap_start = rng.randint(60, 120)
    start = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)

    reference = [_row(p, m - REFERENCE_MINUTES - 120, 0.0, ref_rng, ref_rng, phase,
                      start - timedelta(minutes=REFERENCE_MINUTES + 120 - m)) for m in range(REFERENCE_MINUTES)]
    rows = []
    for minute in range(WINDOW):
        level = 0.0
        if onset is not None and minute >= onset:
            sudden = scenario in ("sudden", "pre_degraded_step")
            level = step if sudden else (minute - onset) / ramp
        operating = 1.0 if change is not None and minute >= change else 0.0
        row = _row(p, minute, level, rng, aux, phase, start + timedelta(minutes=minute), minute in spikes, operating)
        if scenario == "missing_gradual" and (rng.random() < 0.2 or gap_start <= minute < gap_start + 10):
            for key in ("temp", "vibration", "load", "energy"):
                row[key] = None
        rows.append(row)
    return rows, reference, onset


def _summary(values):
    if not values:
        return {"median": None, "p90": None, "max": None}
    ordered = sorted(values)
    return {"median": median(ordered), "p90": ordered[min(len(ordered) - 1, math.ceil(0.9 * len(ordered)) - 1)],
            "max": ordered[-1]}


def evaluate(split: str) -> dict:
    results = {}
    for mode in ("window", "reference"):
        for signal_set, signals in (("core", SIGNALS), ("extended", EXTENDED_SIGNALS)):
            key = f"{mode}/{signal_set}"
            results[key] = {}
            for scenario in SCENARIOS:
                stats = {"runs": 0, "detected": 0, "falsePositives": 0, "falseNegatives": 0, "late": 0,
                         "falselyHealthy": 0, "calibrationRejected": 0, "levels": {}, "delays": []}
                for seed in SPLITS[split]:
                    rows, healthy, onset = simulate(scenario, seed)
                    reference = None
                    if mode == "reference":
                        try:
                            reference = calibrate_healthy_reference(healthy, signals=signals)
                        except ValueError:
                            stats["calibrationRejected"] += 1
                    result = detect_degradation(rows, DEFAULT_CONFIG, reference=reference, signals=signals)
                    alarm = result["alarmIndex"]
                    stats["runs"] += 1
                    stats["levels"][result["level"]] = stats["levels"].get(result["level"], 0) + 1
                    if onset is not None and result["level"] == "Healthy":
                        stats["falselyHealthy"] += 1
                    if alarm is None:
                        stats["falseNegatives"] += onset is not None
                    elif onset is None or alarm < onset:
                        stats["falsePositives"] += 1
                    else:
                        stats["detected"] += 1
                        delay = alarm - max(onset, 0)
                        stats["delays"].append(delay)
                        stats["late"] += delay > LATE_MINUTES
                stats["delayMinutes"] = _summary(stats.pop("delays"))
                results[key][scenario] = stats
    return results


def decision(results: dict) -> dict:
    """Apply the pre-declared extended-signal rule to tuning results."""
    out = {}
    for mode in ("window", "reference"):
        core, ext = results[f"{mode}/core"], results[f"{mode}/extended"]
        fp_core = sum(s["falsePositives"] for s in core.values())
        fp_ext = sum(s["falsePositives"] for s in ext.values())
        delays_core = [core[s]["delayMinutes"]["median"] for s in DEGRADING if core[s]["delayMinutes"]["median"] is not None]
        delays_ext = [ext[s]["delayMinutes"]["median"] for s in DEGRADING if ext[s]["delayMinutes"]["median"] is not None]
        improves = sum(delays_ext) < sum(delays_core) if delays_core and delays_ext else False
        out[mode] = {"falsePositivesCore": fp_core, "falsePositivesExtended": fp_ext,
                     "sumMedianDelayCore": sum(delays_core), "sumMedianDelayExtended": sum(delays_ext),
                     "adoptExtended": bool(improves and fp_ext <= fp_core)}
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--split", choices=sorted(SPLITS), default="heldout")
    args = parser.parse_args()
    results = evaluate(args.split)
    for key, table in results.items():
        for scenario, s in table.items():
            print(f"{key:20s} {scenario:18s} det={s['detected']:3d} FP={s['falsePositives']:3d} FN={s['falseNegatives']:3d} "
                  f"late={s['late']:3d} falselyHealthy={s['falselyHealthy']:3d} delay={s['delayMinutes']} levels={s['levels']}")
    rule = decision(results)
    print("extended-signal rule:", rule)
    if args.split == "heldout":
        REPORT.write_text(json.dumps({
            "method": METHOD, "config": DEFAULT_CONFIG.__dict__, "split": args.split,
            "seeds": [SPLITS[args.split].start, SPLITS[args.split].stop - 1], "windowMinutes": WINDOW,
            "referenceMinutes": REFERENCE_MINUTES, "lateThresholdMinutes": LATE_MINUTES,
            "data": "Simulated minute telemetry from backend/seed.py profiles with injected onsets; not field data.",
            "results": results, "extendedSignalRuleOnThisSplit": rule,
        }, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote {REPORT}")


if __name__ == "__main__":
    main()
