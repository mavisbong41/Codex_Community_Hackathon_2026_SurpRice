import os
import unittest
from unittest.mock import patch

from backend import seed


class SeedTests(unittest.TestCase):
    def test_seed_requires_explicit_dashboard_model_before_writing_data(self):
        with patch.object(seed, "load_artifact", return_value=None), patch.object(seed, "reset_collection") as reset:
            with self.assertRaisesRegex(RuntimeError, "model:train:synthetic"):
                seed.main()
            reset.assert_not_called()

    def test_live_project_reset_requires_confirmation(self):
        artifact = {"targetUnit": "simulated_hours", "metrics": {}}
        env = {k: v for k, v in os.environ.items() if k != "FIRESTORE_EMULATOR_HOST"}
        env["FIREBASE_PROJECT_ID"] = "surprice-demo"
        with patch.dict(os.environ, env, clear=True), patch.object(seed, "load_artifact", return_value=artifact), \
             patch.object(seed, "reset_collection") as reset, patch.object(seed, "reset_subcollection") as reset_sub:
            for argv in ((), ("--confirm-project", "other-project")):
                with self.assertRaisesRegex(RuntimeError, "Refusing to reset"):
                    seed.main(argv)
            reset.assert_not_called()
            reset_sub.assert_not_called()
            self.assertTrue(seed.destructive_reset_allowed("surprice-demo"))
        with patch.dict(os.environ, {"FIRESTORE_EMULATOR_HOST": "127.0.0.1:8085"}):
            self.assertTrue(seed.destructive_reset_allowed(None))

    def test_if_empty_never_deletes_existing_data(self):
        artifact = {"targetUnit": "simulated_hours", "metrics": {}}
        with patch.object(seed, "load_artifact", return_value=artifact), patch.object(seed, "has_machines", return_value=True), \
             patch.object(seed, "reset_collection") as reset, patch.object(seed, "upsert_machine") as upsert:
            seed.main(("--if-empty",))
        reset.assert_not_called()
        upsert.assert_not_called()


if __name__ == "__main__":
    unittest.main()
