"""Opt-in, local-only, portable note backups with verified, non-merging restore."""

import hashlib
import json
import os
import stat
import sys
import zipfile
import zlib
from datetime import datetime
from pathlib import Path, PureWindowsPath
from tempfile import TemporaryDirectory

from . import review, views
from .graph import bindings
from .storage import Library, _fingerprint, _inventory, now_stamp

FORMAT = "KnowledgeCool.library.1"
MANIFEST = "KnowledgeCool.json"
META = ".knowledge_base_meta.json"
MAX_ENTRIES = 50_000
MAX_SIZE = 2 * 1024**3
MAX_MANIFEST = 32 * 1024**2
BLOCK = 256 * 1024
INVALID = "备份不完整、格式不支持或校验未通过。"
TOO_LARGE = "备份超过限制，最多 50,000 项、2 GB。"
CHANGE = "备份过程中有文件变化，请在更改完成后重试。"


def _require(ok, reason=INVALID):
    if not ok:
        raise ValueError(reason)


def _name(key, folder=False):
    _require(isinstance(key, str) and 0 < len(key) <= 2048)
    parts = key.split("/")
    for part in parts:
        _require(
            part
            and part.rstrip(". ") == part
            and not PureWindowsPath(part).is_reserved()
            and not any(ord(c) < 32 or c in '<>:"\\|?*' for c in part)
        )
    _require(len(parts) <= 96)
    _require(all(not p.startswith(".") for p in (parts if folder else parts[:-1])))
    if not folder:
        _require(PureWindowsPath(key).suffix.lower() in (".md", ".txt"))
    return key


def _metadata(meta):
    """Export only fields used for organizing notes. Never copy arbitrary JSON."""
    _require(isinstance(meta, dict) and isinstance(meta.get("documents"), dict))
    records = {}
    for key, record in meta["documents"].items():
        _require(isinstance(record, dict))
        clean = {}
        for field in ("tags", "links", "previous"):
            if field not in record:
                continue
            values = record[field]
            _require(
                isinstance(values, list) and all(isinstance(x, str) for x in values)
            )
            clean[field] = values if field == "tags" else [_name(x) for x in values]
        if "resolutions" in record:
            selected = bindings(record)
            _require(record["resolutions"] == selected and len(selected) <= 512)
            clean["resolutions"] = {
                name: _name(target) for name, target in selected.items()
            }
        if record.get("favorite") is True:
            clean["favorite"] = True
        records[_name(key)] = clean
    output = {"version": 1, "documents": records}
    layouts = {}
    for info in views.request(meta, "list"):
        name = info["name"]
        layouts[name] = {
            **views.request(meta, "open", name),
            "updated": info["updated"],
        }
    if layouts:
        output["views"] = layouts
    if cards := review.clean(meta):
        for item in cards.values():
            if item["source"]:
                _name(item["source"])
        output["cards"] = cards
    return output


def _catalog(library):
    files, dirs = {}, []
    total = 0
    for key, st in _inventory(library.root, strict=True):
        if st is None:
            dirs.append(_name(key, True))
        else:
            files[_name(key)] = (st.st_mtime_ns, st.st_size, st.st_ctime_ns)
            total += st.st_size
        _require(len(files) + len(dirs) <= MAX_ENTRIES and total <= MAX_SIZE, TOO_LARGE)
    return files, sorted(dirs), total


def _info(count, dirs, total, meta, date=""):
    return {
        "count": count,
        "folders": len(dirs),
        "size": total,
        "views": len(meta.get("views", {})),
        "cards": len(meta.get("cards", {})),
        "created": date,
    }


def describe(library):
    files, dirs, total = _catalog(library)
    return _info(len(files), dirs, total, library.meta())


def _copy(source, destination, size):
    digest = hashlib.sha256()
    while size:
        data = source.read(min(BLOCK, size))
        _require(data)
        digest.update(data)
        destination.write(data)
        size -= len(data)
    _require(not source.read(1))
    return digest.hexdigest()


def _encode(data):
    raw = json.dumps(
        data, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).encode("utf8")
    _require(len(raw) <= MAX_MANIFEST, TOO_LARGE)
    return raw


def create(library, target):
    path = Path(target)
    _require(
        path.suffix.casefold() == ".zip" and not path.is_symlink(), "请使用 ZIP 文件名"
    )
    _require(not path.exists(), "目标文件已存在，请更换文件名。")
    files, dirs, total = _catalog(library)
    meta = _metadata(library.meta())
    _require(
        files or dirs or meta.get("views") or meta.get("cards"),
        "文档库为空，暂无可备份的内容。",
    )
    created = datetime.now().isoformat(timespec="seconds")
    with TemporaryDirectory(prefix=".kc-backup-", dir=path.parent) as temp:
        stage = Path(temp) / "backup.zip"
        entries = {}
        with zipfile.ZipFile(
            stage, "x", zipfile.ZIP_DEFLATED, compresslevel=4
        ) as archive:
            for key, (modified, size, _) in files.items():
                source = library.resolve(key)
                st = source.stat()
                _require(
                    (st.st_mtime_ns, st.st_size, st.st_ctime_ns) == files[key], CHANGE
                )
                with (
                    source.open("rb") as content,
                    archive.open("notes/" + key, "w") as dest,
                ):
                    checksum = _copy(content, dest, size)
                _require(_fingerprint(source.stat()) == _fingerprint(st), CHANGE)
                entries[key] = {"size": size, "mtime_ns": modified, "sha256": checksum}
            meta_bytes = _encode(meta)
            archive.writestr("notes/" + META, meta_bytes)
            archive.writestr(
                MANIFEST,
                _encode(
                    {
                        "format": FORMAT,
                        "created": created,
                        "files": entries,
                        "folders": dirs,
                        "metadata": hashlib.sha256(meta_bytes).hexdigest(),
                    }
                ),
            )
        _require(
            _catalog(library) == (files, dirs, total)
            and _metadata(library.meta()) == meta,
            CHANGE,
        )
        with zipfile.ZipFile(stage) as check:
            _require(check.testzip() is None)
            _manifest(check)
        if sys.platform == "win32":
            stage.rename(path)
        else:
            os.link(stage, path)
    return {**_info(len(files), dirs, total, meta, created), "path": str(path)}


def _distinct(pairs):
    result = {}
    for key, value in pairs:
        _require(key not in result)
        result[key] = value
    return result


def _manifest(archive):
    members = archive.infolist()
    _require(len(members) <= MAX_ENTRIES + 2, TOO_LARGE)
    names = set()
    for member in members:
        _require(
            member.filename not in names and member.orig_filename == member.filename
        )
        _require(
            not member.flag_bits & 1
            and member.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
        )
        _require(not stat.S_ISLNK(member.external_attr >> 16))
        names.add(member.filename)
    meta_name = "notes/" + META
    _require({MANIFEST, meta_name}.issubset(names))
    _require(
        all(
            archive.getinfo(n).file_size <= MAX_MANIFEST for n in (MANIFEST, meta_name)
        ),
        TOO_LARGE,
    )
    data = json.loads(archive.read(MANIFEST), object_pairs_hook=_distinct)
    _require(isinstance(data, dict) and data.get("format") == FORMAT)
    created = data.get("created")
    _require(isinstance(created, str) and len(created) <= 40)
    datetime.fromisoformat(created)
    raw = archive.read(meta_name)
    _require(hashlib.sha256(raw).hexdigest() == data.get("metadata"))
    meta = _metadata(json.loads(raw, object_pairs_hook=_distinct))
    entries, folders = data.get("files"), data.get("folders")
    _require(isinstance(entries, dict) and isinstance(folders, list))
    _require(len(entries) + len(folders) <= MAX_ENTRIES, TOO_LARGE)
    _require(names == {MANIFEST, meta_name} | {"notes/" + key for key in entries})
    dirs = {_name(k, True) for k in folders}
    seen = {key.casefold() for key in dirs}
    _require(len(seen) == len(folders))
    total = 0
    for key, spec in entries.items():
        _require(_name(key).casefold() not in seen)
        seen.add(key.casefold())
        _require(isinstance(spec, dict))
        size, mtime = spec.get("size"), spec.get("mtime_ns")
        _require(
            type(size) is int and size == archive.getinfo("notes/" + key).file_size
        )
        _require(type(mtime) is int and -11_644_473_600 * 10**9 < mtime < 2**63)
        _require(isinstance(spec.get("sha256"), str) and len(spec["sha256"]) == 64)
        total += size
        _require(total <= MAX_SIZE, TOO_LARGE)
    for key in [*entries, *dirs]:
        if "/" in key:
            _require(key.rsplit("/", 1)[0] in dirs)
    return entries, dirs, meta, _info(len(entries), dirs, total, meta, created)


def read(path, parent=None, expected=None):
    source = Path(path)
    _require(
        not source.is_symlink()
        and source.is_file()
        and source.suffix.casefold() == ".zip"
    )
    _require(expected is None or _fingerprint(source.stat()) == expected, CHANGE)
    try:
        with zipfile.ZipFile(source) as archive:
            entries, dirs, meta, info = _manifest(archive)
            if parent is None:
                return {**info, "name": source.name}
            parent = Path(parent).resolve(strict=True)
            _require(parent.is_dir())
            with TemporaryDirectory(prefix=".kc-restore-", dir=parent) as temp:
                root = Path(temp) / "library"
                root.mkdir()
                for folder in sorted(dirs, key=len):
                    (root / folder).mkdir()
                for key, spec in entries.items():
                    dest = root / key
                    with archive.open("notes/" + key) as src, dest.open("xb") as out:
                        checksum = _copy(src, out, spec["size"])
                    _require(checksum == spec["sha256"])
                    os.utime(dest, ns=(spec["mtime_ns"],) * 2)
                (root / META).write_bytes(_encode(meta))
                Library(root).meta()
                stem = "KnowledgeCool_" + now_stamp()
                for j in range(1, 1001):
                    target = parent / (stem if j == 1 else f"{stem}_{j}")
                    if target.exists() or target.is_symlink():
                        continue
                    root.rename(target)
                    return {**info, "path": str(target)}
                raise ValueError("目标位置已有同名文档")
    except (
        zipfile.BadZipFile,
        EOFError,
        NotImplementedError,
        zlib.error,
        UnicodeError,
        json.JSONDecodeError,
        RecursionError,
        OverflowError,
    ) as exc:
        raise ValueError(INVALID) from exc
