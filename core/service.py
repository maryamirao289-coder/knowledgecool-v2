"""WebView boundary. Only the public methods are callable from the UI."""

import os
import shutil
import sqlite3
import threading
import time
from copy import deepcopy
from datetime import datetime
from pathlib import Path
from uuid import UUID, uuid4

from . import (
    archive,
    chat,
    examples,
    gateway,
    key_storage,
    media,
    metrics,
    model_catalog,
    responses,
    sources,
)
from .pages import read_page
from .search import Queries, Superseded
from .storage import (
    PROVIDER_PRESETS,
    Library,
    _fingerprint,
    read_json,
    save_map_image,
    settings,
    write_json,
)
from .transport import Cancelled, Control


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


class Desktop:
    def __init__(
        self,
        data,
        choose_folder,
        choose_map=None,
        choose_archive=None,
        choose_report=None,
    ):
        self._pins = data / "pinned"
        self._background = data / "wallpaper.json"
        self._choose = choose_folder
        self._choose_map = choose_map
        self._choose_archive = choose_archive
        self._pending_archive = None
        self._restored = None
        self._config = data / "config.json"
        self._metrics = metrics.UsageLog(data)
        self._choose_report = choose_report
        self._warnings = set()
        self._needs_backup = False
        try:
            self._cfg = settings(self._config)
            if key_storage.unpack(self._cfg):
                self._warnings.add(key_storage.UNAVAILABLE)
        except (OSError, ValueError, TypeError):
            self._warnings.add(
                "配置文件无法读取。已使用临时默认设置，下次保存设置前会备份原文件。"
            )
            self._cfg = settings()
            self._needs_backup = True
        self._library = Library(self._cfg["output_dir"])
        self._lock = threading.RLock()
        self._files = threading.RLock()
        self._queries = Queries()
        self._metrics_lock = threading.RLock()
        self._partial = {}
        self._active = {}
        self._early = set()

    def _busy(self):
        return bool(self._active)

    def _shutdown(self):
        with self._lock:
            for control in self._active.values():
                control.cancel()

    def _save_config(self, cfg):
        if self._needs_backup and self._config.exists():
            backup = self._config.with_name("config.original-" + uuid4().hex + ".json")
            shutil.copyfile(self._config, backup)
            self._needs_backup = False
        write_json(self._config, key_storage.pack(cfg))
        self._cfg = cfg

    def warnings(self):
        return sorted(self._warnings)

    def config(self):
        with self._lock:
            cfg = deepcopy(self._cfg)
            cfg.pop("api_key", None)
            image = cfg.setdefault("image_api", {})
            key_storage.public(image)
            for p in cfg["api_profiles"].values():
                key_storage.public(p)
            return dict(cfg, presets=PROVIDER_PRESETS)

    def configure(self, changes):
        with self._lock:
            changes = deepcopy(changes)
            cfg = deepcopy(self._cfg)
            for key in (
                "theme",
                "language",
                "manual_model",
                "local_suggestions",
                "compact_sidebar",
                "home_recent",
                "warn_temporary",
                "protect_keys",
                "background",
                "selected_api_profile",
                "mode_model_bindings",
                "custom_prompts",
                "selected_custom_prompt",
            ):
                if key in changes:
                    cfg[key] = changes[key]
            if "image_api" in changes:
                p = changes["image_api"]
                old = cfg.get("image_api", {})
                if p.get("base_url") or p.get("model"):
                    media.image_url(p["base_url"])
                    if not p["model"].strip():
                        raise ValueError("Image model required")
                    if "api_key" in p:
                        gateway.validate_key(p["api_key"])
                    key_storage.merge(p, old)
                    cfg["image_api"] = p
                else:
                    cfg.pop("image_api", None)
            if "api_profiles" in changes:
                for name, p in changes["api_profiles"].items():
                    old = cfg["api_profiles"].get(p.pop("original", name), {})
                    chat.endpoint(p["base_url"])
                    gateway.timeout(p)
                    if not p["model"].strip():
                        raise ValueError("请填写模型名称")
                    if "api_key" in p:
                        gateway.validate_key(p["api_key"])
                    key_storage.merge(p, old)
                cfg["api_profiles"] = changes["api_profiles"]
            selected = cfg["api_profiles"][cfg["selected_api_profile"]]
            cfg.update({k: selected[k] for k in ("model", "base_url", "api_key")})
            self._save_config(cfg)
            if "language" in changes and hasattr(self, "_set_title"):
                self._set_title(
                    "Knowledge" if changes["language"] == "en" else "知识库"
                )
            return self.config()

    def _switch_directory(self, folder):
        with self._files, self._lock:
            library = Library(folder)
            if library.root != self._library.root:
                self._save_config(dict(self._cfg, output_dir=str(library.root)))
                self._library = library
                self._pending_archive = None
                self._restored = None
        return self.config()

    def backup(self, action, ticket=""):
        """Paths come only from native choosers. Javascript receives short-lived handles."""
        if action == "info":
            with self._files:
                return archive.describe(self._library)
        if not self._choose_archive:
            return None
        if action in ("create", "inspect"):
            with self._files:
                library = self._library
                self._pending_archive = None
            path = self._choose_archive(action, library.root)
            if not path:
                return None
            with self._files:
                if library is not self._library:
                    raise ValueError(archive.CHANGE)
                if action == "create":
                    return archive.create(library, path)
                token = uuid4().hex
                selected = Path(path)
                stamp = _fingerprint(selected.stat())
                result = archive.read(selected)
                self._pending_archive = (token, selected, stamp)
                return {**result, "ticket": token}
        if action == "restore":
            with self._files:
                pending = self._pending_archive
                if not pending or pending[0] != ticket:
                    raise ValueError(archive.CHANGE)
            parent = self._choose()
            if not parent:
                return None
            with self._files:
                if self._pending_archive != pending:
                    raise ValueError(archive.CHANGE)
                if Path(parent).resolve().is_relative_to(self._library.root):
                    raise ValueError("请选择当前知识库以外的目录，避免重复导入。")
                result = archive.read(pending[1], parent, pending[2])
                self._pending_archive = None
                token = uuid4().hex
                self._restored = (token, Path(result["path"]))
                return {**result, "ticket": token}
        if action == "switch":
            with self._files:
                if not self._restored or self._restored[0] != ticket:
                    raise ValueError(archive.CHANGE)
                folder = self._restored[1]
                if not folder.is_dir() or folder.resolve() != folder:
                    raise ValueError(archive.CHANGE)
                return self._switch_directory(folder)
        raise ValueError("未知备份操作")

    def directory(self, choose):
        if choose:
            folder = self._choose()
            if folder:
                return self._switch_directory(folder)
        else:
            self._library.root.mkdir(parents=True, exist_ok=True)
            os.startfile(self._library.root)
        return self.config()

    def cancel_search(self, ticket):
        self._queries.stop(ticket)

    def suggest(self, query, ticket=""):
        try:
            with self._queries.running(ticket) as check, self._files:
                if check:
                    check()
                return self._library.suggest(query, check)
        except Superseded:
            return []

    def documents(self, query, refresh=False, scope="all", ticket=""):
        try:
            with self._queries.running(ticket) as check, self._files:
                if check:
                    check()
                return self._library.scan(
                    query, refresh=refresh, scope=scope, check=check
                )
        except Superseded:
            return {"files": [], "folders": [], "cancelled": True}

    def graph(self, refresh=False):
        with self._files:
            return self._library.graph(refresh)

    def review(self, action, data=None):
        with self._files:
            return self._library.review(action, data)

    def graph_views(self, action, name="", payload=None):
        with self._files:
            return self._library.graph_views(action, name, payload)

    def install_example(self):
        with self._files:
            return examples.install(self._library.root)

    def export_map(self, image):
        if not self._choose_map:
            return None
        if not isinstance(image, str) or not image.startswith("data:image/png;base64,"):
            raise ValueError("请使用 PNG 文件名")
        data, fmt = media.image_bytes(image.partition(",")[2])
        if fmt != "png":
            raise ValueError("请使用 PNG 文件名")
        selected = self._choose_map(self._library.root)
        if not selected:
            return None
        return save_map_image(selected, data)

    def reference(self, source, target, wiki):
        with self._files:
            return self._library.reference(source, target, wiki)

    def note(self, key):
        with self._files:
            return self._library.note(key)

    def save_note(self, key, name, folder, text, expected):
        with self._files:
            return self._library.save_note(key, name, folder, text, expected)

    def excerpt(self, key):
        with self._files:
            return sources.excerpt(self._library.resolve(key))

    def page(self, key, index=0, hit=None):
        with self._files:
            return read_page(self._library.resolve(key), index, hit)

    def read(self, key):
        with self._files:
            return self._library.resolve(key).read_text(
                encoding="utf-8-sig", errors="replace"
            )

    def change(self, action, keys, value):
        with self._files:
            return self._library.change(action, keys, value)

    def export(self, messages, mode, fmt, handle):
        with self._files:
            return self._library.export(
                messages, mode, fmt, handle, self._cfg.get("language")
            )

    def pins(self):
        items = []
        with self._files:
            for path in self._pins.glob("*.json"):
                try:
                    pin = read_json(path, {})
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
                        or pin.get("length", "medium")
                        not in ("short", "medium", "detailed")
                        or pin.get("fmt", "md") not in ("md", "txt")
                        or not isinstance(pin.get("index", 0), int)
                        or not 0 <= pin.get("index", 0) < max(1, len(threads))
                        or not all(_valid_thread(t) for t in threads)
                    ):
                        raise ValueError("常驻会话格式异常")
                    root = pin.pop("_library_root", None)
                    sources.restore(pin, self._library, root == str(self._library.root))
                    for t in threads:
                        self._restore_exports(t, root)
                    items.append((path.stat().st_mtime_ns, pin))
                except (OSError, ValueError, TypeError):
                    self._warnings.add("部分常驻会话无法读取，已保留原文件。")
        return [pin for _, pin in sorted(items, key=lambda entry: -entry[0])]

    def _restore_exports(self, thread, root):
        """A relative filename is meaningful only inside its original library."""
        saved = thread.pop("_auto", None)
        if root is None and isinstance(saved, dict):
            root = saved.get("root")
        same = root is None or (
            isinstance(root, str) and Path(root) == self._library.root
        )
        if same:
            self._library.restore(thread.get("handle"), saved)
        for name in ("file", "autoFile", "savedFile", "summaryFile"):
            key = thread.get(name)
            if not key:
                continue
            if same:
                try:
                    self._library.resolve(key)
                    continue
                except (OSError, ValueError, RuntimeError):
                    pass
            thread.pop(name, None)
        if not thread.get("savedFile"):
            thread.pop("savedTurns", None)

    def pin(self, uid, state):
        path = self._pins / (str(UUID(uid)) + ".json")
        with self._files:
            if state is None:
                path.unlink(missing_ok=True)
            else:
                record = deepcopy(state)
                record["_library_root"] = str(self._library.root)
                for t in record.get("items", []):
                    t.pop("_auto", None)
                    saved = self._library.remember(t.get("handle"))
                    if saved:
                        t["_auto"] = saved
                write_json(path, record)

    def wallpaper(self, data):
        with self._files:
            if data is None:
                try:
                    image = read_json(self._background, {}).get("image", "")
                    return media.validate(image) if image else ""
                except (OSError, ValueError, TypeError, AttributeError):
                    self._warnings.add("自定义背景无法读取，已使用默认背景。")
                    return ""
            if data:
                write_json(self._background, {"image": media.validate(data)})
            else:
                self._background.unlink(missing_ok=True)

    def cancel(self, uid):
        with self._lock:
            if uid in self._active:
                self._active[uid].cancel()
            elif len(self._early) < 100:
                self._early.add(uid)

    def _begin(self, uid):
        if uid in self._active:
            raise ValueError("该请求正在进行")
        control = Control()
        self._active[uid] = control
        if uid in self._early:
            self._early.remove(uid)
            control.cancel()
        return control

    def models(self, uid, original, base, key=None):
        """Never expose a saved secret or forward it to a changed endpoint."""
        with self._lock:
            if key is None:
                profile = self._cfg["api_profiles"].get(original, {})
                if key_storage.PROTECTED in profile:
                    raise ValueError(key_storage.UNAVAILABLE)
                if profile.get("base_url", "").rstrip("/") != base.rstrip("/"):
                    raise ValueError("地址已改变，请重新填写该接口的密钥")
                key = profile.get("api_key", "")
            control = self._begin(uid)
        try:
            return model_catalog.fetch(base, key, control)
        finally:
            with self._lock:
                self._active.pop(uid, None)

    def illustrate(self, source, style, custom, uid=None):
        uid = uid or str(uuid4())
        with self._lock:
            profile = self._cfg.get("image_api")
            if not profile:
                raise ValueError("请先配置生图接口")
            if key_storage.PROTECTED in profile:
                raise ValueError(key_storage.UNAVAILABLE)
            control = self._begin(uid)
        started = time.monotonic()
        row = self._metric(uid, "独立生图接口", profile["model"], "生图")
        result = {}
        try:
            result = media.generate(
                profile,
                source,
                style,
                custom,
                self._cfg.get("language"),
                self._library.root,
                control,
            )
            row.update(status="成功", usage=result.get("usage", {}))
            return result
        except (OSError, ValueError, RuntimeError) as exc:
            if control.event.is_set():
                row["status"] = "已中止"
                raise Cancelled() from None
            row["failure"] = self._failure_code(exc)
            raise
        finally:
            row["attempts"] = control.attempts
            self._finish(row, started, result)

    @staticmethod
    def _metric(uid, profile, model, kind):
        return {
            "id": uid,
            "profile": profile,
            "model": model,
            "kind": kind,
            "time": datetime.now().isoformat(timespec="seconds"),
            "status": "失败",
            "usage": {},
            "attempts": 0,
        }

    @staticmethod
    def _failure_code(exc):
        reason = str(exc)
        code = reason.split("HTTP ")[-1][:3] if "HTTP " in reason else ""
        return code if code.isdigit() else type(exc).__name__

    def _finish(self, row, started, result):
        row["seconds"] = round(time.monotonic() - started, 2)
        try:
            # File I/O must never block cancel(), progress() or model selection.
            with self._metrics_lock:
                self._metrics.add(row)
        except (ValueError, TypeError, OSError, sqlite3.Error):
            result["warning"] = "用量记录写入失败"
        finally:
            with self._lock:
                self._partial.pop(row["id"], None)
                self._active.pop(row["id"], None)

    def statistics(self, report=False):
        with self._metrics_lock:
            rows, warning = self._metrics.list()
            return {"records": rows, "warning": warning} if report else rows

    def export_usage(self, rows):
        if not self._choose_report:
            return None
        selected = self._choose_report(self._library.root)
        if not selected:
            return None
        return metrics.export(selected, rows)

    def progress(self, uid, offset=None):
        text = self._partial.get(uid, "")
        if offset is None:
            return text
        # Offsets are Python code points, independent of UTF-16 surrogate pairs.
        if offset < 0 or offset > len(text):
            offset = 0
        return {"delta": text[offset:], "offset": offset, "length": len(text)}

    def ask(self, uid, name, options, messages, kind):
        with self._lock:
            profile = dict(self._cfg["api_profiles"][name])
            english = self._cfg.get("language") == "en"
            control = self._begin(uid)
        started = time.monotonic()
        row = self._metric(uid, name, profile["model"], kind)
        result = {}
        try:
            control.check()
            if key_storage.PROTECTED in profile:
                raise ValueError(key_storage.UNAVAILABLE)
            if options.get("mode") == "vision" and kind != "AI总结":
                row["kind"] = "识图" + kind
            options = dict(options)
            excerpts = options.pop("sources", None)
            original = messages
            messages = [{"role": m["role"], "content": m["content"]} for m in original]
            if kind == "AI总结":
                payload = chat.summarize(messages)
                if english:
                    payload[0]["content"] = payload[0]["content"].replace(
                        "中文 Markdown", "英文 Markdown"
                    )
            else:
                if options["mode"] == "vision":
                    photo = media.validate(original[0]["image"])
                    messages[0]["content"] = [
                        {"type": "text", "text": messages[0]["content"]},
                        {"type": "image_url", "image_url": {"url": photo}},
                    ]
                payload = [
                    {
                        "role": "system",
                        "content": chat.system_prompt(**options, english=english),
                    },
                    *messages,
                ]
            if english:
                payload[0]["content"] += (
                    "\nReply in English unless the custom instructions specify another language."
                    if kind != "AI总结" and options.get("mode") == "custom"
                    else "\nRespond in English throughout, including headings."
                )
            if excerpts is not None:
                sources.attach(payload, excerpts, options["mode"], kind)

            def publish(text):
                if text and "first_text" not in row:
                    row["first_text"] = round(time.monotonic() - started, 3)
                self._partial[uid] = text

            result = chat.generate(
                profile,
                payload,
                publish,
                control=control,
            )
            row.update(
                status="成功", usage=result["usage"], attempts=result["attempts"]
            )
        except (
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
            IndexError,
            OSError,
            RuntimeError,
        ) as exc:
            row["attempts"] = control.attempts
            if control.usage:
                row["usage"] = control.usage
            if control.event.is_set():
                row["status"] = "已中止"
                result = {"error": str(Cancelled())}
            else:
                reason = str(exc)
                if row["kind"].startswith("识图"):
                    if "413" in reason:
                        reason = "图片超过接口大小限制，请裁剪后再试。" + reason
                    elif reason.startswith(("HTTP 400", "HTTP 415", "HTTP 422")):
                        reason = (
                            "识图请求被拒绝，请核对中转站的多模态支持、模型权限和图片格式。"
                            + reason
                        )
                row["failure"] = self._failure_code(exc)
                result = {"error": reason}
                if kind == "批量问答" and (
                    gateway.blocks_queue(reason)
                    or reason in (key_storage.UNAVAILABLE, responses.WEB_PAGE)
                ):
                    result["pause_batch"] = True
            if control.usage:
                result["usage"] = control.usage
            if self._partial.get(uid):
                result["partial"] = self._partial[uid]
        finally:
            self._finish(row, started, result)
        return dict(result, model=row["model"], seconds=row["seconds"])
