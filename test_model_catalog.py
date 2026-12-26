"""Model discovery is explicit, limited and independent of completion traffic."""

import io
import json
import threading
import unittest
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from core import gateway, model_catalog
from core.service import Desktop
from core.storage import write_json
from core.transport import Cancelled, Control


class ModelCatalogTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.base = "https://mock.invalid/v1/responses"
        self.key = "synthetic-secret"
        write_json(
            self.root / "config.json",
            {
                "base_url": self.base,
                "api_key": self.key,
                "model": "demo",
                "output_dir": str(self.root / "docs"),
            },
        )
        self.api = Desktop(self.root, lambda: None)
        self.name = self.api.config()["selected_api_profile"]

    def test_saved_key_never_follows_an_edited_url_or_appears_in_list(self):
        with patch("core.model_catalog.fetch", return_value={"items": []}) as fetch:
            with self.assertRaisesRegex(ValueError, "地址"):
                self.api.models("1", self.name, "https://other.invalid/v1")
            fetch.assert_not_called()
            self.api.models("2", self.name, self.base)
            self.assertEqual(fetch.call_args.args[1], self.key)
            self.api.models("3", self.name, "https://other.invalid/v1", "replacement")
            self.assertEqual(fetch.call_args.args[1], "replacement")
        self.assertEqual(self.api.statistics(), [])
        self.assertNotIn(self.key, json.dumps(self.api.config()))
        self.assertFalse(self.api._busy())
        raw = json.dumps(
            {
                "data": [
                    {"id": "a"},
                    {"name": "b"},
                    {"id": "a"},
                    {"id": self.key},
                    " \n ",
                    1,
                    {"id": "x\n"},
                ]
            }
        )
        self.assertEqual(model_catalog.parse(raw, self.key), ["a", "b"])
        self.assertEqual(
            model_catalog.parse(b'{"models":[{"name":"vision"}]}'), ["vision"]
        )

    def test_get_uses_derived_endpoint_no_chat_and_no_retry(self):
        seen = []

        def open_url(req, timeout):
            seen.append(req)
            self.assertEqual(timeout, 12)
            self.assertEqual(req.get_method(), "GET")
            self.assertIsNone(req.data)
            self.assertEqual(req.full_url, "https://mock.invalid/v1/models")
            self.assertEqual(req.get_header("Authorization"), "Bearer " + self.key)
            stream = io.BytesIO(b'{"data":[{"id":"x"}]}')
            stream.headers = {}
            return stream

        for suffix in ["", "/responses", "/chat/completions/"]:
            self.assertEqual(
                model_catalog.fetch(
                    "https://mock.invalid/v1" + suffix, self.key, Control(), open_url
                )["items"],
                ["x"],
            )
        self.assertEqual(len(seen), 3)
        for code in (401, 404, 405, 502):

            def fail(req, timeout, code=code):
                raise urllib.error.HTTPError(
                    req.full_url, code, "failure", {}, io.BytesIO(self.key.encode())
                )

            control = Control()
            with self.assertRaisesRegex(ValueError, "HTTP " + str(code)) as raised:
                model_catalog.fetch(self.base, self.key, control, fail)
            self.assertNotIn(self.key, str(raised.exception))
            self.assertEqual(control.attempts, 1)

    def test_cancelled_large_and_unrecognized_replies(self):
        self.api.cancel("early")
        with patch("urllib.request.build_opener") as mock:
            with self.assertRaises(Cancelled):
                self.api.models("early", self.name, self.base)
            mock.assert_not_called()
        self.assertFalse(self.api._busy())
        for value in [
            b"",
            b"[]",
            b"<html>API key</html>",
            b'{"error":"unauthorized"}',
            b'[{"id":""}]',
        ]:
            with self.assertRaisesRegex(ValueError, model_catalog.BAD_RESPONSE):
                model_catalog.parse(value)
        with self.assertRaisesRegex(ValueError, model_catalog.TOO_LARGE):
            model_catalog.parse(json.dumps([str(i) for i in range(5001)]))

        def huge(req, timeout):
            response = io.BytesIO(b"x" * (model_catalog.MAX_BYTES + 1))
            response.headers = {}
            return response

        with self.assertRaisesRegex(ValueError, model_catalog.TOO_LARGE):
            model_catalog.fetch(self.base, self.key, Control(), huge)
        with self.assertRaisesRegex(ValueError, gateway.NO_KEY):
            model_catalog.fetch(self.base, "", Control(), huge)

    def test_redirect_fails_closed_with_one_request(self):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append(self.path)
                self.send_response(302)
                self.send_header("Location", "/unexpected")
                self.end_headers()

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.shutdown)
        with self.assertRaisesRegex(ValueError, gateway.REDIRECT):
            self.api.models(
                "1",
                self.name,
                f"http://127.0.0.1:{server.server_port}/v1",
                "fake-local-key",
            )
        self.assertEqual(seen, ["/v1/models"])
        self.assertFalse(self.api._busy())
