"""Normalize Chat Completions and Responses JSON or SSE replies.

Only user-visible text is published. A provider acknowledging a request is
significant even when it is still computing and has emitted no visible text.
"""

import http.client
import json
from itertools import chain

BAD_FORMAT = "接口返回格式不兼容，请检查模型接口"
INCOMPLETE = "接口提前结束了回答，请检查输出长度或服务限制"
WEB_PAGE = "接口返回网页，请检查 API 地址是否缺少 /v1 或指向登录页"
INVALID_EVENT = "流式数据格式异常，请检查接口或关闭流式显示"
NO_TEXT = "API 返回中没有找到可显示的回答内容"


def _parts(value):
    if isinstance(value, str):
        return value
    if value is None:
        return ""
    if not isinstance(value, list):
        raise TypeError(BAD_FORMAT)
    parts = []
    for item in value:
        if not isinstance(item, dict) or item.get("type") not in (
            None,
            "text",
            "output_text",
            "refusal",
        ):
            continue
        fragment = item.get("text") or item.get("refusal")
        if isinstance(fragment, str):
            parts.append(fragment)
    return "".join(parts)


def _choice(payload):
    choices = payload.get("choices")
    if not choices:
        return {}
    if not isinstance(choices, list) or not isinstance(choices[0], dict):
        raise TypeError(BAD_FORMAT)
    return choices[0]


def _choice_text(choice):
    message = choice.get("delta") or choice.get("message") or {}
    if not isinstance(message, dict):
        raise TypeError(BAD_FORMAT)
    return _parts(
        message.get("content") or message.get("refusal") or choice.get("text")
    )


def response_text_from_payload(payload):
    if not isinstance(payload, dict):
        raise TypeError(BAD_FORMAT)
    text = payload.get("output_text")
    if isinstance(text, str) and text.strip():
        return text.strip()
    outputs = payload.get("output")
    if isinstance(outputs, list):
        text = "".join(
            _parts(message.get("content"))
            for message in outputs
            if isinstance(message, dict) and message.get("type") in ("message", None)
        )
        if text.strip():
            return text.strip()
    text = _choice_text(_choice(payload))
    if not text and isinstance(payload.get("text"), str):
        text = payload["text"]
    if not text.strip():
        raise ValueError(NO_TEXT)
    return text.strip()


def usage_from_payload(payload: dict):
    usage = payload.get("usage")
    if not isinstance(usage, dict):
        return None
    prompt = usage.get("prompt_tokens", usage.get("input_tokens"))
    completion = usage.get("completion_tokens", usage.get("output_tokens"))
    total = usage.get("total_tokens")
    if prompt is None and completion is None and total is None:
        return None
    if any(
        value is not None
        and (
            isinstance(value, bool)
            or not isinstance(value, (int, float, str))
            or isinstance(value, float)
            and not value.is_integer()
            or isinstance(value, str)
            and not value.strip().isdecimal()
        )
        for value in (prompt, completion, total)
    ):
        return None
    try:
        prompt = int(prompt or 0)
        completion = int(completion or 0)
        total = int(total if total is not None else prompt + completion)
    except (TypeError, ValueError, OverflowError):
        return None
    if min(prompt, completion) < 0 or not prompt + completion <= total < 2**53:
        return None
    result = {
        "prompt": prompt,
        "completion": completion,
        "total": total,
        "estimated": False,
    }
    inputs = usage.get("prompt_tokens_details") or usage.get("input_tokens_details")
    outputs = usage.get("completion_tokens_details") or usage.get(
        "output_tokens_details"
    )
    cached = usage.get("prompt_cache_hit_tokens")
    if isinstance(inputs, dict):
        cached = inputs.get("cached_tokens", cached)
    reasoning = outputs.get("reasoning_tokens") if isinstance(outputs, dict) else None
    if type(cached) is int and 0 <= cached <= prompt:
        result["cached"] = cached
    if type(reasoning) is int and 0 <= reasoning <= completion:
        result["reasoning"] = reasoning
    return result


def _incomplete(payload):
    return payload.get("status") in (
        "incomplete",
        "failed",
        "cancelled",
        "in_progress",
        "queued",
    ) or _choice(payload).get("finish_reason") in ("length", "content_filter")


def _json(payload):
    if not isinstance(payload, dict):
        raise TypeError(BAD_FORMAT)
    return payload


def _decoded(line):
    try:
        return line.decode("utf-8-sig").strip()
    except UnicodeDecodeError:
        raise TypeError(BAD_FORMAT) from None


def _body(response, control):
    # A gateway may send a complete JSON document under text/event-stream,
    # or stream data lines under application/json. Inspect the first real line.
    lines = iter(response)
    for raw in lines:
        line = _decoded(raw)
        if not line:
            continue
        if line.startswith("<"):
            raise ValueError(WEB_PAGE)
        if line.startswith(("data:", ":", "event:", "id:", "retry:")):
            return None, chain((raw,), lines)
        if control is not None:
            control.acknowledged = True
        try:
            raw_body = raw + response.read()
            return _json(json.loads(raw_body.decode("utf-8-sig"))), None
        except (UnicodeError, json.JSONDecodeError, RecursionError):
            raise ValueError(
                "返回内容不是 JSON，请核对地址（常见为 /v1）和 Chat Completions 兼容性"
            ) from None
    if "html" in response.headers.get("Content-Type", "").lower():
        raise ValueError(WEB_PAGE)
    raise http.client.IncompleteRead(b"")


def _events(lines, control):
    # Accept both SSE events separated by blank lines and common one-line
    # gateway streams. Join a split JSON event only while it is incomplete.
    pending = []
    length = 0
    event_name = ""
    for raw in lines:
        if control is not None:
            control.check()
        line = _decoded(raw)
        if not line:
            if pending:
                raise ValueError(INVALID_EVENT)
            event_name = ""
        if line.startswith("event:"):
            event_name = line[6:].strip()
        if not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if not data:
            continue
        if control is not None:
            control.acknowledged = True
        if data == "[DONE]" and not pending:
            yield None
            break
        pending.append(data)
        length += len(data)
        try:
            chunk = json.loads("\n".join(pending))
        except json.JSONDecodeError:
            if len(pending) > 128 or length > 1024 * 1024:
                raise ValueError(INVALID_EVENT) from None
            continue
        except RecursionError:
            raise ValueError(INVALID_EVENT) from None
        chunk = _json(chunk)
        if "type" not in chunk and (
            event_name == "error" or event_name.startswith("response.")
        ):
            chunk["type"] = event_name
        pending = []
        length = 0
        event_name = ""
        yield chunk
    if pending:
        raise ValueError(INVALID_EVENT)


def read_answer(response, progress, control=None):
    usage = None

    def account(payload):
        nonlocal usage
        reported = usage_from_payload(payload)
        if reported:
            usage = reported
            if control is not None:
                control.usage = usage

    payload, lines = _body(response, control)
    if payload is not None:
        account(payload)
        if payload.get("error"):
            raise ValueError("接口返回错误，请检查模型名称、额度及权限")
        if _incomplete(payload):
            try:
                progress(response_text_from_payload(payload))
            except ValueError:
                pass
            raise ValueError(INCOMPLETE)
        return response_text_from_payload(payload), usage

    text = ""
    complete = responses = False
    parts = {}
    for chunk in _events(lines, control):
        if chunk is None:
            if not responses:
                complete = True
            break
        event = chunk.get("type")
        account(chunk)
        final = chunk.get("response")
        if isinstance(final, dict):
            account(final)
        if chunk.get("error") or event in (
            "error",
            "response.failed",
            "response.cancelled",
        ):
            raise ValueError("生成中断，请检查模型与接口状态")
        if isinstance(event, str) and event.startswith("response."):
            responses = True
            if event in (
                "response.output_text.delta",
                "response.output_text.done",
                "response.refusal.delta",
                "response.refusal.done",
            ):
                key = (chunk.get("output_index", 0), chunk.get("content_index", 0))
                if any(type(n) is not int or n < 0 for n in key):
                    raise TypeError(BAD_FORMAT)
                if event.endswith(".delta"):
                    delta = chunk.get("delta")
                    if not isinstance(delta, str):
                        raise TypeError(BAD_FORMAT)
                    parts[key] = parts.get(key, "") + delta
                else:
                    done = chunk.get("text", chunk.get("refusal"))
                    if isinstance(done, str) and done:
                        parts[key] = done
                combined = "".join(parts[k] for k in sorted(parts))
                if combined != text:
                    text = combined
                    progress(text)
            elif event in ("response.completed", "response.incomplete"):
                final = _json(final if final is not None else {})
                try:
                    answer = response_text_from_payload(final)
                except ValueError as exc:
                    if str(exc) != NO_TEXT:
                        raise
                    answer = ""
                if answer and answer != text.strip():
                    text = answer
                    progress(text)
                if (
                    event == "response.incomplete"
                    or _incomplete(final)
                    or final.get("error")
                ):
                    raise ValueError(INCOMPLETE)
                complete = True
                break
            continue
        choice = _choice(chunk)
        delta = _choice_text(choice)
        if delta:
            text += delta
            progress(text)
        if _incomplete(chunk):
            raise ValueError(INCOMPLETE)
        complete |= bool(choice.get("finish_reason"))
    if not complete:
        raise http.client.IncompleteRead(b"")
    return text.strip(), usage
