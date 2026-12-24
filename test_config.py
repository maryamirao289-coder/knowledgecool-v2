"""Settings protection, isolation, and explicit migration. Synthetic keys only."""

import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from core import key_storage
from core.service import Desktop
from core.storage import write_json


class ConfigTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.config = self.root / "config.json"
        self.sample = {
            "api_key": "kc-TEST-text",
            "base_url": "https://chat.example.org/v1",
            "model": "demo",
            "output_dir": str(self.root / "docs"),
            "image_api": {
                "api_key": "kc-TEST-image",
                "base_url": "https://image.example.org/v1",
                "model": "draw",
            },
        }
        write_json(self.config, self.sample)
        self.desktop = Desktop(self.root, lambda: None)

    @unittest.skipUnless(sys.platform == "win32", "Uses Windows DPAPI")
    def test_windows_protection_roundtrip_and_rename(self):
        cfg = self.desktop.configure({"protect_keys": True})
        on_disk = self.config.read_text(encoding="utf8")
        self.assertNotIn("kc-TEST", on_disk)
        self.assertNotIn("kc-TEST", str(cfg))
        self.assertNotIn(key_storage.PROTECTED, str(cfg))
        self.assertNotIn('"api_key"', on_disk)
        self.assertEqual(on_disk.count(key_storage.PROTECTED), 2)
        dlg = Desktop(self.root, lambda: None)
        self.assertFalse(dlg.warnings())
        profile = dlg.config()["api_profiles"]["默认接口"]
        profile["original"] = "默认接口"
        dlg.configure(
            {"selected_api_profile": "renamed", "api_profiles": {"renamed": profile}}
        )
        self.assertNotIn("kc-TEST", self.config.read_text(encoding="utf8"))
        again = Desktop(self.root, lambda: None)
        self.assertEqual(
            again._cfg["api_profiles"]["renamed"]["api_key"], "kc-TEST-text"
        )
        self.assertEqual(again._cfg["image_api"]["api_key"], "kc-TEST-image")
        again.configure({"protect_keys": False})
        data = json.loads(self.config.read_text(encoding="utf8"))
        self.assertEqual(data["api_key"], "kc-TEST-text")
        self.assertEqual(data["image_api"]["api_key"], "kc-TEST-image")
        self.assertNotIn(key_storage.PROTECTED, str(data))

    def test_protect_failure_does_not_fall_back_to_plaintext(self):
        initial = self.config.read_bytes()
        with (
            patch("core.key_storage._dpapi", side_effect=OSError),
            self.assertRaises(ValueError),
        ):
            self.desktop.configure({"protect_keys": True})
        self.assertEqual(self.config.read_bytes(), initial)
        self.assertFalse(self.desktop.config().get("protect_keys"))

    def test_unavailable_secrets_retained_and_never_sent(self):
        broken = {
            "model": "test",
            "base_url": "http://localhost:11434",
            key_storage.PROTECTED: "damaged%",
        }
        write_json(
            self.config,
            {
                "api_profiles": {"test": broken},
                "protect_keys": True,
                "output_dir": str(self.root / "docs"),
            },
        )
        desktop = Desktop(self.root, lambda: None)
        self.assertIn(key_storage.UNAVAILABLE, desktop.warnings())
        cfg = desktop.config()
        self.assertTrue(cfg["api_profiles"]["test"]["key_locked"])
        self.assertNotIn("damaged%", str(cfg))
        desktop.configure({"theme": "海蓝", "api_profiles": cfg["api_profiles"]})
        self.assertIn("damaged%", self.config.read_text(encoding="utf8"))
        with self.assertRaises(ValueError):
            desktop.configure({"protect_keys": False})
        with patch("core.chat.generate") as gen:
            result = desktop.ask("test", "test", {}, [], "提问")
            gen.assert_not_called()
            self.assertIn("Windows", result["error"])
        cfg["api_profiles"]["test"]["api_key"] = ""
        desktop.configure({"api_profiles": cfg["api_profiles"]})
        self.assertNotIn("damaged%", self.config.read_text(encoding="utf8"))

    def test_profile_address_change_is_explicit_across_rename(self):
        profile = self.desktop.config()["api_profiles"]["默认接口"]
        profile.update(original="默认接口", base_url="https://another.example.org/v1")
        update = {
            "api_profiles": {"renamed": profile},
            "selected_api_profile": "renamed",
        }
        original = self.config.read_bytes()
        with self.assertRaisesRegex(ValueError, "重新填写"):
            self.desktop.configure(update)
        self.assertEqual(original, self.config.read_bytes())
        profile.update(api_key="new-sample")
        public = self.desktop.configure(update)
        self.assertNotIn("new-sample", str(public))
        self.assertEqual(
            self.desktop._cfg["api_profiles"]["renamed"]["api_key"], "new-sample"
        )

    def test_image_changed_url_requires_new_key(self):
        profile = self.desktop.config()["image_api"]
        profile["base_url"] = "https://new.example.org"
        with self.assertRaisesRegex(ValueError, "重新填写"):
            self.desktop.configure({"image_api": profile})
        self.assertEqual(self.desktop._cfg["image_api"]["api_key"], "kc-TEST-image")

    def test_invalid_fields_recover_without_mutating_original(self):
        for field, value in (
            ("protect_keys", 1),
            ("image_api", {"model": 0}),
            ("mode_model_bindings", {"keyword": []}),
            ("selected_api_profile", []),
        ):
            write_json(self.config, {**self.sample, field: value})
            original = self.config.read_bytes()
            app = Desktop(self.root, lambda: None)
            self.assertTrue(app.warnings())
            self.assertEqual(self.config.read_bytes(), original)
