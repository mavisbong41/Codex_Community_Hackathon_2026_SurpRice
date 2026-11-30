"""Seed the synthetic rice-factory demo (machines, telemetry, model-backed predictions).

    py backend/seed.py                          # emulator: reset demo collections and reseed
    py backend/seed.py --if-empty               # any project: seed only when no machines exist (non-destructive)
    py backend/seed.py --confirm-project <id>   # real project: reset and reseed, only if <id> is the configured project

Resetting deletes machines, their telemetry and predictions, maintenance actions and model runs. Against a
real Firestore project (no FIRESTORE_EMULATOR_HOST) it is refused unless --confirm-project names the
configured FIREBASE_PROJECT_ID. Bearing assets are never touched.
"""

from __future__ import annotations

import argparse
import math
import os
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.firebase_db import DEFAULT_PROJECT_ID, db, reset_collection, reset_subcollection
from backend.app.ml import artifact_unit, load_artifact
from backend.app import profiles
from backend.app.repository import (
    calibrate_machine_reference, compute_prediction, insert_model_run, insert_telemetry, upsert_machine,
)

random.seed(42)

# Demo machine instances and telemetry profiles: backend/config/machine_profiles.json
MACHINES = profiles.demo_machines()
TYPE_PROFILE = profiles.demo_telemetry()


def generate_row(machine_id: str, machine_type: str, minute: int, ts: datetime) -> tuple:
    p = TYPE_PROFILE[machine_type]
    wave = math.sin(minute / 8) * 0.5
    noise = lambda scale: random.uniform(-scale, scale)
    degradation = 0.0
    anomaly = 0

    if machine_id == "line2-conveyor" and minute > 92:
        degradation = (minute - 92) / 42
        anomaly = 1 if minute in (105, 126) else 0
    if machine_id == "line3-palletize" and minute > 70:
        degradation = (minute - 70) / 18
        anomaly = 1 if minute in (81, 96, 114, 132) else 0

    temp = p["temp"] + wave + noise(0.45) + degradation * 6.4
    vibration = p["vib"] + noise(0.08) + degradation * 0.72
    load = p["load"] + math.sin(minute / 6) * 2 + noise(0.9) + degradation * 3.6
    energy = p["energy"] + noise(0.25) + degradation * 1.2
    speed = p["speed"] + noise(0.08 if machine_type == "conveyor" else 5)

    return (
        machine_id,
        ts.isoformat(timespec="seconds"),
        round(temp, 2),
        round(max(0.1, vibration), 3),
        round(load, 2),
        round(energy, 2),
        round(max(0.1, speed), 2),
        anomaly,
    )


def configured_project() -> str:
    return os.getenv("FIREBASE_PROJECT_ID", DEFAULT_PROJECT_ID)


def destructive_reset_allowed(confirm_project: str | None) -> bool:
    """The emulator may always be reset; a real project only when its id is confirmed explicitly."""
    if os.getenv("FIRESTORE_EMULATOR_HOST"):
        return True
    return confirm_project is not None and confirm_project == configured_project()


def has_machines() -> bool:
    return bool(list(db().collection("machines").limit(1).stream()))


def main(argv: list[str] | tuple = ()) -> None:
    parser = argparse.ArgumentParser(description="Seed the synthetic rice-factory demo.")
    parser.add_argument("--if-empty", action="store_true", help="seed only when no machines exist; never delete")
    parser.add_argument("--confirm-project", help="required to reset a real (non-emulator) Firestore project")
    args = parser.parse_args(list(argv))

    artifact = load_artifact()
    if artifact is None:
        raise RuntimeError(
            "No dashboard model found. Run 'npm run model:train:synthetic' explicitly "
            "before seeding the demo, or supply a compatible deployed model."
        )
    unit, basis = artifact_unit(artifact)
    if unit != "hours":
        raise RuntimeError("The factory demo requires an hour-based model; CMAPSS cycle estimates cannot be seeded as hours")
    metrics = artifact["metrics"]
    if args.if_empty:
        if has_machines():
            print("Demo data already present; nothing changed (--if-empty).")
            return
    elif not destructive_reset_allowed(args.confirm_project):
        raise RuntimeError(
            f"Refusing to reset collections in Firestore project '{configured_project()}' without the emulator. "
            f"Use --if-empty for a non-destructive first seed, or --confirm-project {configured_project()} "
            "if you are authorised to delete and reseed this project's demo data.")
    start = datetime.now(timezone.utc).replace(second=0, microsecond=0) - timedelta(minutes=149)
    if not args.if_empty:
        for machine_id, *_ in MACHINES:
            reset_subcollection("machines", machine_id, "telemetry")
            reset_subcollection("machines", machine_id, "predictions")
        reset_collection("maintenance_actions")
        reset_collection("machines")
        reset_collection("model_runs")

    for machine_id, line_id, machine_type, name, rated_speed in MACHINES:
        upsert_machine(
            {
                "id": machine_id,
                "line_id": line_id,
                "type": machine_type,
                "name": name,
                "install_date": "2024-01-15",
                "rated_speed": rated_speed,
                "status": "normal",
            }
        )
        for minute in range(150):
            row = generate_row(machine_id, machine_type, minute, start + timedelta(minutes=minute))
            insert_telemetry(
                machine_id,
                {
                    "ts": row[1],
                    "temp": row[2],
                    "vibration": row[3],
                    "load": row[4],
                    "energy": row[5],
                    "speed": row[6],
                    "anomaly": bool(row[7]),
                },
            )

    insert_model_run(
        {
            "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "model_name": "GradientBoostingRegressor",
            "dataset": artifact["dataset"],
            "rul_unit": unit,
            "rul_basis": basis,
            "metric_unit": unit,
            "mae_value": metrics["maeHours"],
            "rmse_value": metrics["rmseHours"],
            "mae_hours": metrics["maeHours"],
            "rmse_hours": metrics["rmseHours"],
            "r2": metrics["r2"],
            "notes": "Latest persisted training metrics used by API inference",
        }
    )

    # Demo assumption: the first 40 seeded minutes are healthy by construction (seeded degradation starts at
    # minute 70 or later), so they stand in for an operator-confirmed healthy period.
    for machine_id, *_ in MACHINES:
        calibrate_machine_reference(
            machine_id, start.isoformat(timespec="seconds"),
            (start + timedelta(minutes=39)).isoformat(timespec="seconds"), source="demo_seed_known_healthy")
        compute_prediction(machine_id)

    print("Seeded Firebase Firestore with machines, telemetry, model-backed predictions, and training metrics.")


if __name__ == "__main__":
    main(sys.argv[1:])
