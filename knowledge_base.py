"""Windows desktop entry point."""

import sys
import tempfile
import threading
from contextlib import contextmanager
from pathlib import Path

import webview

from core.service import Desktop
from core.storage import app_data_dir


@contextmanager
def webview_profile():
    """Use a private, single-use folder. WebView2 can release files after close."""
    profile = tempfile.TemporaryDirectory(prefix="KnowledgeCool-webview-")
    try:
        yield profile.name
    finally:
        # pywebview removes its profile before returning. On Windows that may
        # race a browser subprocess. Retry only our own TemporaryDirectory.
        for delay in (0, 0.08, 0.2, 0.45, 0.8, 1.5):
            if delay:
                threading.Event().wait(delay)
            try:
                profile.cleanup()
                break
            except OSError:
                continue


def run(data, testing=False):
    root = Path(__file__).resolve().parent

    def choose():
        result = window.create_file_dialog(webview.FileDialog.FOLDER)
        return result[0] if result else None

    def choose_map(folder):
        from core.storage import now_stamp

        if testing:
            return data / "test-map.png"
        selected = window.create_file_dialog(
            webview.FileDialog.SAVE,
            directory=str(folder),
            save_filename=f"KnowledgeCool_{now_stamp()}.png",
            file_types=("PNG (*.png)",),
        )
        return selected[0] if selected else None

    def choose_archive(action, folder):
        from core.storage import now_stamp

        if testing:
            return data / "test-library.zip"
        saving = action == "create"
        selected = window.create_file_dialog(
            webview.FileDialog.SAVE if saving else webview.FileDialog.OPEN,
            directory=str(folder.parent),
            save_filename=f"KnowledgeCool_{now_stamp()}.zip" if saving else "",
            file_types=("KnowledgeCool ZIP (*.zip)",),
            allow_multiple=False,
        )
        return selected[0] if selected else None

    def choose_report(folder):
        from core.storage import now_stamp

        if testing:
            return data / "usage.csv"
        selected = window.create_file_dialog(
            webview.FileDialog.SAVE,
            directory=str(folder.parent),
            save_filename=f"KnowledgeCool_usage_{now_stamp()}.csv",
            file_types=("CSV (*.csv)",),
        )
        return selected[0] if selected else None

    api = Desktop(data, choose, choose_map, choose_archive, choose_report)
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
        def until(condition):
            for _ in range(80):
                if window.evaluate_js(condition):
                    return
                threading.Event().wait(0.12)
            raise RuntimeError(f"Desktop self-test timed out: {condition}")

        try:
            until("document.body.dataset.ready === 'true'")
            window.run_js("document.querySelector('[data-act=library]').click()")
            until("!!document.querySelector('[data-act=doc][data-val^=PWM]')")
            window.run_js(
                "document.querySelector('[data-act=doc][data-val^=PWM]').click()"
            )
            until(
                "document.querySelectorAll('article .katex').length === 2 && !!document.querySelector('[data-act=jump]')"
            )
            window.run_js("document.querySelector('article .noteLink').click()")
            until("document.querySelector('article h1')?.textContent === 'LED'")
            window.run_js("document.querySelector('[data-act=graph]').click()")
            until("document.querySelector('#map')?.dataset.layout === 'ready'")
            until("document.querySelector('.mapStatus')?.innerText.includes('2 ')")
            window.run_js("document.querySelector('[data-act=mapExport]').click()")
            until(
                "document.querySelector('#toast')?.textContent.includes('test-map.png')"
            )
            if not (data / "test-map.png").read_bytes().startswith(b"\x89PNG"):
                raise RuntimeError("Invalid graph image")
            window.run_js("document.querySelector('[data-act=exampleNotes]').click()")
            until("document.querySelector('dialog')?.open")
            window.run_js("document.querySelector('dialog footer .primary').click()")
            until("document.querySelector('article h1')?.innerText.includes('一盏灯')")
            window.run_js("document.querySelector('article .noteLink').click()")
            until(
                "document.querySelector('.readerBar strong')?.title==='电子入门/信号/PWM.md'"
            )
            if len(api.documents("")["files"]) != 10:
                raise RuntimeError("Missing bundled example notes")
            window.run_js("document.querySelector('[data-act=console]').click()")
            until("!!document.querySelector('#recentUsage .empty')")
            window.run_js("""
                document.querySelector('[data-act=home]').click()
                document.querySelector('[data-act=pin]').click()
                document.querySelector('dialog footer .primary').click()
            """)
            until(
                "!!document.querySelector('.pinned') && !document.querySelector('dialog').open"
            )
            window.run_js("""
                const draft=document.getElementById('draft')
                draft.value='PWM · 退出前的最后一个字'
                draft.dispatchEvent(new Event('input', { bubbles: true }))
            """)
            ok.set()
        finally:
            window.destroy()

    # The native closing callback runs on the UI thread. Let it return before
    # asking WebView2 to flush debounced drafts or we deadlock on Invoke().
    closing, approved = threading.Event(), threading.Event()

    def finish_close():
        result = []
        done = threading.Event()

        def received(value):
            result.append(value)
            done.set()

        def request_flush():
            try:
                window.evaluate_js(
                    "window.prepareExit ? window.prepareExit() : Promise.resolve('ready')",
                    callback=received,
                )
            except (OSError, RuntimeError, webview.WebViewException):
                done.set()

        try:
            threading.Thread(target=request_flush, daemon=True).start()
            done.wait(6)
            status = result[0] if result else "failed"
            if testing and status != "ready":
                ok.clear()
                approved.set()
                window.destroy()
                return
            if status == "saving":
                return
            english = api._cfg.get("language") == "en"
            prompts = {
                "editing": (
                    "笔记还有未保存的更改。放弃更改并退出吗？",
                    "Discard unsaved note edits and exit?",
                ),
                "busy": (
                    "有请求正在进行。停止后退出吗？已发送的请求可能仍会计费。",
                    "Stop running requests and exit? Submitted requests may still be billed.",
                ),
                "temporary": (
                    "还有未保存的会话内容，退出后会清除。要继续退出吗？\n\n选择「否」返回，可导出或常驻会话。中断的回答片段仅能手动复制。",
                    "Unsaved chat content will be lost. Exit anyway?\n\nChoose No to export or pin a chat. Copy incomplete replies manually.",
                ),
                "failed": (
                    "未能确认草稿已保存。仍要退出吗？",
                    "Could not confirm your drafts were saved. Exit anyway?",
                ),
            }
            messages = []
            if status not in ("ready", "busy", "editing", "temporary"):
                status = "failed"
            if status in prompts:
                messages.append(prompts[status][english])
            if api._busy() and status != "busy":
                messages.append(prompts["busy"][english])
            if messages and not window.create_confirmation_dialog(
                "Knowledge" if english else "知识库", "\n".join(messages)
            ):
                return
            approved.set()
            api._shutdown()
            window.destroy()
        finally:
            closing.clear()

    def on_close():
        if approved.is_set():
            return True
        if not closing.is_set():
            closing.set()
            threading.Thread(target=finish_close, daemon=True).start()
        return False

    if testing:
        api._cfg["output_dir"] = str(data / "docs")
        from core.storage import Library

        api._library = Library(data / "docs")
        api.save_note("", "LED", "", "# LED\n\n[[PWM]]", "")
        api.export(
            [
                {"content": "PWM"},
                {
                    "content": r"周期 \(T\)"
                    + "\n\n"
                    + r"\[f=\frac{1}{T}\]"
                    + "\n\n[[LED]]"
                },
            ],
            "latest",
            "md",
            "",
        )
        window.events.loaded += check
    window.events.closing += on_close
    with webview_profile() as browser_data:
        webview.start(
            gui="edgechromium",
            storage_path=browser_data,
            private_mode=True,
            icon=str(root / "assets" / "knowledge_base.ico"),
        )
    if testing and (
        not ok.is_set()
        or not approved.is_set()
        or Path(browser_data).exists()
        or not api.pins()
        or api.pins()[0].get("draft") != "PWM · 退出前的最后一个字"
    ):
        raise SystemExit(1)


if __name__ == "__main__":
    if "--ui-self-test" in sys.argv:
        with tempfile.TemporaryDirectory() as folder:
            run(Path(folder), True)
    else:
        run(app_data_dir())
