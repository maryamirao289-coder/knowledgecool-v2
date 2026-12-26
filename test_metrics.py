"""Usage history, provider details, intentional stops and isolated reporting."""

import csv
import http.client
import io
import unittest
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from core import chat, metrics
from core.service import Desktop
from core.storage import write_json
from core.transport import Control
from test_knowledge_base import Response


class UsageTests(unittest.TestCase):
    def setUp(self):
        t = TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root = Path(t.name)
        self.profile = {
            "model": "sample",
            "base_url": "https://example.org/v1",
            "api_key": "FAKE-METRIC-KEY",
            "stream": True,
        }
        write_json(
            self.root / "config.json",
            dict(self.profile, output_dir=str(self.root / "docs")),
        )
        self.api = Desktop(self.root, lambda: None)

    def call(self):
        return self.api.ask(
            "test",
            "默认接口",
            {"mode": "keyword", "length": "medium"},
            [{"role": "user", "content": "private prompt"}],
            "提问",
        )

    def test_append_does_not_rewrite_or_require_legacy_file(self):
        old = self.root / "usage_stats.json"
        write_json(old, [{"time": "2026-01-01", "kind": "提问", "status": "成功"}])
        original = old.read_bytes()
        with patch("core.chat.urllib.request.build_opener") as factory:
            factory.return_value.open.return_value = Response(
                'data: {"choices":[{"delta":{"content":"private answer"},"finish_reason":"stop"}]}\ndata: [DONE]\n',
                "text/event-stream",
            )
            self.call()
        rows = self.api.statistics()
        self.assertEqual(len(rows), 2)
        self.assertIn("first_text", rows[-1])
        self.assertEqual(old.read_bytes(), original)
        raw = (self.root / "usage.sqlite3").read_bytes()
        for secret in (
            "FAKE-METRIC-KEY",
            "private prompt",
            "private answer",
            "example.org",
        ):
            self.assertNotIn(secret.encode(), raw)
        old.write_text("broken")
        report = self.api.statistics(True)
        self.assertTrue(report["warning"])
        self.assertEqual(len(report["records"]), 1)
        self.assertEqual(old.read_text(), "broken")

    def test_usage_allowlist_covers_old_rows_new_rows_and_nested_fields(self):
        record = {
            "time": "2026-02-02",
            "kind": "提问",
            "status": "成功",
            "api_key": "never-include-this",
            "answer": "never-include-this",
            "usage": {
                "total": 9,
                "prompt": "never-include-this",
                "extra": {"value": 42},
            },
            "failure": ["never-include-this"],
            "attempts": 1,
        }
        old = self.root / "usage_stats.json"
        write_json(old, [False, record, {"time": "2026-01-01", "seconds": -1}])
        before = old.read_bytes()
        metrics.UsageLog(self.root).add(record)
        report = self.api.statistics(True)
        self.assertTrue(report["warning"])
        self.assertEqual(len(report["records"]), 3)
        self.assertEqual(report["records"][0]["usage"], {"total": 9})
        self.assertNotIn("never-include-this", str(report))
        self.assertNotIn("seconds", report["records"][1])
        self.assertNotIn(
            b"never-include-this", (self.root / "usage.sqlite3").read_bytes()
        )
        self.assertEqual(old.read_bytes(), before)

    def test_multiple_writers_same_account(self):
        def write(index):
            metrics.UsageLog(self.root).add({"time": "2026-01-01", "id": index})

        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(write, range(40)))
        self.assertEqual({r["id"] for r in self.api.statistics()}, set(range(40)))

    def test_failed_and_partial_calls_retain_reported_usage_without_retry_or_guess(
        self,
    ):
        streams = [
            Response(
                'data: {"choices":[{"delta":{"content":"片段"}}],"usage":{"prompt_tokens":123,"completion_tokens":4}}\n',
                "text/event-stream",
            ),
            Response(
                '{"output_text":"片段","status":"incomplete","usage":{"input_tokens":123,"output_tokens":4}}'
            ),
            Response(
                'data: {"type":"response.incomplete","response":{"usage":{"input_tokens":123,"output_tokens":4},"output_text":"片段"}}\n',
                "text/event-stream",
            ),
        ]
        for response in streams:
            with patch("core.chat.urllib.request.build_opener") as factory:
                send = factory.return_value.open
                send.return_value = response
                result = self.call()
                self.assertIn("error", result)
                self.assertEqual(send.call_count, 1)
                self.assertEqual(result["partial"], "片段")
                self.assertEqual(result["usage"]["total"], 127)
        rows = self.api.statistics()
        self.assertEqual(len(rows), 3)
        self.assertTrue(
            all(r["usage"]["total"] == 127 and r["status"] == "失败" for r in rows)
        )
        self.assertNotIn("片段", str(rows))

    def test_non_stream_partial_not_retried(self):
        call = Mock(side_effect=http.client.IncompleteRead(b"partial"))
        with self.assertRaisesRegex(ValueError, "未自动重试"):
            chat.generate(self.profile, [], Mock(), open_url=call)
        self.assertEqual(call.call_count, 1)

    def test_detailed_usage_is_a_subset_not_extra_tokens(self):
        for details in [
            {
                "prompt_tokens_details": {"cached_tokens": 30},
                "completion_tokens_details": {"reasoning_tokens": 5},
            },
            {
                "input_tokens_details": {"cached_tokens": 30},
                "output_tokens_details": {"reasoning_tokens": 5},
            },
            {
                "prompt_cache_hit_tokens": 30,
                "output_tokens_details": {"reasoning_tokens": 5},
            },
        ]:
            usage = chat.usage_from_payload(
                {"usage": {"input_tokens": 80, "output_tokens": 20, **details}}
            )
            self.assertEqual(
                (usage["cached"], usage["reasoning"], usage["total"]), (30, 5, 100)
            )
        usage = chat.usage_from_payload(
            {"usage": {"prompt_tokens": 1, "prompt_cache_hit_tokens": 100}}
        )
        self.assertNotIn("cached", usage)

    def test_retry_after_without_real_waiting(self):
        def refused(delay):
            return urllib.error.HTTPError(
                "https://example.org/v1",
                429,
                "",
                {"Retry-After": delay},
                io.BytesIO(b"{}"),
            )

        control = Control()
        send = Mock(side_effect=[refused("8"), Response('{"output_text":"ok"}')])
        with patch.object(control.event, "wait") as wait:
            result = chat.generate(self.profile, [], Mock(), send, control=control)
            wait.assert_called_once_with(8)
            self.assertEqual(result["answer"], "ok")
        send = Mock(side_effect=refused("300"))
        with self.assertRaisesRegex(ValueError, "Retry-After 300s"):
            chat.generate(self.profile, [], Mock(), send)
        self.assertEqual(send.call_count, 1)

    def test_invalid_provider_fields_do_not_produce_false_totals(self):
        for value in (-1, 1.2, "oops", "", "1.5", True, 2**54, float("inf")):
            self.assertIsNone(
                chat.usage_from_payload({"usage": {"input_tokens": value}})
            )
        self.assertIsNone(
            chat.usage_from_payload({"usage": {"input_tokens": 40, "total_tokens": 20}})
        )
        self.assertEqual(
            chat.usage_from_payload(
                {"usage": {"input_tokens": "40", "output_tokens": 3.0}}
            )["total"],
            43,
        )

    def test_csv_only_permitted_fields_and_never_overwrites(self):
        dest = self.root / "统计.csv"
        records = [
            {
                "profile": "  =20+3",
                "model": "@sum(a1:a10)",
                "prompt": 45,
                "api_key": "private",
                "note": "secret",
            },
            {
                "prompt": "private prompt",
                "completion": "secret answer",
                "seconds": "oops",
            },
        ]
        metrics.export(dest, records)
        with dest.open(encoding="utf-8-sig", newline="") as report:
            row, invalid = list(csv.DictReader(report))
        self.assertEqual(set(invalid.values()), {""})
        self.assertTrue(row["model"].startswith("'"))
        self.assertTrue(row["profile"].startswith("'"))
        self.assertEqual(row["prompt"], "45")
        self.assertNotIn("private", str(row))
        self.assertNotIn("secret", str(row))
        with self.assertRaises(ValueError):
            metrics.export(dest, records)
        with self.assertRaises(ValueError):
            metrics.export(self.root / "report.exe", records)

    def test_corrupted_db_does_not_overwrite_or_hide_answer(self):
        db = self.root / "usage.sqlite3"
        db.write_bytes(b"existing data")
        with patch(
            "core.chat.generate",
            return_value={"answer": "kept", "usage": {"total": 20}, "attempts": 1},
        ):
            result = self.call()
        self.assertEqual(result["answer"], "kept")
        self.assertIn("warning", result)
        self.assertEqual(db.read_bytes(), b"existing data")
        with self.assertRaises(ValueError):
            self.api.statistics()


if __name__ == "__main__":
    unittest.main()
