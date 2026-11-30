"""Count Firestore document reads per API call against an in-memory double sized like the production demo.

Firestore bills one read per returned document (at least one per query). Used by test_read_budget.py and runnable
directly to print the measured cost of each read endpoint:

    py -m backend.tests.read_budget
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from backend.tests.test_maintenance_workflow import Collection, Document, FakeFirestore

MACHINES = [(f"{line}-{kind}", line, kind) for line in ("line1", "line2", "line3")
            for kind in ("conveyor", "husker", "milling", "palletize")]


class CountingFirestore(FakeFirestore):
    """FakeFirestore that counts billed document reads and every write."""

    def __init__(self):
        super().__init__()
        self.reads = 0
        self.writes = []

    def collection(self, name):
        if name not in self.collections:
            self.collections[name] = CountingCollection(self, name)
        return self.collections[name]


class CountingCollection(Collection):
    def stream(self, **kwargs):
        rows = super().stream(**kwargs)
        self.database.reads += max(1, len(rows))
        return rows

    def document(self, doc_id=None):
        doc = super().document(doc_id)
        return CountingDocument(self, doc.id)


class CountingDocument(Document):
    def get(self, **kwargs):
        self._collection.database.reads += 1
        return super().get(**kwargs)

    def set(self, data, **kwargs):
        self._collection.database.writes.append(("set", self._collection.name, self.id))
        super().set(data, **kwargs)

    def update(self, changes, **kwargs):
        self._collection.database.writes.append(("update", self._collection.name, self.id))
        super().update(changes, **kwargs)


def demo_database(with_predictions: bool = True) -> CountingFirestore:
    """12 machines with 180 telemetry readings and 5 predictions each, plus three maintenance actions."""
    database = CountingFirestore()
    start = datetime(2026, 11, 30, 6, 0, tzinfo=timezone.utc)
    for machine_id, line, kind in MACHINES:
        database.collection("machines").document(machine_id).set({
            "line_id": line, "type": kind, "name": f"{line} {kind}", "status": "normal"})
        telemetry = database.collection(f"machines/{machine_id}/telemetry")
        for minute in range(180):
            ts = (start + timedelta(minutes=minute)).isoformat(timespec="seconds")
            telemetry.document(ts).set({"ts": ts, "temp": 42.0, "vibration": 0.8, "load": 70.0, "speed": 1.2,
                                        "energy": 8.0, "anomaly": False})
        if with_predictions:
            predictions = database.collection(f"machines/{machine_id}/predictions")
            for i in range(5):
                ts = (start + timedelta(minutes=170 + i)).isoformat(timespec="seconds")
                predictions.document(ts).set({
                    "ts": ts, "rul_value": 150 + i, "rul_unit": "hours", "rul_basis": "synthetic_demo",
                    "health_score": 70, "state": "Watch", "confidence": 88, "change_point": "None",
                    "reason": "Stable", "factors_json": "[]", "model_version": "test-model"})
    for i in range(3):
        database.collection("maintenance_actions").document(f"a{i}").set({
            "machine_id": MACHINES[i][0], "scheduled_for": "2026-12-05", "priority": "planned", "action": "Inspect",
            "status": "completed", "created_at": f"2026-11-30T0{i}:00:00+00:00", "history": []})
    database.reads, database.writes = 0, []
    return database


def measure(paths=("/api/maintenance/overview", "/api/dashboard/overall", "/api/dashboard/line2",
                   "/api/dashboard/line2-conveyor", "/api/machines", "/api/machines/line2-conveyor/health",
                   "/api/ready")) -> dict[str, int]:
    from fastapi.testclient import TestClient

    from backend.app import main, repository

    database = demo_database()
    results = {}
    with patch.object(repository, "db", return_value=database), patch.object(main, "db", return_value=database), \
         patch.object(main, "init_firebase"):
        client = TestClient(main.app)
        for path in paths:
            if hasattr(repository, "clear_read_cache"):
                repository.clear_read_cache()
            database.reads = 0
            response = client.get(path)
            assert response.status_code == 200, (path, response.status_code, response.text[:200])
            results[path] = database.reads
    return results


if __name__ == "__main__":
    for path, reads in measure().items():
        print(f"{reads:6d} reads  {path}")
