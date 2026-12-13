"""Tests use disposable folders and mock API responses only."""

import http.client
import io
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import ClassVar
from unittest.mock import Mock, patch

from core import chat
from core.service import Desktop
from core.storage import write_json


class Response(io.BytesIO):
    def __init__(self, body, mime="application/json"):
        super().__init__(body.encode())
        self.headers = {"Content-Type": mime}


class ModelTests(unittest.TestCase):
    profile: ClassVar[dict] = {
        "model": "test",
        "api_key": "not-real",
        "base_url": "https://example.org/v1",
    }

    def test_endpoint(self):
        self.assertEqual(
            chat.endpoint("https://example.org/v1/"),
            "https://example.org/v1/chat/completions",
        )
        self.assertEqual(
            chat.endpoint("http://localhost:11434/chat/completions"),
            "http://localhost:11434/chat/completions",
        )
        with self.assertRaises(ValueError):
            chat.endpoint("file:///config.json")

    def test_retries_and_accounting(self):
        response = Response(
            '{"choices":[{"message":{"content":"答案。若有问题，欢迎继续提问。"}}],"usage":{"input_tokens":2,"output_tokens":3}}'
        )
        call = Mock(side_effect=[http.client.IncompleteRead(b""), response])
        with patch("core.chat.time.sleep"):
            result = chat.generate(self.profile, [], Mock(), call)
        self.assertEqual(result["answer"], "答案。")
        self.assertEqual(result["usage"]["total"], 5)
        self.assertEqual(result["attempts"], 2)

    def test_html_not_retried(self):
        call = Mock(return_value=Response("<html>", "text/html"))
        with self.assertRaisesRegex(ValueError, "网页"):
            chat.generate(self.profile, [], Mock(), call)
        self.assertEqual(call.call_count, 1)

    def test_stream_and_truncation(self):
        stream = 'data: {"choices":[{"delta":{"content":"答案"}}]}\n\n'
        callback = Mock()
        t, u = chat.read_answer(
            Response(stream + "data: [DONE]\n", "text/event-stream"), callback
        )
        self.assertEqual(t, "答案")
        self.assertIsNone(u)
        callback.assert_called_with("答案")
        with self.assertRaises(http.client.IncompleteRead):
            chat.read_answer(Response(stream, "text/event-stream"), callback)

    def test_endings(self):
        self.assertEqual(
            chat.remove_trailing_invitation(
                "结论。\n如果你提供具体场景，我可以继续说明。"
            ),
            "结论。",
        )
        self.assertEqual(
            chat.remove_trailing_invitation("如果电压升高，功耗会增加。"),
            "如果电压升高，功耗会增加。",
        )

    def test_prompts(self):
        self.assertIn("我的规则", chat.system_prompt("custom", "short", "我的规则"))
        self.assertIn("公式", chat.system_prompt("keyword", "detailed"))
        self.assertIn("描述问题", chat.system_prompt("description", "medium"))


class DesktopTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.docs = self.root / "library"
        self.config = self.root / "config.json"
        write_json(
            self.config,
            {
                "output_dir": str(self.docs),
                "api_key": "private-data",
                "model": "custom",
                "base_url": "https://example.org",
            },
        )
        self.api = Desktop(self.root, lambda: None)
        self.messages = [
            {"role": "user", "content": "PWM"},
            {"role": "assistant", "content": "答案", "seconds": 5},
        ]

    def test_pins_wallpaper_and_model_labels(self):
        uid = "64adfd71-bf3e-41dc-9386-23142f285265"
        self.api.pin(uid, {"uid": uid, "draft": "test"})
        again = Desktop(self.root, lambda: None)
        self.assertEqual(again.pins()[0]["draft"], "test")
        again.pin(uid, None)
        self.assertEqual(self.api.pins(), [])
        with self.assertRaises(ValueError):
            again.pin("../bad", {})
        self.api.wallpaper("data:image/png;base64,iVBORw0KGgo=")
        self.assertTrue(again.wallpaper(None))
        again.wallpaper("")
        self.assertFalse(self.api.wallpaper(None))
        self.messages[1]["model"] = "model-a"
        for mode in ("summary", "full", "latest"):
            key = self.api.export(self.messages, mode, "md", "")
            self.assertIn("模型 · model-a", self.api.read(key))

    def test_vision_and_english(self):
        self.api.configure({"language": "en"})
        self.messages[0]["image"] = "data:image/png;base64,iVBORw0KGgo="
        with patch(
            "core.chat.generate",
            return_value={"answer": "ok", "usage": {}, "attempts": 1},
        ) as generate:
            self.api.ask(
                "test",
                "默认接口",
                {"mode": "vision", "length": "short"},
                self.messages,
                "提问",
            )
        payload = generate.call_args.args[1]
        self.assertIn("English", payload[0]["content"])
        self.assertEqual(
            payload[1]["content"][1]["image_url"]["url"], self.messages[0]["image"]
        )
        self.assertNotIn("base64", str(self.api.statistics()))

    def test_image_api_isolated(self):
        api = {
            "base_url": "https://images.example.com/v1",
            "model": "image-test",
            "api_key": "image-secret",
        }
        cfg = self.api.configure({"image_api": api})
        self.assertNotIn("image-secret", str(cfg))
        with patch("core.media.urllib.request.build_opener") as factory:
            for style in ("diagram", "poster", "sketch", "custom"):
                opener = factory.return_value
                opener.open.return_value = Response(
                    '{"data":[{"b64_json":"iVBORw0KGgo="}]}'
                )
                item = self.api.illustrate("source", style, "custom-art")
                request = opener.open.call_args.args[0]
                self.assertEqual(
                    request.full_url, "https://images.example.com/v1/images/generations"
                )
                self.assertEqual(
                    request.headers["Authorization"], "Bearer image-secret"
                )
                self.assertTrue((self.docs / item["name"]).exists())
                self.assertIn("source", json.loads(request.data)["prompt"])
        self.assertIn("custom-art", json.loads(request.data)["prompt"])
        with self.assertRaises(ValueError):
            self.api.configure(
                {"image_api": {"base_url": "https://other.example", "model": "x"}}
            )

    def test_responses_vision(self):
        mock = Mock(
            return_value=Response(
                '{"output":[{"content":[{"type":"output_text","text":"ok"}]}]}'
            )
        )
        result = chat.generate(
            {**ModelTests.profile, "vision_responses": True},
            [
                {
                    "role": "user",
                    "content": [
                        {"text": "look"},
                        {"image_url": {"url": "data:image/png;base64,AA=="}},
                    ],
                }
            ],
            Mock(),
            mock,
        )
        self.assertEqual(result["answer"], "ok")
        req = mock.call_args.args[0]
        self.assertTrue(req.full_url.endswith("/v1/responses"))
        self.assertEqual(
            json.loads(req.data)["input"][0]["content"][1]["type"], "input_image"
        )

    def test_cancel_during_wait(self):
        import threading
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

        entered = threading.Event()
        release = threading.Event()

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                entered.set()
                release.wait(5)

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        self.addCleanup(release.set)
        self.api._cfg["api_profiles"]["默认接口"]["base_url"] = (
            f"http://127.0.0.1:{server.server_port}"
        )
        results = []
        worker = threading.Thread(
            target=lambda: results.append(
                self.api.ask(
                    "slow",
                    "默认接口",
                    {"mode": "keyword", "length": "medium"},
                    self.messages,
                    "提问",
                )
            )
        )
        worker.start()
        self.assertTrue(entered.wait(3))
        self.api.cancel("slow")
        worker.join(2)
        self.assertFalse(worker.is_alive())
        self.assertEqual(results[0]["error"], "已中止")
        self.assertEqual(self.api.statistics()[0]["status"], "已中止")

    def test_config_roundtrip(self):
        config = self.api.config()
        self.assertNotIn("private-data", str(config))
        self.api.configure({"theme": "深色", "api_profiles": config["api_profiles"]})
        self.assertEqual(
            json.loads(self.config.read_text(encoding="utf8"))["api_key"],
            "private-data",
        )
        config["api_profiles"]["默认接口"]["base_url"] = "https://other.invalid"
        with self.assertRaises(ValueError):
            self.api.configure({"api_profiles": config["api_profiles"]})

    def test_summary_and_private_metrics(self):
        history = self.messages + [
            {"role": "user", "content": "追问"},
            {"role": "assistant", "content": "纠正后"},
        ]
        with patch(
            "core.chat.generate",
            return_value={"answer": "文档", "usage": {"total": 10}, "attempts": 1},
        ) as generate:
            self.api.ask("id", "默认接口", {}, history, "AI总结")
        payload = generate.call_args.args[1]
        for m in history:
            self.assertIn(m["content"], payload[1]["content"])
        self.assertEqual(self.api.statistics()[0]["usage"]["total"], 10)
        self.assertNotIn("PWM", str(self.api.statistics()))
        self.assertFalse(self.docs.exists())

    def test_model_payload_and_failed_metrics(self):
        with patch(
            "core.chat.generate", side_effect=ValueError("模拟失败")
        ) as generate:
            result = self.api.ask(
                "t",
                "默认接口",
                {"mode": "keyword", "length": "medium"},
                self.messages,
                "追问",
            )
        self.assertEqual(result["error"], "模拟失败")
        self.assertNotIn("seconds", generate.call_args.args[1][-1])
        self.assertEqual(self.api.statistics()[0]["status"], "失败")
        self.assertFalse(self.api._busy())

    def test_exports_and_same_second(self):
        with patch("core.storage.now_stamp", return_value="timestamp"):
            a = self.api.export(self.messages, "latest", "md", "")
            b = self.api.export(self.messages, "full", "md", "")
        self.assertNotEqual(a, b)
        self.assertEqual(self.api.read(a), "# PWM\n\n答案\n")
        self.assertIn("问题 1", self.api.read(b))
        self.assertNotIn("Token", self.api.read(b))
        self.assertIn(
            "【回答 1】",
            self.api.read(self.api.export(self.messages, "full", "txt", "")),
        )

    def test_search_and_tags_after_move(self):
        key = self.api.export(self.messages, "full", "md", "s")
        self.api.change("tags", [key], "#电源，电子 电源")
        self.api.change("mkdir", [""], "分类")
        key = self.api.change("move", [key], "分类")
        key = self.api.change("rename", [key], "新标题")
        item = self.api.documents("新标题 答案 电子")["files"][0]
        self.assertEqual(item["tags"], ["电源", "电子"])
        self.assertEqual(key, self.api.export(self.messages, "full", "md", "s"))
        self.assertEqual(key, "分类/新标题.md")

    def test_manual_edits_win(self):
        key = self.api.export(self.messages, "full", "md", "s")
        (self.docs / key).write_text("external", encoding="utf8")
        import os

        os.utime(self.docs / key, (1, 1))
        self.assertNotEqual(key, self.api.export(self.messages, "full", "md", "s"))
        self.assertEqual(self.api.read(key), "external")

    def test_scoped_operations(self):
        self.docs.mkdir()
        for bad in ("../config.json", str(self.config), "../file.md", ""):
            with self.assertRaises(ValueError):
                self.api.read(bad)
        keys = [self.api.export(self.messages, "full", "md", "") for _ in range(2)]
        with patch("core.storage.send_to_recycle_bin") as recycle:
            self.api.change("delete", keys, "")
            self.assertEqual(recycle.call_count, 2)


if __name__ == "__main__":
    unittest.main()
