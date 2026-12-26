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


class UsageLog:
    def __init__(self, folder):
        self.legacy = folder / "usage_stats.json"
        self.db = folder / "usage.sqlite3"

    def add(self, record):
        self.db.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.db, timeout=4)) as con, con:
            con.execute("CREATE TABLE IF NOT EXISTS requests (item TEXT NOT NULL)")
            con.execute(
                "INSERT INTO requests (item) VALUES (?)",
                (json.dumps(record, ensure_ascii=False, allow_nan=False),),
            )

    def list(self):
        rows = []
        warning = False
        try:
            rows = read_json(self.legacy, [])
        except (ValueError, OSError, TypeError):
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
                            rows.append(json.loads(item))
                        except (ValueError, TypeError):
                            warning = True
            except sqlite3.Error:
                warning = True
        result = [
            row
            for row in rows
            if isinstance(row, dict) and isinstance(row.get("time"), str)
        ]
        if not result and warning:
            raise ValueError(BAD_LOG)
        return result, warning or len(result) != len(rows)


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
