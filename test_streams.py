"""Simulated gateway responses and request lifecycle."""

import http.client
import io
import json
import unittest
import urllib.error
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from core import chat
from core.service import Desktop
from core.storage import write_json
from core.transport import Cancelled, Control
from test_knowledge_base import Response


class StreamingTests(unittest.TestCase):
    profile = None

    def setUp(self):
        self.profile = {
            "api_key": "not-a-real-key",
            "base_url": "https://example.org/v1",
            "model": "sample",
            "stream": True,
        }
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        write_json(
            self.root / "config.json",
            dict(self.profile, output_dir=str(self.root / "notes")),
        )
        self.api = Desktop(self.root, lambda: None)
        self.options = {"mode": "keyword", "length": "short"}
        self.messages = [{"role": "user", "content": "PWM"}]

    def ask(self, uid="check"):
        return self.api.ask(uid, "默认接口", self.options, self.messages, "提问")

    def test_image_metrics_do_not_record_prompt_key_or_image(self):
        self.api.configure({"image_api": self.profile})
        with patch("core.media.urllib.request.build_opener") as factory:
            factory.return_value.open.return_value = Response(
                '{"usage":{"input_tokens":40,"output_tokens":4},"data":[{"b64_json":"iVBORw0KGgo="}]}'
            )
            self.api.illustrate("private note", "diagram", "", "picture")
            self.api.cancel("cancelled")
            with self.assertRaises(Cancelled):
                self.api.illustrate("private note", "diagram", "", "cancelled")
        metrics = self.api.statistics()
        self.assertEqual(metrics[0]["usage"]["total"], 44)
        self.assertEqual(metrics[0]["attempts"], 1)
        self.assertEqual(metrics[1]["attempts"], 0)
        self.assertEqual(metrics[1]["status"], "已中止")
        for secret in ("private note", "not-a-real-key", "base64", "iVBORw"):
            self.assertNotIn(secret, str(metrics))
        self.assertFalse(self.api._busy())

    def test_truncated_stream_kept_no_extra_call(self):
        response = Response(
            'data: {"choices":[{"delta":{"content":"电路中…"}}]}\n\n',
            "text/event-stream",
        )
        with patch("core.chat.urllib.request.build_opener") as factory:
            call = factory.return_value.open
            call.return_value = response
            result = self.ask()
        self.assertEqual(call.call_count, 1)
        self.assertIn("未自动重试", result["error"])
        self.assertEqual(result["partial"], "电路中…")
        self.assertEqual(self.api.progress("check"), "")
        self.assertEqual(self.api.statistics()[0]["attempts"], 1)
        self.assertNotIn("电路中", str(self.api.statistics()))
        self.assertEqual(self.api.statistics()[0]["status"], "失败")

    def test_incomplete_response_is_not_a_complete_answer(self):
        for body in (
            {
                "choices": [
                    {"message": {"content": "unfinished"}, "finish_reason": "length"}
                ]
            },
            {"output_text": "unfinished", "status": "incomplete"},
        ):
            publish = Mock()
            with self.assertRaisesRegex(ValueError, "提前结束"):
                chat.read_answer(Response(json.dumps(body)), publish)
            publish.assert_called_once_with("unfinished")

    def test_content_parts_and_multiple_choices(self):
        raw = (
            ": keep alive\n\ndata: \n"
            'data: {"choices":[{"delta":{"content":[{"text":"一"}]}},{"delta":{"content":"ignored"}}]}\n'
            'data: {"choices":[{"delta":{"content":"二"},"finish_reason":"stop"}]}\n'
            'data: {"choices":[],"usage":{"input_tokens":2,"output_tokens":2}}\n'
            "data: [DONE]\n"
        )
        text, usage = chat.read_answer(Response(raw), Mock())
        self.assertEqual(text, "一二")
        self.assertEqual(usage["total"], 4)

    def test_incompatible_usage_falls_back_to_estimate(self):
        for invalid in ("bad", -10, {}, [2]):
            response = Response(
                json.dumps({"output_text": "ok", "usage": {"input_tokens": invalid}})
            )
            result = chat.generate(
                self.profile, [], Mock(), Mock(return_value=response)
            )
            self.assertTrue(result["usage"]["estimated"])
            self.assertEqual(result["answer"], "ok")

    def test_responses_stream_text_and_usage(self):
        response = Response(
            'event: response.created\ndata: {"type":"response.created"}\n\n'
            'data: {"type":"response.output_text.delta","delta":"控"}\n'
            'data: {"type":"response.output_text.delta","delta":"制"}\n'
            'data: {"type":"response.output_text.done","text":"控制"}\n'
            'data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":2,"output_tokens":4}}}\n',
            "text/event-stream",
        )
        send = Mock(return_value=response)
        progress = Mock()
        profile = dict(self.profile, api_format="responses", stream_usage=True)
        result = chat.generate(profile, self.messages, progress, send)
        self.assertEqual(result["answer"], "控制")
        self.assertEqual(result["usage"]["total"], 6)
        progress.assert_called_with("控制")
        self.assertEqual(progress.call_count, 2)
        req = send.call_args.args[0]
        self.assertEqual(req.full_url, "https://example.org/v1/responses")
        body = json.loads(req.data)
        self.assertEqual(body["input"], self.messages)
        self.assertTrue(body["stream"])
        self.assertFalse(body["store"])
        self.assertNotIn("stream_options", body)

    def test_responses_failed_or_incomplete_is_not_success(self):
        for event in (
            '{"type":"response.incomplete"}',
            '{"type":"response.failed"}',
            '{"type":"response.output_text.done"}',
        ):
            response = Response(
                'data: {"type":"response.output_text.delta","delta":"partial"}\n'
                + "data: "
                + event
                + "\n\ndata: [DONE]\n",
                "text/event-stream",
            )
            with patch("core.chat.urllib.request.build_opener") as factory:
                factory.return_value.open.return_value = response
                result = self.ask()
                self.assertEqual(factory.return_value.open.call_count, 1)
            self.assertIn("error", result)
            self.assertEqual(result["partial"], "partial")

    def test_responses_vision_with_follow_up_and_explicit_endpoint(self):
        send = Mock(return_value=Response('{"output_text":"answer"}'))
        profile = dict(self.profile, base_url="https://example.org/v1/responses")
        text = [
            {
                "role": "user",
                "content": [
                    {"text": "看图"},
                    {"image_url": {"url": "data:image/png;base64,AA=="}},
                ],
            },
            {"role": "assistant", "content": "old"},
            {"role": "user", "content": "follow"},
        ]
        chat.generate(profile, text, Mock(), send)
        req = send.call_args.args[0]
        self.assertEqual(req.full_url, profile["base_url"])
        body = json.loads(req.data)
        self.assertEqual(body["input"][0]["content"][1]["type"], "input_image")
        self.assertEqual(body["input"][1:], text[1:])
        self.assertEqual(
            chat.endpoint(profile["base_url"]),
            "https://example.org/v1/chat/completions",
        )

    def test_stream_usage_opt_in_only(self):
        for enabled in (True, False):
            send = Mock(return_value=Response('{"output_text":"answer"}'))
            profile = dict(self.profile, stream_usage=enabled)
            chat.generate(profile, self.messages, Mock(), send)
            req = send.call_args.args[0]
            body = json.loads(req.data)
            self.assertEqual("stream_options" in body, enabled)

    def test_opt_out_retry(self):
        call = Mock(side_effect=http.client.IncompleteRead(b""))
        with self.assertRaisesRegex(ValueError, "未自动重试"):
            chat.generate(dict(self.profile, no_retry=True), [], Mock(), call)
        self.assertEqual(call.call_count, 1)

    def test_cancellation_before_start_and_during_stream(self):
        self.api.cancel("check")
        with patch("core.chat.generate") as generate:
            self.assertEqual(self.ask()["error"], "已中止")
            generate.assert_not_called()

        def partial(profile, messages, progress, control):
            progress("done 🐈")
            self.assertEqual(
                self.api.progress("other", 5), {"delta": "🐈", "offset": 5, "length": 6}
            )
            self.api.cancel("other")
            control.check()

        with patch("core.chat.generate", side_effect=partial):
            result = self.ask("other")
        self.assertEqual(result["error"], "已中止")
        self.assertEqual(result["partial"], "done 🐈")
        self.assertFalse(self.api._busy())
        self.assertNotIn("🐈", str(self.api.statistics()))

    def test_cancel_during_backoff(self):
        control = Control()
        call = Mock(side_effect=TimeoutError)
        with (
            patch.object(
                control.event, "wait", side_effect=lambda *_: control.cancel()
            ),
            self.assertRaises(Cancelled),
        ):
            chat.generate(self.profile, [], Mock(), call, control=control)
        self.assertEqual(call.call_count, 1)

    def test_http_detail_redacted_before_truncation(self):
        body = json.dumps(
            {"error": {"message": "a" * 235 + self.profile["api_key"]}}
        ).encode()
        exc = urllib.error.HTTPError(
            "https://example.org", 401, "", {}, io.BytesIO(body)
        )
        with self.assertRaisesRegex(ValueError, "401") as failure:
            chat.generate(self.profile, [], Mock(), Mock(side_effect=exc))
        self.assertNotIn("not-a", str(failure.exception))

    def test_bad_endpoint_rejected_locally(self):
        for url in (
            "https://@example.org",
            "https://example.org:99999",
            "https://bad url",
            "https://example.org:0",
        ):
            with self.assertRaises(ValueError):
                chat.endpoint(url)
