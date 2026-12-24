"""Optional per-user Windows protection of API keys saved in config.json."""

import base64
import ctypes
import sys
from copy import deepcopy
from ctypes import wintypes

PROTECTED = "api_key_protected"
UNAVAILABLE = (
    "Windows 无法读取部分接口的密钥。请使用原账户，或在模型管理中重新输入密钥。"
)
FAILED = "Windows 密钥保护失败，未更改配置。"


class _Blob(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.c_void_p)]


def _dpapi(data, protect):
    # Call Windows DPAPI for the current account only. Do not ask the OS to
    # prompt on the WebView thread. Both APIs return a LocalAlloc buffer.
    if sys.platform != "win32":
        raise OSError("Windows DPAPI unavailable")
    crypt = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    fn = crypt.CryptProtectData if protect else crypt.CryptUnprotectData
    ptr = ctypes.POINTER(_Blob)
    fn.argtypes = [
        ptr,
        ctypes.c_void_p,
        ptr,
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.DWORD,
        ptr,
    ]
    fn.restype = wintypes.BOOL
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    raw = ctypes.create_string_buffer(data)
    source = _Blob(len(data), ctypes.addressof(raw))
    output = _Blob()
    try:
        if not fn(
            ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output)
        ):
            raise ctypes.WinError(ctypes.get_last_error())
        return ctypes.string_at(output.pbData, output.cbData)
    finally:
        ctypes.memset(ctypes.addressof(raw), 0, len(data))
        if output.pbData:
            ctypes.memset(output.pbData, 0, output.cbData)
            kernel.LocalFree(output.pbData)


def _entries(config):
    yield from config["api_profiles"].values()
    if config.get("image_api"):
        yield config["image_api"]


def unpack(config):
    """Keep unreadable protected blobs intact until replaced explicitly."""
    locked = False
    for entry in _entries(config):
        if PROTECTED not in entry:
            continue
        config["protect_keys"] = True
        try:
            data = base64.b64decode(entry[PROTECTED], validate=True)
            if not data:
                raise ValueError()
            entry["api_key"] = _dpapi(data, False).decode("utf-8")
            del entry[PROTECTED]
        except (OSError, ValueError, TypeError):
            entry["api_key"] = ""
            locked = True
    return locked


def pack(config):
    saved = deepcopy(config)
    enabled = saved.get("protect_keys", False)
    if enabled:
        # The legacy top-level key duplicates the selected profile.
        saved.pop("api_key", None)
    for entry in _entries(saved):
        if PROTECTED in entry:
            if not enabled:
                raise ValueError(UNAVAILABLE)
            entry.pop("api_key", None)
            continue
        if not enabled:
            continue
        plain = entry.pop("api_key", "")
        if plain:
            try:
                cipher = _dpapi(plain.encode("utf-8"), True)
            except (OSError, ValueError):
                raise ValueError(FAILED) from None
            entry[PROTECTED] = base64.b64encode(cipher).decode("ascii")
    return saved


def public(entry):
    locked = PROTECTED in entry
    entry.pop(PROTECTED, None)
    entry["has_key"] = bool(entry.pop("api_key", "")) or locked
    if locked:
        entry["key_locked"] = True


def merge(entry, old):
    entry.pop(PROTECTED, None)
    entry.pop("key_locked", None)
    entry.pop("has_key", None)
    if "api_key" in entry:
        return
    if (old.get("api_key") or PROTECTED in old) and old.get("base_url", "").rstrip(
        "/"
    ) != entry["base_url"].rstrip("/"):
        raise ValueError("地址已改变，请重新填写该接口的密钥")
    if PROTECTED in old:
        entry[PROTECTED] = old[PROTECTED]
    entry["api_key"] = old.get("api_key", "")
