from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from google.cloud.firestore_v1 import Query

from .firebase_db import db, doc_to_dict, docs_to_dicts
from .ml import MODEL_READINESS, MODEL_VERSION, model_status, predict


LINE_IDS = ("line1", "line2", "line3")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _machine_ref(machine_id: str):
    return db().collection("machines").document(machine_id)


def _time_label(value: str | None) -> str:
    if not value:
        return "--:--"
    return value[11:16] if len(value) >= 16 else value[-5:]


def _prediction_payload(result: dict[str, Any]) -> dict[str, Any]:
    return {
        "rul_hours": int(result["rulHours"]),
        "health_score": int(result["healthScore"]),
        "state": result["state"],
        "confidence": int(result["confidence"]),
        "change_point": result["changePoint"],
        "reason": result["reason"],
        "factors_json": result["factorsJson"],
        "model_version": result["modelVersion"],
    }


def get_machines() -> list[dict]:
    rows = docs_to_dicts(list(db().collection("machines").stream()))
    return sorted(rows, key=lambda item: (item.get("line_id", ""), item.get("type", "")))


def get_machine(machine_id: str) -> dict | None:
    return doc_to_dict(_machine_ref(machine_id).get())


def upsert_machine(machine: dict[str, Any]) -> None:
    machine_id = machine["id"]
    payload = {key: value for key, value in machine.items() if key != "id"}
    _machine_ref(machine_id).set(payload)


def get_telemetry(machine_id: str, minutes: int = 60) -> list[dict]:
    snapshots = list(
        _machine_ref(machine_id)
        .collection("telemetry")
        .order_by("ts", direction=Query.DESCENDING)
        .limit(minutes)
        .stream()
    )
    rows = docs_to_dicts(snapshots)
    rows.reverse()
    for row in rows:
        row["time"] = _time_label(row.get("ts"))
        row["anomaly"] = int(bool(row.get("anomaly", False)))
    return rows


def insert_telemetry(machine_id: str, payload: dict) -> dict:
    ts = payload.get("ts") or utc_now()
    row = {
        "machine_id": machine_id,
        "ts": ts,
        "temp": payload.get("temp"),
        "vibration": payload.get("vibration"),
        "load": payload.get("load"),
        "energy": payload.get("energy"),
        "speed": payload.get("speed"),
        "anomaly": bool(payload.get("anomaly", False)),
    }
    _machine_ref(machine_id).collection("telemetry").document(ts.replace(":", "-")).set(row)
    return {"machineId": machine_id, **row, "time": _time_label(ts)}


def compute_prediction(machine_id: str) -> dict:
    machine = get_machine(machine_id)
    if not machine:
        raise KeyError(machine_id)
    rows = get_telemetry(machine_id, 90)
    result = predict(machine, rows)
    ts = utc_now()
    status = "emergency" if result["state"] == "Impaired" else "warning" if result["state"] == "Watch" else "normal"
    _machine_ref(machine_id).collection("predictions").document(ts.replace(":", "-")).set(
        {"machine_id": machine_id, "ts": ts, **_prediction_payload(result)}
    )
    _machine_ref(machine_id).update({"status": status})
    return result


def latest_prediction(machine_id: str) -> dict:
    snapshots = list(
        _machine_ref(machine_id)
        .collection("predictions")
        .order_by("ts", direction=Query.DESCENDING)
        .limit(1)
        .stream()
    )
    if not snapshots:
        return compute_prediction(machine_id)
    data = docs_to_dicts(snapshots)[0]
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
    snapshots = list(db().collection("model_runs").order_by("ts", direction=Query.DESCENDING).limit(1).stream())
    run = docs_to_dicts(snapshots)[0] if snapshots else None
    return {"status": model_status(), "latestRun": run}


def insert_model_run(payload: dict[str, Any]) -> None:
    ts = payload["ts"]
    db().collection("model_runs").document(ts.replace(":", "-")).set(payload)


def schedule_maintenance(machine_id: str, payload: dict) -> dict:
    machine = get_machine(machine_id)
    if not machine:
        raise KeyError(machine_id)
    prediction = latest_prediction(machine_id)
    priority = "critical" if prediction["rulHours"] < 96 else "dueSoon" if prediction["rulHours"] < 180 else "planned"
    scheduled_for = payload.get("scheduledFor") or utc_now()[:10]
    action = payload.get("action") or f"Inspect {machine['name']} based on RUL forecast"
    created_at = utc_now()
    doc = db().collection("maintenance_actions").document()
    row = {
        "id": doc.id,
        "machine_id": machine_id,
        "scheduled_for": scheduled_for,
        "priority": priority,
        "action": action,
        "status": "planned",
        "created_at": created_at,
    }
    doc.set(row)
    return {"id": doc.id, "machineId": machine_id, "scheduledFor": scheduled_for, "priority": priority, "action": action}
