from __future__ import annotations

import argparse
import random
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import init_db
from backend.app.repository import compute_prediction, insert_telemetry
from backend.seed import MACHINES, TYPE_PROFILE

random.seed(126)


def next_sensor_payload(machine_id: str, machine_type: str, tick: int) -> dict:
    profile = TYPE_PROFILE[machine_type]
    stress = 0.0
    anomaly = False

    if machine_id == "line3-palletize":
        stress = min(2.4, max(0, (tick - 8) / 14))
        anomaly = tick % 11 == 0 and tick > 8
    elif machine_id == "line2-conveyor":
        stress = min(1.3, max(0, (tick - 18) / 24))
        anomaly = tick % 17 == 0 and tick > 18

    temp = profile["temp"] + random.uniform(-0.5, 0.5) + stress * 6.5
    vibration = profile["vib"] + random.uniform(-0.08, 0.08) + stress * 0.75
    load = profile["load"] + random.uniform(-1.4, 1.4) + stress * 4.0
    energy = profile["energy"] + random.uniform(-0.28, 0.28) + stress * 1.2
    speed = profile["speed"] + random.uniform(-0.08 if machine_type == "conveyor" else -4, 0.08 if machine_type == "conveyor" else 4)

    return {
        "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "temp": round(temp, 2),
        "vibration": round(max(0.05, vibration), 3),
        "load": round(max(0, load), 2),
        "energy": round(max(0, energy), 2),
        "speed": round(max(0.1, speed), 2),
        "anomaly": anomaly,
    }


def stream(interval: float, iterations: int | None) -> None:
    init_db()
    tick = 0
    print("Starting SurpRice sensor stream. Press Ctrl+C to stop.")
    while iterations is None or tick < iterations:
        for machine_id, _, machine_type, _, _ in MACHINES:
            payload = next_sensor_payload(machine_id, machine_type, tick)
            insert_telemetry(machine_id, payload)
            compute_prediction(machine_id)
        tick += 1
        print(f"[{datetime.now().strftime('%H:%M:%S')}] inserted {len(MACHINES)} sensor packets and refreshed predictions")
        time.sleep(interval)


def main() -> None:
    parser = argparse.ArgumentParser(description="Simulate live IoT sensor packets into SQLite and refresh RUL predictions.")
    parser.add_argument("--interval", type=float, default=5.0, help="Seconds between telemetry batches.")
    parser.add_argument("--iterations", type=int, default=None, help="Stop after N batches. Omit for continuous stream.")
    args = parser.parse_args()
    stream(args.interval, args.iterations)


if __name__ == "__main__":
    main()
