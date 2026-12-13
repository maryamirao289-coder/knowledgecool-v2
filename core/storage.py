"""Local file boundaries and compatibility with the original library."""

import ctypes
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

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
    text = re.sub(r"[\\/:*?\"<>|\r\n]+", " ", text).strip()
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
    with NamedTemporaryFile(
        "w", dir=path.parent, encoding="utf-8", delete=False
    ) as temp:
        staging = Path(temp.name)
    try:
        staging.write_text(text, encoding="utf-8")
        staging.replace(path)
    finally:
        staging.unlink(missing_ok=True)


def write_json(path, value):
    atomic_write(path, json.dumps(value, ensure_ascii=False, indent=2))


def settings(path):
    data = read_json(path, {})
    profiles = data.get("api_profiles") or {
        "默认接口": {
            "provider": "其他兼容接口",
            "api_key": data.get("api_key", ""),
            "model": data.get("model") or DEFAULT_MODEL,
            "base_url": data.get("base_url") or DEFAULT_BASE_URL,
        }
    }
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


class Library:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.metadata = self.root / ".knowledge_base_meta.json"
        self.cache = {}
        self.handles = {}

    def resolve(self, key, folder=False):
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
        return read_json(self.metadata, {"version": 1, "documents": {}})

    def scan(self, query=""):
        tags = self.meta()["documents"]
        files, folders, cache = [], [], {}
        terms = query.casefold().split()
        for root, dirs, names in os.walk(self.root):
            base = Path(root)
            dirs[:] = [
                d
                for d in dirs
                if (base / d).resolve() == base / d and not d.startswith(".")
            ]
            folders.extend(self.key(base / d) for d in dirs)
            for name in names:
                path = base / name
                if path.suffix.lower() not in {".md", ".txt"} or path.is_symlink():
                    continue
                try:
                    key = self.key(path)
                    st = path.stat()
                    labels = tags.get(key, {}).get("tags", [])
                    head = (key + " " + " ".join(labels)).casefold()
                    if terms:
                        hit = self.cache.get(key)
                        if not hit or hit[0] != st.st_mtime_ns:
                            hit = (
                                st.st_mtime_ns,
                                path.read_text(
                                    encoding="utf-8-sig", errors="replace"
                                ).casefold(),
                            )
                        cache[key] = hit
                        if not all(t in head or t in hit[1] for t in terms):
                            continue
                    files.append(
                        {
                            "key": key,
                            "tags": labels,
                            "mtime": st.st_mtime,
                            "size": st.st_size,
                        }
                    )
                except OSError:
                    continue
        if terms:
            self.cache = cache
        return {
            "files": sorted(files, key=lambda f: -f["mtime"]),
            "folders": sorted(folders),
        }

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
            for path in paths:
                send_to_recycle_bin(path)
                records.pop(self.key(path), None)
                write_json(self.metadata, docs)
            return
        path = paths[0]
        key = self.key(path)
        if action == "tags":
            records.setdefault(key, {})["tags"] = list(
                dict.fromkeys(
                    t.lstrip("#＃")
                    for t in re.split(r"[，,\s]+", value)
                    if t.strip("#＃")
                )
            )
        elif action in ("rename", "move"):
            target = (
                path.with_name(document_name(value) + path.suffix)
                if action == "rename"
                else self.resolve(value, True) / path.name
            )
            if target.exists():
                raise ValueError("目标位置已有同名文档")
            path.rename(target)
            for handle, (saved, stamp) in self.handles.items():
                if saved == path:
                    self.handles[handle] = target, stamp
            if key in records:
                records[self.key(target)] = records.pop(key)
            path = target
        else:
            raise ValueError("未知文档操作")
        write_json(self.metadata, docs)
        return self.key(path)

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
        self.root.mkdir(parents=True, exist_ok=True)
        suffix = ".md" if markdown else ".txt"
        path, stamp = self.handles.get(handle, (None, None))
        text = text.rstrip() + "\n"
        if (
            path
            and path.suffix == suffix
            and path.is_file()
            and path.resolve() == path
            and path.stat().st_mtime_ns == stamp
        ):
            atomic_write(path, text)
        else:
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
                    with path.open("x", encoding="utf-8") as out:
                        out.write(text)
                    break
                except FileExistsError:
                    continue
            else:
                raise ValueError("同名文件过多")
        if handle:
            self.handles[handle] = path, path.stat().st_mtime_ns
        return self.key(path)
