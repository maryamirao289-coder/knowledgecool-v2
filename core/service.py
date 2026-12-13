"""WebView boundary. Only the public methods are callable from the UI."""

import os
import threading
import time
from copy import deepcopy
from datetime import datetime

from . import chat
from .storage import PROVIDER_PRESETS, Library, read_json, settings, write_json


class Desktop:
    def __init__(self, data, choose_folder):
        self._choose = choose_folder
        self._config = data / "config.json"
        self._metrics = data / "usage_stats.json"
        self._cfg = settings(self._config)
        self._library = Library(self._cfg["output_dir"])
        self._lock = threading.RLock()
        self._files = threading.RLock()
        self._partial = {}
        self._active = set()

    def _busy(self):
        return bool(self._active)

    def config(self):
        with self._lock:
            cfg = deepcopy(self._cfg)
            cfg.pop("api_key", None)
            for p in cfg["api_profiles"].values():
                p["has_key"] = bool(p.pop("api_key", ""))
            return dict(cfg, presets=PROVIDER_PRESETS)

    def configure(self, changes):
        with self._lock:
            changes = deepcopy(changes)
            cfg = deepcopy(self._cfg)
            for key in (
                "theme",
                "selected_api_profile",
                "mode_model_bindings",
                "custom_prompts",
                "selected_custom_prompt",
            ):
                if key in changes:
                    cfg[key] = changes[key]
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
            return self._library.export(messages, mode, fmt, handle)

    def statistics(self):
        with self._lock:
            return read_json(self._metrics, [])

    def progress(self, uid):
        return self._partial.get(uid, "")

    def ask(self, uid, name, options, messages, kind):
        with self._lock:
            profile = dict(self._cfg["api_profiles"][name])
            self._active.add(uid)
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
            messages = [{"role": m["role"], "content": m["content"]} for m in messages]
            if kind == "AI总结":
                payload = chat.summarize(messages)
            else:
                payload = [
                    {"role": "system", "content": chat.system_prompt(**options)},
                    *messages,
                ]
            result = chat.generate(
                profile, payload, lambda text: self._partial.update({uid: text})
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
            result = {"error": str(exc)}
        finally:
            row["seconds"] = round(time.monotonic() - started, 2)
            with self._lock:
                self._partial.pop(uid, None)
                self._active.discard(uid)
                try:
                    rows = read_json(self._metrics, [])
                    rows.append(row)
                    write_json(self._metrics, rows)
                except (ValueError, TypeError, OSError):
                    result["warning"] = "用量记录写入失败"
        return dict(result, model=row["model"], seconds=row["seconds"])
