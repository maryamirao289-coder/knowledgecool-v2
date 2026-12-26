"""Private local request statistics. Keep old JSON read-only and append via SQLite."""

import csv
import io
import json
import math
import sqlite3
from contextlib import closing
from pathlib import Path

from .storage import _new_file, read_json

FIELDS = (
    "time",
    "model",
    "profile",
    "kind",
    "status",
    "failure",
    "seconds",
    "first_text",
    "attempts",
    "prompt",
    "completion",
    "total",
    "cached",
    "reasoning",
    "estimated",
)
BAD_LOG = "无法读取用量统计，已保留原文件。"


_TEXT = ("time", "profile", "model", "kind", "status", "failure")
_COUNTS = ("prompt", "completion", "total", "cached", "reasoning")


def _count(value):
    return type(value) is int and 0 <= value < 2**53


def _record(value):
    """Only pass accounting data to SQLite or to the desktop bridge.

    In particular, neither arbitrary vendor fields nor unexpected legacy
    objects are part of the contract. A non-finite number would also make
    the complete bridge response invalid JSON.
    """
    if not isinstance(value, dict) or not isinstance(value.get("time"), str):
        raise TypeError(BAD_LOG)
    row = {k: value[k] for k in _TEXT if isinstance(value.get(k), str)}
    if isinstance(value.get("id"), str) or _count(value.get("id")):
        row["id"] = value["id"]
    for field in ("seconds", "first_text"):
        duration = value.get(field)
        if type(duration) in (int, float) and 0 <= duration <= 2**53:
            row[field] = duration
    if _count(value.get("attempts")):
        row["attempts"] = value["attempts"]
    usage = value.get("usage")
    if isinstance(usage, dict):
        part = {k: usage[k] for k in _COUNTS if _count(usage.get(k))}
        if isinstance(usage.get("estimated"), bool):
            part["estimated"] = usage["estimated"]
        row["usage"] = part
    return row


class UsageLog:
    def __init__(self, folder):
        self.legacy = folder / "usage_stats.json"
        self.db = folder / "usage.sqlite3"

    def add(self, record):
        record = _record(record)
        self.db.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.db, timeout=4)) as con, con:
            con.execute("CREATE TABLE IF NOT EXISTS requests (item TEXT NOT NULL)")
            con.execute(
                "INSERT INTO requests (item) VALUES (?)",
                (json.dumps(record, ensure_ascii=False, allow_nan=False),),
            )

    def list(self):
        result = []
        warning = False
        try:
            for value in read_json(self.legacy, []):
                try:
                    result.append(_record(value))
                except TypeError:
                    warning = True
        except (ValueError, OSError, TypeError, RecursionError):
            warning = True
        if self.db.exists():
            try:
                with closing(
                    sqlite3.connect(
                        self.db.resolve().as_uri() + "?mode=ro", uri=True, timeout=4
                    )
                ) as con:
                    for (item,) in con.execute(
                        "SELECT item FROM requests ORDER BY rowid"
                    ):
                        try:
                            result.append(_record(json.loads(item)))
                        except (ValueError, TypeError, RecursionError):
                            warning = True
            except sqlite3.Error:
                warning = True
        if not result and warning:
            raise ValueError(BAD_LOG)
        return result, warning


def _cell(field, value):
    if field == "estimated":
        return ("yes" if value else "no") if type(value) is bool else ""
    if field in ("seconds", "first_text"):
        if type(value) in (int, float) and 0 <= value <= 2**53 and math.isfinite(value):
            return value
        return ""
    if field in ("prompt", "completion", "total", "attempts", "cached", "reasoning"):
        return value if type(value) is int and 0 <= value < 2**53 else ""
    if not isinstance(value, str):
        return ""
    plain = (
        value.replace("\0", "").replace("\r", " ").replace("\n", " ").replace("\t", " ")
    )
    if plain.lstrip().startswith(("=", "+", "-", "@", "＝", "＋", "－", "＠")):
        return "'" + plain
    return plain


def export(path, rows):
    """Write fixed columns only. No arbitrary keys, raw prompts or credentials."""
    dest = Path(path)
    if dest.suffix.casefold() != ".csv" or dest.is_symlink():
        raise ValueError("请使用 CSV 文件名")
    if not isinstance(rows, list) or not rows:
        raise ValueError("暂无请求记录")
    output = io.StringIO(newline="")
    writer = csv.writer(output, quoting=csv.QUOTE_ALL)
    writer.writerow(FIELDS)
    for row in rows:
        if not isinstance(row, dict):
            raise TypeError(BAD_LOG)
        writer.writerow([_cell(field, row.get(field)) for field in FIELDS])
    try:
        _new_file(dest, output.getvalue().encode("utf-8-sig"))
    except FileExistsError:
        raise ValueError("目标文件已存在，请更换文件名。") from None
    return str(dest)
