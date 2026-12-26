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
def webview_profile(testing=False):
    """Use a private, single-use folder. WebView2 can release files after close."""
    profile = tempfile.TemporaryDirectory(prefix="KnowledgeCool-webview-")
    try:
        yield profile.name
    finally:
        # pywebview removes its profile before returning. On Windows that may
        # race a browser subprocess. Retry only our own TemporaryDirectory.
        # Some Windows installs keep Crashpad handles open even after the
        # browser itself exits. Give release validation a longer grace period.
        retries = (0, 0.08, 0.2, 0.45, 0.8, 1.5) + (2,) * (60 if testing else 4)
        for delay in retries:
            if delay:
                threading.Event().wait(delay)
            try:
                profile.cleanup()
                break
            except OSError as error:
                if testing and sys.stdout is not None and not delay:
                    print("Self-test retrying cleanup", error, flush=True)
                continue


_EXIT_NOTICES = {
    "editing": (
        "还有未保存的编辑，退出会放弃这些更改。",
        "Unsaved edits will be discarded.",
    ),
    "busy": (
        "生成中的请求将中止。已发出的请求可能仍会计费。",
        "Active requests will stop. Submitted requests may still be billed.",
    ),
    "temporary": (
        "退出会清除未保存的会话内容。可先导出或常驻会话，中断的片段请手动复制。",
        "Unsaved chat content will be lost. Export or pin chats first and copy any interrupted replies manually.",
    ),
    "failed": (
        "未能确认所有草稿都已保存。",
        "Some drafts may not have been saved.",
    ),
}


def exit_prompt(status, busy=False, english=False):
    """Combine simultaneous risks into a single, explicit native decision."""
    flags = set(status.split("|")) if isinstance(status, str) else {"failed"}
    if flags - (_EXIT_NOTICES.keys() | {"ready"}):
        flags.add("failed")
    if busy:
        flags.add("busy")
    notices = [
        pair[int(english)] for key, pair in _EXIT_NOTICES.items() if key in flags
    ]
    if not notices:
        return ""
    return "\n\n".join(notices + ["Exit anyway?" if english else "仍要退出吗？"])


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
        # WebView2 can defer loading a hidden window. Run the isolated
        # self-test off-screen without taking keyboard focus.
        x=-5000 if testing else None,
        y=-5000 if testing else None,
        focus=not testing,
        background_color="#f6f8fd",
        zoomable=True,
        text_select=True,
    )
    api._set_title = window.set_title
    ok = threading.Event()

    def check():
        def until(condition):
            if sys.stdout is not None:
                print("Self-test waiting for", condition, flush=True)
            for _ in range(80):
                if window.evaluate_js(condition):
                    return
                threading.Event().wait(0.12)
            raise RuntimeError(f"Desktop self-test timed out: {condition}")

        def click(action):
            window.run_js(f"document.querySelector('[data-act={action}]').click()")

        try:
            until("document.body.dataset.ready === 'true'")
            click("library")
            until("!!document.querySelector('[data-act=doc][data-val^=PWM]')")
            window.run_js(
                "document.querySelector('[data-act=doc][data-val^=PWM]').click()"
            )
            until(
                "document.querySelectorAll('article .katex').length === 2 && !!document.querySelector('[data-act=jump]')"
            )
            click("noteCard")
            until("!!document.querySelector('#cardBack')")
            window.run_js("document.querySelector('dialog footer .primary').click()")
            until("!document.querySelector('dialog').open")
            click("study")
            until("!!document.querySelector('#studyFront')")
            click("showBack")
            until("document.querySelectorAll('#studyBack .katex').length === 2")
            click("gradeCard")
            until("!!document.querySelector('[data-act=undoGrade]')")
            click("undoGrade")
            until("document.querySelectorAll('#studyBack .katex').length === 2")
            click("cardSource")
            until("!!document.querySelector('article .noteLink')")
            window.run_js("document.querySelector('article .noteLink').click()")
            until("document.querySelector('article h1')?.textContent === 'LED'")
            click("graph")
            until("document.querySelector('#map')?.dataset.layout === 'ready'")
            until("document.querySelector('.mapStatus')?.innerText.includes('2 ')")
            window.run_js("""
                const color = document.getElementById("colorNotes")
                color.value = "folder"
                color.dispatchEvent(new Event("change", { bubbles: true }))
            """)
            until("!!document.querySelector('.groupLegend button')")
            click("mapExport")
            until(
                "document.querySelector('#toast')?.textContent.includes('test-map.png')"
            )
            if not (data / "test-map.png").read_bytes().startswith(b"\x89PNG"):
                raise RuntimeError("Invalid graph image")
            click("exampleNotes")
            until("document.querySelector('dialog')?.open")
            window.run_js("document.querySelector('dialog footer .primary').click()")
            until("document.querySelector('article h1')?.innerText.includes('一盏灯')")
            window.run_js("document.querySelector('article .noteLink').click()")
            until(
                "document.querySelector('.readerBar strong')?.title==='电子入门/信号/PWM.md'"
            )
            if len(api.documents("")["files"]) != 10:
                raise RuntimeError("Missing bundled example notes")
            click("backup")
            until("document.querySelector('#archiveInfo strong')?.innerText === '10'")
            click("createZip")
            until("!!document.querySelector('#backupPanel .archiveSuccess')")
            backup = api.backup("inspect")
            if backup["count"] != 10 or backup["cards"] != 1:
                raise RuntimeError("Backup does not contain the test notes and card")
            window.run_js("document.getElementById('back').click()")
            until("!document.querySelector('dialog').open")
            click("console")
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
                const beforeArchive = document.getElementById('draft')
                beforeArchive.value='PWM · 归档草稿'
                beforeArchive.dispatchEvent(new Event('input', { bubbles: true }))
                document.querySelector('.current [data-act=close]').click()
                document.querySelector('dialog footer .primary').click()
            """)
            until(
                "!document.querySelector('dialog').open && !document.querySelector('.pinned')"
            )
            click("archiveChats")
            until("!!document.querySelector('#archiveRows .archiveRow')")
            window.run_js("document.querySelector('dialog footer .primary').click()")
            until(
                "document.getElementById('draft')?.value==='PWM · 归档草稿' && !document.querySelector('dialog').open"
            )
            if api.archived_chats()["items"] or len(api.pins()) != 1:
                raise RuntimeError("Restoring an archive left a duplicate")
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
                    "window.prepareExit ? window.prepareExit(true) : Promise.resolve('ready')",
                    callback=received,
                )
            except (OSError, RuntimeError, webview.WebViewException):
                done.set()

        try:
            threading.Thread(target=request_flush, daemon=True).start()
            done.wait(6)
            status = result[0] if result else "failed"
            if testing and sys.stdout is not None:
                print("Self-test close", status, flush=True)
            if testing and status != "ready":
                ok.clear()
                approved.set()
                window.destroy()
                return
            if status == "saving":
                return
            english = api._cfg.get("language") == "en"
            prompt = exit_prompt(status, api._busy(), english)
            if prompt and not window.create_confirmation_dialog(
                "Knowledge" if english else "知识库", prompt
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
    with webview_profile(testing) as browser_data:
        webview.start(
            gui="edgechromium",
            storage_path=browser_data,
            private_mode=True,
            icon=str(root / "assets" / "knowledge_base.ico"),
        )
    if testing:
        pins = api.pins()
        checks = {
            "workflows": ok.is_set(),
            "exit": approved.is_set(),
            "last_pin": bool(
                pins and pins[0].get("draft") == "PWM · 退出前的最后一个字"
            ),
            "profile_cleanup": not Path(browser_data).exists(),
        }
        if sys.stdout is not None:
            print("Native checks", checks, flush=True)
        if not all(checks.values()):
            raise SystemExit(1)


if __name__ == "__main__":
    if "--ui-self-test" in sys.argv:
        with tempfile.TemporaryDirectory() as folder:
            run(Path(folder), True)
    else:
        run(app_data_dir())
