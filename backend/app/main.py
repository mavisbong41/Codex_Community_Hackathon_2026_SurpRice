from __future__ import annotations

import hashlib
import logging
import os
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .auth import Actor, auth_mode, current_actor, require
from .firebase_db import DatabaseUnavailable, db, init_firebase, read_stream
from .limits import BodySizeLimit, max_request_bytes
from .implementation import implementation_readiness
from . import ml
from .ml import ModelUnavailable
from . import bearing, bearing_repository, demo_sim
from .repository import (
    calibrate_machine_reference,
    compute_prediction,
    dashboard,
    get_machine,
    cached_machines,
    get_telemetry,
    insert_telemetry,
    latest_prediction,
    latest_model_run,
    machine_health,
    maintenance_overview,
    reschedule_maintenance,
    complete_maintenance,
    schedule_maintenance,
    Conflict,
)

app = FastAPI(
    title="SurpRice Predictive Maintenance API",
    version="1.0.0",
    description="Backend and database API for SME resilience predictive maintenance.",
)

logger = logging.getLogger("surprice")
DEFAULT_CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"


def cors_origins() -> list[str]:
    """Exact frontend origins allowed to call the API (comma-separated CORS_ORIGINS). Wildcards are refused."""
    origins = [o.strip().rstrip("/") for o in os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS).split(",") if o.strip()]
    if any("*" in origin for origin in origins):
        raise RuntimeError("CORS_ORIGINS must list exact origins; wildcards are not allowed")
    return origins


app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins(),
    allow_credentials=False,  # bearer tokens, not cookies
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Ingest-Key"],
    max_age=600,
)
app.add_middleware(BodySizeLimit)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.exception_handler(DatabaseUnavailable)
def database_unavailable(_request: Request, exc: DatabaseUnavailable) -> JSONResponse:
    logger.error("Database unavailable (%s): %s", exc.reason, exc)
    details = {
        "database_quota_exceeded": "Firestore quota is exhausted; retry after quota reset.",
        "database_access_denied": "Firestore access is denied; contact the service operator.",
        "database_not_configured": "Database is not configured on this server.",
    }
    return JSONResponse(status_code=503, content={
        "detail": details.get(exc.reason, "Database did not respond in time; retry shortly."),
        "code": exc.reason,
    })


@app.exception_handler(Exception)
def unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


@app.exception_handler(ModelUnavailable)
def model_unavailable(_request: Request, exc: ModelUnavailable) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)})


def _require_model() -> None:
    """Refuse writes that need a prediction before anything is stored, so no half-applied change remains."""
    if ml.load_artifact() is None:
        raise ModelUnavailable("RUL model artifact is not installed; this action needs a model prediction.")


MAINTENANCE = require("maintenance:write", "sandbox:maintenance")


def _viewer_uid(viewer) -> str | None:
    """The caller's uid for reads (sandbox visibility); None when not signed in or called directly."""
    return viewer.uid if isinstance(viewer, Actor) else None


def _shared(actor: Actor) -> bool:
    return "maintenance:write" in actor.permissions


class SimulationIn(BaseModel):
    minutes: int = Field(default=10, ge=1, le=60)


class TelemetryIn(BaseModel):
    ts: str | None = None
    temp: float | None = Field(default=None, ge=-20, le=140)
    vibration: float | None = Field(default=None, ge=0, le=30)
    load: float | None = Field(default=None, ge=0, le=150)
    energy: float | None = Field(default=None, ge=0)
    speed: float | None = Field(default=None, ge=0)
    anomaly: bool = False


class MaintenanceIn(BaseModel):
    scheduledFor: str | None = Field(default=None, max_length=10)
    action: str | None = Field(default=None, max_length=200)


class ReferenceIn(BaseModel):
    start: str = Field(..., description="ISO timestamp of the first healthy reading")
    end: str = Field(..., description="ISO timestamp of the last healthy reading")


class RescheduleIn(BaseModel):
    scheduledFor: str = Field(..., max_length=10)


class CompleteIn(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class BearingAssetIn(BaseModel):
    name: str | None = None
    condition: int
    dataSource: str = "real_measured_historical_replay"
    sourceDataset: dict | None = None


class BearingMeasurementIn(BaseModel):
    sequence: int = Field(..., description="1-based recording index; must be the next one for this asset")
    samplingRateHz: int
    unit: str
    horizontal: list[float] = Field(..., max_length=65_536)
    vertical: list[float] = Field(..., max_length=65_536)
    sourceFile: str | None = Field(default=None, max_length=200)


class BearingInspectionIn(BaseModel):
    scheduledFor: str = Field(..., max_length=10)
    operatorConfirmed: bool = False
    note: str | None = Field(default=None, max_length=500)


@app.on_event("startup")
def startup() -> None:
    """Fail fast on unsafe configuration; start (and report not-ready) when only the database is missing."""
    auth_mode()
    cors_origins()
    try:
        init_firebase()
    except DatabaseUnavailable as exc:
        logger.error("Starting without a database: %s", exc)


@app.get("/api/health")
def health() -> dict[str, str]:
    """Liveness: the process is serving requests."""
    return {"status": "ok", "service": "surprice-predictive-maintenance"}


@app.get("/api/ready")
def ready() -> JSONResponse:
    """Readiness: database reachable and model artifacts installed. 503 lists what is missing."""
    checks: dict[str, dict] = {}
    try:
        read_stream(db().collection("machines").limit(1))
        checks["database"] = {"ok": True}
    except DatabaseUnavailable as exc:
        checks["database"] = {"ok": False, "detail": exc.reason}
    except Exception as exc:  # unreachable, permission denied, timeout
        logger.warning("Readiness database check failed: %s", exc)
        checks["database"] = {"ok": False, "detail": "unreachable"}
    checks["rulModel"] = {"ok": ml.load_artifact() is not None, "artifact": ml.MODEL_PATH.name}
    checks["bearingModel"] = {"ok": bearing_repository.load_model() is not None, "required": False}
    checks["bearingWarningDetector"] = {"ok": bearing_repository.load_warning_detector() is not None, "required": False}
    checks["authMode"] = {"ok": True, "mode": auth_mode()}
    ok = checks["database"]["ok"] and checks["rulModel"]["ok"]
    return JSONResponse(status_code=200 if ok else 503, content={"status": "ready" if ok else "not_ready", "checks": checks})


@app.get("/api/session")
def session(request: Request) -> dict[str, Any]:
    """Who the caller is and what they may change. Unauthenticated callers are read-only viewers."""
    actor = current_actor(request)
    if actor is None:
        return {"authenticated": False, "role": "viewer", "label": "Not signed in", "permissions": [],
                "authMode": auth_mode()}
    return {"authenticated": True, "role": actor.role, "label": actor.label, "provider": actor.provider,
            "permissions": sorted(actor.permissions), "authMode": auth_mode()}


@app.get("/api/model")
def model() -> dict[str, Any]:
    return latest_model_run()


@app.get("/api/implementation")
def implementation() -> dict[str, Any]:
    return implementation_readiness()


@app.get("/api/machines")
def machines() -> list[dict[str, Any]]:
    return cached_machines()


@app.get("/api/machines/{machine_id}")
def machine(machine_id: str) -> dict[str, Any]:
    item = get_machine(machine_id)
    if not item:
        raise HTTPException(status_code=404, detail="Machine not found")
    return item


@app.post("/api/machines/{machine_id}/healthy-reference")
def healthy_reference(machine_id: str, payload: ReferenceIn,
                      actor: Actor = Depends(require("reference:write"))) -> dict[str, Any]:
    """Calibrate the machine's healthy reference from a period an operator confirms was healthy."""
    _require_model()
    try:
        reference = calibrate_machine_reference(machine_id, payload.start, payload.end, actor=actor.record())
    except KeyError:
        raise HTTPException(status_code=404, detail="Machine not found") from None
    except Conflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    compute_prediction(machine_id)
    return reference


@app.get("/api/machines/{machine_id}/health")
def health_for_machine(machine_id: str) -> dict[str, Any]:
    try:
        return machine_health(machine_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Machine not found") from None


@app.get("/api/machines/{machine_id}/telemetry")
def telemetry(machine_id: str, minutes: int = 60) -> list[dict[str, Any]]:
    if not get_machine(machine_id):
        raise HTTPException(status_code=404, detail="Machine not found")
    return get_telemetry(machine_id, max(1, min(minutes, 500)))


@app.post("/api/machines/{machine_id}/telemetry")
def create_telemetry(machine_id: str, payload: TelemetryIn,
                     actor: Actor = Depends(require("telemetry:ingest"))) -> dict[str, Any]:
    if not get_machine(machine_id):
        raise HTTPException(status_code=404, detail="Machine not found")
    _require_model()
    inserted = insert_telemetry(machine_id, payload.model_dump())
    prediction = compute_prediction(machine_id)
    return {"telemetry": inserted, "prediction": prediction}


@app.get("/api/machines/{machine_id}/prediction")
def prediction(machine_id: str) -> dict[str, Any]:
    if not get_machine(machine_id):
        raise HTTPException(status_code=404, detail="Machine not found")
    return latest_prediction(machine_id)


@app.post("/api/predict/run")
def run_prediction(machineId: str, actor: Actor = Depends(require("prediction:run"))) -> dict[str, Any]:
    try:
        return compute_prediction(machineId)
    except KeyError:
        raise HTTPException(status_code=404, detail="Machine not found") from None


@app.get("/api/dashboard/{asset_id}")
def dashboard_view(asset_id: str) -> dict[str, Any]:
    try:
        return dashboard(asset_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Asset not found") from None


@app.post("/api/maintenance/{machine_id}/schedule")
def maintenance_schedule(machine_id: str, payload: MaintenanceIn, actor: Actor = Depends(MAINTENANCE)) -> dict[str, Any]:
    try:
        return schedule_maintenance(machine_id, payload.model_dump(), actor=actor.record(), sandbox=not _shared(actor))
    except KeyError:
        raise HTTPException(status_code=404, detail="Machine not found") from None
    except Conflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@app.get("/api/maintenance/overview")
def maintenance_snapshot(viewer: Actor | None = Depends(current_actor)) -> dict[str, Any]:
    return maintenance_overview(_viewer_uid(viewer))


@app.patch("/api/maintenance/actions/{action_id}/reschedule")
def reschedule_action(action_id: str, payload: RescheduleIn, actor: Actor = Depends(MAINTENANCE)) -> dict[str, Any]:
    try:
        return reschedule_maintenance(action_id, payload.scheduledFor, actor=actor.record(), can_write_shared=_shared(actor))
    except KeyError:
        raise HTTPException(status_code=404, detail="Maintenance action not found") from None
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from None
    except Conflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@app.post("/api/maintenance/actions/{action_id}/complete")
def complete_action(action_id: str, payload: CompleteIn, actor: Actor = Depends(MAINTENANCE)) -> dict[str, Any]:
    try:
        return complete_maintenance(action_id, payload.note, actor=actor.record(), can_write_shared=_shared(actor))
    except KeyError:
        raise HTTPException(status_code=404, detail="Maintenance action not found") from None
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from None
    except Conflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


# ---------------------------------------------------------------- real measured bearing assets
def _bearing_call(fn, *args, missing="Bearing asset not found"):
    try:
        return fn(*args)
    except KeyError:
        raise HTTPException(status_code=404, detail=missing) from None
    except Conflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ValueError as exc:  # includes bearing.IncompatibleMeasurement
        raise HTTPException(status_code=422, detail=str(exc)) from None


@app.get("/api/bearing-assets")
def bearing_assets(viewer: Actor | None = Depends(current_actor)) -> list[dict[str, Any]]:
    return bearing_repository.list_assets(_viewer_uid(viewer))


@app.get("/api/bearing-assets/{asset_id}")
def bearing_asset(asset_id: str, viewer: Actor | None = Depends(current_actor)) -> dict[str, Any]:
    return _bearing_call(bearing_repository.asset_summary, asset_id, True, _viewer_uid(viewer))


@app.post("/api/bearing-assets/{asset_id}")
def register_bearing_asset(asset_id: str, payload: BearingAssetIn,
                           actor: Actor = Depends(require("bearing:ingest"))) -> dict[str, Any]:
    return _bearing_call(bearing_repository.register_asset, asset_id, payload.model_dump())


@app.post("/api/bearing-assets/{asset_id}/measurements")
def ingest_bearing_measurement(asset_id: str, payload: BearingMeasurementIn,
                               actor: Actor = Depends(require("bearing:ingest"))) -> dict[str, Any]:
    return _bearing_call(bearing_repository.ingest, asset_id, payload.sequence, payload.horizontal, payload.vertical,
                         payload.samplingRateHz, payload.unit, payload.sourceFile)


@app.post("/api/bearing-assets/{asset_id}/measurements/csv")
async def ingest_bearing_csv(asset_id: str, request: Request, sequence: int, samplingRateHz: int, unit: str,
                             sourceFile: str | None = None,
                             actor: Actor = Depends(require("bearing:ingest"))) -> dict[str, Any]:
    """Ingest one recording in the XJTU-SY CSV layout: a header row, then horizontal,vertical columns in g."""
    body = await request.body()
    if len(body) > max_request_bytes():
        raise HTTPException(status_code=413, detail="Recording exceeds the request size limit")
    try:
        horizontal, vertical = bearing.parse_xjtu_csv_bytes(body)
    except Conflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    return _bearing_call(bearing_repository.ingest, asset_id, sequence, horizontal, vertical, samplingRateHz, unit,
                         sourceFile, hashlib.sha256(body).hexdigest())


@app.post("/api/bearing-assets/{asset_id}/inspections")
def schedule_bearing_inspection(asset_id: str, payload: BearingInspectionIn,
                                actor: Actor = Depends(MAINTENANCE)) -> dict[str, Any]:
    return _bearing_call(bearing_repository.schedule_inspection, asset_id, payload.scheduledFor,
                         payload.operatorConfirmed, payload.note, actor.record(), not _shared(actor))


# ---------------------------------------------------------------- on-demand synthetic demo telemetry
@app.get("/api/demo/simulation")
def simulation_status() -> dict[str, Any]:
    return demo_sim.status()


@app.post("/api/demo/simulation")
def run_simulation(payload: SimulationIn, actor: Actor = Depends(require("demo:simulate"))) -> dict[str, Any]:
    """Advance the synthetic factory by a few minutes and refresh predictions with the RUL model."""
    _require_model()
    return demo_sim.run(payload.minutes, actor.record())
