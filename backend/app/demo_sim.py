"""On-demand synthetic telemetry for the hosted demo (no background process).

A signed-in user may advance the synthetic rice factory by a few minutes. The server generates the readings
(continuing each machine's seeded behaviour), stores them and runs the real RUL model on each machine. Every
reading is synthetic and is labelled as such everywhere it is shown.

Quota protection, persisted in Firestore so it survives restarts and cold starts:
- one run at a time across all users, at most once per DEMO_SIM_COOLDOWN_SECONDS (default 300);
- at most DEMO_SIM_DAILY_RUNS runs per UTC day (default 8);
- at most DEMO_SIM_MAX_MINUTES minutes per run (default 15).
One 10-minute run costs about 2.2k document reads (180-minute history per machine) and 160 writes.
"""

from __future__ import annotations

import math
import os
import random
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from . import profiles
from .firebase_db import db, read_doc, write_set, write_update

SEED_LAST_MINUTE = 149  # backend/seed.py generates minutes 0..149
# Seeded degradation: (start minute, minutes per unit of degradation)
DEGRADATION = {"line2-conveyor": (92, 42), "line3-palletize": (70, 18)}
SEEDED_ANOMALY_MINUTES = {"line2-conveyor": (105, 126), "line3-palletize": (81, 96, 114, 132)}


def demo_row(machine_id: str, machine_type: str, minute: int, ts: datetime, rng) -> dict:
    """One synthetic reading. Identical to the original seed generator for minutes 0..149; afterwards a degraded
    machine stays at its minute-149 level (no unbounded drift) with an occasional flagged anomaly."""
    p = profiles.demo_telemetry()[machine_type]
    wave = math.sin(minute / 8) * 0.5
    noise = lambda scale: rng.uniform(-scale, scale)  # noqa: E731 - same call order as the original seed
    degradation = 0.0
    anomaly = 0
    if machine_id in DEGRADATION:
        start, rate = DEGRADATION[machine_id]
        effective = min(minute, SEED_LAST_MINUTE)
        if effective > start:
            degradation = (effective - start) / rate
        if minute <= SEED_LAST_MINUTE:
            anomaly = 1 if minute in SEEDED_ANOMALY_MINUTES[machine_id] else 0
        else:
            anomaly = 1 if minute % 29 == 0 else 0

    temp = p["temp"] + wave + noise(0.45) + degradation * 6.4
    vibration = p["vib"] + noise(0.08) + degradation * 0.72
    load = p["load"] + math.sin(minute / 6) * 2 + noise(0.9) + degradation * 3.6
    energy = p["energy"] + noise(0.25) + degradation * 1.2
    speed = p["speed"] + noise(0.08 if machine_type == "conveyor" else 5)
    return {
        "ts": ts.isoformat(timespec="seconds"),
        "temp": round(temp, 2),
        "vibration": round(max(0.1, vibration), 3),
        "load": round(load, 2),
        "energy": round(energy, 2),
        "speed": round(max(0.1, speed), 2),
        "anomaly": bool(anomaly),
    }


def limits() -> dict:
    return {
        "cooldownSeconds": int(os.getenv("DEMO_SIM_COOLDOWN_SECONDS", 300)),
        "dailyRuns": int(os.getenv("DEMO_SIM_DAILY_RUNS", 8)),
        "maxMinutes": int(os.getenv("DEMO_SIM_MAX_MINUTES", 15)),
    }


def _state_ref():
    return db().collection("demo_state").document("simulation")


def status(now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    snapshot = read_doc(_state_ref())
    state = (snapshot.to_dict() or {}) if snapshot.exists else {}
    cfg = limits()
    today = now.date().isoformat()
    runs_today = state.get("runs_today", 0) if state.get("day") == today else 0
    next_at = None
    if state.get("last_run_at"):
        candidate = datetime.fromisoformat(state["last_run_at"]) + timedelta(seconds=cfg["cooldownSeconds"])
        if candidate > now:
            next_at = candidate
    return {
        "synthetic": True,
        "lastRunAt": state.get("last_run_at"),
        "lastRunBy": (state.get("last_by") or {}).get("label"),
        "lastMinutes": state.get("last_minutes"),
        "runsToday": runs_today,
        "runsRemainingToday": max(0, cfg["dailyRuns"] - runs_today),
        "nextAvailableAt": next_at.isoformat(timespec="seconds") if next_at else None,
        "limits": cfg,
    }


def run(minutes: int, actor: dict, now: datetime | None = None) -> dict:
    """Append ``minutes`` synthetic readings to every demo machine and refresh predictions with the RUL model."""
    from .repository import compute_prediction, get_machines, get_telemetry, insert_telemetry

    now = (now or datetime.now(timezone.utc)).replace(second=0, microsecond=0)
    cfg = limits()
    if not 1 <= minutes <= cfg["maxMinutes"]:
        raise HTTPException(status_code=422, detail=f"minutes must be between 1 and {cfg['maxMinutes']}")
    current = status(now)
    if current["runsRemainingToday"] <= 0:
        raise HTTPException(status_code=429, detail="The daily simulation allowance is used up; it resets at 00:00 UTC")
    if current["nextAvailableAt"]:
        raise HTTPException(status_code=429, detail=f"A simulation ran recently; the next run is available at "
                                                    f"{current['nextAvailableAt']} UTC", headers={"Retry-After": "60"})
    # Claim the slot before generating, so concurrent requests cannot both run.
    write_set(_state_ref(), {"day": now.date().isoformat(), "runs_today": current["runsToday"] + 1,
                      "last_run_at": now.isoformat(timespec="seconds"), "last_by": actor, "last_minutes": minutes})

    machines = get_machines()
    results = []
    for machine in machines:
        last = get_telemetry(machine["id"], 1)
        last_ts = datetime.fromisoformat(last[-1]["ts"]) if last else now - timedelta(minutes=minutes)
        start_minute = int(machine.get("demo_minute", SEED_LAST_MINUTE))
        for i in range(1, minutes + 1):
            ts = max(now - timedelta(minutes=minutes - i), last_ts + timedelta(minutes=i))
            minute = start_minute + i
            rng = random.Random(f"{machine['id']}:{minute}")
            insert_telemetry(machine["id"], demo_row(machine["id"], machine["type"], minute, ts, rng))
        write_update(db().collection("machines").document(machine["id"]), {"demo_minute": start_minute + minutes})
        prediction = compute_prediction(machine["id"])
        results.append({"machineId": machine["id"], "rulValue": prediction["rulValue"], "rulUnit": prediction["rulUnit"],
                        "state": prediction["state"], "modelVersion": prediction["modelVersion"]})
    return {"synthetic": True, "minutesAdded": minutes, "machines": results, "status": status(now)}
