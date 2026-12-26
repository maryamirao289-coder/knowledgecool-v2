"""One explicitly requested, read-only model list. No chat payload or retries."""

import http.client
import json
import time
import urllib.error
import urllib.request

from . import chat, gateway

MAX_BYTES = 2 * 1024 * 1024
BAD_RESPONSE = "接口未返回可识别的模型列表，请核对基础路径或手动填写模型名"
TOO_LARGE = "模型列表过大，请手动填写模型名"
UNSUPPORTED = "接口不支持读取模型列表，仍可手动填写模型名"
NETWORK = "读取模型列表超时或连接中断，请核对地址和网络"


def parse(raw, key=""):
    try:
        data = json.loads(raw)
    except (ValueError, TypeError, RecursionError):
        raise ValueError(BAD_RESPONSE) from None
    if isinstance(data, dict):
        data = data.get("data", data.get("models"))
    if not isinstance(data, list) or not data:
        raise ValueError(BAD_RESPONSE)
    models = {}
    for row in data:
        id_ = row.get("id", row.get("name")) if isinstance(row, dict) else row
        if (
            not isinstance(id_, str)
            or not 1 <= len(id_) <= 256
            or not id_.isprintable()
            or not id_.strip()
            or (key and key in id_)
        ):
            continue
        models[id_.strip()] = None
        if len(models) > 5000:
            raise ValueError(TOO_LARGE)
    if not models:
        raise ValueError(BAD_RESPONSE)
    return sorted(models, key=str.casefold)


def fetch(base, key, control, open_url=None):
    start = time.monotonic()
    url = chat.endpoint(base).removesuffix("/chat/completions") + "/models"
    key = gateway.validate_key(key)
    if not key and not gateway.local_host(url):
        raise ValueError(gateway.NO_KEY)
    headers = {"Accept": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    control.check()
    open_url = (
        open_url
        or urllib.request.build_opener(chat.NoRedirect, *control.handlers()).open
    )
    control.attempts = 1
    try:
        request = urllib.request.Request(url, headers=headers, method="GET")
        with open_url(request, timeout=12) as response:
            size = response.headers.get("Content-Length", "")
            if size.isdecimal() and (len(size) > 12 or int(size) > MAX_BYTES):
                raise ValueError(TOO_LARGE)
            data = bytearray()
            while True:
                control.check()
                if time.monotonic() - start > 20:
                    raise ValueError(NETWORK)
                chunk = response.read1(65536)
                if not chunk:
                    break
                data.extend(chunk)
                if len(data) > MAX_BYTES:
                    raise ValueError(TOO_LARGE)
            control.check()
        result = parse(data, key)
    except urllib.error.HTTPError as error:
        with error:
            hint = (
                UNSUPPORTED
                if error.code in (404, 405, 501)
                else gateway.http_hint(error)
            )
        control.check()
        raise ValueError(f"HTTP {error.code} · {hint}") from None
    except (OSError, http.client.HTTPException, UnicodeError):
        control.check()
        raise ValueError(NETWORK) from None
    control.check()
    return {"items": result, "ms": round(1000 * (time.monotonic() - start))}
