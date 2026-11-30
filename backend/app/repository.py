from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from google.cloud.firestore_v1 import Query
from google.cloud.firestore_v1 import ArrayUnion
from google.cloud.firestore_v1.base_query import FieldFilter

from .firebase_db import db, doc_to_dict, docs_to_dicts
from . import profiles
from .changepoint import calibrate_healthy_reference
from .ml import MODEL_READINESS, MODEL_VERSION, model_status, predict


LINE_IDS = profiles.line_ids()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def utc_today() -> date:
    return datetime.now(timezone.utc).date()


class Conflict(ValueError):
    """The request is valid but conflicts with the current state (HTTP 409)."""


MAX_SCHEDULE_DAYS = 730
SANDBOX_TTL_HOURS = 24


def _sandbox_fields(actor: dict | None, sandbox: bool) -> dict:
    """Guest actions are private to the guest's uid and expire; they never enter the shared plan."""
    if not sandbox:
        return {}
    expires = datetime.now(timezone.utc) + timedelta(hours=SANDBOX_TTL_HOURS)
    return {"sandbox_owner": (actor or {})["uid"], "expires_at": expires}


def _expired(row: dict) -> bool:
    expires = row.get("expires_at")
    if expires is None:
        return False
    if isinstance(expires, str):
        expires = datetime.fromisoformat(expires)
    return expires <= datetime.now(timezone.utc)


def visible_to(row: dict, viewer_uid: str | None) -> bool:
    """Shared actions are visible to everyone; a sandbox action only to its owner, until it expires."""
    owner = row.get("sandbox_owner")
    return owner is None or (owner == viewer_uid and not _expired(row))


def _authorize_change(action: dict, actor: dict | None, can_write_shared: bool) -> None:
    owner = action.get("sandbox_owner")
    if owner is not None:
        if owner != (actor or {}).get("uid") or _expired(action):
            raise KeyError(action["id"])  # someone else's (or an expired) sandbox action: not found
    elif not can_write_shared:
        raise PermissionError("Guests can change only their own sandbox actions; the shared plan needs an operator")


def _machine_ref(machine_id: str):
    return db().collection("machines").document(machine_id)


def _time_label(value: str | None) -> str:
    if not value:
        return "--:--"
    return value[11:16] if len(value) >= 16 else value[-5:]


DEGRADATION_HISTORY_MINUTES = 180


def _stored_degradation(degradation: dict | None) -> dict | None:
    """Firestore copy of the detector result without per-run indices."""
    if not degradation:
        return None
    return {key: value for key, value in degradation.items() if key not in ("onsetIndex", "alarmIndex")}


def _prediction_payload(result: dict[str, Any]) -> dict[str, Any]:
    return {
        "rul_value": int(result["rulValue"]),
        "rul_unit": result["rulUnit"],
        "rul_basis": result["rulBasis"],
        "health_score": result["healthScore"],
        "state": result["state"],
        "confidence": result["confidence"],
        "change_point": result["changePoint"],
        "degradation": _stored_degradation(result.get("degradation")),
        "reason": result["reason"],
        "factors_json": result["factorsJson"],
        "model_version": result["modelVersion"],
    }


def get_machines() -> list[dict]:
    rows = docs_to_dicts(list(db().collection("machines").stream()))
    return sorted(rows, key=lambda item: (item.get("line_id", ""), item.get("type", "")))


def get_machine(machine_id: str) -> dict | None:
    return doc_to_dict(_machine_ref(machine_id).get())


def get_telemetry_range(machine_id: str, start: str, end: str) -> list[dict]:
    snapshots = list(
        _machine_ref(machine_id)
        .collection("telemetry")
        .where(filter=FieldFilter("ts", ">=", start))
        .where(filter=FieldFilter("ts", "<=", end))
        .order_by("ts")
        .stream()
    )
    rows = docs_to_dicts(snapshots)
    for row in rows:
        row["time"] = _time_label(row.get("ts"))
    return rows


def reference_summary(reference: dict | None) -> dict | None:
    if not reference:
        return None
    return {"from": reference.get("from"), "to": reference.get("to"), "source": reference.get("source"),
            "calibratedAt": reference.get("calibratedAt"),
            "signals": sorted((reference.get("signals") or {}).keys())}


def calibrate_machine_reference(machine_id: str, start: str, end: str, source: str = "operator_confirmed_window",
                                actor: dict | None = None) -> dict:
    """Store a healthy reference calibrated from telemetry the operator confirms was healthy.

    Raises KeyError for an unknown machine and ValueError when the window is too short or not stable.
    """
    if not get_machine(machine_id):
        raise KeyError(machine_id)
    if start >= end:
        raise ValueError("start must be before end")
    rows = get_telemetry_range(machine_id, start, end)
    reference = calibrate_healthy_reference(rows, source=source)
    reference["calibratedAt"] = utc_now()
    if actor:
        reference["calibratedBy"] = actor
    _machine_ref(machine_id).update({"healthy_reference": reference})
    return reference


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
    # RUL features keep their 90-minute window; degradation detection gets a longer history so its
    # baseline is less likely to already contain the change.
    history = get_telemetry(machine_id, DEGRADATION_HISTORY_MINUTES)
    result = predict(machine, history[-90:], history, machine.get("healthy_reference"))
    ts = utc_now()
    status = _status_from_state(result["state"])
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
    return decode_prediction(data)


def decode_prediction(data: dict) -> dict:
    if "rul_unit" in data:
        unit = data["rul_unit"]
        value = data["rul_value"]
        basis = data["rul_basis"]
        if unit not in ("hours", "cycles") or (unit == "cycles" and "rul_hours" in data):
            raise ValueError("Invalid stored RUL unit or conflicting hour value")
    elif "rul_hours" in data:
        unit, value, basis = "hours", data["rul_hours"], "legacy_hours"
    else:
        raise ValueError("Stored prediction has no RUL unit metadata")
    return {
        "rulValue": value,
        "rulUnit": unit,
        "rulBasis": basis,
        "healthScore": data["health_score"],
        "state": data["state"],
        "confidence": data["confidence"],
        "changePoint": data["change_point"],
        "degradation": data.get("degradation"),
        "reason": data["reason"],
        "topFactors": json.loads(data["factors_json"]),
        "modelVersion": data["model_version"],
    }


def _status_from_state(state: str) -> str:
    return "emergency" if state == "Impaired" else "warning" if state == "Watch" else "unrated" if state in ("Uncalibrated", "Mixed units") else "normal"


def machine_health(machine_id: str) -> dict:
    machine = get_machine(machine_id)
    if not machine:
        raise KeyError(machine_id)
    telemetry = get_telemetry(machine_id, 60)
    prediction = latest_prediction(machine_id)
    latest = telemetry[-1] if telemetry else {}
    status = _status_from_state(prediction["state"])
    score = prediction["healthScore"]
    metrics = [max(0, min(100, score + offset)) for offset in [-5, -3, -2, 0, -1, 1, 0]] if score is not None else [None] * 7
    speed_unit = profiles.profile(machine["type"])["speedUnit"]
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
        "healthyReference": reference_summary(machine.get("healthy_reference")),
    }


def aggregate_line(line_id: str) -> dict:
    machines = [m for m in get_machines() if m["line_id"] == line_id]
    health = [machine_health(m["id"]) for m in machines]
    if not health:
        raise KeyError(line_id)
    score = round(sum(item["healthScore"] for item in health) / len(health)) if all(item["healthScore"] is not None for item in health) else None
    status = "emergency" if any(h["status"] == "emergency" for h in health) else "warning" if any(h["status"] == "warning" for h in health) else "unrated" if any(h["status"] == "unrated" for h in health) else "normal"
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
        "metrics": [round(sum(h["metrics"][i] for h in health) / len(health)) for i in range(7)] if score is not None else [None] * 7,
        "alertCount": sum(1 for h in health if h["status"] != "normal"),
    }


def aggregate_overall() -> dict:
    lines = [aggregate_line(line_id) for line_id in LINE_IDS]
    score = round(sum(line["healthScore"] for line in lines) / len(lines)) if all(line["healthScore"] is not None for line in lines) else None
    status = "emergency" if any(line["status"] == "emergency" for line in lines) else "warning" if any(line["status"] == "warning" for line in lines) else "unrated" if any(line["status"] == "unrated" for line in lines) else "normal"
    return {
        "id": "overall",
        "name": "Overall Factory",
        "status": status,
        "temp": f"{sum(float(line['temp'].replace('°C', '')) for line in lines) / len(lines):.1f}°C",
        "speed": "11.1k kg/h",
        "vibration": f"{sum(float(line['vibration'].split()[0]) for line in lines) / len(lines):.1f} mm/s",
        "healthScore": score,
        "metrics": [round(sum(line["metrics"][i] for line in lines) / len(lines)) for i in range(7)] if score is not None else [None] * 7,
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
        worst = _least_rul(line_predictions)
        return {**worst, "reason": f"Factory risk is led by {worst['source']}."}
    if asset_id in LINE_IDS:
        machines = [m for m in get_machines() if m["line_id"] == asset_id]
        predictions = [{**latest_prediction(m["id"]), "source": m["name"]} for m in machines]
        return _least_rul(predictions)
    return {**latest_prediction(asset_id), "source": get_machine(asset_id)["name"]}


def _least_rul(predictions: list[dict]) -> dict:
    units = {item["rulUnit"] for item in predictions}
    if len(units) != 1 or "mixed" in units:
        return {
            "rulValue": None, "rulUnit": "mixed", "rulBasis": "mixed",
            "healthScore": None, "state": "Mixed units", "confidence": None,
            "changePoint": "None", "degradation": None, "reason": "Cannot compare remaining cycles with remaining hours.",
            "topFactors": [], "modelVersion": "mixed", "source": "assets with mixed RUL units",
        }
    return min(predictions, key=lambda item: item["rulValue"])


def dashboard(asset_id: str) -> dict:
    model_status()  # Refresh model metadata even when predictions were read from Firestore.
    if asset_id in LINE_IDS or asset_id == "overall":
        telemetry_source = f"{asset_id}-palletize" if asset_id != "overall" else "line3-palletize"
    else:
        telemetry_source = asset_id
    prediction = asset_prediction(asset_id)
    readiness = dict(MODEL_READINESS)
    if prediction["rulUnit"] != readiness["rulUnit"] or prediction["rulBasis"] != readiness["rulBasis"]:
        readiness.update({"rulUnit": prediction["rulUnit"], "rulBasis": prediction["rulBasis"],
                          "validation": {"mae": None, "rmse": None, "r2": None, "unit": None}})
    return {
        "asset": asset_health(asset_id),
        "telemetry": get_telemetry(telemetry_source, 60),
        "prediction": prediction,
        "modelReadiness": readiness,
    }


def latest_model_run() -> dict:
    snapshots = list(db().collection("model_runs").order_by("ts", direction=Query.DESCENDING).limit(1).stream())
    run = docs_to_dicts(snapshots)[0] if snapshots else None
    if run and "metric_unit" not in run and "mae_hours" in run:
        run = {**run, "metric_unit": "hours", "rul_unit": "hours", "rul_basis": "legacy_hours",
               "mae_value": run["mae_hours"], "rmse_value": run["rmse_hours"]}
    return {"status": model_status(), "latestRun": run}


def insert_model_run(payload: dict[str, Any]) -> None:
    ts = payload["ts"]
    db().collection("model_runs").document(ts.replace(":", "-")).set(payload)


def maintenance_recommendation(prediction: dict) -> dict:
    value, unit = prediction["rulValue"], prediction["rulUnit"]
    degradation = prediction.get("degradation") or {}
    level = degradation.get("level")
    note = f" {degradation['summary']}" if degradation.get("detected") else ""
    if unit != "hours" or value is None:
        return {
            "priority": "review", "canSchedule": False, "degradationLevel": level,
            "summary": (
                f"{value} remaining cycles. Review operating rate before choosing a date; "
                "cycles cannot be converted to hours automatically."
                if unit == "cycles" else "RUL units are mixed or unavailable; review each machine separately."
            ) + note,
        }
    priority = "critical" if value < 96 else "dueSoon" if value < 180 else "planned"
    # A sustained sensor shift raises urgency even when the hour forecast still looks comfortable.
    if level == "Impaired" and priority == "planned":
        priority = "dueSoon"
    return {
        "priority": priority, "canSchedule": True, "degradationLevel": level,
        "summary": f"{value} estimated operating hours remain. {prediction['reason']}",
    }


def _maintenance_action(data: dict) -> dict:
    return {
        "id": data["id"], "machineId": data["machine_id"],
        "scheduledFor": data["scheduled_for"], "priority": data["priority"],
        "action": data["action"], "status": data["status"],
        "rulValue": data.get("rul_value"), "rulUnit": data.get("rul_unit", "unknown"),
        "rulBasis": data.get("rul_basis", "legacy_action"), "createdAt": data["created_at"],
        "updatedAt": data.get("updated_at", data["created_at"]),
        "completedAt": data.get("completed_at"),
        "history": data.get("history", []),
        "assetKind": data.get("asset_kind", "machine"),
        "trigger": data.get("trigger"),
        "dateSource": data.get("date_source"),
        "evidenceAtScheduling": data.get("evidence_at_scheduling"),
        "createdBy": data.get("created_by"),
        "sandbox": data.get("sandbox_owner") is not None,
        "expiresAt": (data["expires_at"].isoformat(timespec="seconds") if isinstance(data.get("expires_at"), datetime)
                      else data.get("expires_at")),
    }


def list_maintenance_actions(viewer_uid: str | None = None) -> list[dict]:
    snapshots = db().collection("maintenance_actions").order_by("created_at", direction=Query.DESCENDING).stream()
    return [_maintenance_action(data) for data in docs_to_dicts(list(snapshots)) if visible_to(data, viewer_uid)]


def maintenance_overview(viewer_uid: str | None = None) -> dict:
    actions = list_maintenance_actions(viewer_uid)
    machines = []
    for machine in get_machines():
        prediction = latest_prediction(machine["id"])
        health = machine_health(machine["id"])
        machines.append({
            "id": machine["id"], "name": machine["name"],
            "lineId": machine["line_id"], "type": machine["type"],
            "prediction": prediction, "health": health,
            "recommendation": maintenance_recommendation(prediction),
        })
    return {"machines": machines, "actions": actions}


def _validated_date(value: str | None) -> str:
    """A calendar date from today (UTC) up to two years ahead; past dates are rejected server-side."""
    if not value or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("scheduledFor must be an ISO date (YYYY-MM-DD)")
    try:
        chosen = date.fromisoformat(value)
    except ValueError as exc:
        raise ValueError("scheduledFor is not a valid calendar date") from exc
    today = utc_today()
    if chosen < today:
        raise ValueError(f"scheduledFor {value} is in the past (today is {today.isoformat()} UTC)")
    if chosen > today + timedelta(days=MAX_SCHEDULE_DAYS):
        raise ValueError(f"scheduledFor must be within {MAX_SCHEDULE_DAYS} days of today")
    return value


def active_action(asset_id: str, owner: str | None = None) -> dict | None:
    """The planned action for an asset in the shared plan (owner None) or in one guest's sandbox."""
    snapshots = db().collection("maintenance_actions").where(filter=FieldFilter("machine_id", "==", asset_id)).stream()
    return next((row for row in docs_to_dicts(list(snapshots)) if row.get("status") == "planned"
                 and row.get("sandbox_owner") == owner and not _expired(row)), None)


def _ensure_no_active_action(asset_id: str, owner: str | None = None) -> None:
    existing = active_action(asset_id, owner)
    if existing:
        raise Conflict(f"{asset_id} already has planned maintenance for {existing['scheduled_for']} "
                       f"(action {existing['id']}); reschedule or complete it instead of creating another")


def _guarded_update(ref, snapshot, changes: dict) -> None:
    """Update only if the document is unchanged since ``snapshot`` was read (optimistic concurrency)."""
    update_time = getattr(snapshot, "update_time", None)
    if update_time is None:  # in-memory test double
        ref.update(changes)
        return
    from google.api_core.exceptions import FailedPrecondition
    try:
        ref.update(changes, option=db().write_option(last_update_time=update_time))
    except FailedPrecondition:
        raise Conflict("This maintenance action changed while it was being edited; reload and try again") from None


def schedule_maintenance(machine_id: str, payload: dict, actor: dict | None = None, sandbox: bool = False) -> dict:
    machine = get_machine(machine_id)
    if not machine:
        raise KeyError(machine_id)
    prediction = latest_prediction(machine_id)
    recommendation = maintenance_recommendation(prediction)
    if not recommendation["canSchedule"]:
        raise ValueError("Cycle-based RUL cannot be converted to hours or used for time-based scheduling")
    priority = recommendation["priority"]
    scheduled_for = _validated_date(payload.get("scheduledFor") or utc_now()[:10])
    _ensure_no_active_action(machine_id, (actor or {}).get("uid") if sandbox else None)
    action = payload.get("action") or f"Inspect {machine['name']} based on RUL forecast"
    created_at = utc_now()
    event = {"type": "scheduled", "at": created_at, "scheduledFor": scheduled_for, "by": actor}
    doc = db().collection("maintenance_actions").document()
    row = {
        "id": doc.id,
        "machine_id": machine_id,
        "scheduled_for": scheduled_for,
        "priority": priority,
        "rul_value": prediction["rulValue"],
        "rul_unit": prediction["rulUnit"],
        "rul_basis": prediction["rulBasis"],
        "action": action,
        "status": "planned",
        "created_at": created_at,
        "updated_at": created_at,
        "created_by": actor,
        "history": [event],
        **_sandbox_fields(actor, sandbox),
    }
    doc.set(row)
    return _maintenance_action(row)


def reschedule_maintenance(action_id: str, scheduled_for: str, actor: dict | None = None,
                           can_write_shared: bool = True) -> dict:
    scheduled_for = _validated_date(scheduled_for)
    ref = db().collection("maintenance_actions").document(action_id)
    snapshot = ref.get()
    if not snapshot.exists:
        raise KeyError(action_id)
    action = doc_to_dict(snapshot)
    _authorize_change(action, actor, can_write_shared)
    if action["status"] != "planned":
        raise ValueError("Only planned maintenance can be rescheduled")
    if action["scheduled_for"] == scheduled_for:
        raise ValueError("Choose a different scheduled date")
    now = utc_now()
    event = {"type": "rescheduled", "at": now, "from": action["scheduled_for"], "to": scheduled_for, "by": actor}
    _guarded_update(ref, snapshot, {"scheduled_for": scheduled_for, "updated_at": now, "history": ArrayUnion([event])})
    return _maintenance_action(doc_to_dict(ref.get()))


def complete_maintenance(action_id: str, note: str | None = None, actor: dict | None = None,
                         can_write_shared: bool = True) -> dict:
    ref = db().collection("maintenance_actions").document(action_id)
    snapshot = ref.get()
    if not snapshot.exists:
        raise KeyError(action_id)
    action = doc_to_dict(snapshot)
    _authorize_change(action, actor, can_write_shared)
    if action["status"] != "planned":
        raise ValueError("Only planned maintenance can be completed")
    now = utc_now()
    event = {"type": "completed", "at": now, "note": (note or "").strip(), "by": actor}
    _guarded_update(ref, snapshot, {"status": "completed", "completed_at": now, "updated_at": now,
                                    "history": ArrayUnion([event])})
    return _maintenance_action(doc_to_dict(ref.get()))
