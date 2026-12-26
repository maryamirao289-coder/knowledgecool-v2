"""Build and verify local release archives from an explicit list of project files."""

import hashlib
import json
import os
import sys
from importlib import metadata
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import pefile
from PyInstaller.archive.readers import CArchiveReader
from PyInstaller.utils.win32.versioninfo import read_version_info_from_executable

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from core.examples import FOLDER, NOTES

DIST = ROOT / "dist"
APP = ROOT / "知识库.exe"
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
VERSION = PACKAGE["version"]
NAME = f"KnowledgeCool-{VERSION}"
SAMPLES = [f"examples/{FOLDER}/{name}" for name in NOTES]
DOCS = [
    "README.md",
    "CHANGELOG.md",
    "LICENSE",
    "docs/verification.md",
    "docs/workbench.png",
    "docs/graph.png",
    "docs/reader.png",
    "docs/study.png",
]
PROJECT = [
    ".gitignore",
    "knowledge_base.py",
    "requirements.txt",
    "package.json",
    "package-lock.json",
    "build_icon.mjs",
    "build_icon.py",
    "build_windows.ps1",
    "assets/knowledge_base.ico",
    "test_knowledge_base.py",
    "test_archive.py",
    "test_chat_archive.py",
    "test_config.py",
    "test_gateway.py",
    "test_graph.py",
    "test_metrics.py",
    "test_model_catalog.py",
    "test_pages.py",
    "test_review.py",
    "test_resilience.py",
    "test_search.py",
    "test_sources.py",
    "test_streams.py",
    "test_views.py",
    "test_ui.mjs",
    "test_workspace.mjs",
    "tests/backup.mjs",
    "tests/archives.mjs",
    "tests/batch.mjs",
    "tests/batchReview.mjs",
    "tests/benchmark.mjs",
    "tests/benchmark.py",
    "tests/branches.test.mjs",
    "tests/branches.mjs",
    "tests/bridge.py",
    "tests/catalog.mjs",
    "tests/dashboard.mjs",
    "tests/edge.mjs",
    "tests/editing.mjs",
    "tests/editing.test.mjs",
    "tests/groups.test.mjs",
    "tests/endpoint.test.mjs",
    "tests/formulas.mjs",
    "tests/learning.mjs",
    "tests/lookup.test.mjs",
    "tests/organizing.mjs",
    "tests/merge.mjs",
    "tests/merge.test.mjs",
    "tests/models.mjs",
    "tests/navigation.mjs",
    "tests/pages.mjs",
    "tests/queries.test.mjs",
    "tests/streamBlocks.test.mjs",
    "tests/streaming.mjs",
    "tests/study.mjs",
    "tests/pins.test.mjs",
    "tests/positions.test.mjs",
    "tests/run.mjs",
    "tests/views.mjs",
    "tests/workspace.mjs",
    "tests/network.test.mjs",
    "tests/unsaved.test.mjs",
    "tests/usage.test.mjs",
    "tools/package_release.py",
    "tools/version_info.py",
    "core/__init__.py",
    "core/archive.py",
    "core/chat_store.py",
    "core/chat.py",
    "core/examples.py",
    "core/gateway.py",
    "core/graph.py",
    "core/key_storage.py",
    "core/media.py",
    "core/metrics.py",
    "core/model_catalog.py",
    "core/pages.py",
    "core/review.py",
    "core/responses.py",
    "core/search.py",
    "core/service.py",
    "core/sources.py",
    "core/storage.py",
    "core/transport.py",
    "core/views.py",
    "ui/art.js",
    "ui/backup.css",
    "ui/backup.js",
    "ui/archives.css",
    "ui/archives.js",
    "ui/batch.css",
    "ui/batch.js",
    "ui/branches.js",
    "ui/catalog.js",
    "ui/completion.js",
    "ui/conversation.css",
    "ui/conversation.js",
    "ui/streamBlocks.js",
    "ui/dashboard.css",
    "ui/dashboard.js",
    "ui/editbar.css",
    "ui/editbar.js",
    "ui/editing.js",
    "ui/editor.js",
    "ui/endpoint.js",
    "ui/extras.js",
    "ui/finder.css",
    "ui/finder.js",
    "ui/formulas.css",
    "ui/formulas.js",
    "ui/graph.css",
    "ui/graph.js",
    "ui/groups.js",
    "ui/help.css",
    "ui/help.js",
    "ui/history.css",
    "ui/history.js",
    "ui/index.html",
    "ui/lang.js",
    "ui/layout.js",
    "ui/layout.worker.js",
    "ui/library.js",
    "ui/lookup.js",
    "ui/main.js",
    "ui/navigation.js",
    "ui/navigation.css",
    "ui/mapCanvas.js",
    "ui/markdown.js",
    "ui/merge.js",
    "ui/mergeView.js",
    "ui/merge.css",
    "ui/modelCatalog.js",
    "ui/modelCatalog.css",
    "ui/network.js",
    "ui/organize.js",
    "ui/pins.js",
    "ui/positions.js",
    "ui/reader.css",
    "ui/queries.js",
    "ui/reader.js",
    "ui/references.js",
    "ui/relations.js",
    "ui/routes.js",
    "ui/sessions.js",
    "ui/settings.css",
    "ui/settings.js",
    "ui/sources.css",
    "ui/sources.js",
    "ui/style.css",
    "ui/suggestions.js",
    "ui/unsaved.js",
    "ui/usage.js",
    "ui/view.js",
    "ui/views.js",
    "ui/study.js",
    "ui/study.css",
    "ui/cards.js",
    "ui/vite.config.js",
]


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_app():
    if digest(APP) != digest(DIST / "knowledge_base.exe"):
        raise ValueError("The root EXE is different from the last build")
    info = read_version_info_from_executable(str(APP))
    fields = {s.name: s.val for s in info.kids[0].kids[0].kids}
    if fields["ProductVersion"] != VERSION or fields["FileVersion"] != VERSION:
        raise ValueError("Build version mismatch")
    with pefile.PE(str(APP), fast_load=True) as pe:
        if pe.FILE_HEADER.Machine != 0x8664:
            raise ValueError("A Windows x64 build is required")
        pe.parse_data_directories(directories=[2])
        group = next(e for e in pe.DIRECTORY_ENTRY_RESOURCE.entries if e.id == 14)
        entry = group.directory.entries[0].directory.entries[0].data.struct
        raw = pe.get_data(entry.OffsetToData, entry.Size)
        sizes = [raw[i] or 256 for i in range(6, len(raw), 14)]
        if sizes != [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]:
            raise ValueError("Incomplete application icon")
    archive = CArchiveReader(str(APP))
    files = {key.replace("\\", "/"): key for key in archive.toc}
    if {k for k in files if k.startswith("examples/")} != set(SAMPLES):
        raise ValueError("Unexpected example files")
    for key in files:
        if Path(key).name.casefold() in {
            "config.json",
            "usage_stats.json",
            "usage.sqlite3",
            "wallpaper.json",
            ".knowledge_base_meta.json",
        }:
            raise ValueError("User data found in application")
    ui_files = sorted(
        file.relative_to(ROOT).as_posix()
        for file in (ROOT / "ui-dist").rglob("*")
        if file.is_file()
    )
    if not ui_files or set(ui_files) != {k for k in files if k.startswith("ui-dist/")}:
        raise ValueError("Bundled UI is different from the production build")
    # data: fonts are blocked by the desktop's content policy. Missing only
    # one face can be hard to see unless a formula needs large delimiters.
    for key in ui_files:
        if key.endswith(".css") and b"data:font/" in (ROOT / key).read_bytes():
            raise ValueError("Inline font blocked by the desktop content policy")
    for key in SAMPLES + ["assets/knowledge_base.ico"] + ui_files:
        if archive.extract(files[key]) != (ROOT / key).read_bytes():
            raise ValueError("Outdated binary resource: " + key)
    print(
        f"Windows x64 {VERSION}, {len(sizes)} icon sizes, {len(SAMPLES)} sample files, {len(ui_files)} UI resources"
    )


def notices():
    """Copy available local license files without collecting any machine paths."""
    parts = [
        "KnowledgeCool — third-party notices\n\nInstalled dependency versions and bundled license texts.\n"
    ]
    for name in [*PACKAGE["dependencies"], "commander"]:
        folder = ROOT / "node_modules" / name
        version = json.loads((folder / "package.json").read_text(encoding="utf-8"))[
            "version"
        ]
        parts.append(f"{name} {version}")
        for file in sorted(folder.glob("LICENSE*")):
            parts.append(file.read_text(encoding="utf-8-sig"))
    parts.extend(
        [
            f"Python {sys.version.split()[0]}",
            (Path(sys.base_prefix) / "LICENSE.txt").read_text(encoding="utf-8-sig"),
        ]
    )
    for name in (
        "pywebview",
        "pythonnet",
        "clr_loader",
        "bottle",
        "cffi",
        "pycparser",
        "typing_extensions",
        "setuptools",
        "packaging",
        "PyInstaller",
        "proxy-tools",
    ):
        dist = metadata.distribution(name)
        parts.append(f"{name} {dist.version}")
        for file in dist.files or ():
            if file.name.upper().startswith(
                ("LICENSE", "COPYING", "AUTHORS")
            ) and ".dist-info/" in str(file):
                parts.append(
                    Path(dist.locate_file(file)).read_text(encoding="utf-8-sig")
                )
        if name == "proxy-tools":
            parts.append(
                "Proxy. Extracted from Werkzeug. (c) 2013 by Armin Ronacher (adapted by Jonathan Tushman 2014).\nSource header: BSD. Package metadata: MIT. https://github.com/jtushman/proxy_tools"
            )
    parts.append(
        "Microsoft Edge WebView2 components are distributed with pywebview. https://developer.microsoft.com/microsoft-edge/webview2/"
    )
    return "\n\n".join(parts).encode("utf-8")


def content(key):
    if key == "THIRD-PARTY-NOTICES.txt":
        return notices()
    path = ROOT / key
    if not path.is_file() or path.is_symlink() or path.resolve() != path:
        raise ValueError("Invalid project file: " + key)
    return path.read_bytes()


def bundle(folder, kind, entries):
    out = folder / f"{NAME}-{kind}.zip"
    expected = {}
    with ZipFile(out, "w", compression=ZIP_DEFLATED, compresslevel=8) as archive:
        for name in sorted(entries):
            key = f"{NAME}/{name}"
            if key in expected:
                raise ValueError("Duplicate entry: " + key)
            data = content(name)
            info = ZipInfo(key, date_time=(2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (0o100755 if name.endswith(".exe") else 0o100644) << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=8)
            expected[key] = hashlib.sha256(data).digest()
    with ZipFile(out) as archive:
        if archive.testzip() is not None or set(archive.namelist()) != set(expected):
            raise ValueError("Archive corruption")
        for key, value in expected.items():
            if hashlib.sha256(archive.read(key)).digest() != value:
                raise ValueError("Archive mismatch: " + key)
    print(out.name, len(entries), "files,", out.stat().st_size, "bytes")
    return out


def run():
    verify_app()
    with TemporaryDirectory(dir=DIST, prefix=".release-") as work:
        folder = Path(work)
        windows = bundle(
            folder, "Windows-x64", DOCS + ["知识库.exe", "THIRD-PARTY-NOTICES.txt"]
        )
        source = bundle(folder, "source", DOCS + PROJECT + SAMPLES)
        standalone = folder / f"KnowledgeCool-v{VERSION}-Windows-x64.exe"
        standalone.write_bytes(APP.read_bytes())
        if digest(standalone) != digest(APP):
            raise ValueError("Standalone EXE copy failed verification")
        manifest = folder / "SHA256SUMS.txt"
        manifest.write_text(
            "".join(
                f"{digest(file)}  {file.name}\n"
                for file in (standalone, windows, source, ROOT / "CHANGELOG.md")
            ),
            encoding="utf-8",
            newline="\n",
        )
        for item in (standalone, windows, source, manifest):
            os.replace(item, DIST / item.name)


if __name__ == "__main__":
    run()
