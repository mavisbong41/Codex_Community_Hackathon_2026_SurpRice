"""Bearing asset API against the in-memory Firestore double. Signals are generated fixtures, not measured data."""

from functools import partial
import asyncio
import unittest
from datetime import date
from unittest.mock import patch

import numpy as np
from fastapi import HTTPException

from backend.app import bearing, bearing_repository, main, repository
from backend.app.auth import Actor

TEST_ACTOR = Actor(uid="test-admin", role="admin", label="Test administrator", provider="test")

from backend.tests.test_bearing import ConstantModel, fixture_signal
from backend.tests.test_maintenance_workflow import FakeFirestore

ARTIFACT = {"version": "fixture-model", "model": ConstantModel(20.0), "features": bearing.MODEL_FEATURES,
            "conditions": [1], "referenceLifeMinutes": {"1": 140.0}, "selected": "fixture",
            "trainingBearings": ["fixture"], "targetUnit": bearing.RUL_UNIT}


DETECTOR = {"version": "fixture-warning", "config": {"kind": "threshold", "T": 2.0, "m": 2},
            "rule": "HI >= 2.0 for 2 consecutive recordings", "status": "provisional",
            "heldOutEvaluation": {"note": "fixture"}, "selectedOn": ["fixture"]}


class FakeRequest:
    def __init__(self, body: bytes):
        self._body = body

    async def body(self):
        return self._body


def measurement(sequence, scale=1.0):
    return main.BearingMeasurementIn(sequence=sequence, samplingRateHz=25_600, unit="g",
                                     horizontal=list(fixture_signal(0.3 * scale, seed=sequence)),
                                     vertical=list(fixture_signal(0.25 * scale, seed=500 + sequence)),
                                     sourceFile=f"{sequence}.csv")


class BearingApiTests(unittest.TestCase):
    def setUp(self):
        self.database = FakeFirestore()
        self.patches = [patch.object(repository, "db", return_value=self.database),
                        patch.object(bearing_repository, "db", return_value=self.database),
                        patch.object(bearing_repository, "load_model", return_value=ARTIFACT),
                        patch.object(bearing_repository, "load_warning_detector", return_value=DETECTOR),
                        patch.object(main, "init_firebase"),
                        patch.object(repository, "utc_today", return_value=date(2026, 11, 30))]
        for p in self.patches:
            p.start()
        main.register_bearing_asset("b1", main.BearingAssetIn(name="Fixture bearing", condition=1), actor=TEST_ACTOR)

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def expect(self, status, fn, *args):
        with self.assertRaises(HTTPException) as ctx:
            fn(*args)
        self.assertEqual(ctx.exception.status_code, status)
        return ctx.exception.detail

    def test_asset_metadata_marks_source_sensors_and_calibration(self):
        asset = main.bearing_asset("b1")
        self.assertEqual(asset["dataSource"], "real_measured_historical_replay")
        self.assertIn("not live", asset["dataSourceLabel"])
        self.assertEqual(set(asset["sensors"]["unavailable"]), {"temp", "load", "speed", "energy"})
        self.assertEqual(asset["operatingCondition"]["rpm"], 2100)
        self.assertFalse(asset["calibration"]["factoryCalibrated"])
        self.assertEqual(asset["prediction"]["status"], "insufficient_data")
        self.assertEqual(asset["degradationEvidence"]["status"], "insufficient_data")
        self.assertEqual((asset["recommendation"]["inspectionRecommended"], asset["recommendation"]["canSchedule"]), (False, True))

    def test_chronological_ingestion_inference_and_rejections(self):
        for sequence in range(1, 10):
            result = main.ingest_bearing_measurement("b1", measurement(sequence), actor=TEST_ACTOR)
            self.assertEqual(result["prediction"]["status"], "insufficient_data")
        detail = self.expect(422, partial(main.ingest_bearing_measurement, actor=TEST_ACTOR), "b1", measurement(12))
        self.assertIn("expected sequence 10", detail)
        bad_unit = measurement(10)
        bad_unit.unit = "m/s^2"
        self.assertIn("No unit conversion", self.expect(422, partial(main.ingest_bearing_measurement, actor=TEST_ACTOR), "b1", bad_unit))
        bad_rate = measurement(10)
        bad_rate.samplingRateHz = 12_800
        self.expect(422, partial(main.ingest_bearing_measurement, actor=TEST_ACTOR), "b1", bad_rate)
        short = measurement(10)
        short.horizontal = short.horizontal[:100]
        self.expect(422, partial(main.ingest_bearing_measurement, actor=TEST_ACTOR), "b1", short)
        result = main.ingest_bearing_measurement("b1", measurement(10), actor=TEST_ACTOR)
        self.assertEqual((result["prediction"]["status"], result["prediction"]["rulValue"]), ("ok", 20))
        self.assertEqual(result["prediction"]["rulUnit"], "accelerated_test_minutes")
        asset = main.bearing_asset("b1")
        self.assertEqual((asset["records"], len(asset["history"])), (10, 10))
        self.assertAlmostEqual(np.median([h["hRmsRatio"] for h in asset["history"]]), 1.0, delta=0.1)
        self.assertNotIn("lifeMinutes", str(asset))
        self.expect(404, partial(main.ingest_bearing_measurement, actor=TEST_ACTOR), "missing", measurement(1))

    def test_csv_ingestion_keeps_values_and_rejects_malformed_files(self):
        h, v = fixture_signal(seed=1), fixture_signal(seed=2)
        body = ("Horizontal_vibration_signals,Vertical_vibration_signals\n" +
                "\n".join(f"{a:.17g},{b:.17g}" for a, b in zip(h, v))).encode()
        result = asyncio.run(main.ingest_bearing_csv("b1", FakeRequest(body), 1, 25_600, "g", "1.csv", actor=TEST_ACTOR))
        self.assertEqual(result["sequence"], 1)
        stored = self.database.collection("bearing_assets/b1/records").document("000001").get().to_dict()
        self.assertAlmostEqual(stored["h_rms"], bearing.record_features(bearing.Measurement(1, h, v))["h_rms"], places=5)
        self.assertEqual(stored["source_file"], "1.csv")
        for bad in (b"only-header\n", b"h,v\n1,2,3\n", b"h,v\nx,y\n"):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(main.ingest_bearing_csv("b1", FakeRequest(bad), 2, 25_600, "g", actor=TEST_ACTOR))
            self.assertEqual(ctx.exception.status_code, 422)

    def test_unsupported_condition_and_duplicate_registration(self):
        main.register_bearing_asset("b3", main.BearingAssetIn(condition=3), actor=TEST_ACTOR)
        for sequence in range(1, 11):
            result = main.ingest_bearing_measurement("b3", measurement(sequence), actor=TEST_ACTOR)
        self.assertEqual(result["prediction"]["status"], "unsupported")
        manual = main.schedule_bearing_inspection("b3", main.BearingInspectionIn(scheduledFor="2026-12-10", operatorConfirmed=True), actor=TEST_ACTOR)
        self.assertEqual((manual["trigger"], manual["rulValue"]), ("manual", None))
        self.expect(422, partial(main.register_bearing_asset, actor=TEST_ACTOR), "b1", main.BearingAssetIn(condition=1))
        self.expect(422, partial(main.register_bearing_asset, actor=TEST_ACTOR), "b9", main.BearingAssetIn(condition=9))

    def test_operator_confirmed_inspection_lifecycle_is_persisted(self):
        for sequence in range(1, 11):
            main.ingest_bearing_measurement("b1", measurement(sequence), actor=TEST_ACTOR)
        self.assertIn("operatorConfirmed", self.expect(422, partial(main.schedule_bearing_inspection, actor=TEST_ACTOR), "b1",
                                                       main.BearingInspectionIn(scheduledFor="2026-12-10")))
        action = main.schedule_bearing_inspection("b1", main.BearingInspectionIn(
            scheduledFor="2026-12-10", operatorConfirmed=True, note="Check outer race"), actor=TEST_ACTOR)
        self.assertEqual((action["rulUnit"], action["status"], action["priority"]), ("accelerated_test_minutes", "planned", "planned"))
        self.assertEqual((action["trigger"], action["dateSource"], action["evidenceAtScheduling"]["status"]),
                         ("manual", "operator_chosen", "no_warning"))
        stored = self.database.collection("maintenance_actions").document(action["id"]).get().to_dict()
        self.assertEqual((stored["asset_kind"], stored["date_source"]), ("bearing", "operator_chosen"))
        moved = main.reschedule_action(action["id"], main.RescheduleIn(scheduledFor="2026-12-12"), actor=TEST_ACTOR)
        done = main.complete_action(action["id"], main.CompleteIn(note="Outer race spall confirmed"), actor=TEST_ACTOR)
        self.assertEqual(moved["scheduledFor"], "2026-12-12")
        self.assertEqual([e["type"] for e in done["history"]], ["scheduled", "rescheduled", "completed"])
        self.assertEqual(main.bearing_asset("b1")["actions"][0]["status"], "completed")
        # Rice-machine maintenance overview still works with a bearing action present.
        self.assertIn("actions", main.maintenance_snapshot())


    def test_sustained_vibration_rise_raises_provisional_warning_and_evidence(self):
        for sequence in range(1, 13):
            main.ingest_bearing_measurement("b1", measurement(sequence), actor=TEST_ACTOR)
        quiet = main.bearing_asset("b1")
        self.assertEqual(quiet["degradationEvidence"]["status"], "no_warning")
        self.assertFalse(quiet["recommendation"]["inspectionRecommended"])
        for sequence in range(13, 16):
            main.ingest_bearing_measurement("b1", measurement(sequence, scale=3.0), actor=TEST_ACTOR)
        asset = main.bearing_asset("b1")
        evidence = asset["degradationEvidence"]
        self.assertEqual((evidence["status"], evidence["firstAlarmSequence"], evidence["firstAlarmMinute"]), ("warning", 14, 13))
        self.assertTrue(evidence["provisional"])
        self.assertFalse(evidence["validatedOperatingLimit"])
        self.assertGreater(evidence["currentHi"], 2.0)
        self.assertAlmostEqual(evidence["baseline"]["hRmsG"], 0.3 * (1 + 1 / 9) ** 0.5 / 2 ** 0.5, delta=0.05)
        self.assertEqual(evidence["baseline"]["fromRecordings"], [1, 10])
        self.assertTrue(asset["history"][-1]["warningConditionMet"])
        self.assertFalse(asset["history"][5]["warningConditionMet"])
        rec = asset["recommendation"]
        self.assertEqual((rec["priority"], rec["inspectionRecommended"], rec["validatedLimit"]), ("dueSoon", True, False))
        action = main.schedule_bearing_inspection("b1", main.BearingInspectionIn(scheduledFor="2026-12-10", operatorConfirmed=True), actor=TEST_ACTOR)
        self.assertEqual((action["trigger"], action["evidenceAtScheduling"]["firstAlarmMinute"]), ("vibration_warning", 13))
        self.assertIn("provisional vibration warning", action["action"])

    def test_inspection_rejects_past_dates_and_duplicates(self):
        for sequence in range(1, 11):
            main.ingest_bearing_measurement("b1", measurement(sequence), actor=TEST_ACTOR)
        self.assertIn("in the past", self.expect(422, partial(main.schedule_bearing_inspection, actor=TEST_ACTOR), "b1",
                                                 main.BearingInspectionIn(scheduledFor="2026-11-01", operatorConfirmed=True)))
        main.schedule_bearing_inspection("b1", main.BearingInspectionIn(scheduledFor="2026-12-10", operatorConfirmed=True), actor=TEST_ACTOR)
        self.assertIn("already has planned", self.expect(409, partial(main.schedule_bearing_inspection, actor=TEST_ACTOR), "b1",
                                                         main.BearingInspectionIn(scheduledFor="2026-12-11", operatorConfirmed=True)))

    def test_guest_inspection_is_a_private_sandbox_record(self):
        guest = Actor(uid="guest-1", role="guest", label="Guest (anonymous)", provider="firebase_anonymous")
        for sequence in range(1, 11):
            main.ingest_bearing_measurement("b1", measurement(sequence), actor=TEST_ACTOR)
        action = main.schedule_bearing_inspection("b1", main.BearingInspectionIn(
            scheduledFor="2026-12-10", operatorConfirmed=True), actor=guest)
        self.assertTrue(action["sandbox"])
        self.assertEqual([a["id"] for a in main.bearing_asset("b1", viewer=guest)["actions"]], [action["id"]])
        self.assertEqual(main.bearing_asset("b1", viewer=TEST_ACTOR)["actions"], [])
        self.assertEqual(main.bearing_asset("b1")["actions"], [])
        # The shared plan is still free for an operator.
        shared = main.schedule_bearing_inspection("b1", main.BearingInspectionIn(
            scheduledFor="2026-12-11", operatorConfirmed=True), actor=TEST_ACTOR)
        self.assertFalse(shared["sandbox"])

    def test_no_detector_installed_still_allows_manual_inspection(self):
        with patch.object(bearing_repository, "load_warning_detector", return_value=None):
            for sequence in range(1, 11):
                main.ingest_bearing_measurement("b1", measurement(sequence), actor=TEST_ACTOR)
            asset = main.bearing_asset("b1")
            self.assertEqual(asset["degradationEvidence"]["status"], "detector_unavailable")
            action = main.schedule_bearing_inspection("b1", main.BearingInspectionIn(scheduledFor="2026-12-10", operatorConfirmed=True), actor=TEST_ACTOR)
            self.assertEqual(action["trigger"], "manual")

    def test_cached_records_avoid_rereading_history_and_match_firestore(self):
        streamed = []
        original = bearing_repository.read_stream

        def counting(query):
            rows = original(query)
            streamed.append(len(rows))
            return rows

        with patch.object(bearing_repository, "read_stream", side_effect=counting):
            for sequence in range(1, 13):
                main.ingest_bearing_measurement("b1", measurement(sequence), actor=TEST_ACTOR)
            # Only the very first ingest reads the (empty) record history; later ones extend the cache.
            self.assertEqual(sum(streamed), 0)
            streamed.clear()
            cached = main.bearing_asset("b1")
            self.assertEqual(sum(streamed), 0)  # records and prediction from cache; no maintenance actions yet
        bearing_repository.clear_cache()
        fresh = main.bearing_asset("b1")
        for key in ("records", "prediction", "degradationEvidence", "recommendation", "history"):
            self.assertEqual(cached[key], fresh[key], key)

    def test_same_source_recordings_cannot_be_imported_twice(self):
        source = {"name": "XJTU-SY bearing datasets", "bearing": "Bearing1_3", "folder": "35Hz12kN/Bearing1_3"}
        main.register_bearing_asset("x1", main.BearingAssetIn(condition=1, sourceDataset=source), actor=TEST_ACTOR)
        detail = self.expect(422, partial(main.register_bearing_asset, actor=TEST_ACTOR), "x2",
                             main.BearingAssetIn(condition=1, sourceDataset=source))
        self.assertIn("already imported as bearing asset 'x1'", detail)
        other = {**source, "bearing": "Bearing1_4", "folder": "35Hz12kN/Bearing1_4"}
        main.register_bearing_asset("x3", main.BearingAssetIn(condition=1, sourceDataset=other), actor=TEST_ACTOR)
        # Re-sending a recording that is already stored is rejected, so a resumed replay cannot duplicate it.
        main.ingest_bearing_measurement("x1", measurement(1), actor=TEST_ACTOR)
        self.assertIn("expected sequence 2", self.expect(
            422, partial(main.ingest_bearing_measurement, actor=TEST_ACTOR), "x1", measurement(1)))


if __name__ == "__main__":
    unittest.main()
