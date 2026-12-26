import tracemalloc
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from core.pages import PAGE_BYTES, read_page
from core.storage import Library


class LargeReading(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.note = self.root / "PWM.md"
        self.lib = Library(self.root)

    def test_adjacent_chunks_preserve_unicode_bom_and_crlf(self):
        for shift in (1, 2, 3, 4, 7):
            s = (
                "\ufeff"
                + "x" * (PAGE_BYTES - 3 - shift)
                + "🌧\n"
                + "文" * 100000
                + "\r\n# PWM"
            )
            self.note.write_bytes(s.encode())
            expected = self.note.read_text(encoding="utf-8-sig")

            def read():
                count = read_page(self.note)["count"]
                return "".join(read_page(self.note, j)["text"] for j in range(count))

            self.assertEqual(read(), expected)
            self.note.write_bytes(("a" * (PAGE_BYTES - shift) + "🐈").encode())
            self.assertEqual(read(), self.note.read_text(encoding="utf8"))
        self.note.write_bytes(b"P" * (PAGE_BYTES - 1) + b"\r\n\r\n\xffX")
        self.assertEqual(read(), self.note.read_text(encoding="utf8", errors="replace"))
        self.note.write_bytes(b"")
        self.assertEqual(read_page(self.note, 999)["text"], "")
        with self.assertRaises(ValueError):
            read_page(self.note, -1)

    def test_exact_global_hit_after_casefold_and_boundary(self):
        target = "占空比由导通时间决定"
        for shift in (0, 1, 5, 8, 24, 5000):
            head = "\ufeff" + ("ß测量数据🌿\r\n" * 50000)
            head = head + "x" * (PAGE_BYTES * 10 - len(head.encode()) - shift)
            self.note.write_bytes((head + target + "\n\nPWM\n" + "x" * 20000).encode())
            info = self.lib.scan("PWM 占空比由导通时间决定")["files"][0]
            self.assertEqual(info["hit"], len(head.encode()))
            part = read_page(self.note, hit=info["hit"])
            self.assertIn(target, part["text"])
            self.assertGreaterEqual(part["index"], 9)
            self.assertNotIn("\ufffd", part["text"])
        with self.note.open("wb") as stream:
            stream.write(b"\xff" * 10 + b"a" * (PAGE_BYTES * 10) + target.encode())
        info = self.lib.scan(target)["files"][0]
        self.assertEqual(info["hit"], 10 + PAGE_BYTES * 10)

    def test_arbitrary_page_uses_bounded_memory(self):
        with self.note.open("wb") as stream:
            stream.seek(1024 * 1024 * 52)
            stream.write("目标".encode())
        tracemalloc.start()
        try:
            tail = read_page(self.note, 10000)
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        self.assertEqual(tail["text"], "目标")
        self.assertLess(peak, 1024 * 1024)
        self.assertEqual(tail["count"], 417)
