from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .firebase_db import init_firebase
from .implementation import implementation_readiness
from .repository import (
    calibrate_machine_reference,
    compute_prediction,
    dashboard,
    get_machine,
    get_machines,
    get_telemetry,
    insert_telemetry,
    latest_prediction,
    latest_model_run,
    machine_health,
    maintenance_overview,
    reschedule_maintenance,
    complete_maintenance,
    schedule_maintenance,
)

app = FastAPI(
    title="SurpRice Predictive Maintenance API",
    version="1.0.0",
    description="Backend and database API for SME resilience predictive maintenance.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TelemetryIn(BaseModel):
    ts: str | None = None
    temp: float | None = Field(default=None, ge=-20, le=140)
    vibration: float | None = Field(default=None, ge=0, le=30)
    load: float | None = Field(default=None, ge=0, le=150)
    energy: float | None = Field(default=None, ge=0)
    speed: float | None = Field(default=None, ge=0)
    anomaly: bool = False


class MaintenanceIn(BaseModel):
    scheduledFor: str | None = None
    action: str | None = None


class ReferenceIn(BaseModel):
    start: str = Field(..., description="ISO timestamp of the first healthy reading")
    end: str = Field(..., description="ISO timestamp of the last healthy reading")


class RescheduleIn(BaseModel):
    scheduledFor: str


class CompleteIn(BaseModel):
    note: str | None = None


@app.on_event("startup")
def startup() -> None:
    init_firebase()


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "surprice-predictive-maintenance"}


@app.get("/api/model")
def model() -> dict[str, Any]:
    return latest_model_run()


@app.get("/api/implementation")
def implementation() -> dict[str, Any]:
    return implementation_readiness()


@app.get("/api/machines")
def machines() -> list[dict[str, Any]]:
    return get_machines()


@app.get("/api/machines/{machine_id}")
def machine(machine_id: str) -> dict[str, Any]:
    item = get_machine(machine_id)
    if not item:
        raise HTTPException(status_code=404, detail="Machine not found")
    return item


@app.post("/api/machines/{machine_id}/healthy-reference")
def healthy_reference(machine_id: str, payload: ReferenceIn) -> dict[str, Any]:
    """Calibrate the machine's healthy reference from a period an operator confirms was healthy."""
    try:
        reference = calibrate_machine_reference(machine_id, payload.start, payload.end)
    except KeyError:
        raise HTTPException(status_code=404, detail="Machine not found") from None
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
def create_telemetry(machine_id: str, payload: TelemetryIn) -> dict[str, Any]:
    if not get_machine(machine_id):
        raise HTTPException(status_code=404, detail="Machine not found")
    inserted = insert_telemetry(machine_id, payload.model_dump())
    prediction = compute_prediction(machine_id)
    return {"telemetry": inserted, "prediction": prediction}


@app.get("/api/machines/{machine_id}/prediction")
def prediction(machine_id: str) -> dict[str, Any]:
    if not get_machine(machine_id):
        raise HTTPException(status_code=404, detail="Machine not found")
    return latest_prediction(machine_id)


@app.post("/api/predict/run")
def run_prediction(machineId: str) -> dict[str, Any]:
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
def maintenance_schedule(machine_id: str, payload: MaintenanceIn) -> dict[str, Any]:
    try:
        return schedule_maintenance(machine_id, payload.model_dump())
    except KeyError:
        raise HTTPException(status_code=404, detail="Machine not found") from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@app.get("/api/maintenance/overview")
def maintenance_snapshot() -> dict[str, Any]:
    return maintenance_overview()


@app.patch("/api/maintenance/actions/{action_id}/reschedule")
def reschedule_action(action_id: str, payload: RescheduleIn) -> dict[str, Any]:
    try:
        return reschedule_maintenance(action_id, payload.scheduledFor)
    except KeyError:
        raise HTTPException(status_code=404, detail="Maintenance action not found") from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@app.post("/api/maintenance/actions/{action_id}/complete")
def complete_action(action_id: str, payload: CompleteIn) -> dict[str, Any]:
    try:
        return complete_maintenance(action_id, payload.note)
    except KeyError:
        raise HTTPException(status_code=404, detail="Maintenance action not found") from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
