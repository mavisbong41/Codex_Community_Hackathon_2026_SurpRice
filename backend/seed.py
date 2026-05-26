from __future__ import annotations

import math
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import connect, init_db
from backend.app.ml import load_artifact
from backend.app.repository import compute_prediction
from backend.train_model import DATASET_NAME, train

random.seed(42)

MACHINES = [
    ("line1-husker", "line1", "husker", "Line 1 · Paddy Husker 01", "455 kg/h"),
    ("line1-milling", "line1", "milling", "Line 1 · Rice Milling Unit 01", "820 kg/h"),
    ("line1-conveyor", "line1", "conveyor", "Line 1 · Conveyor Belt 01", "1.2 m/s"),
    ("line1-palletize", "line1", "palletize", "Line 1 · Palletizing Robot 01", "19 boxes/min"),
    ("line2-husker", "line2", "husker", "Line 2 · Paddy Husker 02", "460 kg/h"),
    ("line2-milling", "line2", "milling", "Line 2 · Rice Milling Unit 02", "805 kg/h"),
    ("line2-conveyor", "line2", "conveyor", "Line 2 · Conveyor Belt 02", "1.1 m/s"),
    ("line2-palletize", "line2", "palletize", "Line 2 · Palletizing Robot 02", "17 boxes/min"),
    ("line3-husker", "line3", "husker", "Line 3 · Paddy Husker 03", "458 kg/h"),
    ("line3-milling", "line3", "milling", "Line 3 · Rice Milling Unit 03", "812 kg/h"),
    ("line3-conveyor", "line3", "conveyor", "Line 3 · Conveyor Belt 03", "1.3 m/s"),
    ("line3-palletize", "line3", "palletize", "Line 3 · Palletizing Robot 03", "18 boxes/min"),
]

TYPE_PROFILE = {
    "husker": {"temp": 44, "vib": 0.85, "load": 76, "energy": 11.2, "speed": 455},
    "milling": {"temp": 42, "vib": 0.72, "load": 74, "energy": 12.6, "speed": 810},
    "conveyor": {"temp": 37, "vib": 0.55, "load": 68, "energy": 7.4, "speed": 1.1},
    "palletize": {"temp": 39, "vib": 0.62, "load": 70, "energy": 9.8, "speed": 18},
}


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
    init_db()
    artifact = load_artifact() or train()
    metrics = artifact["metrics"]
    start = datetime.now(timezone.utc).replace(second=0, microsecond=0) - timedelta(minutes=149)
    with connect() as conn:
        conn.execute("DELETE FROM maintenance_actions")
        conn.execute("DELETE FROM predictions")
        conn.execute("DELETE FROM telemetry")
        conn.execute("DELETE FROM machines")
        conn.execute("DELETE FROM model_runs")

        conn.executemany(
            """
            INSERT INTO machines(id, line_id, type, name, install_date, rated_speed, status)
            VALUES(?, ?, ?, ?, '2024-01-15', ?, 'normal')
            """,
            MACHINES,
        )

        rows = []
        for machine_id, _, machine_type, _, _ in MACHINES:
            for minute in range(150):
                rows.append(generate_row(machine_id, machine_type, minute, start + timedelta(minutes=minute)))

        conn.executemany(
            """
            INSERT INTO telemetry(machine_id, ts, temp, vibration, load, energy, speed, anomaly)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )

        conn.execute(
            """
            INSERT INTO model_runs(ts, model_name, dataset, mae_hours, rmse_hours, r2, notes)
            VALUES(?, 'GradientBoostingRegressor', ?, ?, ?, ?, 'Latest persisted training metrics used by API inference')
            """,
            (
                datetime.now(timezone.utc).isoformat(timespec="seconds"),
                DATASET_NAME,
                metrics["maeHours"],
                metrics["rmseHours"],
                metrics["r2"],
            ),
        )

    for machine_id, *_ in MACHINES:
        compute_prediction(machine_id)

    print("Seeded backend/data/surprice.db with machines, telemetry, model-backed predictions, and training metrics.")


if __name__ == "__main__":
    main()
