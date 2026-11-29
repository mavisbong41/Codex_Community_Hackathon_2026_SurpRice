import unittest
from unittest.mock import patch

import numpy as np

from backend.train_model import make_cmapss_dataset, split_by_engine, train


class GroupedSplitTests(unittest.TestCase):
    def test_overlapping_windows_from_same_engine_never_cross_split(self):
        groups = np.repeat(np.arange(20), 12)
        x = np.arange(len(groups) * 2).reshape(-1, 2)
        y = np.arange(len(groups))

        train_idx, test_idx = split_by_engine(x, y, groups)
        repeated_train, repeated_test = split_by_engine(x, y, groups)

        self.assertFalse(set(groups[train_idx]) & set(groups[test_idx]))
        self.assertEqual(set(train_idx) | set(test_idx), set(range(len(groups))))
        np.testing.assert_array_equal(train_idx, repeated_train)
        np.testing.assert_array_equal(test_idx, repeated_test)

    def test_missing_cmapss_is_reported_instead_of_substituted(self):
        with patch("backend.train_model.CMAPSS_ZIP") as dataset_path, patch("backend.train_model.CMAPSS_TXT") as text_path:
            dataset_path.exists.return_value = False
            text_path.exists.return_value = False
            with self.assertRaisesRegex(FileNotFoundError, "--dataset synthetic"):
                make_cmapss_dataset()

    def test_invalid_dataset_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unknown dataset"):
            train(dataset="other")


if __name__ == "__main__":
    unittest.main()
