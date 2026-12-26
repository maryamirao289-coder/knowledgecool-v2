"""Local file boundaries and compatibility with the original library."""

import ctypes
import hashlib
import json
import os
import re
import stat
import sys
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

from . import review, views
from .graph import (
    MAX_INDEX_BYTES,
    bindings,
    build_graph,
    label,
    normalize,
    parse,
    short_name,
)
from .search import SCOPES, match_file, match_text, rank
from .sources import bibliography

APP_NAME = "知识库"
DEFAULT_BASE_URL = "https://api.openai.com/v1"
DEFAULT_MODEL = "gpt-4o-mini"
DEFAULT_OUTPUT_DIR = str(Path.home() / "Documents" / APP_NAME)

PROVIDER_PRESETS = {
    "OpenAI": {"base_url": "https://api.openai.com/v1", "model": "gpt-4o-mini"},
    "DeepSeek": {"base_url": "https://api.deepseek.com", "model": "deepseek-chat"},
    "通义千问": {
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "model": "qwen-plus",
    },
    "豆包": {
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "model": "填写你的推理接入点 ID",
    },
    "其他兼容接口": {"base_url": DEFAULT_BASE_URL, "model": DEFAULT_MODEL},
}


def app_data_dir() -> Path:
    root = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(root) / APP_NAME


def safe_title(text: str, fallback: str = "知识库回答") -> str:
    text = re.sub(r"[\\/:*?\"<>|\x00-\x1f]+", " ", text).strip()
    text = re.sub(r"\s+", " ", text)
    return (text[:48] or fallback).strip(" .")


def now_stamp() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M%S")


def send_to_recycle_bin(path: Path):
    if sys.platform != "win32":
        raise OSError("当前版本只支持在 Windows 中移入回收站")

    class SHFILEOPSTRUCTW(ctypes.Structure):
        _fields_ = [
            ("hwnd", ctypes.c_void_p),
            ("wFunc", ctypes.c_uint),
            ("pFrom", ctypes.c_wchar_p),
            ("pTo", ctypes.c_wchar_p),
            ("fFlags", ctypes.c_ushort),
            ("fAnyOperationsAborted", ctypes.c_int),
            ("hNameMappings", ctypes.c_void_p),
            ("lpszProgressTitle", ctypes.c_wchar_p),
        ]

    source = ctypes.create_unicode_buffer(str(path.resolve()) + "\0\0")
    operation = SHFILEOPSTRUCTW()
    operation.wFunc = 3  # FO_DELETE
    operation.pFrom = ctypes.cast(source, ctypes.c_wchar_p)
    operation.fFlags = (
        0x0040 | 0x0010 | 0x0004 | 0x0400
    )  # recycle + silent/no extra shell prompts
    result = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(operation))
    if result != 0 or operation.fAnyOperationsAborted:
        raise OSError(f"Windows 回收站操作失败（错误代码：{result}）")


def read_json(path, default):
    if not path.exists():
        return default
    value = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(value, type(default)):
        raise TypeError(f"{path.name} 格式异常")
    return value


def atomic_write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    staging = None
    try:
        with NamedTemporaryFile(
            "w", dir=path.parent, encoding="utf-8", delete=False
        ) as temp:
            staging = Path(temp.name)
            temp.write(text)
        staging.replace(path)
    finally:
        if staging:
            staging.unlink(missing_ok=True)


def _new_file(path, data):
    """Create exclusively and expose only fully written contents."""
    staging = None
    try:
        with NamedTemporaryFile("wb", dir=path.parent, delete=False) as temp:
            staging = Path(temp.name)
            temp.write(data)
        if sys.platform == "win32":
            # Windows rename is atomic and refuses to replace a destination.
            staging.rename(path)
        else:
            os.link(staging, path)
    finally:
        if staging:
            staging.unlink(missing_ok=True)


def save_map_image(path, data):
    path = Path(path)
    if path.suffix.lower() != ".png" or path.is_symlink():
        raise ValueError("请使用 PNG 文件名")
    try:
        _new_file(path, data)
    except FileExistsError:
        raise ValueError("目标文件已存在，请选择新的文件名") from None
    return path.name


def _update_file(path, data, expected, stamp=None):
    if (
        not path.is_file()
        or path.resolve() != path
        or (stamp and _fingerprint(path.stat()) != stamp)
    ):
        return False
    staging = None
    try:
        with NamedTemporaryFile("wb", dir=path.parent, delete=False) as temp:
            staging = Path(temp.name)
            temp.write(data)
        if (
            not path.is_file()
            or path.resolve() != path
            or stamp
            and _fingerprint(path.stat()) != stamp
            or revision(path.read_bytes()) != expected
        ):
            return False
        staging.replace(path)
        return True
    finally:
        if staging:
            staging.unlink(missing_ok=True)


def write_json(path, value):
    atomic_write(path, json.dumps(value, ensure_ascii=False, indent=2))


def settings(path=None):
    data = read_json(path, {}) if path else {}
    profiles = data.get("api_profiles") or {
        "默认接口": {
            "provider": "其他兼容接口",
            "api_key": data.get("api_key", ""),
            "model": data.get("model") or DEFAULT_MODEL,
            "base_url": data.get("base_url") or DEFAULT_BASE_URL,
        }
    }
    if not isinstance(profiles, dict) or not all(
        name
        and isinstance(p, dict)
        and all(
            isinstance(p.get(field, ""), str)
            for field in ("provider", "api_key", "model", "base_url")
        )
        for name, p in profiles.items()
    ):
        raise ValueError("模型配置格式异常")
    for profile in profiles.values():
        profile.setdefault("api_key", "")
        profile.setdefault("model", DEFAULT_MODEL)
        profile.setdefault("base_url", DEFAULT_BASE_URL)
    for field in ("custom_prompts", "mode_model_bindings", "image_api", "background"):
        if field in data and not isinstance(data[field], dict):
            raise ValueError("配置文件格式异常")
    image = data.get("image_api", {})
    if not all(
        isinstance(image.get(field, ""), str)
        for field in ("model", "base_url", "api_key")
    ):
        raise ValueError("配置文件格式异常")
    if not isinstance(data.get("protect_keys", False), bool):
        raise TypeError("配置文件格式异常")
    if not all(
        isinstance(v, str) for v in data.get("mode_model_bindings", {}).values()
    ):
        raise ValueError("配置文件格式异常")
    if not isinstance(data.get("output_dir", ""), str) or "\0" in data.get(
        "output_dir", ""
    ):
        raise ValueError("配置文件格式异常")
    if not all(isinstance(t, str) for t in data.get("custom_prompts", {}).values()):
        raise ValueError("配置文件格式异常")
    data["api_profiles"] = profiles
    if data.get("selected_api_profile") not in profiles:
        data["selected_api_profile"] = next(iter(profiles))
    data["output_dir"] = data.get("output_dir") or DEFAULT_OUTPUT_DIR
    data.setdefault("theme", "浅色")
    data.setdefault("custom_prompts", {})
    data.setdefault("mode_model_bindings", {})
    return data


def document_name(name):
    if (
        not name
        or Path(name).is_reserved()
        or re.search(r'[<>:"/\\|?*\x00-\x1f]', name)
        or name.strip(" .") != name
    ):
        raise ValueError("名称为空或包含 Windows 不支持的字符")
    return name


def _fingerprint(st):
    return st.st_mtime_ns, st.st_size, st.st_ino


def revision(data):
    return hashlib.sha256(data).hexdigest()


def _inventory(root, *, strict=False):
    """Read cached directory entries once and never descend into junctions."""
    pending = [(root, "")]
    while pending:
        path, prefix = pending.pop()
        try:
            entries = os.scandir(path)
        except FileNotFoundError:
            if strict and prefix:
                raise
            continue
        except OSError:
            if not prefix or strict:
                raise
            continue
        with entries:
            for item in entries:
                try:
                    if item.is_symlink():
                        continue
                    st = item.stat(follow_symlinks=False)
                    if (
                        getattr(st, "st_file_attributes", 0)
                        & stat.FILE_ATTRIBUTE_REPARSE_POINT
                    ):
                        continue
                except OSError:
                    if strict:
                        raise
                    continue
                key = prefix + item.name
                if stat.S_ISDIR(st.st_mode):
                    if not item.name.startswith("."):
                        pending.append((item.path, key + "/"))
                        yield key, None
                elif stat.S_ISREG(st.st_mode) and item.name.lower().endswith(
                    (".md", ".txt")
                ):
                    yield key, st


class Library:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.metadata = self.root / ".knowledge_base_meta.json"
        self.cache = {}
        self._cached_size = 0
        self._doc_records = None
        self.handles = {}
        self._facts = {}
        self._snapshot = None
        self._resolver = None

    def resolve(self, key, folder=False):
        if (
            not isinstance(key, str)
            or Path(key).anchor
            or ":" in key
            or ".." in Path(key).parts
            or "\0" in key
        ):
            raise ValueError("路径超出文档目录")
        raw = self.root / key
        path = raw.resolve()
        if not path.is_relative_to(self.root) or path != raw or raw.is_symlink():
            raise ValueError("路径超出文档目录")
        if folder:
            if path != self.root and not path.is_dir():
                raise ValueError("文件夹不存在")
        elif not path.is_file() or path.suffix.lower() not in {".md", ".txt"}:
            raise ValueError("文档不存在")
        return path

    def key(self, path):
        return path.relative_to(self.root).as_posix()

    def meta(self):
        if self.metadata.is_symlink() or self.metadata.resolve() != self.metadata:
            raise ValueError("文档元数据路径异常")
        meta = read_json(self.metadata, {"version": 1, "documents": {}})
        records = meta.get("documents")
        if not isinstance(records, dict) or any(
            not isinstance(record, dict)
            or any(
                not isinstance(record.get(field, []), list)
                or not all(isinstance(item, str) for item in record.get(field, []))
                for field in ("tags", "links", "previous")
            )
            for record in records.values()
        ):
            raise ValueError("文档元数据格式异常")
        return meta

    def review(self, action, data=None):
        meta = self.meta()
        if action == "create" and isinstance(data, dict) and data.get("source"):
            data = dict(data, source=self.key(self.resolve(data["source"])))
        result = review.request(meta, action, data)
        if action != "list":
            write_json(self.metadata, meta)
        return result

    def graph_views(self, action, name="", payload=None):
        meta = self.meta()
        result = views.request(meta, action, name, payload)
        if action in ("create", "replace", "remove"):
            write_json(self.metadata, meta)
        return result

    def _read_records(self, refresh=False):
        """Hot searches reuse only note metadata. Mutations always read fresh meta()."""
        try:
            stamp = (
                _fingerprint(self.metadata.lstat()) if self.metadata.exists() else None
            )
            if (
                stamp
                and not refresh
                and self._doc_records
                and self._doc_records[0] == stamp
            ):
                return self._doc_records[1], ""
            records = self.meta()["documents"]
            self._doc_records = (stamp, records) if stamp else None
            return records, ""
        except (ValueError, TypeError, OSError):
            self._doc_records = None
            return (
                {},
                "无法读取标签和关联。原文仍可查看，请检查文档目录中的元数据文件。",
            )

    def _body(self, key, stamp, refresh=False, for_graph=False):
        hit = self.cache.get(key)
        if (
            not refresh
            and hit
            and hit[0] == stamp
            and (not for_graph or stamp[1] <= MAX_INDEX_BYTES)
        ):
            return hit[1:]
        if hit:
            self._cached_size -= len(self.cache.pop(key)[1])
        limit = MAX_INDEX_BYTES if for_graph else -1
        with (self.root / key).open("rb") as stream:
            text = stream.read(limit).decode("utf-8-sig", errors="replace")
        folded = text.casefold()
        # A truncated graph sample must never be used as the full search text.
        if self._cached_size + len(text) <= 8_000_000 and (
            not for_graph or stamp[1] <= MAX_INDEX_BYTES
        ):
            self.cache[key] = stamp, text, folded
            self._cached_size += len(text)
        return text, folded

    def suggest(self, query, check=None):
        """Rank local titles and tags without opening any document bodies."""
        term = normalize(query)
        if not term or len(term) > 80:
            return []
        meta, _ = self._read_records()
        matches = []
        for key, st in _inventory(self.root):
            if check:
                check()
            if st is None:
                continue
            title = label(key)
            short = normalize(title)
            tags = [normalize(t) for t in meta.get(key, {}).get("tags", [])]
            if short == term:
                rank = 0
            elif short.startswith(term):
                rank = 1
            elif term in tags:
                rank = 2
            elif term in short:
                rank = 3
            elif any(term in t for t in tags):
                rank = 4
            else:
                continue
            matches.append((rank, -st.st_mtime_ns, key, title))
        return [
            {"key": key, "title": title} for _, _, key, title in sorted(matches)[:3]
        ]

    def _match(self, key, labels, stamp, terms, scope, refresh, location, check):
        if scope in ("name", "tag"):
            target = key if scope == "name" else " ".join(labels)
            folded = target.casefold()
            return "" if all(t in folded for t in terms) else None
        head = (key + " " + " ".join(labels)).casefold() if scope == "all" else ""
        required = [t for t in terms if t not in head]
        try:
            if stamp[1] > MAX_INDEX_BYTES:
                if not required:
                    return ""
                return match_file(self.root / key, required, terms, location, check)
            text, folded = self._body(key, stamp, refresh)
            return match_text(text, folded, required, terms)
        except OSError:
            return None if required else ""

    def scan(self, query="", records=None, refresh=False, scope="all", check=None):
        if scope not in SCOPES or not isinstance(query, str) or len(query) > 1024:
            raise ValueError("搜索内容过长或范围无效")
        tags, warning = (
            self._read_records(refresh) if records is None else (records, "")
        )
        files, folders, known = [], [], set()
        terms = list(dict.fromkeys(query.casefold().split()))
        for key, st in _inventory(self.root):
            if check:
                check()
            if st is None:
                folders.append(key)
                continue
            known.add(key)
            record = tags.get(key, {})
            labels = record.get("tags", [])
            # On Windows DirEntry.stat carries creation time but may omit inode.
            stamp = st.st_mtime_ns, st.st_size, st.st_ctime_ns
            info = {
                "key": key,
                "tags": labels,
                "mtime": st.st_mtime,
                "size": st.st_size,
            }
            if records is not None:
                info["stamp"] = stamp
            if record.get("favorite") is True:
                info["favorite"] = True
            if terms:
                excerpt = self._match(
                    key, labels, stamp, terms, scope, refresh, info, check
                )
                if excerpt is None:
                    continue
                info["excerpt"] = excerpt
                info["rank"] = (
                    rank(key, labels, " ".join(terms)) if scope == "all" else 0
                )
            files.append(info)
        if check:
            check()
        for key in self.cache.keys() - known:
            self._cached_size -= len(self.cache.pop(key)[1])
        return {
            "files": sorted(files, key=lambda f: (-f["mtime"], f["key"])),
            "folders": sorted(folders),
            **({"warning": warning} if warning else {}),
        }

    def graph(self, refresh=False):
        records, warning = self._read_records(refresh)
        result = self.scan(records=records)
        if warning:
            result["warning"] = warning
        files = result["files"]
        signature = [(f["key"], f.pop("stamp"), f["tags"]) for f in files]
        if (
            not refresh
            and self._snapshot
            and signature == self._snapshot[0]
            and records == self._snapshot[1]
            and self._snapshot[2].get("warning", "") == warning
        ):
            return {**self._snapshot[2], "folders": result["folders"]}
        facts, cached, skipped, truncated = {}, {}, [], []
        for key, stamp, _ in signature:
            old = self._facts.get(key)
            if stamp[1] > MAX_INDEX_BYTES:
                truncated.append(key)
            if not refresh and old and old[0] == stamp:
                facts[key] = old[1]
            else:
                try:
                    text, _ = self._body(key, stamp, refresh, for_graph=True)
                except (OSError, ValueError):
                    skipped.append(key)
                    facts[key] = parse("")
                    continue
                facts[key] = parse(text, key.lower().endswith(".md"))
            cached[key] = stamp, facts[key]
        self._facts = cached
        data, self._resolver = build_graph(files, records, facts)
        result.update(data, skipped=skipped, truncated=truncated)
        self._snapshot = (signature, records, result) if not skipped else None
        return result

    def reference(self, source, target, wiki):
        self.resolve(source)
        self.graph()
        resolved = self._resolver.resolve(source, target, wiki)
        if resolved and resolved["key"]:
            self.resolve(resolved["key"])
        elif resolved and resolved.get("ambiguous") and wiki and short_name(target):
            resolved["name"] = short_name(target)
        elif resolved and "local" in resolved:
            local = Path(resolved.pop("local"))
            folder = local.parent.as_posix() if local.parent != Path(".") else ""
            if not local.name or local.suffix.lower() == ".txt":
                return resolved
            try:
                parent = self.resolve(folder, True)
                name = document_name(re.sub(r"(?i)\.md$", "", local.name))
                path = parent / (name + ".md")
                if (
                    not path.exists()
                    and not path.is_symlink()
                    and not name.startswith(".")
                ):
                    resolved["create"] = {"folder": folder, "name": name}
            except (OSError, ValueError):
                pass
        return resolved

    def note(self, key):
        """Open a note for editing. Refuse lossy conversions of legacy files."""
        data = self.resolve(key).read_bytes()
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            raise ValueError("仅支持编辑 UTF-8 文档，请先另存为 UTF-8") from None
        return {"text": text, "revision": revision(data)}

    def save_note(self, key, name, folder, text, expected):
        """Never overwrite unrelated or externally edited documents."""
        if key:
            path = self.resolve(key)
            data = path.read_bytes()
            if not expected or revision(data) != expected:
                raise ValueError("文档已在外部更改，请另存为新笔记")
            if data.startswith(b"\xef\xbb\xbf"):
                text = "\ufeff" + text
            newline = "\r\n" if b"\r\n" in data else "\n"
            encoded = text.replace("\r\n", "\n").replace("\n", newline).encode()
            if not _update_file(path, encoded, expected):
                raise ValueError("文档已在外部更改，请另存为新笔记")
        else:
            parent = self.resolve(folder, True)
            name = re.sub(r"(?i)\.md$", "", name.strip())
            path = parent / (document_name(name) + ".md")
            parent.mkdir(parents=True, exist_ok=True)
            try:
                _new_file(
                    path,
                    text.replace("\r\n", "\n")
                    .replace("\n", os.linesep)
                    .encode("utf-8"),
                )
            except FileExistsError:
                raise ValueError("目标位置已有同名文档") from None
        self._invalidate(self.key(path))
        return self.key(path)

    def _invalidate(self, *keys):
        self._snapshot = None
        for key in keys:
            if key in self.cache:
                self._cached_size -= len(self.cache.pop(key)[1])
            self._facts.pop(key, None)

    def _relocate(self, docs, changes):
        """Preflight all destinations and keep metadata and live handles in sync."""
        destinations = set()
        plan = {}
        for source, target in changes.items():
            if self.key(source) == self.key(target):
                continue
            key = self.key(target).casefold()
            if (
                key in destinations
                or target.is_symlink()
                or (target.exists() and target != source)
            ):
                raise ValueError("目标位置已有同名文档")
            destinations.add(key)
            plan[source] = target
        if not plan:
            return {}
        paths = {self.key(source): self.key(target) for source, target in plan.items()}
        views.remap(docs, paths)
        review.remap(docs, paths)
        records = docs["documents"]
        for key, new in paths.items():
            record = records.pop(key, {})
            previous = record.get("previous", [])
            record["previous"] = [p for p in previous if p not in (key, new)][-31:] + [
                key
            ]
            records[new] = record
        for rec in records.values():
            if selected := bindings(rec):
                rec["resolutions"] = {
                    name: paths.get(dest, dest) for name, dest in selected.items()
                }
            if "links" in rec:
                rec["links"] = [paths.get(k, k) for k in rec["links"]]
        moved = []
        try:
            for source, target in plan.items():
                source.rename(target)
                moved.append((source, target))
            write_json(self.metadata, docs)
        except OSError:
            failed = []
            for source, target in reversed(moved):
                try:
                    target.rename(source)
                except OSError:
                    failed.append(self.key(target))
            if failed:
                self._snapshot = None
                raise OSError("部分文档无法移回原处，请刷新并检查文件夹") from None
            raise
        for handle, (saved, stamp, digest) in self.handles.items():
            if saved in plan:
                self.handles[handle] = plan[saved], stamp, digest
        self._invalidate(*paths, *paths.values())
        return paths

    def change(self, action, keys, value):
        if action == "mkdir":
            (self.resolve(keys[0], True) / document_name(value)).mkdir(parents=True)
            return
        docs = self.meta()
        records = docs["documents"]
        paths = [self.resolve(k) for k in keys]
        if not paths:
            raise ValueError("请选择文档")
        if action == "delete":
            deleted = set()
            try:
                for path in dict.fromkeys(paths):
                    send_to_recycle_bin(path)
                    deleted.add(self.key(path))
            finally:
                if deleted:
                    self._invalidate(*deleted)
                    changes = {k: "" for k in deleted}
                    views.remap(docs, changes)
                    review.remap(docs, changes)
                    for key in deleted:
                        records.pop(key, None)
                    for rec in records.values():
                        if selected := bindings(rec):
                            rec["resolutions"] = {
                                name: dest
                                for name, dest in selected.items()
                                if dest not in deleted
                            }
                            if not rec["resolutions"]:
                                del rec["resolutions"]
                        if "links" in rec:
                            rec["links"] = [k for k in rec["links"] if k not in deleted]
                    self.handles = {
                        k: v
                        for k, v in self.handles.items()
                        if self.key(v[0]) not in deleted
                    }
                    write_json(self.metadata, docs)
            return
        path = paths[0]
        key = self.key(path)
        if action == "favorite":
            if type(value) is not bool:
                raise ValueError("无效的收藏状态")
            for p in paths:
                k = self.key(p)
                if value:
                    records.setdefault(k, {})["favorite"] = True
                else:
                    records.get(k, {}).pop("favorite", None)
                    if not records.get(k):
                        records.pop(k, None)
        elif action == "bind_ref":
            if len(paths) != 2 or not (name := short_name(value)):
                raise ValueError("请选择有效的同名引用目标")
            target = self.key(paths[1])
            result = self.reference(key, value, True)
            facts = self._facts.get(key)
            if (
                not result
                or target not in result.get("choices", [])
                or not facts
                or not any(
                    wiki and short_name(raw) == name
                    for raw, wiki in facts[1].references
                )
            ):
                raise ValueError("引用或目标已变化，请刷新后重试")
            record = records.setdefault(key, {})
            selected = bindings(record)
            selected[name] = target
            if len(selected) > 512:
                raise ValueError("请先清理不再使用的引用选择")
            record["resolutions"] = selected
        elif action == "forget_ref":
            record = records.get(key, {})
            selected = bindings(record)
            if (
                not isinstance(value, dict)
                or not isinstance(value.get("name"), str)
                or not value.get("target")
                or selected.get(value["name"]) != value["target"]
            ):
                raise ValueError("引用或目标已变化，请刷新后重试")
            del selected[value["name"]]
            if selected:
                record["resolutions"] = selected
            else:
                record.pop("resolutions", None)
        elif action in ("link", "unlink"):
            if len(paths) != 2 or paths[0] == paths[1]:
                raise ValueError("请选择两篇不同的文档")
            other = self.key(paths[1])
            for source, target in ((key, other), (other, key)):
                record = records.setdefault(source, {})
                links = record.setdefault("links", [])
                if action == "link" and target not in links:
                    links.append(target)
                elif action == "unlink":
                    record["links"] = [entry for entry in links if entry != target]
        elif action in ("tags", "add_tags", "remove_tags"):
            tags = list(
                dict.fromkeys(
                    t.lstrip("#＃")
                    for t in re.split(r"[，,\s]+", value)
                    if t.strip("#＃")
                )
            )
            if action != "tags" and not tags:
                raise ValueError("请至少填写一个标签")
            for p in paths:
                entry = records.setdefault(self.key(p), {})
                old = entry.get("tags", [])
                if action == "add_tags":
                    entry["tags"] = list(dict.fromkeys(old + tags))
                elif action == "remove_tags":
                    entry["tags"] = [t for t in old if t not in tags]
                else:
                    entry["tags"] = tags
        elif action == "rename":
            target = path.with_name(document_name(value) + path.suffix)
            return self._relocate(docs, {path: target}).get(key, key)
        elif action in ("move", "move_many"):
            folder = self.resolve(value, True)
            if action == "move" and len(paths) > 1:
                raise ValueError("请选择一篇文档")
            moved = self._relocate(docs, {p: folder / p.name for p in paths})
            return moved if action == "move_many" else moved.get(key, key)
        else:
            raise ValueError("未知文档操作")
        write_json(self.metadata, docs)
        self._snapshot = None
        return self.key(path)

    def remember(self, handle):
        if not isinstance(handle, str) or handle not in self.handles:
            return None
        path, stamp, digest = self.handles[handle]
        return {
            "root": str(self.root),
            "key": self.key(path),
            "stamp": list(stamp),
            "digest": digest,
        }

    def restore(self, handle, saved):
        if (
            not isinstance(handle, str)
            or not handle
            or not isinstance(saved, dict)
            or saved.get("root") != str(self.root)
        ):
            return
        try:
            path = self.resolve(saved.get("key"))
            stamp = _fingerprint(path.stat())
            if list(stamp) == saved.get("stamp") and isinstance(
                saved.get("digest"), str
            ):
                # The content hash is verified again just before replacement.
                self.handles.setdefault(handle, (path, stamp, saved["digest"]))
        except (OSError, ValueError, TypeError):
            return

    def export(self, messages, mode, fmt, handle="", language=None):
        english = language == "en"
        attribution = "Model" if english else "模型"
        title = messages[0]["content"].strip()
        markdown = fmt == "md"
        heading = ("# " if markdown else "") + " ".join(title.splitlines())
        if mode == "full":
            parts = [heading]
            for i, m in enumerate(messages):
                label = ("问题 " if i % 2 == 0 else "回答 ") + str(i // 2 + 1)
                if english:
                    label = ("Question " if i % 2 == 0 else "Answer ") + str(i // 2 + 1)
                if m.get("model"):
                    label += f" · {attribution} · {m['model']}"
                parts += [
                    (
                        ("## " if i % 2 == 0 else "### ") + label
                        if markdown
                        else f"【{label}】"
                    ),
                    m["content"],
                ]
            text = "\n\n".join(parts)
        else:
            text = messages[-1]["content"]
            if not text.lstrip().startswith("# "):
                text = heading + "\n\n" + text
            if messages[-1].get("model"):
                text += f"\n\n{attribution} · {messages[-1]['model']}"
        if mode in ("full", "summary"):
            text += bibliography(messages[0].get("references"), self, english, markdown)
        self.root.mkdir(parents=True, exist_ok=True)
        suffix = ".md" if markdown else ".txt"
        path, stamp, digest = self.handles.get(handle, (None, None, None))
        text = text.rstrip() + "\n"
        encoded = text.replace("\r\n", "\n").replace("\n", os.linesep).encode("utf-8")
        if not (
            path
            and path.suffix == suffix
            and _update_file(path, encoded, digest, stamp)
        ):
            stem = (
                (safe_title(title) or "知识库")
                + (
                    ("_Summary" if english else "_综合总结")
                    if mode == "summary"
                    else ""
                )
                + "_"
                + now_stamp()
            )
            for i in range(10000):
                path = self.root / (stem + (f"_{i}" if i else "") + suffix)
                try:
                    _new_file(path, encoded)
                    break
                except FileExistsError:
                    continue
            else:
                raise ValueError("同名文件过多")
        if handle:
            self.handles[handle] = path, _fingerprint(path.stat()), revision(encoded)
        self._invalidate(self.key(path))
        return self.key(path)
