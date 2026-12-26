"""Regression and memory bounds for local search and stars."""

import tracemalloc
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest.mock import patch

from core.search import CHUNK, Queries, Superseded, match_file, match_text
from core.service import Desktop
from core.storage import Library


class CatalogTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.lib = Library(self.root)
        for key, text in [
            ("PID.md", "调整响应速度"),
            ("电机.md", "PID 误差积累"),
            ("电源.txt", "需要散热"),
            ("PID 控制.md", "用到定时器"),
        ]:
            (self.root / key).write_text(text, encoding="utf8")
        self.lib.change("tags", ["电源.txt"], "PID 电路")

    def test_title_and_tag_scopes_do_not_read_any_body(self):
        with patch.object(self.lib, "_body", side_effect=AssertionError):
            names = self.lib.scan("pid", scope="name")["files"]
            self.assertEqual({f["key"] for f in names}, {"PID.md", "PID 控制.md"})
            self.assertEqual(
                [f["key"] for f in self.lib.scan("PID", scope="tag")["files"]],
                ["电源.txt"],
            )
        bodies = self.lib.scan("PiD", scope="body")["files"]
        self.assertEqual(len(bodies), 1)
        self.assertIn("误差", bodies[0]["excerpt"])
        mixed = self.lib.scan("pid 散热")["files"]
        self.assertEqual([f["key"] for f in mixed], ["电源.txt"])
        self.assertEqual(
            [
                f["key"]
                for f in sorted(self.lib.scan("pid")["files"], key=lambda f: f["rank"])
            ],
            ["PID.md", "PID 控制.md", "电源.txt", "电机.md"],
        )
        with self.assertRaises(ValueError):
            self.lib.scan("x" * 1025)
        with self.assertRaises(ValueError):
            self.lib.scan("x", scope="unknown")

    def test_large_body_uses_bounded_memory_across_split_terms_and_casefold(self):
        big = self.root / "大文档.md"
        with big.open("w", encoding="utf8") as out:
            out.write("ß" * (CHUNK - 2) + "关键词ABC" + "。" * 70)
            for _ in range(64):
                out.write("A" * CHUNK)
            out.write("\n末尾命中\n")
        tracemalloc.start()
        try:
            files = self.lib.scan("关键词abc 末尾命中", scope="body")["files"]
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        self.assertEqual(len(files), 1)
        self.assertIn("关键词ABC", files[0]["excerpt"])
        self.assertLess(peak, 3_000_000)
        self.assertNotIn(big.name, self.lib.cache)
        self.assertEqual(self.lib.scan("关键词ABC no_such_word")["files"], [])
        self.assertIn("末尾命中", self.lib.scan("末尾命中")["files"][0]["excerpt"])

    def test_snippet_uses_original_character_offsets(self):
        text = "ß" * 100 + "唯一命中" + "..." * 100
        self.assertIn("唯一命中", match_text(text, text.casefold(), [], ["唯一命中"]))

    def test_cancel_during_blocked_read_releases_file_lock_without_partial_results(
        self,
    ):
        api = Desktop(self.root / "prefs", lambda: self.root)
        api._library = self.lib
        self.lib.scan("PID")
        known = set(self.lib.cache)
        started, release = Event(), Event()
        original = self.lib._body
        visited = []

        def slow(*args):
            visited.append(args[0])
            started.set()
            self.assertTrue(release.wait(3))
            return original(*args)

        with (
            patch.object(self.lib, "_body", side_effect=slow),
            ThreadPoolExecutor(2) as pool,
        ):
            pending = pool.submit(api.documents, "PID", True, "all", "old")
            try:
                self.assertTrue(started.wait(3))
                other = pool.submit(api.documents, "PID", False, "name", "new")
                api.cancel_search("old")
            finally:
                release.set()
            result = pending.result(5)
            self.assertTrue(result["cancelled"])
            self.assertEqual(result["files"], [])
            self.assertEqual(len(other.result(5)["files"]), 2)
        self.assertEqual(len(visited), 1)
        self.assertEqual(set(self.lib.cache), known)
        api.cancel_search("early")
        self.assertFalse(api.suggest("PID", "early"))
        self.assertTrue(api.suggest("PID"))
        self.assertFalse(api._queries._active)

    def test_long_reads_check_for_cancellation_between_chunks(self):
        path = self.root / "test.md"
        path.write_text("a" * (10 * CHUNK) + "end", encoding="utf-8")
        queries = Queries()
        with queries.running("document") as check:
            calls = []

            def probe():
                calls.append(None)
                if len(calls) == 2:
                    queries.stop("document")
                check()

            with self.assertRaises(Superseded):
                match_file(path, ["end"], ["end"], check=probe)
        self.assertEqual(len(calls), 2)
        self.assertIn("end", match_file(path, ["end"], ["end"]))

    def test_metadata_cache_is_read_only_refreshable_and_tracks_atomic_changes(self):
        with patch.object(self.lib, "meta", wraps=self.lib.meta) as read:
            self.lib.scan("电源")
            self.lib.suggest("PID")
            self.lib.graph()
            self.assertEqual(read.call_count, 1)
            self.lib.scan(refresh=True)
            self.assertEqual(read.call_count, 2)
            Library(self.root).change("tags", ["电源.txt"], "功耗")
            self.assertEqual(self.lib.suggest("功耗")[0]["key"], "电源.txt")
            self.assertEqual(read.call_count, 3)
            self.lib.metadata.write_text("{", encoding="utf8")
            self.assertIn("warning", self.lib.scan())
            self.assertEqual(self.lib.suggest("功耗"), [])

    def test_favorite_preserves_tags_links_moves_and_body(self):
        a, b = "电机.md", "电源.txt"
        self.lib.change("link", [a, b], "")
        self.lib.change("favorite", [a, b], True)
        self.lib.change("favorite", [a], False)
        key = self.lib.change("rename", [b], "散热")
        self.lib.change("mkdir", [""], "开关电源")
        key = self.lib.change("move", [key], "开关电源")
        after = Library(self.root)
        docs = after.meta()["documents"]
        self.assertEqual(docs[key]["tags"], ["PID", "电路"])
        self.assertEqual(docs[a]["links"], [key])
        self.assertEqual((self.root / key).read_text(encoding="utf8"), "需要散热")
        self.assertEqual(
            [f["key"] for f in after.scan()["files"] if f.get("favorite")], [key]
        )
        with self.assertRaises(ValueError):
            after.change("favorite", [a], "false")
        after.change("favorite", [key], False)
        self.assertNotIn("favorite", after.meta()["documents"][key])


if __name__ == "__main__":
    unittest.main()
