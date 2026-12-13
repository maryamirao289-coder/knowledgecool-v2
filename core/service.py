"""WebView boundary. Only the public methods are callable from the UI."""

import os
import threading
import time
from copy import deepcopy
from datetime import datetime
from uuid import UUID, uuid4

from . import chat, media
from .storage import PROVIDER_PRESETS, Library, read_json, settings, write_json
from .transport import Cancelled, Control


class Desktop:
    def __init__(self, data, choose_folder):
        self._pins = data / "pinned"
        self._background = data / "wallpaper.json"
        self._choose = choose_folder
        self._config = data / "config.json"
        self._metrics = data / "usage_stats.json"
        self._cfg = settings(self._config)
        self._library = Library(self._cfg["output_dir"])
        self._lock = threading.RLock()
        self._files = threading.RLock()
        self._partial = {}
        self._active = {}
        self._early = set()

    def _busy(self):
        return bool(self._active)

    def config(self):
        with self._lock:
            cfg = deepcopy(self._cfg)
            cfg.pop("api_key", None)
            image = cfg.setdefault("image_api", {})
            image["has_key"] = bool(cfg["image_api"].pop("api_key", ""))
            for p in cfg["api_profiles"].values():
                p["has_key"] = bool(p.pop("api_key", ""))
            return dict(cfg, presets=PROVIDER_PRESETS)

    def configure(self, changes):
        with self._lock:
            changes = deepcopy(changes)
            cfg = deepcopy(self._cfg)
            for key in (
                "theme",
                "language",
                "manual_model",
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
                    if "api_key" not in p:
                        if old.get("api_key") and old.get("base_url") != p["base_url"]:
                            raise ValueError("地址已改变，请重新填写该接口的密钥")
                        p["api_key"] = old.get("api_key", "")
                    cfg["image_api"] = p
                else:
                    cfg.pop("image_api", None)
            if "api_profiles" in changes:
                for name, p in changes["api_profiles"].items():
                    old = cfg["api_profiles"].get(p.pop("original", name), {})
                    p.pop("has_key", None)
                    chat.endpoint(p["base_url"])
                    if not p["model"].strip():
                        raise ValueError("请填写模型名称")
                    if "api_key" not in p:
                        if (
                            old.get("api_key")
                            and old.get("base_url", "").rstrip("/") != p["base_url"]
                        ):
                            raise ValueError("地址已改变，请重新填写该接口的密钥")
                        p["api_key"] = old.get("api_key", "")
                cfg["api_profiles"] = changes["api_profiles"]
            selected = cfg["api_profiles"][cfg["selected_api_profile"]]
            cfg.update({k: selected[k] for k in ("model", "base_url", "api_key")})
            write_json(self._config, cfg)
            self._cfg = cfg
            if "language" in changes and hasattr(self, "_set_title"):
                self._set_title(
                    "Knowledge" if changes["language"] == "en" else "知识库"
                )
            return self.config()

    def directory(self, choose):
        if choose:
            folder = self._choose()
            if folder:
                with self._lock:
                    cfg = dict(self._cfg, output_dir=folder)
                    write_json(self._config, cfg)
                    self._cfg = cfg
                    self._library = Library(folder)
        else:
            self._library.root.mkdir(parents=True, exist_ok=True)
            os.startfile(self._library.root)
        return self.config()

    def documents(self, query):
        with self._files:
            return self._library.scan(query)

    def read(self, key):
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
        return [
            read_json(p, {})
            for p in sorted(
                self._pins.glob("*.json"), key=lambda p: -p.stat().st_mtime_ns
            )
        ]

    def pin(self, uid, state):
        path = self._pins / (str(UUID(uid)) + ".json")
        with self._files:
            if state is None:
                path.unlink(missing_ok=True)
            else:
                write_json(path, state)

    def wallpaper(self, data):
        with self._files:
            if data is None:
                return read_json(self._background, {}).get("image", "")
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
        control = Control()
        self._active[uid] = control
        if uid in self._early:
            self._early.remove(uid)
            control.cancel()
        return control

    def illustrate(self, source, style, custom, uid=None):
        uid = uid or str(uuid4())
        with self._lock:
            profile = self._cfg.get("image_api")
            if not profile:
                raise ValueError("请先配置生图接口")
            control = self._begin(uid)
        try:
            return media.generate(
                profile,
                source,
                style,
                custom,
                self._cfg.get("language"),
                self._library.root,
                control,
            )
        except OSError:
            control.check()
            raise
        finally:
            with self._lock:
                self._active.pop(uid, None)

    def statistics(self):
        with self._lock:
            return read_json(self._metrics, [])

    def progress(self, uid):
        return self._partial.get(uid, "")

    def ask(self, uid, name, options, messages, kind):
        with self._lock:
            profile = dict(self._cfg["api_profiles"][name])
            control = self._begin(uid)
        started = time.monotonic()
        row = {
            "id": uid,
            "profile": name,
            "model": profile["model"],
            "kind": kind,
            "time": datetime.now().isoformat(timespec="seconds"),
            "status": "失败",
            "usage": {},
            "attempts": 0,
        }
        result = {}
        try:
            control.check()
            if options.get("mode") == "vision" and kind != "AI总结":
                row["kind"] = "识图" + kind
            original = messages
            messages = [{"role": m["role"], "content": m["content"]} for m in original]
            if kind == "AI总结":
                payload = chat.summarize(messages)
            else:
                if options["mode"] == "vision":
                    photo = media.validate(original[0]["image"])
                    messages[0]["content"] = [
                        {"type": "text", "text": messages[0]["content"]},
                        {"type": "image_url", "image_url": {"url": photo}},
                    ]
                payload = [
                    {"role": "system", "content": chat.system_prompt(**options)},
                    *messages,
                ]
            if self._cfg.get("language") == "en":
                payload[0]["content"] = (
                    payload[0]["content"].replace("中文", "英文")
                    + "\nRespond in English throughout, including headings."
                )
            result = chat.generate(
                profile,
                payload,
                lambda text: self._partial.update({uid: text}),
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
            if control.event.is_set():
                row["status"] = "已中止"
                result = {"error": str(Cancelled())}
            else:
                reason = str(exc)
                if row["kind"].startswith("识图"):
                    if "413" in reason:
                        reason = "图片超过接口大小限制，请裁剪后再试。" + reason
                    elif "HTTP 4" in reason:
                        reason = (
                            "识图请求被拒绝，请核对中转站的多模态支持、模型权限和图片格式。"
                            + reason
                        )
                    row["failure"] = (
                        reason.split("HTTP ")[-1][:3]
                        if "HTTP " in reason
                        else type(exc).__name__
                    )
                result = {"error": reason}
        finally:
            row["seconds"] = round(time.monotonic() - started, 2)
            with self._lock:
                self._partial.pop(uid, None)
                self._active.pop(uid, None)
                try:
                    rows = read_json(self._metrics, [])
                    rows.append(row)
                    write_json(self._metrics, rows)
                except (ValueError, TypeError, OSError):
                    result["warning"] = "用量记录写入失败"
        return dict(result, model=row["model"], seconds=row["seconds"])
