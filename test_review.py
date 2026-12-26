import unittest
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

from core import archive, review
from core.storage import Library, write_json


class ReviewTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        self.lib = Library(self.path / "notes")
        self.lib.root.mkdir()
        self.note = self.lib.root / "PID.md"
        self.note.write_text("比例积分微分", encoding="utf-8")
        self.data = {
            "front": "积分环节？",
            "back": r"$K_i\int e(t) \mathrm{d}t$",
            "deck": "控制",
            "source": "PID.md",
        }

    def test_no_storage_until_explicit_and_stale_revision_never_wins(self):
        self.assertFalse(self.lib.review("list")["cards"])
        self.assertFalse(self.lib.metadata.exists())
        card = self.lib.review("create", self.data)
        self.assertEqual(card["due"], date.today().isoformat())
        self.assertEqual(self.lib.review("list")["cards"], [card])
        edited = self.lib.review(
            "edit", dict(card, front="积分消除什么？", source="elsewhere.txt")
        )
        self.assertEqual(edited["source"], "PID.md")
        self.assertNotEqual(edited["rev"], card["rev"])
        for action in ("edit", "delete", "grade"):
            with self.assertRaisesRegex(ValueError, "已被修改"):
                self.lib.review(action, card)
        self.lib.review("delete", edited)
        self.assertFalse(self.lib.review("list")["cards"])
        self.assertEqual(self.note.read_text(encoding="utf-8"), "比例积分微分")

    def test_calendar_schedule_and_undo_survive_restart(self):
        card = self.lib.review("create", self.data)
        for interval in review.INTERVALS:
            updated = self.lib.review("grade", dict(card, days=interval))
            self.assertEqual(
                updated["due"], (date.today() + timedelta(days=interval)).isoformat()
            )
            self.assertEqual(updated["count"], card["count"] + 1)
            card = updated
        lib = Library(self.lib.root)
        restored = lib.review("undo", card)
        self.assertEqual(restored["count"], 3)
        self.assertEqual(
            restored["due"], (date.today() + timedelta(days=7)).isoformat()
        )
        with self.assertRaises(ValueError):
            lib.review("undo", restored)

    def test_rename_move_delete_leave_independent_snapshot(self):
        self.lib.review("create", self.data)
        self.lib.change("rename", ["PID.md"], "控制器")
        (self.lib.root / "控制").mkdir()
        self.lib.change("move", ["控制器.md"], "控制")
        self.assertEqual(
            self.lib.review("list")["cards"][0]["source"], "控制/控制器.md"
        )
        with patch(
            "core.storage.send_to_recycle_bin", side_effect=lambda p: p.unlink()
        ):
            self.lib.change("delete", ["控制/控制器.md"], "")
        card = self.lib.review("list")["cards"][0]
        self.assertEqual(card["source"], "")
        self.assertEqual(card["back"], self.data["back"])

    def test_input_and_size_limits_refuse_without_mutation(self):
        for invalid in (
            {"front": " "},
            {"back": "汉" * 12001},
            {"source": "../PID.md"},
            {"source": "missing.txt"},
            {"deck": "x" * 41},
        ):
            with self.assertRaises(ValueError):
                self.lib.review("create", {**self.data, **invalid})
        card = self.lib.review("create", self.data)
        for days in (True, 0, -1, 10**9):
            with self.assertRaises(ValueError):
                self.lib.review("grade", dict(card, days=days))
        with (
            patch("core.review.MAX_BYTES", 128),
            self.assertRaisesRegex(ValueError, "容量"),
        ):
            self.lib.review("edit", dict(card, back="电源" * 100))
        self.assertEqual(self.lib.review("list")["cards"], [card])

    def test_only_cards_are_a_valid_backup_and_secrets_are_excluded(self):
        self.note.unlink()
        card = self.lib.review("create", dict(self.data, source=""))
        card = self.lib.review("grade", dict(card, days=7))
        meta = self.lib.meta()
        meta["cards"][card["id"]]["api_key"] = "external-field"
        write_json(self.lib.metadata, meta)
        path = self.path / "cards.zip"
        self.assertEqual(archive.create(self.lib, path)["cards"], 1)
        with ZipFile(path) as z:
            self.assertNotIn(b"external-field", z.read("notes/" + archive.META))
        restored = Library(archive.read(path, self.path)["path"])
        self.assertEqual(restored.review("list")["cards"], [card])
        fresh = restored.review("undo", card)
        self.assertNotIn("last", fresh)
        self.assertEqual(fresh["count"], 0)

    def test_invalid_metadata_is_not_silently_overwritten(self):
        card = self.lib.review("create", self.data)
        meta = self.lib.meta()
        meta["cards"][card["id"]]["due"] = "2026-02-30"
        write_json(self.lib.metadata, meta)
        with self.assertRaises(ValueError):
            self.lib.review("create", self.data)
        self.assertEqual(self.lib.meta(), meta)
