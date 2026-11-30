"""Read endpoints must not write, must stay within a measured read budget, and must fail fast on quota errors."""

import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from google.api_core.exceptions import ResourceExhausted

from backend.app import bearing_repository, demo_sim, firebase_db, main, repository
from backend.tests.read_budget import MACHINES, demo_database

GET_PATHS = [
    "/api/ready", "/api/session", "/api/machines", "/api/machines/line1-conveyor", "/api/machines/line1-conveyor/health",
    "/api/machines/line1-conveyor/prediction", "/api/machines/line1-conveyor/telemetry", "/api/dashboard/overall",
    "/api/dashboard/line1", "/api/dashboard/line1-conveyor", "/api/maintenance/overview", "/api/bearing-assets",
    "/api/demo/simulation", "/api/model",
]


class ReadPathTests(unittest.TestCase):
    def client_for(self, database):
        patches = [patch.object(module, "db", return_value=database) for module in (repository, main, bearing_repository, demo_sim)]
        patches.append(patch.object(main, "init_firebase"))
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        repository.clear_read_cache()
        self.addCleanup(repository.clear_read_cache)
        return TestClient(main.app)

    def test_get_endpoints_never_write_even_without_stored_predictions(self):
        database = demo_database(with_predictions=False)
        client = self.client_for(database)
        for path in GET_PATHS:
            response = client.get(path)
            self.assertEqual(response.status_code, 200, (path, response.text[:200]))
        self.assertEqual(database.writes, [], "GET requests wrote to Firestore")
        prediction = client.get("/api/machines/line1-conveyor/prediction").json()
        self.assertEqual((prediction["rulValue"], prediction["available"], prediction["state"]), (None, False, "No prediction"))
        overview = client.get("/api/maintenance/overview").json()
        self.assertTrue(all(m["recommendation"]["priority"] == "review" and not m["recommendation"]["canSchedule"]
                            for m in overview["machines"]))
        self.assertEqual(client.get("/api/dashboard/overall").json()["prediction"]["available"], False)

    def test_read_budget_per_request(self):
        database = demo_database()
        client = self.client_for(database)
        # Measured before this change: overview 771, factory dashboard 888, machine dashboard 124 reads.
        budgets = {"/api/maintenance/overview": 3 * len(MACHINES) + 3, "/api/dashboard/overall": 3 * len(MACHINES) + 60,
                   "/api/dashboard/line1-conveyor": 3 * len(MACHINES) + 60, "/api/machines": len(MACHINES)}
        for path, budget in budgets.items():
            repository.clear_read_cache()
            database.reads = 0
            self.assertEqual(client.get(path).status_code, 200)
            self.assertLessEqual(database.reads, budget, path)
        # Within the cache window, repeated views only re-read what is never cached (sandbox-visible actions).
        client.get("/api/maintenance/overview")
        database.reads = 0
        client.get("/api/maintenance/overview")
        self.assertLessEqual(database.reads, 3)

    def test_writes_clear_the_read_cache(self):
        database = demo_database()
        client = self.client_for(database)
        before = client.get("/api/machines/line1-conveyor/health").json()["temp"]
        repository.insert_telemetry("line1-conveyor", {"ts": "2026-11-30T23:59:00+00:00", "temp": 55.5})
        after = client.get("/api/machines/line1-conveyor/health").json()["temp"]
        self.assertNotEqual(before, after)
        self.assertEqual(after, "55.5°C")

    def test_quota_exhaustion_fails_fast_with_a_specific_503(self):
        class Exhausted:
            def __getattr__(self, _name):
                return self

            def __call__(self, *args, **kwargs):
                return self

            def stream(self, **kwargs):
                assert kwargs.get("retry") is None and kwargs.get("timeout"), kwargs
                raise ResourceExhausted("Quota exceeded.")

            def get(self, **kwargs):
                assert kwargs.get("retry") is None and kwargs.get("timeout"), kwargs
                raise ResourceExhausted("Quota exceeded.")

        client = self.client_for(Exhausted())
        response = client.get("/api/maintenance/overview")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], "database_quota_exceeded")
        ready = client.get("/api/ready")
        self.assertEqual((ready.status_code, ready.json()["checks"]["database"]["detail"]), (503, "database_quota_exceeded"))

    def test_bounded_helpers_disable_sdk_retries(self):
        calls = {}

        class Ref:
            def stream(self, **kwargs):
                calls["stream"] = kwargs
                return iter([])

            def get(self, **kwargs):
                calls["get"] = kwargs

            def set(self, data, **kwargs):
                calls["set"] = kwargs

            def update(self, changes, **kwargs):
                calls["update"] = kwargs

        ref = Ref()
        firebase_db.read_stream(ref)
        firebase_db.read_doc(ref)
        firebase_db.write_set(ref, {})
        firebase_db.write_update(ref, {})
        for name, kwargs in calls.items():
            self.assertIsNone(kwargs["retry"], name)
            self.assertGreater(kwargs["timeout"], 0, name)


if __name__ == "__main__":
    unittest.main()
