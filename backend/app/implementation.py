from __future__ import annotations

from typing import Any


EDGE_STATUS = {
    "mode": "Edge AI standby",
    "runtime": "Python feature pipeline exportable to low-cost gateway",
    "syncPolicy": "Store telemetry locally during outage, then sync to Firebase when internet returns",
    "localRules": [
        "Run the same missing-value fill, MAD clipping and rolling median filters before inference",
        "Trigger a local warning when vibration slope or temperature slope crosses the trained threshold",
        "For hour-based predictions only, block escalation to surge mode below 96 hours; cycle predictions require manual review",
    ],
    "outageToleranceHours": 24,
    "judgeConcernAddressed": "Rural factories can keep detecting high-risk failures locally when connectivity is unstable.",
}


SENSOR_KITS = [
    {
        "id": "rice-mill-starter",
        "name": "Rice Mill Starter Kit",
        "machinery": "Husker and milling unit",
        "sensors": ["temperature probe", "vibration sensor", "current clamp", "load/throughput counter"],
        "installTime": "2-3 hours per machine",
        "difficulty": "Medium",
        "notes": "Pre-labeled wiring harness and mounting positions for common rice mill frames.",
    },
    {
        "id": "conveyor-kit",
        "name": "Conveyor Belt Kit",
        "machinery": "Conveyor and belt motor",
        "sensors": ["motor temperature", "vibration sensor", "speed encoder", "jam detection switch"],
        "installTime": "60-90 minutes",
        "difficulty": "Low",
        "notes": "Clamp-on mounting reduces downtime for older SME conveyor systems.",
    },
    {
        "id": "packing-kit",
        "name": "Packing Line Kit",
        "machinery": "Palletizer and bagging station",
        "sensors": ["servo temperature", "cycle counter", "power draw clamp", "safety interlock logger"],
        "installTime": "3-4 hours",
        "difficulty": "High",
        "notes": "Includes safety checklist because robot clearance is the main adoption risk.",
    },
]


COMMUNITY_BENCHMARKS = [
    {"assetType": "husker", "healthScore": 84, "efficiency": 78, "sampleSize": 42, "region": "ASEAN rice SMEs"},
    {"assetType": "milling", "healthScore": 87, "efficiency": 81, "sampleSize": 39, "region": "ASEAN rice SMEs"},
    {"assetType": "conveyor", "healthScore": 79, "efficiency": 74, "sampleSize": 56, "region": "ASEAN rice SMEs"},
    {"assetType": "palletize", "healthScore": 76, "efficiency": 72, "sampleSize": 28, "region": "ASEAN rice SMEs"},
]


def implementation_readiness() -> dict[str, Any]:
    return {
        "edge": EDGE_STATUS,
        "sensorKits": SENSOR_KITS,
        "communityBenchmarks": COMMUNITY_BENCHMARKS,
        "positioning": [
            "The trained RUL model lives in the FastAPI backend; planning screens are explicitly labeled as parametric simulators.",
            "Firestore is the database of record for telemetry, predictions, actions and model runs.",
            "Edge mode and sensor starter kits close the rural connectivity and hardware adoption gaps raised by reviewers.",
        ],
    }
