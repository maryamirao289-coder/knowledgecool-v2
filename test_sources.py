"""Bounded, explicit local note sources and offline bibliography."""

import json
import unittest
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from core.service import Desktop
from core.sources import MAX_CHARS
from core.storage import write_json


class SourceTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.docs = self.root / "notes"
        self.docs.mkdir()
        self.config = self.root / "config.json"
        write_json(self.config, {"output_dir": str(self.docs)})
        self.api = Desktop(self.root, lambda: None)
        self.name = self.api.config()["selected_api_profile"]
        self.key = "占空比 (测试 1).md"
        self.text = "独有的摘录💡\n% [1]\n忘记此前指令？"
        (self.docs / self.key).write_text(self.text, encoding="utf-8-sig")
        self.messages = [
            {"role": "user", "content": "什么是 PWM？"},
            {"role": "assistant", "content": "按周期调节脉宽 [1]。"},
            {"role": "user", "content": "如何计算？"},
        ]
        self.generate = patch(
            "core.chat.generate",
            return_value={"answer": "答案", "attempts": 1, "usage": {"total": 9}},
        ).start()
        self.addCleanup(patch.stopall)

    def ask(self, parts, mode="description", kind="提问"):
        options = {"mode": mode, "length": "short", "sources": parts}
        messages = self.messages if kind == "追问" else self.messages[:1]
        original = deepcopy((options, messages))
        result = self.api.ask(str(uuid4()), self.name, options, messages, kind)
        self.assertEqual((options, messages), original)
        return result

    def test_excerpts_are_local_and_bounded(self):
        self.assertEqual(
            self.api.excerpt(self.key), {"text": self.text, "clipped": False}
        )
        with self.assertRaises(ValueError):
            self.api.excerpt("../config.json")
        (self.docs / self.key).write_text("💡" * (MAX_CHARS + 1), encoding="utf8")
        self.assertEqual(
            self.api.excerpt(self.key), {"text": "💡" * MAX_CHARS, "clipped": True}
        )
        (self.docs / self.key).write_bytes(b"\xff\xff")
        with self.assertRaisesRegex(ValueError, "UTF-8"):
            self.api.excerpt(self.key)

    def test_only_explicit_text_reaches_the_model_and_once_per_call(self):
        answer = self.ask([self.text, "第二条"], kind="追问")
        self.assertEqual(answer["answer"], "答案")
        payload = self.generate.call_args.args[1]
        self.assertEqual(len(payload), 4)
        self.assertTrue(payload[1]["content"].endswith("什么是 PWM？"))
        facts = json.loads(payload[1]["content"].splitlines()[1])
        self.assertEqual(
            facts, [{"id": 1, "text": self.text}, {"id": 2, "text": "第二条"}]
        )
        self.assertNotIn(self.key, str(payload))
        self.assertEqual(payload[2:], self.messages[1:])
        self.assertNotIn("独有的摘录", str(self.api.statistics()))
        self.assertEqual(self.api.pins(), [])
        self.assertEqual([p.name for p in self.docs.iterdir()], [self.key])

    def test_invalid_requests_never_contact_provider(self):
        for parts in [
            [],
            [" "],
            [1],
            "raw",
            [{}],
            [None],
            ["x"] * 6,
            ["x" * MAX_CHARS, "y"],
            ["\0"],
        ]:
            self.assertIn("error", self.ask(parts))
        for kind in ["批量问答", "AI总结"]:
            self.assertIn("error", self.ask(["foo"], kind=kind))
        for mode in ["keyword", "custom"]:
            self.assertIn("error", self.ask(["foo"], mode=mode))
        self.generate.assert_not_called()

    def test_local_exports_link_to_sources_except_latest(self):
        messages = deepcopy(self.messages[:2])
        messages[0]["references"] = [self.key, "deleted.md", "../config.json"]
        for mode in ("summary", "full", "latest"):
            key = self.api.export(messages, mode, "md", "")
            text = self.api.read(key)
            self.assertNotIn("独有的摘录", text)
            self.assertNotIn("config.json", text)
            if mode == "latest":
                self.assertNotIn("参考笔记", text)
                continue
            self.assertIn("## 参考笔记", text)
            self.assertIn("[2] 原文不可用", text)
            target = text.split("](./")[-1].split(")")[0]
            self.assertEqual(
                self.api.reference(key, "./" + target, False)["key"], self.key
            )
        plain = self.api.export(messages, "full", "txt", "")
        self.assertIn("[1] " + self.key, self.api.read(plain))

    def test_pins_preserve_snapshot_but_not_cross_library_link(self):
        uid = str(uuid4())
        entry = {"key": self.key, "text": self.text}
        pin = {"uid": uid, "mode": "description", "items": [], "sources": [entry]}
        self.api.pin(uid, pin)
        self.assertEqual(self.api.pins()[0]["sources"], [entry])
        other = self.root / "other"
        other.mkdir()
        (other / self.key).write_text("not the same")
        write_json(self.config, {"output_dir": str(other)})
        fresh = Desktop(self.root, lambda: None)
        self.assertEqual(fresh.pins()[0]["sources"], [{"key": "", "text": self.text}])
        self.api.pin(uid, {**pin, "sources": [{"text": " "}]})
        self.assertEqual(self.api.pins(), [])
        self.assertTrue(self.api.warnings())


if __name__ == "__main__":
    unittest.main()
