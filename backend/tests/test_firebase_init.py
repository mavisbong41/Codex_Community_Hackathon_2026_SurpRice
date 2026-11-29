import os
import unittest
from unittest.mock import patch

from google.auth.credentials import AnonymousCredentials

from backend.app import firebase_db


class FirebaseInitTests(unittest.TestCase):
    def test_emulator_mode_uses_anonymous_credentials_without_adc(self):
        env = {"FIRESTORE_EMULATOR_HOST": "127.0.0.1:8085", "FIREBASE_PROJECT_ID": "demo-test"}
        with patch.dict(os.environ, env, clear=True), \
                patch.object(firebase_db.firebase_admin, "_apps", {}), \
                patch.object(firebase_db.firebase_admin, "initialize_app") as initialize_app:
            firebase_db.init_firebase()
        credential = initialize_app.call_args.args[0]
        self.assertIsInstance(credential, firebase_db.EmulatorCredential)
        self.assertIsInstance(credential.get_credential(), AnonymousCredentials)
        self.assertEqual(initialize_app.call_args.kwargs["options"], {"projectId": "demo-test"})


if __name__ == "__main__":
    unittest.main()
