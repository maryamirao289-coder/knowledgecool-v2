"""Local library backups: include only the intended data and never merge folders."""

import json
import unittest
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from core import archive
from core.service import Desktop
from core.storage import Library, write_json


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.lib = Library(self.root / "库")
        self.zip = self.root / "copy.zip"
        self.dest = self.root / "recovery"
        self.dest.mkdir()
        (self.lib.root / "电路" / "空目录").mkdir(parents=True)
        (self.lib.root / ".hidden").mkdir()
        self.body = b"\xef\xbb\xbf# PWM\r\nABC\r\n"
        (self.lib.root / "电路" / "PWM.md").write_bytes(self.body)
        (self.lib.root / "便签.TXT").write_bytes(b"\xff\x02")
        self.lib.change("tags", ["电路/PWM.md"], "控制")
        self.lib.change("favorite", ["电路/PWM.md"], True)
        self.lib.change("link", ["电路/PWM.md", "便签.TXT"], "")
        self.lib.graph_views(
            "create",
            "我的视图",
            {
                "layers": ["manual", "link"],
                "depth": 1,
                "selected": "便签.TXT",
                "layout": {
                    "positions": [["便签.TXT", 12, 43]],
                    "zoom": 1,
                    "width": 650,
                    "height": 600,
                    "tx": 1,
                    "ty": 1,
                },
            },
        )
        for name in [
            "config.json",
            "usage_stats.json",
            "pinned/private.json",
            ".hidden/note.md",
            "photo.png",
        ]:
            target = self.lib.root / name
            target.parent.mkdir(exist_ok=True)
            target.write_text("omitted private field")
        meta = self.lib.meta()
        meta["private"] = "omitted private field"
        write_json(self.lib.metadata, meta)

    def mutate(self, path, change):
        with zipfile.ZipFile(self.zip) as source:
            data = {key: source.read(key) for key in source.namelist()}
        change(data)
        with zipfile.ZipFile(path, "w") as target:
            for key, raw in data.items():
                target.writestr(key, raw)

    def test_roundtrip_preserves_exact_bytes_folders_and_only_note_metadata(self):
        info = archive.create(self.lib, self.zip)
        self.assertEqual((info["count"], info["views"], info["folders"]), (2, 1, 3))
        with zipfile.ZipFile(self.zip) as z:
            self.assertEqual(
                set(z.namelist()),
                {
                    "notes/电路/PWM.md",
                    "notes/便签.TXT",
                    "notes/" + archive.META,
                    archive.MANIFEST,
                },
            )
            for name in z.namelist():
                self.assertNotIn(b"omitted private field", z.read(name))
        self.assertEqual(archive.read(self.zip)["count"], 2)
        with patch("core.archive.now_stamp", return_value="test"):
            first = Path(archive.read(self.zip, self.dest)["path"])
            (first / "extra.txt").write_text("keep")
            second = Path(archive.read(self.zip, self.dest)["path"])
        self.assertNotEqual(first, second)
        self.assertEqual((first / "extra.txt").read_text(), "keep")
        self.assertTrue((first / "电路" / "空目录").is_dir())
        self.assertEqual((second / "电路" / "PWM.md").read_bytes(), self.body)
        self.assertEqual((first / "便签.TXT").read_bytes(), b"\xff\x02")
        copy = Library(first)
        self.assertEqual(copy.meta()["documents"], self.lib.meta()["documents"])
        self.assertEqual(copy.graph_views("list"), self.lib.graph_views("list"))
        self.assertTrue(copy.graph()["edges"])

    def test_integrity_and_unexpected_members_rejected_before_publication(self):
        archive.create(self.lib, self.zip)
        altered = self.root / "broken.zip"
        cases = [
            lambda d: d.update({"notes/便签.TXT": b"12"}),
            lambda d: d.update({"notes/../../outside.md": b"text"}),
            lambda d: d.update({"notes/" + archive.META: b"{}"}),
            lambda d: d.pop(archive.MANIFEST),
            lambda d: d.update({"notes/api_key.json": b"{}"}),
        ]
        for change in cases:
            self.mutate(altered, change)
            with self.assertRaises(ValueError):
                archive.read(altered, self.dest)
            self.assertEqual(list(self.dest.iterdir()), [])
        altered.write_bytes(b"broken archive")
        with self.assertRaises(ValueError):
            archive.read(altered, self.dest)
        with patch.object(archive, "MAX_SIZE", 1), self.assertRaises(ValueError):
            archive.read(self.zip, self.dest)

    def test_unsafe_paths_are_rejected_even_when_the_manifest_agrees(self):
        archive.create(self.lib, self.zip)
        altered = self.root / "altered.zip"
        for invalid in (
            "../escape.md",
            "CON.txt",
            "a\\b.md",
            "file.md:alt.md",
            "/etc/notes.md",
            "x./test.txt",
            "nested//f.md",
            "D:/test.md",
            "电路/pwm.md",
            "a.py",
        ):

            def corrupt(data, bad=invalid):
                manifest = json.loads(data[archive.MANIFEST])
                manifest["files"][bad] = manifest["files"].pop("便签.TXT")
                data[archive.MANIFEST] = json.dumps(manifest).encode()
                data["notes/" + bad] = data.pop("notes/便签.TXT")

            self.mutate(altered, corrupt)
            with self.assertRaises(ValueError, msg=invalid):
                archive.read(altered, self.dest)
        self.assertFalse((self.root / "escape.md").exists())
        self.assertEqual(list(self.dest.iterdir()), [])

    def test_preexisting_archive_and_write_failures_never_publish_partial_results(self):
        self.zip.write_bytes(b"my original archive")
        with self.assertRaises(ValueError):
            archive.create(self.lib, self.zip)
        self.assertEqual(self.zip.read_bytes(), b"my original archive")
        with (
            patch.object(archive, "_copy", side_effect=OSError("storage full")),
            self.assertRaises(OSError),
        ):
            archive.create(self.lib, self.dest / "failed.zip")
        self.assertEqual(list(self.dest.iterdir()), [])
        with (
            patch.object(archive, "_inventory", side_effect=PermissionError()),
            self.assertRaises(PermissionError),
        ):
            archive.create(self.lib, self.dest / "denied.zip")
        self.assertEqual(list(self.dest.iterdir()), [])

    def test_ui_handles_are_scoped_and_restoring_does_not_change_library(self):
        write_json(self.root / "config.json", {"output_dir": str(self.lib.root)})
        api = Desktop(self.root, lambda: self.dest, choose_archive=lambda *_: self.zip)
        api.backup("create")
        preview = api.backup("inspect")
        with self.assertRaises(ValueError):
            api.backup("restore", "forged")
        api._choose = lambda: self.lib.root
        with self.assertRaises(ValueError):
            api.backup("restore", preview["ticket"])
        api._choose = lambda: self.dest
        result = api.backup("restore", preview["ticket"])
        self.assertEqual(Path(api.config()["output_dir"]), self.lib.root)
        with self.assertRaises(ValueError):
            api.backup("restore", preview["ticket"])
        with self.assertRaises(ValueError):
            api.backup("switch", preview["ticket"])
        self.assertEqual(
            api.backup("switch", result["ticket"])["output_dir"], result["path"]
        )
        with self.assertRaises(ValueError):
            api.backup("switch", result["ticket"])

    def test_changed_file_after_inspection_is_rejected(self):
        archive.create(self.lib, self.zip)
        api = Desktop(self.root, lambda: self.dest, choose_archive=lambda *_: self.zip)
        preview = api.backup("inspect")
        self.zip.write_bytes(b"replaced")
        with self.assertRaisesRegex(ValueError, "变化"):
            api.backup("restore", preview["ticket"])
        self.assertEqual(list(self.dest.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
