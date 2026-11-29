from __future__ import annotations

import math
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.firebase_db import reset_collection, reset_subcollection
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


def main() -> None:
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
    start = datetime.now(timezone.utc).replace(second=0, microsecond=0) - timedelta(minutes=149)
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
    main()
