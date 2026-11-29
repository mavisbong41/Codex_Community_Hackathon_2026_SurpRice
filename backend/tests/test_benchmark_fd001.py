import inspect
import io
import tempfile
import unittest
import zipfile
from pathlib import Path

import numpy as np

from backend import benchmark_fd001 as bench
from backend.train_model import window_features


def trajectory_text(lengths):
    lines = []
    for engine, length in enumerate(lengths, start=1):
        for cycle in range(1, length + 1):
            sensors = [518.67, 642 + cycle * 0.01, 1580 + cycle * 0.1, 1400, 14.62, 21.61, 554, 2388, 9046, 1.3,
                       47 + cycle * 0.005, 521, 2388, 8138, 8.4, 0.03, 392, 2388, 100, 38.9, 23.4]
            lines.append(" ".join(str(v) for v in [engine, cycle, -0.0007, -0.0004, 100.0, *sensors]))
    return "\n".join(lines) + "\n"


class BenchmarkFd001Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, lengths, labels):
        (self.dir / "test_FD001.txt").write_text(trajectory_text(lengths))
        (self.dir / "RUL_FD001.txt").write_text("".join(f"{label} \n" for label in labels))

    def test_loads_and_validates_official_files(self):
        self.write([60, 31, 50], [112, 98, 69])
        trajectories, labels, provenance = bench.load_official_test(self.dir)
        self.assertEqual(sorted(trajectories), [1, 2, 3])
        self.assertEqual(labels, [112, 98, 69])
        self.assertEqual(provenance["testRows"], 141)
        self.assertEqual(len(provenance["testSha256"]), 64)

    def test_label_count_mismatch_is_rejected(self):
        self.write([60, 31], [112])
        with self.assertRaisesRegex(ValueError, "1 RUL labels for 2 test engines"):
            bench.load_official_test(self.dir)

    def test_files_are_found_inside_nested_zip(self):
        inner = io.BytesIO()
        with zipfile.ZipFile(inner, "w") as zf:
            zf.writestr("CMAPSSData/test_FD001.txt", trajectory_text([55]))
            zf.writestr("CMAPSSData/RUL_FD001.txt", "20\n")
        with zipfile.ZipFile(self.dir / "outer.zip", "w") as zf:
            zf.writestr("6. Turbofan/CMAPSSData.zip", inner.getvalue())
        trajectories, labels, provenance = bench.load_official_test(self.dir)
        self.assertEqual(labels, [20])
        self.assertIn("CMAPSSData.zip!CMAPSSData/test_FD001.txt", provenance["testFile"])

    def test_last_windows_use_final_cycles_and_flag_short_engines(self):
        self.write([60, 31], [10, 20])
        trajectories, _, _ = bench.load_official_test(self.dir)
        x, engines, observed = bench.last_windows(trajectories)
        self.assertEqual((x.shape, engines, observed), ((2, 10), [1, 2], [60, 31]))
        np.testing.assert_allclose(x[0], window_features(1, trajectories[1][-48:]))
        np.testing.assert_allclose(x[1], window_features(2, trajectories[2]))

    def test_scoring_reports_short_engines_separately(self):
        labels, observed = [10, 50, 100, 120], [60, 31, 80, 40]
        result = bench.score_official_test({"m": np.array([12.0, 45.0, 90.0, 130.0])}, labels, observed)["m"]
        self.assertAlmostEqual(result["mae"], 6.75)
        self.assertIn("shortEngines", result)
        self.assertEqual(result["meanResidual"], round((-2 + 5 + 10 - 10) / 4, 2))

    def test_nasa_score_penalises_late_more_than_early(self):
        truth = np.array([50.0])
        late = bench.nasa_score(truth, np.array([60.0]))
        early = bench.nasa_score(truth, np.array([40.0]))
        self.assertAlmostEqual(late, np.exp(1) - 1)
        self.assertAlmostEqual(early, np.exp(10 / 13) - 1)
        self.assertGreater(late, early)

    def test_bias_by_bin_reports_underestimation(self):
        rows = bench.bias_by_bin(np.array([10.0, 140.0]), np.array([10.0, 100.0]))
        self.assertEqual(rows[-1], {"bin": "125-150", "n": 1, "meanResidual": 40.0, "mae": 40.0})

    def test_fitting_and_selection_cannot_receive_test_labels(self):
        for function in (bench.select_caps, bench.fit_models):
            self.assertEqual(list(inspect.signature(function).parameters)[:3], ["x", "y", "groups"])
        source = inspect.getsource(bench.run)
        self.assertLess(source.index("select_caps("), source.index("load_official_test("))
        self.assertLess(source.index("fit_models("), source.index("load_official_test("))

    def test_fit_models_builds_every_variant_from_training_data(self):
        rng = np.random.default_rng(0)
        groups = np.repeat(np.arange(12), 20)
        y = np.tile(np.arange(300, 0, -15, dtype=float), 12)
        x = np.column_stack([y / 100 + rng.normal(0, 0.1, len(y)), rng.normal(size=(len(y), 2))])
        models, info = bench.fit_models(x, y, groups, {"GradientBoostingRegressor": {"selectedCap": None}})
        self.assertIn("GradientBoostingRegressor (all 100 training engines, cap 125, sensitivity only)", models)
        self.assertIn("Ridge baseline (Batch 1 partition, uncapped)", models)
        self.assertEqual(info["allWindows"], len(y))
        capped = models["GradientBoostingRegressor (all 100 training engines, cap 125, sensitivity only)"]
        self.assertLess(capped.predict(x).max(), 130)  # boosting may overshoot the cap slightly

    def test_paired_bootstrap_detects_clear_difference_and_is_reproducible(self):
        y = np.linspace(10, 140, 100)
        better, worse = y + 2.0, y + np.where(np.arange(100) % 2, 12.0, -12.0)
        result = bench.paired_bootstrap(y, better, worse, n=500)
        self.assertLess(result["maeDiff95"][1], 0)
        self.assertEqual(result["probAHasLowerMae"], 1.0)
        self.assertEqual(result, bench.paired_bootstrap(y, better, worse, n=500))

    def test_missing_files_report_blocker(self):
        with self.assertRaisesRegex(FileNotFoundError, "test_FD001.txt"):
            bench.load_official_test(self.dir)


if __name__ == "__main__":
    unittest.main()
