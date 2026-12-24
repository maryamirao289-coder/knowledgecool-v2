"""Create the EXE version resource from the same version shown by the app."""

import json
import re
from pathlib import Path

from PyInstaller.utils.win32 import versioninfo as win

ROOT = Path(__file__).resolve().parents[1]


def build():
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("A numeric three-part version is required")
    parts = (*map(int, version.split(".")), 0)
    if max(parts) > 65535:
        raise ValueError("Windows file version components must fit in 16 bits")
    entries = {
        "FileDescription": "知识库",
        "FileVersion": version,
        "InternalName": "knowledge_base",
        "OriginalFilename": "知识库.exe",
        "ProductName": "KnowledgeCool",
        "ProductVersion": version,
    }
    info = win.VSVersionInfo(
        ffi=win.FixedFileInfo(filevers=parts, prodvers=parts),
        kids=[
            win.StringFileInfo(
                [
                    win.StringTable(
                        "080404B0",
                        [win.StringStruct(key, val) for key, val in entries.items()],
                    )
                ]
            ),
            win.VarFileInfo([win.VarStruct("Translation", [2052, 1200])]),
        ],
    )
    out = ROOT / "build" / "version.txt"
    out.parent.mkdir(exist_ok=True)
    out.write_text(str(info), encoding="utf-8")
    if win.load_version_info_from_text_file(str(out)).toRaw() != info.toRaw():
        raise ValueError("Windows resource did not round-trip")
    print("KnowledgeCool", version)


if __name__ == "__main__":
    build()
