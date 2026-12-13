"""Windows desktop entry point."""

import sys
import tempfile
import threading
from pathlib import Path

import webview

from core.service import Desktop
from core.storage import app_data_dir


def run(data, testing=False):
    root = Path(__file__).resolve().parent

    def choose():
        result = window.create_file_dialog(webview.FileDialog.FOLDER)
        return result[0] if result else None

    api = Desktop(data, choose)
    window = webview.create_window(
        "Knowledge" if api._cfg.get("language") == "en" else "知识库",
        str(root / "ui-dist" / "index.html"),
        js_api=api,
        width=1320,
        height=880,
        min_size=(860, 610),
        maximized=not testing,
        background_color="#f6f8fd",
        zoomable=True,
        text_select=True,
    )
    api._set_title = window.set_title
    ok = threading.Event()

    def check():
        try:
            for _ in range(80):
                if window.evaluate_js("document.body.dataset.ready === 'true'"):
                    break
                threading.Event().wait(0.15)
            window.run_js("""
                (async () => {
                    const api=window.pywebview.api
                    const doc = await api.documents('')
                    const content=await api.read(doc.files[0].key)
                    if (!content.includes('PWM')) return
                    document.querySelector('[data-act="library"]').click()
                })()
            """)
            for _ in range(60):
                if window.evaluate_js(
                    "document.querySelectorAll('article .katex').length === 2 && !!document.querySelector('[data-act=jump]')"
                ):
                    ok.set()
                    break
                threading.Event().wait(0.15)
        finally:
            window.destroy()

    def on_close():
        if api._busy():
            return window.create_confirmation_dialog(
                "Knowledge" if api._cfg.get("language") == "en" else "知识库",
                "A request is running. Exit and lose unsaved changes?"
                if api._cfg.get("language") == "en"
                else "正在请求模型，退出会丢失未保存的内容。确定退出吗？",
            )

    if testing:
        api._cfg["output_dir"] = str(data / "docs")
        from core.storage import Library

        api._library = Library(data / "docs")
        api.export(
            [
                {"content": "PWM"},
                {"content": r"周期 \(T\)" + "\n\n" + r"\[f=\frac{1}{T}\]"},
            ],
            "latest",
            "md",
            "",
        )
        window.events.loaded += check
    else:
        window.events.closing += on_close
    webview.start(
        gui="edgechromium",
        private_mode=True,
        icon=str(root / "assets" / "knowledge_base.ico"),
    )
    if testing and not ok.is_set():
        raise SystemExit(1)


if __name__ == "__main__":
    if "--ui-self-test" in sys.argv:
        with tempfile.TemporaryDirectory() as folder:
            run(Path(folder), True)
    else:
        run(app_data_dir())
