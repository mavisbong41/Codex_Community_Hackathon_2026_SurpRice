"""Firestore persistence for real measured bearing assets (historical replay of recorded data).

Collections:
- ``bearing_assets/{id}``: asset metadata, data source, sensors, operating condition, calibration status.
- ``bearing_assets/{id}/records/{sequence}``: per-recording features computed at ingestion, with source file
  name and SHA-256. Raw waveforms are not stored.
- ``bearing_assets/{id}/predictions/{ts}``: model output after each ingested recording.
Maintenance actions use the shared ``maintenance_actions`` collection with ``asset_kind = "bearing"``.

Ingestion is strictly chronological (sequence = last + 1), so a replay can never see a future recording,
and the asset never stores the bearing's total lifetime or failure time.
"""

from __future__ import annotations

import hashlib
import os
import threading
from functools import lru_cache
from pathlib import Path

import numpy as np
from google.cloud.firestore_v1 import Query

import json

from . import bearing, bearing_warning
from .firebase_db import db, doc_to_dict, docs_to_dicts, read_doc, read_stream, write_set, write_update
from .repository import _ensure_no_active_action, _maintenance_action, _sandbox_fields, _validated_date, utc_now, visible_to

MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "xjtu_bearing_c1_v1.joblib"
WARNING_PATH = Path(__file__).resolve().parents[1] / "models" / "xjtu_bearing_warning_v1.json"
DATA_SOURCES = {
    "real_measured_historical_replay": "Real measured laboratory data, replayed from recorded files (not live)",
    "live_sensor": "Live equipment telemetry from a connected physical sensor",
}


@lru_cache(maxsize=1)
def load_model() -> dict | None:
    path = Path(os.getenv("SURPRICE_BEARING_MODEL") or MODEL_PATH)
    if not path.exists():
        return None
    import joblib

    artifact = joblib.load(path)
    if artifact.get("targetUnit") != bearing.RUL_UNIT:
        raise ValueError("Bearing model must predict accelerated_test_minutes")
    return artifact


@lru_cache(maxsize=1)
def load_warning_detector() -> dict | None:
    path = Path(os.getenv("SURPRICE_BEARING_WARNING") or WARNING_PATH)
    if not path.exists():
        return None
    detector = json.loads(path.read_text(encoding="utf-8"))
    if detector.get("status") != "provisional" or "config" not in detector:
        raise ValueError("Bearing warning detector file is malformed")
    return detector


def degradation_evidence(records: list[dict], detector: dict | None = None) -> dict:
    """Measured vibration evidence at the latest recording, from recordings up to it only."""
    detector = detector if detector is not None else load_warning_detector()
    if detector is None:
        return {"status": "detector_unavailable", "rule": None}
    state = bearing_warning.evaluate_state(records, detector["config"])
    evidence = {
        "status": state["status"], "rule": detector["rule"], "detectorVersion": detector["version"],
        "config": detector["config"],
        "provisional": True, "validatedOperatingLimit": False,
        "heldOutEvaluation": detector.get("heldOutEvaluation"), "selectedOn": detector.get("selectedOn"),
    }
    if state["status"] == "insufficient_data":
        return {**evidence, "recordsNeeded": bearing_warning.BASELINE_RECORDS, "records": len(records)}
    latest = max(records, key=lambda r: r["sequence"])
    first = state["firstAlarmSequence"]
    return {
        **evidence,
        "baseline": {"hRmsG": round(state["baseline"]["hRms"], 6), "vRmsG": round(state["baseline"]["vRms"], 6),
                     "fromRecordings": [state["baseline"]["records"][0], state["baseline"]["records"][-1]]},
        "current": {"sequence": latest["sequence"], "hRmsG": latest["h_rms"], "vRmsG": latest["v_rms"],
                    "hKurtosis": latest["h_kurtosis"], "vKurtosis": latest["v_kurtosis"]},
        "currentHi": state["currentHi"], "currentConditionMet": state["currentConditionMet"],
        "trendLogHiPerRecording": bearing_warning.trend(records),
        "firstAlarmSequence": first, "firstAlarmMinute": None if first is None else first - 1,
        "persistence": state["persistence"],
    }


def _asset_ref(asset_id: str):
    return db().collection("bearing_assets").document(asset_id)


# Per-process cache of each asset's records and latest prediction. Records are immutable once written and arrive
# strictly in order, so the asset's ``last_sequence`` (one document read) tells whether the cache is current; a hit
# avoids re-reading every record on each ingest and page view. Without it a 145-recording replay costs ~10.6k reads
# and each page view ~145.
_CACHE_LOCK = threading.Lock()
_RECORDS_CACHE: dict[str, tuple[int, list[dict]]] = {}
_PREDICTION_CACHE: dict[str, tuple[int, dict]] = {}


def clear_cache(asset_id: str | None = None) -> None:
    with _CACHE_LOCK:
        for cache in (_RECORDS_CACHE, _PREDICTION_CACHE):
            if asset_id is None:
                cache.clear()
            else:
                cache.pop(asset_id, None)


def _source_folder(source: dict | None) -> str | None:
    return (source or {}).get("folder") or None


def register_asset(asset_id: str, payload: dict) -> dict:
    condition = payload.get("condition")
    if condition not in bearing.OPERATING_CONDITIONS:
        raise ValueError(f"condition must be one of {sorted(bearing.OPERATING_CONDITIONS)}")
    source = payload.get("dataSource", "real_measured_historical_replay")
    if source not in DATA_SOURCES:
        raise ValueError(f"dataSource must be one of {sorted(DATA_SOURCES)}")
    if read_doc(_asset_ref(asset_id)).exists:
        raise ValueError(f"bearing asset '{asset_id}' already exists")
    folder = _source_folder(payload.get("sourceDataset"))
    if folder:  # the same recordings must not be imported twice under another asset id
        for row in docs_to_dicts(read_stream(db().collection("bearing_assets"))):
            if _source_folder(row.get("source_dataset")) == folder:
                raise ValueError(f"recordings from '{folder}' are already imported as bearing asset '{row['id']}'")
    clear_cache(asset_id)
    doc = {
        "name": payload.get("name") or asset_id,
        "bearing_type": "LDK UER204 deep-groove ball bearing",
        "test_rig": "XJTU-SY accelerated life test rig",
        "condition": condition,
        "operating_condition": bearing.OPERATING_CONDITIONS[condition],
        "data_source": source,
        "source_dataset": payload.get("sourceDataset"),
        "sampling_hz": bearing.SAMPLING_HZ,
        "samples_per_record": bearing.SAMPLES_PER_RECORD,
        "record_interval_minutes": bearing.RECORD_INTERVAL_MINUTES,
        "unit": bearing.UNIT,
        "last_sequence": 0,
        "created_at": utc_now(),
    }
    write_set(_asset_ref(asset_id), doc)
    return asset_summary(asset_id)


def _records(asset_id: str, last_sequence: int | None = None) -> list[dict]:
    """All records in order. With ``last_sequence`` from the asset document, served from cache when current."""
    if last_sequence is not None:
        with _CACHE_LOCK:
            cached = _RECORDS_CACHE.get(asset_id)
        if cached and cached[0] == last_sequence:
            return list(cached[1])
    rows = docs_to_dicts(read_stream(_asset_ref(asset_id).collection("records").order_by("sequence")))
    if last_sequence is not None and len(rows) == last_sequence and (not rows or rows[-1].get("sequence") == last_sequence):
        with _CACHE_LOCK:
            _RECORDS_CACHE[asset_id] = (last_sequence, rows)
    return list(rows)


def ingest(asset_id: str, sequence: int, horizontal, vertical, sampling_rate_hz, unit, source_file: str | None = None,
           raw_sha256: str | None = None) -> dict:
    """Validate one recording, store its features, and run inference on recordings up to this one."""
    snapshot = read_doc(_asset_ref(asset_id))
    if not snapshot.exists:
        raise KeyError(asset_id)
    asset = doc_to_dict(snapshot)
    measurement = bearing.validate_measurement(sequence, horizontal, vertical, sampling_rate_hz, unit)
    expected = int(asset["last_sequence"]) + 1
    if sequence != expected:
        raise bearing.IncompatibleMeasurement(
            f"recordings must arrive in order: expected sequence {expected}, got {sequence}")
    previous = _records(asset_id, expected - 1)
    features = bearing.record_features(measurement)
    record = {**features, "source_file": source_file, "raw_sha256": raw_sha256 or _signal_sha(measurement),
              "ingested_at": utc_now()}
    record_id = f"{sequence:06d}"
    write_set(_asset_ref(asset_id).collection("records").document(record_id), record)
    write_update(_asset_ref(asset_id), {"last_sequence": sequence, "updated_at": utc_now()})
    history = previous + [{"id": record_id, **record}]
    prediction = bearing.predict(load_model(), history, asset["condition"])
    prediction["ts"] = utc_now()
    prediction["sequence"] = sequence
    write_set(_asset_ref(asset_id).collection("predictions").document(record_id), prediction)
    with _CACHE_LOCK:
        _RECORDS_CACHE[asset_id] = (sequence, history)
        _PREDICTION_CACHE[asset_id] = (sequence, {"id": record_id, **prediction})
    return {"sequence": sequence, "elapsedMinutes": features["elapsedMinutes"], "prediction": prediction}


def _signal_sha(measurement: bearing.Measurement) -> str:
    return hashlib.sha256(measurement.horizontal.tobytes() + measurement.vertical.tobytes()).hexdigest()


def latest_prediction(asset_id: str, last_sequence: int | None = None) -> dict | None:
    if last_sequence is not None:
        with _CACHE_LOCK:
            cached = _PREDICTION_CACHE.get(asset_id)
        if cached and cached[0] == last_sequence:
            return dict(cached[1])
    snapshots = read_stream(_asset_ref(asset_id).collection("predictions").order_by(
        "sequence", direction=Query.DESCENDING).limit(1))
    latest = docs_to_dicts(snapshots)[0] if snapshots else None
    if latest and last_sequence is not None and latest.get("sequence") == last_sequence:
        with _CACHE_LOCK:
            _PREDICTION_CACHE[asset_id] = (last_sequence, latest)
    return latest


def asset_actions(asset_id: str, viewer_uid: str | None = None) -> list[dict]:
    snapshots = read_stream(db().collection("maintenance_actions").order_by("created_at", direction=Query.DESCENDING))
    return [_maintenance_action(row) for row in docs_to_dicts(list(snapshots))
            if row.get("machine_id") == asset_id and visible_to(row, viewer_uid)]


def asset_summary(asset_id: str, include_history: bool = False, viewer_uid: str | None = None) -> dict:
    snapshot = read_doc(_asset_ref(asset_id))
    if not snapshot.exists:
        raise KeyError(asset_id)
    asset = doc_to_dict(snapshot)
    model = load_model()
    last_sequence = int(asset["last_sequence"])
    prediction = latest_prediction(asset_id, last_sequence) or bearing.predict(model, [], asset["condition"])
    records = _records(asset_id, last_sequence)
    evidence = degradation_evidence(records)
    supported = bool(model and asset["condition"] in model["conditions"])
    summary = {
        "id": asset_id, "name": asset["name"], "kind": "bearing",
        "bearingType": asset["bearing_type"], "testRig": asset["test_rig"],
        "dataSource": asset["data_source"], "dataSourceLabel": DATA_SOURCES[asset["data_source"]],
        "sourceDataset": asset.get("source_dataset"),
        "operatingCondition": {"id": asset["condition"], **asset["operating_condition"]},
        "sensors": {
            "measured": {name: {"unit": unit, "samplingHz": asset["sampling_hz"],
                                "samplesPerRecord": asset["samples_per_record"]}
                         for name, unit in bearing.MEASURED_CHANNELS.items()},
            "unavailable": list(bearing.UNAVAILABLE_CHANNELS),
        },
        "recordIntervalMinutes": asset["record_interval_minutes"], "records": int(asset["last_sequence"]),
        "model": {"version": model["version"] if model else None, "selected": model.get("selected") if model else None,
                  "trainingBearings": model.get("trainingBearings") if model else None,
                  "supportsCondition": supported, "rulUnit": bearing.RUL_UNIT, "rulBasis": bearing.RUL_BASIS},
        "calibration": {
            "status": "test_rig_only",
            "factoryCalibrated": False,
            "note": "Trained and evaluated on accelerated laboratory tests of the same bearing type and rig. "
                    "Not calibrated to rice-factory duty cycles; RUL is not a factory deadline.",
        },
        "prediction": prediction,
        "degradationEvidence": evidence,
        "recommendation": bearing.evidence_recommendation(evidence),
        "actions": asset_actions(asset_id, viewer_uid),
    }
    if include_history:
        flags = {}
        if evidence.get("status") in ("warning", "no_warning"):
            state = bearing_warning.evaluate_state(records, load_warning_detector()["config"])
            flags = {point["sequence"]: point["conditionMet"] for point in state["series"]}
        h0 = v0 = None
        if len(records) >= bearing.BASELINE_RECORDS:
            h0 = float(np.median([r["h_rms"] for r in records[:bearing.BASELINE_RECORDS]]))
            v0 = float(np.median([r["v_rms"] for r in records[:bearing.BASELINE_RECORDS]]))
        summary["history"] = [{
            "sequence": r["sequence"], "elapsedMinutes": r["elapsedMinutes"],
            "hRms": r["h_rms"], "vRms": r["v_rms"], "hKurtosis": r["h_kurtosis"], "vKurtosis": r["v_kurtosis"],
            "hRmsRatio": round(r["h_rms"] / h0, 4) if h0 else None, "vRmsRatio": round(r["v_rms"] / v0, 4) if v0 else None,
            "warningConditionMet": flags.get(r["sequence"], False),
        } for r in records]
    return summary


def list_assets(viewer_uid: str | None = None) -> list[dict]:
    return [asset_summary(row["id"], viewer_uid=viewer_uid)
            for row in docs_to_dicts(read_stream(db().collection("bearing_assets")))]


def schedule_inspection(asset_id: str, scheduled_for: str, operator_confirmed: bool, note: str | None = None,
                        actor: dict | None = None, sandbox: bool = False) -> dict:
    """Record an operator-scheduled inspection. The date is the operator's choice, never derived from RUL.

    Allowed with or without an active warning or a usable RUL estimate (manual inspection); the evidence at
    the time of scheduling is stored with the action.
    """
    if not operator_confirmed:
        raise ValueError("operatorConfirmed must be true: an operator must choose and confirm any inspection date")
    summary = asset_summary(asset_id)
    scheduled_for = _validated_date(scheduled_for)
    _ensure_no_active_action(asset_id, (actor or {}).get("uid") if sandbox else None)
    evidence = summary["degradationEvidence"]
    prediction = summary["prediction"]
    warning = evidence.get("status") == "warning"
    created_at = utc_now()
    doc = db().collection("maintenance_actions").document()
    row = {
        "id": doc.id, "machine_id": asset_id, "asset_kind": "bearing",
        "scheduled_for": scheduled_for, "priority": summary["recommendation"]["priority"],
        "rul_value": prediction.get("rulValue") if prediction.get("status") == "ok" else None,
        "rul_unit": bearing.RUL_UNIT, "rul_basis": bearing.RUL_BASIS,
        "action": ("Inspect bearing: provisional vibration warning" if warning
                   else "Inspect bearing: manual inspection (no active warning)"),
        "trigger": "vibration_warning" if warning else "manual",
        "evidence_at_scheduling": {key: evidence.get(key) for key in
                                   ("status", "rule", "currentHi", "firstAlarmMinute", "detectorVersion")},
        "date_source": "operator_chosen", "status": "planned", "created_at": created_at, "updated_at": created_at,
        "created_by": actor,
        "history": [{"type": "scheduled", "at": created_at, "scheduledFor": scheduled_for, "by": actor,
                     "note": note or "Operator confirmed inspection date; not derived from RUL"}],
        **_sandbox_fields(actor, sandbox),
    }
    write_set(doc, row)
    return _maintenance_action(row)
