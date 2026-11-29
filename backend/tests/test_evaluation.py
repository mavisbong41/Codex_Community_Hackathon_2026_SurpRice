import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from backend.evaluation import evaluate, grouped_partitions, save_evaluation


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.groups = np.repeat(np.arange(12), 8)
        self.x = np.column_stack((np.arange(96) % 8, self.groups)).astype(float)
        self.y = (40 - self.x[:, 0] * 2 + self.groups).astype(float)

    def test_all_partitions_are_engine_disjoint_and_reproducible(self):
        partitions = grouped_partitions(self.x, self.y, self.groups)
        for left, right in ((0, 1), (0, 2), (1, 2)):
            self.assertFalse(set(self.groups[partitions[left]]) & set(self.groups[partitions[right]]))
        self.assertEqual(set(np.concatenate(partitions)), set(range(len(self.y))))
        for a, b in zip(partitions, grouped_partitions(self.x, self.y, self.groups)):
            np.testing.assert_array_equal(a, b)

    def test_held_out_labels_cannot_affect_fitted_model_or_validation(self):
        _, _, test_idx = grouped_partitions(self.x, self.y, self.groups)
        first_model, first_report, _, _, first_predictions = evaluate(
            self.x, self.y, self.groups, "fixture", "cycles", "fixture-sha"
        )
        changed_y = self.y.copy()
        changed_y[test_idx] += 1000
        second_model, second_report, _, _, second_predictions = evaluate(
            self.x, changed_y, self.groups, "fixture", "cycles", "fixture-sha"
        )
        np.testing.assert_array_equal(first_predictions, second_predictions)
        np.testing.assert_array_equal(first_model.feature_importances_, second_model.feature_importances_)
        for name in first_report["comparison"]:
            self.assertEqual(first_report["comparison"][name]["validation"],
                             second_report["comparison"][name]["validation"])

    def test_report_and_plots_have_real_data(self):
        _, report, _, test_idx, predictions = evaluate(
            self.x, self.y, self.groups, "fixture", "cycles", "fixture-sha"
        )
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            save_evaluation(report, self.y[test_idx], predictions, output)
            saved = json.loads((output / "evaluation.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["totalEngines"], 12)
            self.assertEqual(saved["targetUnit"], "cycles")
            self.assertEqual(len((output / "test_predictions.csv").read_text().splitlines()), len(test_idx) + 1)
            self.assertGreater((output / "held_out_predictions.png").stat().st_size, 1000)
            self.assertGreater((output / "model_comparison.png").stat().st_size, 1000)


if __name__ == "__main__":
    unittest.main()
