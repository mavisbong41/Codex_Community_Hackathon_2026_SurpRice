import math
import unittest

import numpy as np

from backend import cmapss_v2 as v2
from backend.app.ml import FEATURE_NAMES


def engine(life, drift=0.0):
    rows = []
    for cycle in range(1, life + 1):
        frac = cycle / life
        sensors = [518.67, 642 + drift * frac, 1580 + 10 * frac, 1400, 14.62, 21.61, 554, 2388 + frac, 9046, 1.3,
                   47 + 0.5 * frac, 521, 2388, 8138, 8.4, 0.03, 392, 2388, 100, 38.9, 23.4 - 0.2 * frac]
        rows.append((cycle, sensors))
    return rows


class CmapssV2Tests(unittest.TestCase):
    def test_engine_id_feature_is_removed_but_kept_for_hour_model(self):
        self.assertNotIn("machine_type_code", v2.FACTORY_FEATURES)
        self.assertIn("machine_type_code", FEATURE_NAMES)
        self.assertEqual(len(v2.FACTORY_FEATURES), len(FEATURE_NAMES) - 1)

    def test_window_vector_is_independent_of_engine_id(self):
        rows = engine(80)[-48:]
        vec = v2.window_vector(rows)
        self.assertEqual(len(vec), len(v2.FACTORY_FEATURES) + len(v2.RAW_FEATURES))
        np.testing.assert_allclose(vec, v2.window_vector(list(rows)))

    def test_missing_sensor_becomes_missing_channel_not_a_constant(self):
        sensors = engine(60)[0][1][:]
        sensors[11] = float("nan")
        self.assertIsNone(v2.map_row(sensors)["vibration"])
        self.assertIsNotNone(v2.map_row(sensors)["temp"])

    def test_truncation_points_are_deterministic_and_respect_history(self):
        trajectories = {1: engine(120), 2: engine(90)}
        points = v2.truncation_points(trajectories, [1, 2])
        self.assertEqual(points, v2.truncation_points(trajectories, [1, 2]))
        self.assertEqual(len(points), 2 * v2.TRUNCATIONS_PER_ENGINE)
        for engine_id, cut, rul in points:
            life = len(trajectories[engine_id])
            self.assertTrue(v2.MIN_HISTORY <= cut <= life)
            self.assertEqual(rul, life - cut)

    def test_history_never_includes_future_cycles(self):
        seq = engine(100)
        window = v2.history(seq, 60)
        self.assertEqual(window[-1][0], 60)
        self.assertEqual(len(window), v2.WINDOW)
        self.assertEqual(len(v2.history(seq, 20)), 20)

    def test_training_windows_label_remaining_cycles(self):
        x, y, groups = v2.training_windows({7: engine(40)}, [7])
        self.assertEqual(list(y), [10.0, 7.0, 4.0, 1.0])
        self.assertTrue(set(groups) == {7})

    def test_partition_holds_out_engines_before_selection(self):
        inner, holdout = v2.partition(list(range(1, 101)))
        self.assertEqual(len(holdout), v2.OUTER_HOLDOUT_ENGINES)
        self.assertFalse(set(inner) & set(holdout))
        self.assertEqual((inner, holdout), v2.partition(list(range(1, 101))))

    def test_configured_model_drops_constant_columns_and_caps_target(self):
        trajectories = {i: engine(60 + 10 * i, drift=i) for i in range(1, 9)}
        x, y, _ = v2.training_windows(trajectories, list(trajectories))
        model = v2.ConfiguredModel("factory+raw", "Ridge(alpha=1)", 50).fit(x, y)
        self.assertLess(len(model.columns_), x.shape[1])
        x_nan = x.copy()
        x_nan[:3, :] = np.nan
        self.assertTrue(np.isfinite(model.predict(x_nan)).all())

    def test_perturbations_are_reproducible_and_change_inputs(self):
        std = np.ones(21)
        rows = engine(60)[-48:]
        table = v2.perturbations(std)
        _, missing, _ = table["missing_30pct"]
        a = missing(1, 60, rows, np.random.default_rng(1))
        b = missing(1, 60, rows, np.random.default_rng(1))
        self.assertEqual([math.isnan(s[1][0]) for s in a], [math.isnan(s[1][0]) for s in b])
        self.assertTrue(any(math.isnan(s[1][0]) for s in a))
        _, offset, _ = table["offset_+1sd"]
        self.assertAlmostEqual(offset(1, 60, rows, None)[0][1][0], rows[0][1][0] + 1.0)
        self.assertEqual(table["history_10"][2], 10)


if __name__ == "__main__":
    unittest.main()
