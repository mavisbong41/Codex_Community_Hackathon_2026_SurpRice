import unittest
from unittest.mock import patch

from backend import seed


class SeedTests(unittest.TestCase):
    def test_seed_requires_explicit_dashboard_model_before_writing_data(self):
        with patch.object(seed, "load_artifact", return_value=None), patch.object(seed, "reset_collection") as reset:
            with self.assertRaisesRegex(RuntimeError, "model:train:synthetic"):
                seed.main()
            reset.assert_not_called()


if __name__ == "__main__":
    unittest.main()
