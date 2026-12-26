"""Explicit, local chat snapshots. An archive is a rename, never a second copy."""

import json
from copy import deepcopy
from pathlib import Path
from uuid import UUID

from . import sources, storage
from .search import match_text


def _valid_thread(thread):
    if not isinstance(thread, dict) or not isinstance(thread.get("question"), str):
        return False
    messages = thread.get("messages", [])
    return (
        isinstance(messages, list)
        and len(messages) % 2 == 0
        and all(
            isinstance(thread.get(field, ""), str)
            for field in (
                "draft",
                "summary",
                "profile",
                "file",
                "autoFile",
                "summaryFile",
                "savedFile",
                "error",
            )
        )
        and isinstance(thread.get("usage", 0), (int, float))
        and all(
            isinstance(m, dict)
            and isinstance(m.get("content"), str)
            and m.get("role") == ("assistant" if index % 2 else "user")
            for index, m in enumerate(messages)
        )
    )


def _texts(record):
    yield record.get("label", "")
    threads = record.get("items", [])
    if not threads:
        yield record.get("draft", "")
    for thread in threads:
        if not thread.get("messages"):
            yield thread["question"]
        for msg in thread.get("messages", []):
            yield msg["content"]
        yield thread.get("summary", "")
        yield thread.get("draft", "")


def _entry(record, term, stamp, digest):
    threads = record.get("items", [])
    sample = ""
    if term:
        for value in _texts(record):
            sample = match_text(value, value.casefold(), [term], [term])
            if sample is not None:
                break
        else:
            return None
    title = record.get("label") or (
        threads[0]["question"] if threads else record.get("draft", "")
    )
    return {
        "uid": record["uid"],
        "title": " ".join(title[:160].split()),
        "profile": record.get("profile", "")[:100],
        "sample": sample,
        "threads": len(threads),
        "rounds": sum(len(t.get("messages", [])) // 2 for t in threads),
        "stamp": int(stamp * 1000),
        "revision": digest,
    }


class ChatStore:
    """The service serializes disk operations with its shared files lock."""

    def __init__(self, folder):
        self.folder = folder

    def _path(self, uid, archived=False):
        name = str(UUID(uid)) + (".archived" if archived else ".json")
        path = self.folder / name
        if (
            path.is_symlink()
            or self.folder.is_symlink()
            or path.resolve().parent != self.folder.resolve()
        ):
            raise ValueError("会话文件路径异常")
        return path

    def _read(self, path):
        if self._path(path.stem, path.suffix == ".archived") != path:
            raise ValueError("会话文件路径异常")
        raw = path.read_bytes()
        pin = json.loads(raw.decode("utf-8-sig"))
        if not isinstance(pin, dict):
            raise TypeError("常驻会话格式异常")
        uid = pin.get("uid")
        if not isinstance(uid, str) or str(UUID(uid)) != path.stem:
            raise ValueError("常驻会话编号异常")
        threads = pin.get("items", [])
        if (
            not isinstance(threads, list)
            or not all(
                isinstance(pin.get(key, ""), str)
                for key in (
                    "draft",
                    "label",
                    "profile",
                    "prompt",
                    "promptName",
                    "image",
                )
            )
            or pin.get("mode", "keyword")
            not in ("keyword", "description", "custom", "vision")
            or pin.get("length", "medium") not in ("short", "medium", "detailed")
            or pin.get("fmt", "md") not in ("md", "txt")
            or not isinstance(pin.get("index", 0), int)
            or not 0 <= pin.get("index", 0) < max(1, len(threads))
            or not all(_valid_thread(t) for t in threads)
        ):
            raise ValueError("常驻会话格式异常")
        return pin, storage.revision(raw)

    def _load(self, pin, library):
        root = pin.pop("_library_root", None)
        sources.restore(pin, library, root == str(library.root))
        for thread in pin.get("items", []):
            self._restore_exports(thread, root, library)
        return pin

    def opened(self, library, warnings):
        items = []
        for path in self.folder.glob("*.json"):
            try:
                pin, _ = self._read(path)
                items.append((path.stat().st_mtime_ns, self._load(pin, library)))
            except (OSError, ValueError, TypeError, RecursionError, RuntimeError):
                warnings.add("部分常驻会话无法读取，已保留原文件。")
        return [pin for _, pin in sorted(items, key=lambda entry: -entry[0])]

    def _restore_exports(self, thread, root, library):
        """A relative filename is meaningful only inside its original library."""
        saved = thread.pop("_auto", None)
        if root is None and isinstance(saved, dict):
            root = saved.get("root")
        same = root is None or (isinstance(root, str) and Path(root) == library.root)
        if same:
            library.restore(thread.get("handle"), saved)
        for name in ("file", "autoFile", "savedFile", "summaryFile"):
            key = thread.get(name)
            if not key:
                continue
            if same:
                try:
                    library.resolve(key)
                    continue
                except (OSError, ValueError, RuntimeError):
                    pass
            thread.pop(name, None)
        if not thread.get("savedFile"):
            thread.pop("savedTurns", None)

    def save(self, uid, state, library):
        path = self._path(uid)
        if state is None:
            path.unlink(missing_ok=True)
        else:
            if self._path(uid, True).exists():
                raise ValueError("该会话已归档，请先恢复。")
            if not isinstance(state, dict) or state.get("uid") != path.stem:
                raise ValueError("常驻会话编号异常")
            record = deepcopy(state)
            record["_library_root"] = str(library.root)
            for t in record.get("items", []):
                t.pop("_auto", None)
                saved = library.remember(t.get("handle"))
                if saved:
                    t["_auto"] = saved
            storage.write_json(path, record)

    def archives(self, query, check):
        items = []
        skipped = 0
        term = query.strip().casefold()
        for path in self.folder.glob("*.archived"):
            if check:
                check()
            try:
                pin, digest = self._read(path)
                item = _entry(pin, term, path.stat().st_mtime, digest)
                if item:
                    items.append(item)
            except (OSError, ValueError, TypeError, RuntimeError):
                skipped += 1
        return {
            "items": sorted(items, key=lambda entry: -entry["stamp"]),
            "skipped": skipped,
        }

    def change(self, action, uid, revision, library):
        opened, archived = self._path(uid), self._path(uid, True)
        if action == "store":
            if archived.exists():
                raise ValueError("目标会话已存在，无法覆盖。")
            pin, _ = self._read(opened)
            self._load(pin, library)
            opened.rename(archived)
            return
        pin, digest = self._read(archived)
        if revision != digest:
            raise ValueError("归档已更改，请重新打开列表。")
        if action == "remove":
            storage.send_to_recycle_bin(archived)
            return
        if action != "restore":
            raise ValueError("未知的会话操作")
        if opened.exists():
            raise ValueError("目标会话已存在，无法覆盖。")
        restored = self._load(pin, library)
        archived.rename(opened)
        return restored
