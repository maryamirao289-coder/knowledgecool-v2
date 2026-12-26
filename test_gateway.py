"""Compatibility probes against offline, synthetic provider replies."""

import io
import json
import unittest
import urllib.error
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from core import chat, gateway
from core.service import Desktop
from core.storage import write_json
from test_knowledge_base import Response


class GatewayTests(unittest.TestCase):
    def setUp(self):
        self.profile = {
            "model": "demo",
            "base_url": "https://example.org/v1",
            "api_key": "fake-example",
            "stream": True,
        }
        self.requests = [{"role": "user", "content": "a secret question"}]

    def stream(self, body, mime="text/event-stream"):
        publish = Mock()
        send = Mock(return_value=Response(body, mime))
        with patch("core.chat.time.sleep"):
            result = chat.generate(self.profile, self.requests, publish, send)
        self.assertEqual(send.call_count, 1)
        return result, publish

    def test_mislabelled_event_stream_json_and_bom(self):
        result, callback = self.stream(
            '\ufeff{\n"choices": [{"message":{"content":"直流电机"}}]\n}'
        )
        self.assertEqual(result["answer"], "直流电机")
        callback.assert_not_called()
        result, callback = self.stream(
            ': ping\n\ndata: {"choices":[\ndata: {"delta":{"content":"PWM"}}]}\n\ndata: [DONE]\n',
            "text/html",
        )
        self.assertEqual(result["answer"], "PWM")
        callback.assert_called_once_with("PWM")
        with self.assertRaisesRegex(ValueError, "网页"):
            self.stream("\ufeff\n<!DOCTYPE html>", "application/json")

    def test_responses_done_event_without_deltas_multiple_parts(self):
        result, updates = self.stream(
            'event: response.output_text.done\ndata: {"output_index":0,"text":"PID"}\n\n'
            'data: {"type":"response.output_text.delta","output_index":1,"delta":"调"}\n'
            'data: {"type":"response.output_text.done","output_index":1,"text":"调节"}\n'
            'data: {"type":"response.completed","response":{"usage":{"input_tokens":100,"output_tokens":48}}}\n'
        )
        self.assertEqual(result["answer"], "PID调节")
        self.assertEqual(result["usage"]["total"], 148)
        updates.assert_called_with("PID调节")

    def test_acknowledged_request_does_not_create_second_generation(self):
        for raw in (
            '{"type":"response.created"}',
            '{"choices":[{"delta":{"reasoning_content":"internal"}}]}',
            '{"choices":[{"delta":{"role":"assistant"}}]}',
        ):
            send = Mock(
                return_value=Response("data: " + raw + "\n\n", "text/event-stream")
            )
            show = Mock()
            with self.assertRaisesRegex(ValueError, "已开始处理"):
                chat.generate(self.profile, self.requests, show, send)
            self.assertEqual(send.call_count, 1)
            show.assert_not_called()

    def test_does_not_publish_reasoning_or_tool_events(self):
        payload = {
            "output": [
                {
                    "type": "reasoning",
                    "content": [{"type": "output_text", "text": "not an answer"}],
                },
                {
                    "type": "message",
                    "content": [{"type": "output_text", "text": "结论。"}],
                },
            ]
        }
        self.assertEqual(chat.response_text_from_payload(payload), "结论。")
        refusal = {"choices": [{"message": {"refusal": "不可用"}}]}
        self.assertEqual(chat.response_text_from_payload(refusal), "不可用")
        with self.assertRaisesRegex(ValueError, "格式异常"):
            self.stream('data: {"broken":\n\ndata: [DONE]\n')

    def test_http_messages_never_echo_input_or_keys(self):
        for status, code, expected in (
            (301, "", "重定向"),
            (401, "", "密钥"),
            (429, "insufficient_quota", "额度不足"),
            (400, "context_length_exceeded", "上下文"),
            (503, "model_not_found", "模型不存在"),
            (422, "stream_options", "流式"),
        ):
            body = {
                "error": {
                    "code": code,
                    "message": "Bearer fake-example a secret question",
                }
            }
            err = urllib.error.HTTPError(
                "https://example.org/v1",
                status,
                "",
                {},
                io.BytesIO(json.dumps(body).encode()),
            )
            send = Mock(side_effect=err)
            with self.assertRaisesRegex(ValueError, expected) as result:
                chat.generate(self.profile, self.requests, Mock(), send)
            self.assertEqual(send.call_count, 1)
            self.assertNotIn("secret", str(result.exception))
            self.assertNotIn("fake-example", str(result.exception))

    def test_timeout_and_rfc_after(self):
        now = datetime(2026, 12, 26, 0, 0, 0, tzinfo=UTC)
        self.assertEqual(gateway.retry_after("Sat, 26 Dec 2026 00:00:41 GMT", now), 41)
        self.assertEqual(gateway.retry_after("never", now), 0)
        send = Mock(return_value=Response('{"output_text":"ok"}'))
        chat.generate({**self.profile, "timeout": 600}, self.requests, Mock(), send)
        self.assertEqual(send.call_args.kwargs["timeout"], 600)
        self.assertEqual(gateway.timeout({}, True), 300)
        self.assertEqual(gateway.timeout({}), 120)
        for invalid in (True, -1, 2.5, 9999, "oops"):
            with self.assertRaisesRegex(ValueError, "超时时间"):
                chat.generate(
                    {**self.profile, "timeout": invalid}, self.requests, Mock(), send
                )
        for key in ("sk-fake\nsecret", "Bearer sk-example", "密钥"):
            with self.assertRaisesRegex(ValueError, "密钥格式"):
                chat.generate(
                    {**self.profile, "api_key": key}, self.requests, Mock(), send
                )
        self.assertEqual(send.call_count, 1)

    def test_stop_batch_for_shared_errors_but_keep_independent_replies(self):
        with TemporaryDirectory() as d:
            data = Path(d)
            write_json(
                data / "config.json", {**self.profile, "output_dir": str(data / "docs")}
            )
            api = Desktop(data, lambda: None)
            options = {"mode": "keyword", "length": "medium", "custom_prompt": ""}
            for reason, expected in [
                ("HTTP 401 · unauthorized", True),
                ("HTTP 400 · " + gateway.BAD_MODEL, True),
                ("HTTP 429 · limited · Retry-After 65s", True),
                (gateway.NO_KEY, True),
                (gateway.NO_QUOTA, True),
                ("HTTP 400 · " + gateway.CONTEXT, False),
                ("HTTP 413 · too large", False),
                ("HTTP 502 · gateway", False),
                ("connection broken", False),
            ]:
                with (
                    self.subTest(reason=reason),
                    patch("core.chat.generate", side_effect=ValueError(reason)),
                ):
                    result = api.ask(
                        "q", "默认接口", options, self.requests, "批量问答"
                    )
                    self.assertEqual(result.get("pause_batch", False), expected)
                    self.assertNotIn(
                        "pause_batch",
                        api.ask("s", "默认接口", options, self.requests, "提问"),
                    )

    def test_english_ui_preserves_custom_prompt_and_summary(self):
        with TemporaryDirectory() as d:
            data = Path(d)
            write_json(
                data / "config.json",
                {**self.profile, "language": "en", "output_dir": str(data / "docs")},
            )
            api = Desktop(data, lambda: None)
            options = {
                "mode": "custom",
                "length": "medium",
                "custom_prompt": "中文术语单独成段，不将中文翻译为英文。",
            }
            with patch(
                "core.chat.generate",
                return_value={"answer": "ok", "usage": {}, "attempts": 1},
            ) as run:
                api.ask("1", "默认接口", options, self.requests, "提问")
                prompt = run.call_args.args[1][0]["content"]
                self.assertIn(options["custom_prompt"], prompt)
                api.ask(
                    "2",
                    "默认接口",
                    options,
                    [*self.requests, {"role": "assistant", "content": "中文词表"}],
                    "AI总结",
                )
                actual = run.call_args.args[1]
                self.assertIn("英文 Markdown", actual[0]["content"])
                self.assertIn("中文词表", actual[1]["content"])
                self.assertNotIn("中文术语单独成段", actual[0]["content"])
