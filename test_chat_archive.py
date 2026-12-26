"""Only temporary trees. Never read or recycle real conversations."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from core.service import Desktop
from core.storage import write_json


class ChatArchiveTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cfg = self.root / "config.json"
        self.docs = self.root / "notes"
        write_json(self.cfg, {"output_dir": str(self.docs)})
        self.api = Desktop(self.root, lambda: None)
        self.uid = str(uuid4())
        self.opened = self.root / "pinned" / f"{self.uid}.json"
        self.archived = self.opened.with_suffix(".archived")
        self.state = {
            "uid": self.uid,
            "profile": "测试",
            "mode": "vision",
            "image": "not sent to search results",
            "label": "ßLED",
            "items": [
                {
                    "question": "PWM",
                    "messages": [
                        {"role": "user", "content": "PWM"},
                        {"role": "assistant", "content": "占空比 60%"},
                    ],
                    "draft": "如何滤波",
                    "summary": "平均值",
                }
            ],
        }
        self.api.pin(self.uid, self.state)

    def test_round_trip_without_duplicate_or_unrequested_image(self):
        original = self.opened.read_bytes()
        self.api.chat_archive("store", self.uid)
        self.assertFalse(self.opened.exists())
        self.assertEqual(self.archived.read_bytes(), original)
        again = Desktop(self.root, lambda: None)
        self.assertEqual(again.pins(), [])
        for term in ("ssled", "占空比", "平均值", "如何滤波", "pwm"):
            rows = again.archived_chats(term)["items"]
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["rounds"], 1)
            self.assertNotIn("image", rows[0])
        self.assertFalse(again.archived_chats("not sent")["items"])
        again.cancel_search("gone")
        self.assertTrue(again.archived_chats("", "gone")["cancelled"])
        rev = again.archived_chats()["items"][0]["revision"]
        restored = again.chat_archive("restore", self.uid, rev)
        self.assertEqual(restored, self.state)
        self.assertFalse(self.archived.exists())
        self.assertEqual(again.pins(), [self.state])

    def test_never_overwrite_either_side_or_recycle_modified_chat(self):
        with self.assertRaises(ValueError):
            self.api.chat_archive("store", "../../other")
        self.archived.write_text("old")
        with self.assertRaises(ValueError):
            self.api.chat_archive("store", self.uid)
        self.assertTrue(self.opened.exists())
        self.assertEqual(self.api.archived_chats()["skipped"], 1)
        self.archived.write_bytes(self.opened.read_bytes())
        rev = self.api.archived_chats()["items"][0]["revision"]
        with self.assertRaises(ValueError):
            self.api.chat_archive("restore", self.uid, rev)
        with self.assertRaises(ValueError):
            self.api.pin(self.uid, self.state)
        with patch("core.storage.send_to_recycle_bin") as recycle:
            write_json(self.archived, {**self.state, "label": "changed"})
            with self.assertRaises(ValueError):
                self.api.chat_archive("remove", self.uid, rev)
            recycle.assert_not_called()
            rev = self.api.archived_chats()["items"][0]["revision"]
            self.api.chat_archive("remove", self.uid, rev)
            recycle.assert_called_once_with(self.archived)

    def test_restoring_after_switch_forgets_same_name_autosave_destination(self):
        messages = self.state["items"][0]["messages"]
        key = self.api.export(messages, "full", "md", "auto-1")
        item = {
            "messages": messages,
            "question": "PWM",
            "savedFile": key,
            "savedTurns": 2,
            "autoFile": key,
            "handle": "auto-1",
        }
        self.api.pin(
            self.uid,
            {
                "uid": self.uid,
                "items": [item],
                "mode": "description",
                "sources": [{"key": key, "text": "snapshot"}],
            },
        )
        self.api.chat_archive("store", self.uid)
        rev = self.api.archived_chats()["items"][0]["revision"]
        other = self.root / "other"
        other.mkdir()
        (other / key).write_text("unrelated")
        write_json(self.cfg, {"output_dir": str(other)})
        fresh = Desktop(self.root, lambda: None)
        restored = fresh.chat_archive("restore", self.uid, rev)
        self.assertEqual(restored["sources"], [{"key": "", "text": "snapshot"}])
        self.assertNotIn("savedFile", restored["items"][0])
        self.assertNotIn("autoFile", restored["items"][0])
        self.assertFalse(fresh._library.remember("auto-1"))
        self.assertEqual((other / key).read_text(), "unrelated")
