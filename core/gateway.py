"""Local request policy and normalized provider errors. Never echo raw responses."""

import http.client
import json
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit

BAD_TIMEOUT = "超时时间请设为 10 到 1800 秒之间的整数"
NOT_SUPPORTED = "请核对接口支持的格式、模型名称和请求参数"
NO_QUOTA = "接口额度不足，请检查服务商账户与余额"
LIMITED = "请求过于频繁，请稍后再试"
HINTS = {
    400: NOT_SUPPORTED,
    401: "请核对该站点的 API Key，确认密钥未过期",
    402: NO_QUOTA,
    403: "当前密钥无权调用此接口或模型，请检查模型权限",
    404: "请核对请求地址、版本路径（如 /v1）和模型名称",
    405: "此地址不接受 POST 请求，请确认填写的是模型接口地址",
    408: "服务端等待超时，请稍后重试",
    413: "请求内容过大，请减少上下文或图片大小",
    415: NOT_SUPPORTED,
    422: NOT_SUPPORTED,
    429: LIMITED,
    500: "服务端处理失败，请稍后重试",
    502: "网关无法获得上游响应，请稍后重试",
    503: "服务暂时不可用，请稍后重试",
    504: "网关等待上游超时，请检查中转站状态",
}
CONTEXT = "上下文超出模型限制，请缩短问题、摘录或对话"
BAD_MODEL = "模型不存在或当前账户不可用，请核对模型名称和权限"
BAD_STREAM = "接口不支持当前流式参数，请关闭流式 Token 统计或流式显示"
REDIRECT = "接口要求重定向，为保护密钥已停止，请填写最终请求地址"
BAD_KEY = "密钥格式异常，请只粘贴 API Key 本身"
NO_KEY = "请先在设置中填写 API Key"
PERMANENT = (CONTEXT, BAD_MODEL, BAD_STREAM, NO_QUOTA)
RETRYABLE = (408, 429, 500, 502, 503, 504)


def blocks_queue(reason):
    """The next independent question would hit the same provider restriction."""
    head, _, detail = reason.partition(" · ")
    if head.startswith("HTTP ") and head[5:] in (
        "401",
        "402",
        "403",
        "404",
        "405",
        "415",
        "429",
    ):
        return True
    return (detail or head).split(" · ")[0] in (
        NO_KEY,
        BAD_KEY,
        BAD_MODEL,
        BAD_TIMEOUT,
        BAD_STREAM,
        NO_QUOTA,
        REDIRECT,
    )


def validate_key(key):
    # urllib's exception may include the header value. Validate before submission.
    if (
        not isinstance(key, str)
        or not key.isascii()
        or not key.isprintable()
        or any(c.isspace() for c in key)
    ):
        raise ValueError(BAD_KEY)
    return key


def timeout(profile, vision=False):
    value = profile.get("timeout", 300 if vision else 120)
    if type(value) is not int or not 10 <= value <= 1800:
        raise ValueError(BAD_TIMEOUT)
    return value


def local_host(address):
    return urlsplit(address).hostname in ("127.0.0.1", "localhost", "::1")


def retry_after(raw, now=None):
    value = str(raw or "").strip()
    if not value:
        return 0
    if value.isdecimal() and len(value) <= 9:
        return int(value)
    try:
        stamp = parsedate_to_datetime(value)
        delta = stamp - (now or datetime.now(UTC))
        return max(0, int(delta.total_seconds() + 0.999999))
    except (ValueError, TypeError, OverflowError):
        return 0


def http_hint(error):
    code = error.code
    if 300 <= code < 400:
        return REDIRECT
    fallback = HINTS.get(code, "检查地址、密钥、模型权限和额度")
    try:
        payload = json.loads(error.read(8192))
        info = payload.get("error", payload)
        if not isinstance(info, dict):
            return fallback
        terms = " ".join(
            str(info.get(key, "")) for key in ("code", "type", "message")
        ).lower()
    except (
        OSError,
        ValueError,
        TypeError,
        RecursionError,
        AttributeError,
        http.client.HTTPException,
    ):
        return fallback
    for hint, keywords in (
        (CONTEXT, ("context_length_exceeded", "maximum context length", "上下文超限")),
        (
            NO_QUOTA,
            (
                "insufficient_quota",
                "quota_exceeded",
                "insufficient balance",
                "余额不足",
                "额度不足",
                "billing_hard_limit",
            ),
        ),
        (BAD_MODEL, ("model_not_found", "model_not_supported", "模型不存在")),
        (BAD_STREAM, ("stream_options", "include_usage", "streaming is not supported")),
    ):
        if any(word in terms for word in keywords):
            return hint
    return fallback
