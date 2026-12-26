"""Chat Completions transport, prompt policy and usage accounting."""

import http.client
import json
import math
import re
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from .transport import Control


def response_text_from_payload(payload: dict) -> str:
    if not isinstance(payload, dict):
        raise TypeError("接口返回格式不兼容，请检查模型接口")
    if isinstance(payload.get("output_text"), str) and payload["output_text"].strip():
        return payload["output_text"].strip()
    if payload.get("output"):
        text = "".join(
            p.get("text", "")
            for m in payload["output"]
            for p in m.get("content", [])
            if p.get("type") == "output_text"
        )
        if text:
            return text.strip()
    choices = payload.get("choices") or []
    if choices:
        message = choices[0].get("message") or {}
        content = message.get("content")
        if isinstance(content, str):
            return content.strip()
        if isinstance(content, list):
            parts = []
            for item in content:
                if isinstance(item, dict) and item.get("text"):
                    parts.append(str(item["text"]))
            return "".join(parts).strip()
        if isinstance(choices[0].get("text"), str):
            return choices[0]["text"].strip()
    # A few OpenAI-compatible gateways expose a text field instead.
    if isinstance(payload.get("text"), str):
        return payload["text"].strip()
    raise ValueError("API 返回中没有找到可显示的回答内容")


TRAILING_INVITATION_START = re.compile(
    r"(^|[\n。！？])\s*(?=(?:如果|若|如需|如有|欢迎|有需要|需要我))"
)
TRAILING_INVITATION_SIGNAL = re.compile(
    r"(?:我可以|我还能|可以为你|可为你|欢迎.{0,16}(?:提问|追问)|"
    r"(?:继续|随时)(?:向我)?(?:提问|追问)|需要我.{0,40}(?:展开|补充|说明|解释))"
)


def remove_trailing_invitation(text: str) -> str:
    """Remove only assistant-style invitations at the very end of an answer."""
    original = str(text or "").strip()
    cleaned = original
    for _ in range(4):
        removed = False
        starts = list(TRAILING_INVITATION_START.finditer(cleaned))
        for match in reversed(starts):
            boundary = match.group(1)
            candidate = cleaned[match.end(1) :].strip()
            if (
                len(candidate) > 600
                or re.search(r"[。！？\n]", candidate.rstrip("。！？"))
                or not TRAILING_INVITATION_SIGNAL.search(candidate)
            ):
                continue
            cut_at = match.start() + (1 if boundary and boundary in "。！？" else 0)
            shortened = cleaned[:cut_at].rstrip()
            if shortened:
                cleaned = shortened
                removed = True
                break
        if not removed:
            break
    return cleaned or original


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


def estimate_tokens(text: str) -> int:
    chinese = len(re.findall(r"[\u3400-\u9fff]", text))
    other = len(re.sub(r"[\u3400-\u9fff\s]", "", text))
    return max(1, chinese + math.ceil(other / 4))


def estimated_usage(messages, answer):
    prompt = sum(
        estimate_tokens(str(item["content"][0]["text"])) + 765
        if isinstance(item.get("content"), list)
        else estimate_tokens(str(item.get("content") or "")) + 4
        for item in messages
    )
    completion = estimate_tokens(answer)
    return {
        "prompt": prompt,
        "completion": completion,
        "total": prompt + completion,
        "estimated": True,
    }


def system_prompt(mode, length, custom_prompt=""):
    if mode == "keyword":
        mode_text = "关键词模式：用户只输入一个词或短语，请解释它的概念、定义、核心要点、常见应用；涉及工程/科学概念时，补充必要的公式、变量含义和一个直观例子。"
    elif mode == "vision":
        mode_text = "根据用户图片回答，区分可见信息和推断，不臆造看不清的细节。"
    elif mode == "description":
        mode_text = "描述问题模式：用户会用一句话或一段话描述问题，请先抓住核心，再直接回答；必要时分点说明原因、步骤或判断方法。"
    else:
        mode_text = (
            "请优先遵循用户提供的自定义 System Prompt：\n---\n"
            + custom_prompt.strip()
            + "\n---\n"
        )
    length_text = {
        "short": "简短，尽量用一到三句话说明核心。",
        "medium": "适中，结构清晰，覆盖必要背景与结论。",
        "detailed": "详细，循序渐进地解释，必要时使用小标题、列表、公式和例子。",
    }[length]
    return (
        "你是‘知识库’里的专业 AI 学习助手。请使用准确、自然的中文回答，避免无根据地编造事实。请使用 Markdown，行内数学用 $...$，独立公式用 $$...$$。\n"
        + mode_text
        + "\n回答长度要求："
        + length_text
        + "\n如果信息不足，请明确说出假设或需要补充的条件。"
        + "\n回答应直接结束在最后一个有效结论、步骤、注意事项或总结上。"
        + "禁止在结尾邀请用户继续提问、推荐延伸主题或宣传后续能力；"
        + "不要写‘如果你需要……我可以……’、‘若需……’、‘欢迎继续提问’、‘可以进一步展开’等收尾句。"
    )


def summarize(messages):
    transcript_parts = []
    turn = 0
    for item in messages:
        if item["role"] == "user":
            turn += 1
            transcript_parts.append(f"问题 {turn}：\n{item['content']}")
        else:
            transcript_parts.append(f"回答 {turn}：\n{item['content']}")
    transcript = "\n\n".join(transcript_parts)
    prompt = (
        "将完整会话综合为长期复习用的 Markdown 技术文档。按核心概念和知识层级重组，合并重复内容，保持问题间的递进和依赖关系，不要拼接聊天记录。"
        "保留关键结论、成立条件、公式及变量、步骤、必要例子、注意事项和易混淆点；以追问修正后的结论为准，不补造事实。"
        "结构：标题、核心结论、知识结构及分主题说明、待确认项（没有则省略）、一句话记忆。避免在不同章节重复论述同一结论。"
        "只输出最终文档，不输出整理过程或邀请追问；公式使用 $...$ 和 $$...$$。\n\n"
        "以下是完整会话：\n\n" + transcript
    )
    summary_messages = [
        {
            "role": "system",
            "content": "你是知识库的高级学习笔记编辑。你的任务是综合、提炼和重组多轮问答，而不是复制或拼接原文。使用准确、连贯、结构清晰的中文 Markdown。文档结尾禁止邀请继续提问或推荐延伸内容。",
        },
        {"role": "user", "content": prompt},
    ]
    return summary_messages


def endpoint(base):
    base = base.strip().rstrip("/")
    url = urlsplit(base)
    if (
        url.scheme not in ("http", "https")
        or not url.hostname
        or url.username is not None
        or any(char.isspace() or ord(char) < 32 for char in base)
        or "\\" in base
        or url.query
        or url.fragment
    ):
        raise ValueError("请输入有效的 HTTP(S) API 地址，不含密钥或查询参数")
    try:
        if url.port == 0:
            raise ValueError()
    except ValueError:
        raise ValueError("API 地址的端口无效") from None
    if base.endswith("/chat/completions"):
        return base
    return base.removesuffix("/responses") + "/chat/completions"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def _incomplete(payload):
    return payload.get("status") in (
        "incomplete",
        "failed",
        "cancelled",
        "in_progress",
        "queued",
    ) or any(
        choice.get("finish_reason") in {"length", "content_filter"}
        for choice in payload.get("choices") or []
    )


def read_answer(response, progress, control=None):
    def account(payload):
        data = usage_from_payload(payload)
        if data and control is not None:
            control.usage = data
        return data

    content_type = response.headers.get("Content-Type", "").lower()
    if "html" in content_type:
        raise ValueError("接口返回网页，请检查 API 地址是否缺少 /v1 或指向登录页")
    if "event-stream" not in content_type:
        raw = response.read().decode("utf-8-sig").strip()
        if not raw:
            raise http.client.IncompleteRead(b"")
        if not raw.startswith(("data:", "event:", ":")):
            try:
                data = json.loads(raw)
            except ValueError:
                raise ValueError(
                    "返回内容不是 JSON，请核对地址（常见为 /v1）和 Chat Completions 兼容性"
                )
            if not isinstance(data, dict):
                raise TypeError("接口返回格式不兼容，请检查模型接口")
            usage = account(data)
            if data.get("error"):
                raise ValueError("接口返回错误，请检查模型名称、额度及权限")
            if _incomplete(data):
                try:
                    progress(response_text_from_payload(data))
                except ValueError:
                    pass
                raise ValueError("接口提前结束了回答，请检查输出长度或服务限制")
            return response_text_from_payload(data), usage
        response = raw.encode().splitlines()
    text, usage, complete, responses = "", None, False, False
    for line in response:
        line = line.decode("utf-8-sig").strip()
        if not line.startswith("data:"):
            continue
        if line[5:].strip() == "[DONE]":
            if not responses:
                complete = True
            break
        if not line[5:].strip():
            continue
        try:
            chunk = json.loads(line[5:])
        except ValueError:
            raise ValueError("流式数据格式异常，请检查接口或关闭流式显示") from None
        if not isinstance(chunk, dict):
            raise TypeError("接口返回格式不兼容，请检查模型接口")
        event = chunk.get("type")
        usage = account(chunk) or usage
        if isinstance(chunk.get("response"), dict):
            usage = account(chunk["response"]) or usage
        if chunk.get("error") or event in (
            "error",
            "response.failed",
            "response.cancelled",
        ):
            raise ValueError("生成中断，请检查模型与接口状态")
        if isinstance(event, str) and event.startswith("response."):
            responses = True
            if event == "response.output_text.delta":
                delta = chunk.get("delta")
                if not isinstance(delta, str):
                    raise TypeError("接口返回格式不兼容，请检查模型接口")
                text += delta
                if delta:
                    progress(text)
            elif event in ("response.completed", "response.incomplete"):
                final = chunk.get("response") or {}
                try:
                    answer = response_text_from_payload(final)
                except ValueError:
                    answer = ""
                if answer and answer != text.strip():
                    text = answer
                    progress(text)
                if event == "response.incomplete" or _incomplete(final):
                    raise ValueError("接口提前结束了回答，请检查输出长度或服务限制")
                complete = True
                break
            continue
        for choice in (chunk.get("choices") or [])[:1]:
            part = choice.get("delta") or choice.get("message") or {}
            delta = part.get("content") or choice.get("text") or ""
            if isinstance(delta, list):
                delta = "".join(
                    item.get("text", "") for item in delta if isinstance(item, dict)
                )
            if not isinstance(delta, str):
                raise TypeError("接口返回格式不兼容，请检查模型接口")
            text += delta
            if delta:
                progress(text)
            complete |= bool(choice.get("finish_reason"))
        if _incomplete(chunk):
            raise ValueError("接口提前结束了回答，请检查输出长度或服务限制")
    if not complete:
        raise http.client.IncompleteRead(b"")
    return text.strip(), usage


def generate(profile, messages, progress, open_url=None, control=None):
    managed = control is not None
    control = control or Control()
    vision = any(isinstance(m.get("content"), list) for m in messages)
    url = endpoint(profile["base_url"])
    key = profile["api_key"].strip()
    if not key and urlsplit(url).hostname not in ("localhost", "127.0.0.1", "::1"):
        raise ValueError("请先在设置中填写 API Key")
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    body = {
        "model": profile["model"],
        "messages": messages,
        "stream": profile.get("stream", False),
    }
    if body["stream"] and profile.get("stream_usage"):
        body["stream_options"] = {"include_usage": True}
    responses = profile.get("api_format") == "responses" or (
        "api_format" not in profile
        and not profile.get("vision_responses")
        and profile["base_url"].strip().rstrip("/").endswith("/responses")
    )
    if responses or (vision and profile.get("vision_responses")):
        url = (
            url.removesuffix("/chat/completions").removesuffix("/responses")
            + "/responses"
        )
        inputs = []
        for message in messages:
            content = message["content"]
            if isinstance(content, list):
                content = [
                    {"type": "input_text", "text": content[0]["text"]},
                    {
                        "type": "input_image",
                        "image_url": content[1]["image_url"]["url"],
                    },
                ]
            inputs.append({"role": message["role"], "content": content})
        body = {
            "model": profile["model"],
            "input": inputs,
            "store": False,
            "stream": bool(responses and profile.get("stream")),
        }
    open_url = (
        open_url or urllib.request.build_opener(NoRedirect, *control.handlers()).open
    )
    attempts = 1 if vision or profile.get("no_retry") else 3
    received = False

    def publish(text):
        nonlocal received
        control.check()
        received |= bool(text)
        progress(text)

    for attempt in range(1, attempts + 1):
        control.check()
        control.attempts = attempt
        retry_wait = None
        try:
            req = urllib.request.Request(
                url, json.dumps(body, ensure_ascii=False).encode(), headers
            )
            with open_url(req, timeout=300 if vision else 120) as response:
                answer, usage = read_answer(response, publish, control)
            control.check()
            if not answer:
                raise ValueError("未收到正文，请核对模型和接口格式")
            return {
                "answer": remove_trailing_invitation(answer),
                "usage": usage or estimated_usage(messages, answer),
                "attempts": attempt,
            }
        except urllib.error.HTTPError as exc:
            raw_delay = (exc.headers or {}).get("Retry-After", "")
            if str(raw_delay).strip().isdecimal() and len(str(raw_delay)) < 10:
                retry_wait = int(raw_delay)
            with exc:
                try:
                    detail = str(json.loads(exc.read(4096))["error"]["message"])
                    if key:
                        detail = detail.replace(key, "***")
                    detail = detail[:240]
                except (
                    ValueError,
                    KeyError,
                    TypeError,
                    AttributeError,
                    IndexError,
                    OSError,
                    http.client.HTTPException,
                ):
                    detail = "检查地址、密钥、模型权限和额度"
            if retry_wait and retry_wait > 30:
                raise ValueError(
                    f"HTTP {exc.code} · {detail} · Retry-After {retry_wait}s"
                ) from None
            if exc.code not in (408, 429, 500, 502, 503, 504) or attempt == attempts:
                raise ValueError(f"HTTP {exc.code} · {detail}") from None
        except (OSError, http.client.HTTPException) as exc:
            control.check()
            if control.usage:
                raise ValueError("接口已返回用量但回答中断，未自动重试") from None
            if (
                isinstance(exc, http.client.IncompleteRead)
                and exc.partial
                and not received
            ):
                raise ValueError("接口只返回了部分数据，未自动重试") from None
            if received:
                raise ValueError("流式回答中断，已保留收到的部分，未自动重试") from None
            if vision:
                raise ValueError(
                    f"识图连接中断或超时（{type(exc).__name__}），未自动重试。请检查中转接口的图片输入支持和超时设置。"
                ) from None
            if attempts == 1:
                raise ValueError("接口超时或连接中断，未自动重试") from None
            if attempt == attempts:
                raise ValueError(
                    f"接口超时或连接中断（{type(exc).__name__}），共尝试 3 次"
                ) from None
        progress("")
        delay = max(1.2 * attempt, retry_wait or 0)
        if managed:
            control.event.wait(delay)
        else:
            time.sleep(delay)
