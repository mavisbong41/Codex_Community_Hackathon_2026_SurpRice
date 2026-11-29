"""Machine type profiles and demo machine instances, loaded from backend/config/machine_profiles.json.

The file is validated on load. A machine whose type is not registered fails closed: the hour-based RUL
model was trained only on the registered types' ``modelTypeCode`` values, so an unknown type cannot be
scored without retraining.
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path

DEFAULT_PATH = Path(__file__).resolve().parents[1] / "config" / "machine_profiles.json"
REQUIRED_TYPE_FIELDS = ("label", "modelTypeCode", "baseRulHours", "speedUnit", "demoTelemetry")
DEMO_TELEMETRY_FIELDS = ("temp", "vib", "load", "energy", "speed")


class UnknownMachineType(ValueError):
    pass


def validate(config: dict) -> dict:
    types = config.get("types")
    if not isinstance(types, dict) or not types:
        raise ValueError("machine profiles need a non-empty 'types' object")
    codes = []
    for name, profile in types.items():
        missing = [field for field in REQUIRED_TYPE_FIELDS if field not in profile]
        if missing:
            raise ValueError(f"machine type '{name}' is missing {missing}")
        if not isinstance(profile["modelTypeCode"], int) or profile["modelTypeCode"] < 0:
            raise ValueError(f"machine type '{name}': modelTypeCode must be a non-negative integer")
        if not (isinstance(profile["baseRulHours"], (int, float)) and profile["baseRulHours"] > 0):
            raise ValueError(f"machine type '{name}': baseRulHours must be positive")
        absent = [field for field in DEMO_TELEMETRY_FIELDS if field not in profile["demoTelemetry"]]
        if absent:
            raise ValueError(f"machine type '{name}': demoTelemetry is missing {absent}")
        codes.append(profile["modelTypeCode"])
    if len(codes) != len(set(codes)):
        raise ValueError("modelTypeCode values must be unique")
    lines = set(config.get("lines", []))
    seen = set()
    for machine in config.get("demoMachines", []):
        if machine["type"] not in types:
            raise ValueError(f"demo machine '{machine['id']}' has unregistered type '{machine['type']}'")
        if machine["line"] not in lines:
            raise ValueError(f"demo machine '{machine['id']}' is on unregistered line '{machine['line']}'")
        if machine["id"] in seen:
            raise ValueError(f"duplicate machine id '{machine['id']}'")
        seen.add(machine["id"])
    return config


@lru_cache(maxsize=4)
def load(path: str | None = None) -> dict:
    target = Path(path or os.getenv("SURPRICE_MACHINE_PROFILES") or DEFAULT_PATH)
    return validate(json.loads(target.read_text(encoding="utf-8")))


def machine_types() -> dict:
    return load()["types"]


def profile(machine_type: str) -> dict:
    try:
        return machine_types()[machine_type]
    except KeyError:
        raise UnknownMachineType(
            f"Machine type '{machine_type}' is not registered in machine_profiles.json; "
            "register it and retrain the hour-based model before scoring it"
        ) from None


def type_codes() -> dict[str, int]:
    return {name: p["modelTypeCode"] for name, p in machine_types().items()}


def base_rul_hours() -> dict[str, float]:
    return {name: p["baseRulHours"] for name, p in machine_types().items()}


def demo_telemetry() -> dict[str, dict]:
    return {name: dict(p["demoTelemetry"]) for name, p in machine_types().items()}


def line_ids() -> tuple[str, ...]:
    return tuple(load().get("lines", []))


def demo_machines() -> list[tuple[str, str, str, str, str]]:
    return [(m["id"], m["line"], m["type"], m["name"], m["ratedSpeed"]) for m in load().get("demoMachines", [])]
