"""Per-request interruption for urllib, including waits before response headers."""

import http.client
import socket
import sys
import threading
import urllib.request
from contextlib import suppress


class Cancelled(RuntimeError):
    def __init__(self):
        super().__init__("已中止")


class Control:
    def __init__(self):
        self.event = threading.Event()
        self.sock = None
        self.attempts = 0
        self.usage = None
        self.acknowledged = False

    def check(self):
        if self.event.is_set():
            raise Cancelled()

    def cancel(self):
        self.event.set()
        sock = self.sock
        if sock:
            with suppress(OSError):
                sock.shutdown(socket.SHUT_RDWR)
            if sys.platform == "win32" and sock.fileno() != -1:
                with suppress(OSError):
                    socket.close(sock.detach())

    def handlers(self):
        control = self

        class Interruptible:
            def send(self, data):
                control.check()
                if self.sock is None:
                    self.connect()
                control.sock = self.sock
                control.check()
                super().send(data)

        class HTTP(Interruptible, http.client.HTTPConnection):
            pass

        class HTTPS(Interruptible, http.client.HTTPSConnection):
            pass

        class Plain(urllib.request.HTTPHandler):
            def http_open(self, req):
                return self.do_open(HTTP, req)

        class Secure(urllib.request.HTTPSHandler):
            def https_open(self, req):
                return self.do_open(HTTPS, req, context=self._context)

        return Plain(), Secure()
