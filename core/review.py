"""Explicit, offline study cards. Schedule by local calendar day, never by UTC."""

import re
from datetime import date, timedelta
from pathlib import PureWindowsPath
from uuid import uuid4

INTERVALS = (1, 3, 7, 30)
MAX_CARDS = 3000
MAX_BYTES = 12 * 1024**2
INVALID = "复习卡数据有误，请检查知识库元数据。"
LIMIT = "复习卡已达到本库容量上限，请精简内容后重试。"
STALE = "卡片已被修改或删除，请刷新后重试。"


def _check(condition, reason=INVALID):
    if not condition:
        raise ValueError(reason)


def _id(value):
    return isinstance(value, str) and re.fullmatch("[0-9a-f]{32}", value) is not None


def _date(value):
    try:
        _check(
            isinstance(value, str) and date.fromisoformat(value).isoformat() == value
        )
    except ValueError:
        raise ValueError(INVALID) from None
    return value


def _text(value, length, empty=False):
    _check(isinstance(value, str) and "\0" not in value and len(value) <= length)
    _check(empty or value.strip())
    return value


def _content(value):
    _check(isinstance(value, dict))
    source = _text(value.get("source", ""), 2048, True)
    if source:
        _check(
            not PureWindowsPath(source).anchor
            and not any(c in source for c in ':\\<>"|?*')
            and all(part and part.rstrip(". ") == part for part in source.split("/"))
            and PureWindowsPath(source).suffix.lower() in (".md", ".txt")
        )
    return {
        "front": _text(value.get("front"), 500),
        "back": _text(value.get("back"), 12000),
        "deck": _text(value.get("deck", ""), 40, True).strip(),
        "source": source,
    }


def _schedule(raw):
    _check(isinstance(raw, dict))
    count = raw.get("count")
    _check(type(count) is int and 0 <= count <= 10**9)
    result = {"due": _date(raw.get("due")), "count": count}
    if count:
        result["last"] = _date(raw.get("last"))
    return result


def _validate(raw):
    _check(isinstance(raw, dict) and _id(raw.get("rev")))
    item = {
        **_content(raw),
        **_schedule(raw),
        "rev": raw["rev"],
        "created": _date(raw.get("created")),
    }
    if "previous" in raw:
        prior = _schedule(raw["previous"])
        _check(prior["count"] + 1 == item["count"])
        item["previous"] = prior
    return item


def clean(meta):
    """Only these fields can leave the library in a backup."""
    cards = meta.get("cards", {})
    _check(
        isinstance(cards, dict)
        and len(cards) <= MAX_CARDS
        and all(_id(k) for k in cards)
    )
    result = {k: _validate(v) for k, v in cards.items()}
    _check(
        sum(
            len(row[k].encode())
            for row in result.values()
            for k in ("front", "back", "deck")
        )
        <= MAX_BYTES,
        LIMIT,
    )
    return result


def request(meta, action, data=None):
    cards = clean(meta)
    today = date.today()
    if action == "list":
        return {
            "today": today.isoformat(),
            "cards": [{"id": k, **v} for k, v in cards.items()],
        }
    _check(isinstance(data, dict))
    key = data.get("id")
    if action == "create":
        _check(len(cards) < MAX_CARDS, LIMIT)
        key = uuid4().hex
        item = {
            **_content(data),
            "created": today.isoformat(),
            "due": today.isoformat(),
            "count": 0,
        }
    else:
        _check(
            _id(key) and key in cards and cards[key]["rev"] == data.get("rev"), STALE
        )
        item = cards[key]
        if action == "delete":
            del cards[key]
            meta["cards"] = cards
            return {"id": key}
        if action == "edit":
            item.update(_content({**data, "source": item["source"]}))
        elif action == "grade":
            days = data.get("days")
            _check(type(days) is int and days in INTERVALS)
            item["previous"] = _schedule(item)
            item.update(
                due=(today + timedelta(days=days)).isoformat(),
                count=item["count"] + 1,
                last=today.isoformat(),
            )
        elif action == "undo":
            _check("previous" in item, STALE)
            item.pop("last")
            item.update(item.pop("previous"))
        else:
            raise ValueError("未知复习操作")
    item["rev"] = uuid4().hex
    cards[key] = _validate(item)
    if action in ("edit", "create"):
        clean({"cards": cards})
    meta["cards"] = cards
    return {"id": key, **item}


def remap(meta, changes):
    """A card is a saved snapshot. Only its optional origin follows a note."""
    cards = meta.get("cards")
    if isinstance(cards, dict):
        for item in cards.values():
            key = item.get("source") if isinstance(item, dict) else None
            if isinstance(key, str) and key in changes:
                item["source"] = changes[key]
                item["rev"] = uuid4().hex
