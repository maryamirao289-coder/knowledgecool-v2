"""Exercises local graph, references, editing and metadata with throwaway notes."""

import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from core.graph import MAX_INDEX_BYTES, parse
from core.service import Desktop
from core.storage import Library, write_json


class GraphTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.docs = self.root / "notes"
        write_json(self.root / "config.json", {"output_dir": str(self.docs)})
        self.api = Desktop(self.root, lambda: None)
        self.lib = self.api._library

    def add(self, path, text=""):
        out = self.docs / path
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8")
        return path

    def edges(self, kind):
        return {
            (e["from"], e["to"]) for e in self.api.graph()["edges"] if e["kind"] == kind
        }

    def test_saved_choice_scoped_per_source_and_follows_explicit_moves(self):
        from core import archive

        first = self.add("甲/PWM.md", "# 原理")
        second = self.add("乙/PWM.md", "# 原理")
        source = self.add("丙/笔记.md", "[[PWM#1]] [[pwm#2]] [[/甲/PWM.md]]")
        independent = self.add("丁/笔记.md", "[[PWM]]")
        self.api.change("bind_ref", [source, second], "PWM#1")
        self.assertEqual(
            self.api.reference(source, "PWM#2", True), {"key": second, "section": "2"}
        )
        self.assertEqual(self.api.reference(source, "/甲/PWM.md", True)["key"], first)
        self.assertTrue(self.api.reference(independent, "PWM", True)["ambiguous"])
        self.assertEqual(self.edges("link"), {(source, first), (source, second)})
        self.assertNotIn(source, self.api.graph()["missing"])
        moved = self.api.change("rename", [second], "控制")
        origin = self.api.change("rename", [source], "资料")
        self.assertEqual(self.api.reference(origin, "pwm", True)["key"], moved)
        self.assertEqual(self.api.read(origin), "[[PWM#1]] [[pwm#2]] [[/甲/PWM.md]]")
        portable = self.root / "lib.zip"
        archive.create(self.lib, portable)
        restored = Library(archive.read(portable, self.root)["path"])
        self.assertEqual(restored.reference(origin, "PWM", True)["key"], moved)
        self.api.change("forget_ref", [origin], {"name": "pwm", "target": moved})
        self.assertEqual(self.api.reference(origin, "PWM", True)["key"], first)
        self.assertNotIn(origin, self.api.graph()["resolutions"])

    def test_choice_rejects_invalid_and_stale_requests(self):
        source = self.add("目录.md", "[[同名]]")
        target = self.add("甲/同名.md")
        self.add("乙/同名.md")
        other = self.add("甲/另一个.md")
        for key, raw in [
            (other, "同名"),
            (target, "/甲/同名"),
            (target, None),
            (target, "../同名"),
            (target, "另一个"),
        ]:
            with self.assertRaises(ValueError):
                self.api.change("bind_ref", [source, key], raw)
        self.api.change("bind_ref", [source, target], "同名")
        with self.assertRaises(ValueError):
            self.api.change("forget_ref", [source], {"name": "同名", "target": other})
        (self.docs / target).unlink()
        self.assertEqual(
            self.api.reference(source, "同名", True)["unavailable"], target
        )
        self.assertFalse(self.api.graph()["resolutions"][source][0]["available"])
        self.add(target)
        with patch("core.storage.send_to_recycle_bin", lambda p: p.unlink()):
            self.api.change("delete", [target], "")
        self.assertEqual(self.api.graph()["resolutions"], {})

    def test_example_notes_stay_local_when_titles_collide(self):
        self.add("PWM.md", "# My own PWM")
        self.add("学习/定时计数.md", "# My own counter")
        before = self.api.config()
        start = self.api.install_example()
        self.assertEqual(start, "电子入门/从这里开始.md")
        self.assertEqual(self.api.config(), before)
        graph = self.api.graph()
        self.assertEqual(len(graph["files"]), 10)
        self.assertFalse(graph["missing"])
        explicit = self.edges("link")
        self.assertTrue(
            all(
                a.startswith("电子入门/") and b.startswith("电子入门/")
                for a, b in explicit
            )
        )
        self.assertIn((start, "电子入门/信号/PWM.md"), explicit)
        self.assertEqual(self.api.read("PWM.md"), "# My own PWM")
        self.assertFalse(self.lib.metadata.exists())
        self.assertEqual(self.api.statistics(), [])
        self.add(start, "# Updated by user")
        with self.assertRaisesRegex(ValueError, "已存在"):
            self.api.install_example()
        self.assertEqual(self.api.read(start), "# Updated by user")

    def test_example_notes_publish_only_when_complete(self):
        self.add("unchanged.md", "Private document")
        with (
            patch("core.examples.NOTES", ("从这里开始.md", "missing.md")),
            self.assertRaises(FileNotFoundError),
        ):
            self.api.install_example()
        self.assertEqual([f.name for f in self.docs.iterdir()], ["unchanged.md"])
        (self.docs / "电子入门").mkdir()
        with self.assertRaisesRegex(ValueError, "已存在"):
            self.api.install_example()
        self.assertFalse(list((self.docs / "电子入门").iterdir()))

    def test_keyword_suggestions_are_local_and_never_read_note_content(self):
        self.add("控制/PWM_20261102_100101.md", "正文")
        self.add("PWM 入门.md")
        self.add("调制.md")
        self.add("学习 PWM.md")
        self.add("其他.md", "PWM")
        self.api.change("tags", ["调制.md"], "PWM")
        with patch.object(self.lib, "_body", side_effect=AssertionError):
            notes = self.api.suggest(" pWm ")
            self.assertEqual([r["title"] for r in notes], ["PWM", "PWM 入门", "调制"])
            self.assertEqual(notes[0]["key"], "控制/PWM_20261102_100101.md")
            self.assertEqual(self.api.suggest("正文"), [])
            self.assertEqual(self.api.suggest(""), [])
            self.assertEqual(self.api.suggest("p" * 81), [])
        self.assertFalse((self.root / "usage_stats.json").exists())

    def test_empty_graph(self):
        self.assertEqual(self.api.graph()["files"], [])
        self.assertFalse(self.docs.exists())

    def test_links_alias_heading_and_timestamp(self):
        self.add("控制/PWM_20260807_120040_2.md", "# 脉宽调制\n## 原理")
        self.add(
            "控制/PID.md",
            "[[PWM#原理|查看]] [[脉宽调制]] [[PID]] [带空格](../a%20b.md)",
        )
        self.add("a b.md", "[相对](控制/PID.md) [[#标题]]")
        self.add("阅读.txt", "[[控制/PID]]")
        self.assertEqual(
            self.edges("link"),
            {
                ("控制/PID.md", "控制/PWM_20260807_120040_2.md"),
                ("控制/PID.md", "a b.md"),
                ("a b.md", "控制/PID.md"),
                ("阅读.txt", "控制/PID.md"),
            },
        )
        self.assertEqual(
            self.api.reference("控制/PID.md", "pwm#原理", True),
            {"key": "控制/PWM_20260807_120040_2.md", "section": "原理"},
        )
        self.assertEqual(
            self.api.reference("阅读.txt", "#标题", False)["key"], "阅读.txt"
        )
        self.assertEqual(self.api.graph()["missing"], {})
        self.assertFalse(self.lib.metadata.exists())

    def test_disambiguation(self):
        for n in ("a", "b"):
            self.add(f"{n}/PID.md", "[[PID]]")
        self.add("c/index.md", "[[PID]] [[不存在]] [[/a/PID]]")
        self.assertEqual(self.edges("link"), {("c/index.md", "a/PID.md")})
        self.assertEqual(
            self.api.graph()["missing"]["c/index.md"],
            [
                {"text": "PID", "ambiguous": True, "wiki": True},
                {"text": "不存在", "ambiguous": False, "wiki": True},
            ],
        )
        self.assertEqual(self.api.reference("a/PID.md", "PID", True)["key"], "a/PID.md")

        self.assertEqual(
            self.api.reference("c/index.md", "PID", True)["choices"],
            ["a/PID.md", "b/PID.md"],
        )

    def test_missing_note_never_creates_files_automatically(self):
        a = self.add("sub/a.md", "[[占空比#举例]] [b](../b.md)")
        self.assertEqual(
            self.api.reference(a, "占空比#举例", True)["create"],
            {"name": "占空比", "folder": "sub"},
        )
        self.assertEqual(
            self.api.reference(a, "../b.md", False)["create"],
            {"name": "b", "folder": ""},
        )
        for ref in (
            "../../outside.md",
            "/../outside.md",
            "../other.txt",
            "../CON.md",
            "sub/new.md",
            "/.hidden",
            "dir//",
            "/sub/..",
        ):
            self.assertNotIn("create", self.api.reference(a, ref, True) or {})
        self.assertEqual(len(self.api.documents("")["files"]), 1)
        target = self.api.save_note("", "占空比", "sub", "# 占空比", "")
        self.assertEqual(self.edges("link"), {(a, target)})

    def test_relative_reference_when_source_moves_up(self):
        source = self.add("one/two/a.md", "[b](../../b.md)")
        b = self.add("b.md")
        moved = self.api.change("move", [source], "one")
        self.assertEqual(self.edges("link"), {(moved, b)})
        self.assertIsNone(self.api.reference(moved, "../../../x.md", False))

    def test_non_note_text(self):
        text = (
            "\x60[[a]]\x60\n~~~js\n[[b]]\n~~~\n    [[c]]\n<!-- [[d]]\n[[e]] -->\n"
            "![picture](photo.md) ![[img]] \\[[not]]\n"
            "[web](https://example.org/index.md) [other](file:///folder/x.md)\n"
            "[[https://example.org]] [[//other/x]] [[good]] [ok](<target a.md>)"
        )
        self.assertEqual(
            parse(text).references, (("good", True), ("target a.md", False))
        )
        self.add("a.md", "[outside](../index.md) [outside](%2e%2e/other.md)")
        (self.root / "index.md").write_text("# outside", encoding="utf8")
        self.assertEqual(self.api.graph()["edges"], [])
        for name in (
            "../index.md",
            "/../index.md",
            "//foo/a.md",
            "c:/foo.md",
            "https://example.org/test.md",
            "file://x.md",
            "notes:abc.md",
        ):
            self.assertIsNone(self.api.reference("a.md", name, False))

    def test_tags_and_links_no_rewrite(self):
        a, b = self.add("a.md", "[[b]]"), self.add("b.md", "note")
        self.api.change("tags", [a], "开关 效率")
        self.api.change("link", [a, b], "")
        self.api.change("link", [b, a], "")
        self.assertEqual(len(self.edges("manual")), 1)
        self.assertEqual(self.api.read(a), "[[b]]")
        self.assertEqual(self.api.read(b), "note")
        self.assertEqual(len(Library(self.docs).graph()["edges"]), 2)
        self.api.change("unlink", [b, a], "")
        self.assertEqual(self.edges("manual"), set())
        self.assertEqual(self.edges("link"), {(a, b)})
        self.assertEqual(self.lib.meta()["documents"][a]["tags"], ["开关", "效率"])

    def test_rename_and_move(self):
        a, b = self.add("sub/a.md", "[b](./b.md)"), self.add("sub/b.md", "[[a]]")
        self.api.change("link", [a, b], "")
        self.api.change("tags", [b], "topic")
        self.api.change("mkdir", [""], "new")
        moved = self.api.change("move", [b], "new")
        moved = self.api.change("rename", [moved], "new name")
        moved_a = self.api.change("move", [a], "")
        self.assertEqual(self.edges("link"), {(moved_a, moved), (moved, moved_a)})
        self.assertEqual(len(self.edges("manual")), 1)
        self.assertEqual(self.lib.meta()["documents"][moved]["tags"], ["topic"])
        self.assertEqual(self.api.read(moved_a), "[b](./b.md)")
        with (
            patch("core.storage.write_json", side_effect=OSError("disk full")),
            self.assertRaises(OSError),
        ):
            self.api.change("rename", [moved], "fail")
        self.assertEqual(self.api.read(moved), "[[a]]")

    def test_bulk_tags_and_moves_preserve_links(self):
        a = self.add("in/PWM.md", "[[LED]]")
        b = self.add("in/LED.md", "[PWM](PWM.md)")
        self.api.change("mkdir", [""], "done")
        self.api.change("tags", [a], "原标签")
        self.api.change("add_tags", [a, b], " #PWM，控制 控制")
        self.api.change("remove_tags", [a, b], "#PWM")
        self.api.change("link", [a, b], "")
        result = self.api.change("move_many", [a, b], "done")
        x, y = result[a], result[b]
        self.assertEqual((x, y), ("done/PWM.md", "done/LED.md"))
        self.assertEqual(self.api.change("move_many", [x, y], "done"), {})
        self.assertEqual(self.lib.meta()["documents"][x]["tags"], ["原标签", "控制"])
        self.assertEqual(self.lib.meta()["documents"][y]["tags"], ["控制"])
        self.assertEqual(self.edges("link"), {(x, y), (y, x)})
        self.assertEqual(
            {frozenset(edge) for edge in self.edges("manual")}, {frozenset((x, y))}
        )
        self.assertEqual(self.api.read(x), "[[LED]]")
        with self.assertRaises(ValueError):
            self.api.change("add_tags", [x, y], "＃， # ")

    def test_bulk_move_preflights_and_rolls_back(self):
        a = self.add("in/PWM.md", "A")
        b = self.add("in/LED.md", "B")
        c = self.add("other/LED.md", "C")
        self.api.change("mkdir", [""], "done")
        self.api.change("tags", [a], "控制")
        original = self.lib.metadata.read_bytes()
        for files, target in (([a, b, c], "done"), ([a, b], "other")):
            with self.assertRaises(ValueError):
                self.api.change("move_many", files, target)
        with (
            patch("core.storage.write_json", side_effect=OSError("locked")),
            self.assertRaises(OSError),
        ):
            self.api.change("move_many", [a, b], "done")
        self.assertEqual(self.lib.metadata.read_bytes(), original)
        self.assertEqual([self.api.read(k) for k in [a, b, c]], ["A", "B", "C"])
        self.assertFalse(list((self.docs / "done").iterdir()))

    def test_detach_after_delete(self):
        a, b, c = [self.add(f"{name}.md") for name in "abc"]
        self.api.change("link", [a, b], "")
        self.api.change("link", [b, c], "")
        with patch(
            "core.storage.send_to_recycle_bin", side_effect=lambda p: p.unlink()
        ):
            self.api.change("delete", [b], "")
        self.add(b)
        self.assertEqual(self.edges("manual"), set())
        for keys in ([a, a], [a], [a, "../bad.md"]):
            with self.assertRaises(ValueError):
                self.api.change("link", keys, "")

    def test_inferred_terms_are_distinct_from_authored_links(self):
        self.add("PID.md", "脉冲和 STM32")
        self.add("电机.md", "使用 PID 控制，使用 PWM 和 STM32。")
        self.add("调光.txt", "PWM 也可以独立使用，STM32 支持。")
        self.add("其他.txt", "SPIDER 不匹配")
        self.assertEqual(self.edges("mention"), {("电机.md", "PID.md")})
        self.assertEqual(set(self.api.graph()["concepts"]), {"STM32", "PWM"})
        self.assertNotIn("独立使用", str(self.api.graph()))
        self.assertFalse(self.lib.metadata.exists())

    def test_export_and_summary_share_topic_without_guessing_a_link(self):
        first = self.add("控制/PWM_20261003_100000.md", "# PWM")
        other = self.add("PWM_综合总结_20261004_100000_1.md", "# 信号说明")
        third = self.add("LED.md", "驱动使用 PWM")
        chinese = self.add("电源设计_20261004_101000.txt")
        summary = self.add("电源设计_Summary_20261004_101010.md")
        data = self.api.graph()
        self.assertEqual(set(data["concepts"]["PWM"]), {first, other, third})
        self.assertEqual(set(data["concepts"]["电源设计"]), {chinese, summary})
        self.assertEqual(self.edges("link"), set())
        self.assertEqual(self.edges("manual"), set())

    def test_graph_reuses_parsed_notes_and_refreshes_changes(self):
        a = self.add("A.md", "[[b]]")
        self.add("b.md")
        with patch("core.storage.parse", wraps=parse) as parser:
            self.api.graph()
            self.api.graph()
            self.assertEqual(parser.call_count, 2)
            (self.docs / a).write_text("different", encoding="utf8")
            self.assertEqual(self.api.graph()["edges"], [])
            self.assertEqual(parser.call_count, 3)
            self.api.graph(True)
            self.assertEqual(parser.call_count, 5)
        self.add(".hidden/skip.md")
        self.add("huge.txt", "a" * (MAX_INDEX_BYTES + 100))
        self.assertEqual(self.api.graph()["truncated"], ["huge.txt"])
        self.assertEqual(len(self.api.graph()["files"]), 3)

    def test_export_graph_requires_native_choice_and_preserves_existing_file(self):
        data = "data:image/png;base64,iVBORw0KGgo="
        self.api._choose_map = lambda folder: None
        self.assertIsNone(self.api.export_map(data))
        self.assertFalse(self.docs.exists())
        dst = self.root / "map.png"
        self.api._choose_map = lambda folder: dst
        self.assertEqual(self.api.export_map(data), "map.png")
        self.assertEqual(dst.read_bytes(), b"\x89PNG\r\n\x1a\n")
        with self.assertRaisesRegex(ValueError, "已存在"):
            self.api.export_map(data)
        self.assertEqual(dst.read_bytes(), b"\x89PNG\r\n\x1a\n")
        self.api._choose_map = lambda folder: self.root / "not-png.txt"
        with self.assertRaises(ValueError):
            self.api.export_map(data)
        self.assertFalse((self.root / "not-png.txt").exists())

    def test_editor_new_save_as_and_conflict(self):
        key = self.api.save_note("", "first.md", "", "初稿", "")
        self.assertEqual(key, "first.md")
        doc = self.api.note(key)
        self.assertEqual(doc["text"], "初稿")
        self.api.save_note(key, "", "", "更新\nsecond", doc["revision"])
        self.assertEqual(self.api.read(key), "更新\nsecond")
        with self.assertRaisesRegex(ValueError, "外部更改"):
            self.api.save_note(key, "", "", "过期", doc["revision"])
        with self.assertRaisesRegex(ValueError, "同名"):
            self.api.save_note("", "first", "", "不应覆盖", "")
        self.assertEqual(self.api.read(key), "更新\nsecond")
        for name in ("../file", "..", ".", "CON", "aux", "d:x", "../a.md", ""):
            with self.assertRaises(ValueError):
                self.api.save_note("", name, "", "invalid", "")
        self.assertEqual(self.api.save_note("", "other", "", "另存", ""), "other.md")

    def test_editor_preserves_encoding_and_line_endings(self):
        key = self.add("a.txt")
        path = self.docs / key
        path.write_bytes(b"\xef\xbb\xbfHello\r\nWorld")
        doc = self.api.note(key)
        self.api.save_note(key, "", "", "A\nB", doc["revision"])
        self.assertEqual(path.read_bytes(), b"\xef\xbb\xbfA\r\nB")
        path.write_bytes(b"\xff\x80")
        with self.assertRaisesRegex(ValueError, "UTF-8"):
            self.api.note(key)

    def test_search_external_changes_with_same_timestamp(self):
        key = self.add("A.md", "old")
        path = self.docs / key
        st = path.stat()
        self.assertIn("old", self.api.documents("OLD")["files"][0]["excerpt"])
        path.write_text("changed", encoding="utf-8")
        os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))
        self.assertEqual(self.api.documents("old")["files"], [])
        self.assertEqual(self.api.documents("changed")["files"][0]["key"], key)
