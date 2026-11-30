from __future__ import annotations

import json
import os
import re
import threading
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any

from google.cloud.firestore_v1 import Query
from google.cloud.firestore_v1 import ArrayUnion
from google.cloud.firestore_v1.base_query import FieldFilter

from .firebase_db import db, doc_to_dict, docs_to_dicts, read_doc, read_stream, write_set, write_update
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
    rows = docs_to_dicts(read_stream(db().collection("machines")))
    return sorted(rows, key=lambda item: (item.get("line_id", ""), item.get("type", "")))


def get_machine(machine_id: str) -> dict | None:
    return doc_to_dict(read_doc(_machine_ref(machine_id)))


def get_telemetry_range(machine_id: str, start: str, end: str) -> list[dict]:
    snapshots = read_stream(
        _machine_ref(machine_id)
        .collection("telemetry")
        .where(filter=FieldFilter("ts", ">=", start))
        .where(filter=FieldFilter("ts", "<=", end))
        .order_by("ts")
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
    write_update(_machine_ref(machine_id), {"healthy_reference": reference})
    clear_read_cache()
    return reference


def upsert_machine(machine: dict[str, Any]) -> None:
    machine_id = machine["id"]
    payload = {key: value for key, value in machine.items() if key != "id"}
    write_set(_machine_ref(machine_id), payload)
    clear_read_cache()


def get_telemetry(machine_id: str, minutes: int = 60) -> list[dict]:
    snapshots = read_stream(
        _machine_ref(machine_id)
        .collection("telemetry")
        .order_by("ts", direction=Query.DESCENDING)
        .limit(minutes)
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
    write_set(_machine_ref(machine_id).collection("telemetry").document(ts.replace(":", "-")), row)
    clear_read_cache()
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
    write_set(_machine_ref(machine_id).collection("predictions").document(ts.replace(":", "-")),
              {"machine_id": machine_id, "ts": ts, **_prediction_payload(result)})
    write_update(_machine_ref(machine_id), {"status": status})
    clear_read_cache()
    return result


def stored_prediction(machine_id: str) -> dict | None:
    """The newest persisted prediction, or None. Never computes or writes anything."""
    snapshots = read_stream(
        _machine_ref(machine_id)
        .collection("predictions")
        .order_by("ts", direction=Query.DESCENDING)
        .limit(1)
    )
    return decode_prediction(docs_to_dicts(snapshots)[0]) if snapshots else None


def unavailable_prediction() -> dict:
    """Shown when a machine has no stored prediction yet: no value is invented."""
    return {
        "rulValue": None, "rulUnit": "unavailable", "rulBasis": "none", "healthScore": None,
        "state": "No prediction", "confidence": None, "changePoint": None, "degradation": None,
        "reason": "No prediction has been stored for this machine yet. One is produced when telemetry is ingested "
                  "or a simulation runs.",
        "topFactors": [], "modelVersion": None, "available": False,
    }


def latest_prediction(machine_id: str) -> dict:
    """Read path: the stored prediction or an explicit 'unavailable' record. Safe for GET requests."""
    return stored_prediction(machine_id) or unavailable_prediction()


def prediction_for_write(machine_id: str) -> dict:
    """Write path (an authorised action that needs a prediction): use the stored one or compute and persist it."""
    return stored_prediction(machine_id) or compute_prediction(machine_id)


def latest_reading(machine_id: str) -> dict:
    """The newest telemetry reading (one document read)."""
    rows = get_telemetry(machine_id, 1)
    return rows[-1] if rows else {}


# ---------------------------------------------------------------- shared read snapshot
# Read endpoints share one snapshot of machines, their latest prediction and latest reading, cached in-process for
# READ_CACHE_SECONDS and cleared by every write this process makes. A refresh costs 3 reads per machine instead of
# the ~64 the endpoints used to spend independently. Sandbox-visible maintenance actions are never cached.
_READ_CACHE: dict = {"client": None, "at": 0.0, "fleet": None, "telemetry": {}}
_READ_CACHE_LOCK = threading.Lock()


def read_cache_seconds() -> float:
    return float(os.getenv("READ_CACHE_SECONDS", 30))


def clear_read_cache() -> None:
    with _READ_CACHE_LOCK:
        _READ_CACHE.update(client=None, at=0.0, fleet=None, telemetry={})


def _cache_valid(client) -> bool:
    return _READ_CACHE["client"] is client and time.monotonic() - _READ_CACHE["at"] < read_cache_seconds()


def fleet_snapshot() -> dict:
    client = db()
    with _READ_CACHE_LOCK:
        if _READ_CACHE["fleet"] is not None and _cache_valid(client):
            return _READ_CACHE["fleet"]
    machines = get_machines()
    fleet = {
        "machines": machines,
        "byId": {m["id"]: m for m in machines},
        "predictions": {m["id"]: latest_prediction(m["id"]) for m in machines},
        "latest": {m["id"]: latest_reading(m["id"]) for m in machines},
    }
    with _READ_CACHE_LOCK:
        if not _cache_valid(client):
            _READ_CACHE.update(client=client, at=time.monotonic(), telemetry={})
        _READ_CACHE["fleet"] = fleet
    return fleet


def cached_machines() -> list[dict]:
    """Machine list for GET /api/machines: the fresh snapshot when there is one, otherwise one direct query."""
    client = db()
    with _READ_CACHE_LOCK:
        if _READ_CACHE["fleet"] is not None and _cache_valid(client):
            return _READ_CACHE["fleet"]["machines"]
    return get_machines()


def cached_telemetry(machine_id: str, minutes: int = 60) -> list[dict]:
    client = db()
    key = (machine_id, minutes)
    with _READ_CACHE_LOCK:
        if _cache_valid(client) and key in _READ_CACHE["telemetry"]:
            return _READ_CACHE["telemetry"][key]
    rows = get_telemetry(machine_id, minutes)
    with _READ_CACHE_LOCK:
        if _cache_valid(client):
            _READ_CACHE["telemetry"][key] = rows
    return rows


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
    if state == "No prediction":
        return "pending"
    return "emergency" if state == "Impaired" else "warning" if state == "Watch" else "unrated" if state in ("Uncalibrated", "Mixed units") else "normal"


def machine_health(machine_id: str, fleet: dict | None = None) -> dict:
    fleet = fleet or fleet_snapshot()
    machine = fleet["byId"].get(machine_id)
    if not machine:
        raise KeyError(machine_id)
    prediction = fleet["predictions"][machine_id]
    latest = fleet["latest"][machine_id]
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


def aggregate_line(line_id: str, fleet: dict | None = None) -> dict:
    fleet = fleet or fleet_snapshot()
    machines = [m for m in fleet["machines"] if m["line_id"] == line_id]
    health = [machine_health(m["id"], fleet) for m in machines]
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


def aggregate_overall(fleet: dict | None = None) -> dict:
    fleet = fleet or fleet_snapshot()
    lines = [aggregate_line(line_id, fleet) for line_id in LINE_IDS]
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


def asset_health(asset_id: str, fleet: dict | None = None) -> dict:
    fleet = fleet or fleet_snapshot()
    if asset_id == "overall":
        return aggregate_overall(fleet)
    if asset_id in LINE_IDS:
        return aggregate_line(asset_id, fleet)
    return machine_health(asset_id, fleet)


def asset_prediction(asset_id: str, fleet: dict | None = None) -> dict:
    fleet = fleet or fleet_snapshot()
    if asset_id == "overall":
        line_predictions = [asset_prediction(line_id, fleet) for line_id in LINE_IDS]
        worst = _least_rul(line_predictions)
        if worst.get("available") is False:
            return worst
        return {**worst, "reason": f"Factory risk is led by {worst['source']}."}
    if asset_id in LINE_IDS:
        machines = [m for m in fleet["machines"] if m["line_id"] == asset_id]
        predictions = [{**fleet["predictions"][m["id"]], "source": m["name"]} for m in machines]
        return _least_rul(predictions)
    machine = fleet["byId"].get(asset_id)
    if not machine:
        raise KeyError(asset_id)
    return {**fleet["predictions"][asset_id], "source": machine["name"]}


def _least_rul(predictions: list[dict]) -> dict:
    available = [item for item in predictions if item.get("available") is not False]
    if not available:
        return {**unavailable_prediction(), "source": "no machine with a stored prediction"}
    predictions = available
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
    fleet = fleet_snapshot()
    prediction = asset_prediction(asset_id, fleet)
    readiness = dict(MODEL_READINESS)
    if prediction["rulUnit"] != readiness["rulUnit"] or prediction["rulBasis"] != readiness["rulBasis"]:
        readiness.update({"rulUnit": prediction["rulUnit"], "rulBasis": prediction["rulBasis"],
                          "validation": {"mae": None, "rmse": None, "r2": None, "unit": None}})
    return {
        "asset": asset_health(asset_id, fleet),
        "telemetry": cached_telemetry(telemetry_source, 60),
        "prediction": prediction,
        "modelReadiness": readiness,
    }


def latest_model_run() -> dict:
    snapshots = read_stream(db().collection("model_runs").order_by("ts", direction=Query.DESCENDING).limit(1))
    run = docs_to_dicts(snapshots)[0] if snapshots else None
    if run and "metric_unit" not in run and "mae_hours" in run:
        run = {**run, "metric_unit": "hours", "rul_unit": "hours", "rul_basis": "legacy_hours",
               "mae_value": run["mae_hours"], "rmse_value": run["rmse_hours"]}
    return {"status": model_status(), "latestRun": run}


def insert_model_run(payload: dict[str, Any]) -> None:
    ts = payload["ts"]
    write_set(db().collection("model_runs").document(ts.replace(":", "-")), payload)


def maintenance_recommendation(prediction: dict) -> dict:
    value, unit = prediction["rulValue"], prediction["rulUnit"]
    degradation = prediction.get("degradation") or {}
    level = degradation.get("level")
    note = f" {degradation['summary']}" if degradation.get("detected") else ""
    if prediction.get("available") is False:
        return {"priority": "review", "canSchedule": False, "degradationLevel": None,
                "summary": "No stored prediction yet, so no maintenance date can be derived. Review manually."}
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
    snapshots = read_stream(db().collection("maintenance_actions").order_by("created_at", direction=Query.DESCENDING))
    return [_maintenance_action(data) for data in docs_to_dicts(snapshots) if visible_to(data, viewer_uid)]


def maintenance_overview(viewer_uid: str | None = None) -> dict:
    actions = list_maintenance_actions(viewer_uid)
    fleet = fleet_snapshot()
    machines = []
    for machine in fleet["machines"]:
        prediction = fleet["predictions"][machine["id"]]
        health = machine_health(machine["id"], fleet)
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
    snapshots = read_stream(db().collection("maintenance_actions").where(filter=FieldFilter("machine_id", "==", asset_id)))
    return next((row for row in docs_to_dicts(snapshots) if row.get("status") == "planned"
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
        write_update(ref, changes)
        return
    from google.api_core.exceptions import FailedPrecondition
    try:
        write_update(ref, changes, option=db().write_option(last_update_time=update_time))
    except FailedPrecondition:
        raise Conflict("This maintenance action changed while it was being edited; reload and try again") from None


def schedule_maintenance(machine_id: str, payload: dict, actor: dict | None = None, sandbox: bool = False) -> dict:
    machine = get_machine(machine_id)
    if not machine:
        raise KeyError(machine_id)
    prediction = prediction_for_write(machine_id)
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
    write_set(doc, row)
    return _maintenance_action(row)


def reschedule_maintenance(action_id: str, scheduled_for: str, actor: dict | None = None,
                           can_write_shared: bool = True) -> dict:
    scheduled_for = _validated_date(scheduled_for)
    ref = db().collection("maintenance_actions").document(action_id)
    snapshot = read_doc(ref)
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
    return _maintenance_action(doc_to_dict(read_doc(ref)))


def complete_maintenance(action_id: str, note: str | None = None, actor: dict | None = None,
                         can_write_shared: bool = True) -> dict:
    ref = db().collection("maintenance_actions").document(action_id)
    snapshot = read_doc(ref)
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
    return _maintenance_action(doc_to_dict(read_doc(ref)))
