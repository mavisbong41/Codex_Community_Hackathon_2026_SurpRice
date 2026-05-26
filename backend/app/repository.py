from __future__ import annotations

import json
from datetime import datetime, timezone

from .db import connect, rows_to_dicts
from .ml import MODEL_READINESS, MODEL_VERSION, model_status, predict


LINE_IDS = ("line1", "line2", "line3")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def get_machines() -> list[dict]:
    with connect() as conn:
        return rows_to_dicts(conn.execute("SELECT * FROM machines ORDER BY line_id, type"))


def get_machine(machine_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM machines WHERE id = ?", (machine_id,)).fetchone()
        return dict(row) if row else None


def get_telemetry(machine_id: str, minutes: int = 60) -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT ts, strftime('%H:%M', ts) AS time, temp, vibration, load, energy, speed, anomaly
            FROM telemetry
            WHERE machine_id = ?
            ORDER BY ts DESC
            LIMIT ?
            """,
            (machine_id, minutes),
        ).fetchall()
    return list(reversed(rows_to_dicts(rows)))


def insert_telemetry(machine_id: str, payload: dict) -> dict:
    ts = payload.get("ts") or utc_now()
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO telemetry(machine_id, ts, temp, vibration, load, energy, speed, anomaly)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                machine_id,
                ts,
                payload.get("temp"),
                payload.get("vibration"),
                payload.get("load"),
                payload.get("energy"),
                payload.get("speed"),
                int(bool(payload.get("anomaly", False))),
            ),
        )
    return {"machineId": machine_id, "ts": ts, **payload}


def compute_prediction(machine_id: str) -> dict:
    machine = get_machine(machine_id)
    if not machine:
        raise KeyError(machine_id)
    rows = get_telemetry(machine_id, 90)
    result = predict(machine, rows)
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO predictions(machine_id, ts, rul_hours, health_score, state, confidence,
              change_point, reason, factors_json, model_version)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                machine_id,
                utc_now(),
                result["rulHours"],
                result["healthScore"],
                result["state"],
                result["confidence"],
                result["changePoint"],
                result["reason"],
                result["factorsJson"],
                MODEL_VERSION,
            ),
        )
        conn.execute(
            "UPDATE machines SET status = ? WHERE id = ?",
            ("emergency" if result["state"] == "Impaired" else "warning" if result["state"] == "Watch" else "normal", machine_id),
        )
    return result


def latest_prediction(machine_id: str) -> dict:
    with connect() as conn:
        row = conn.execute(
            """
            SELECT * FROM predictions
            WHERE machine_id = ?
            ORDER BY ts DESC
            LIMIT 1
            """,
            (machine_id,),
        ).fetchone()
    if not row:
        return compute_prediction(machine_id)
    data = dict(row)
    return {
        "rulHours": data["rul_hours"],
        "healthScore": data["health_score"],
        "state": data["state"],
        "confidence": data["confidence"],
        "changePoint": data["change_point"],
        "reason": data["reason"],
        "topFactors": json.loads(data["factors_json"]),
        "modelVersion": data["model_version"],
    }


def machine_health(machine_id: str) -> dict:
    machine = get_machine(machine_id)
    if not machine:
        raise KeyError(machine_id)
    telemetry = get_telemetry(machine_id, 60)
    prediction = latest_prediction(machine_id)
    latest = telemetry[-1] if telemetry else {}
    status = "emergency" if prediction["state"] == "Impaired" else "warning" if prediction["state"] == "Watch" else "normal"
    metrics = [max(0, min(100, prediction["healthScore"] + offset)) for offset in [-5, -3, -2, 0, -1, 1, 0]]
    speed_unit = "m/s" if machine["type"] == "conveyor" else "boxes/min" if machine["type"] == "palletize" else "kg/h"
    return {
        "id": machine_id,
        "name": machine["name"],
        "lineId": machine["line_id"],
        "type": machine["type"],
        "status": status,
        "temp": f"{float(latest.get('temp') or 0):.1f}°C",
        "speed": f"{float(latest.get('speed') or 0):.1f} {speed_unit}",
        "vibration": f"{float(latest.get('vibration') or 0):.1f} mm/s",
        "healthScore": prediction["healthScore"],
        "metrics": metrics,
    }


def aggregate_line(line_id: str) -> dict:
    machines = [m for m in get_machines() if m["line_id"] == line_id]
    health = [machine_health(m["id"]) for m in machines]
    if not health:
        raise KeyError(line_id)
    score = round(sum(item["healthScore"] for item in health) / len(health))
    status = "emergency" if any(h["status"] == "emergency" for h in health) else "warning" if any(h["status"] == "warning" for h in health) else "normal"
    avg_temp = sum(float(h["temp"].replace("°C", "")) for h in health) / len(health)
    avg_vib = sum(float(h["vibration"].split()[0]) for h in health) / len(health)
    return {
        "id": line_id,
        "name": f"Production Line {line_id[-1]}",
        "status": status,
        "temp": f"{avg_temp:.1f}°C",
        "speed": f"{sum(float(h['speed'].split()[0]) for h in health):.0f} kg/h",
        "vibration": f"{avg_vib:.1f} mm/s",
        "healthScore": score,
        "metrics": [round(sum(h["metrics"][i] for h in health) / len(health)) for i in range(7)],
        "alertCount": sum(1 for h in health if h["status"] != "normal"),
    }


def aggregate_overall() -> dict:
    lines = [aggregate_line(line_id) for line_id in LINE_IDS]
    score = round(sum(line["healthScore"] for line in lines) / len(lines))
    status = "emergency" if any(line["status"] == "emergency" for line in lines) else "warning" if any(line["status"] == "warning" for line in lines) else "normal"
    return {
        "id": "overall",
        "name": "Overall Factory",
        "status": status,
        "temp": f"{sum(float(line['temp'].replace('°C', '')) for line in lines) / len(lines):.1f}°C",
        "speed": "11.1k kg/h",
        "vibration": f"{sum(float(line['vibration'].split()[0]) for line in lines) / len(lines):.1f} mm/s",
        "healthScore": score,
        "metrics": [round(sum(line["metrics"][i] for line in lines) / len(lines)) for i in range(7)],
        "alertCount": sum(line["alertCount"] for line in lines),
    }


def asset_health(asset_id: str) -> dict:
    if asset_id == "overall":
        return aggregate_overall()
    if asset_id in LINE_IDS:
        return aggregate_line(asset_id)
    return machine_health(asset_id)


def asset_prediction(asset_id: str) -> dict:
    if asset_id == "overall":
        line_predictions = [asset_prediction(line_id) for line_id in LINE_IDS]
        worst = min(line_predictions, key=lambda item: item["rulHours"])
        return {**worst, "reason": f"Factory risk is led by {worst['source']}."}
    if asset_id in LINE_IDS:
        machines = [m for m in get_machines() if m["line_id"] == asset_id]
        predictions = [{**latest_prediction(m["id"]), "source": m["name"]} for m in machines]
        return min(predictions, key=lambda item: item["rulHours"])
    return {**latest_prediction(asset_id), "source": get_machine(asset_id)["name"]}


def dashboard(asset_id: str) -> dict:
    if asset_id in LINE_IDS or asset_id == "overall":
        telemetry_source = f"{asset_id}-palletize" if asset_id != "overall" else "line3-palletize"
    else:
        telemetry_source = asset_id
    return {
        "asset": asset_health(asset_id),
        "telemetry": get_telemetry(telemetry_source, 60),
        "prediction": asset_prediction(asset_id),
        "modelReadiness": MODEL_READINESS,
    }


def latest_model_run() -> dict:
    with connect() as conn:
        row = conn.execute(
            """
            SELECT * FROM model_runs
            ORDER BY ts DESC
            LIMIT 1
            """
        ).fetchone()
    run = dict(row) if row else None
    return {"status": model_status(), "latestRun": run}


def schedule_maintenance(machine_id: str, payload: dict) -> dict:
    machine = get_machine(machine_id)
    if not machine:
        raise KeyError(machine_id)
    prediction = latest_prediction(machine_id)
    priority = "critical" if prediction["rulHours"] < 96 else "dueSoon" if prediction["rulHours"] < 180 else "planned"
    scheduled_for = payload.get("scheduledFor") or utc_now()[:10]
    action = payload.get("action") or f"Inspect {machine['name']} based on RUL forecast"
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO maintenance_actions(machine_id, scheduled_for, priority, action, status, created_at)
            VALUES(?, ?, ?, ?, 'planned', ?)
            """,
            (machine_id, scheduled_for, priority, action, utc_now()),
        )
    return {"id": cur.lastrowid, "machineId": machine_id, "scheduledFor": scheduled_for, "priority": priority, "action": action}
