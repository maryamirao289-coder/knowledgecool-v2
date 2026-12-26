"""Failure isolation and cache coherence. No real settings or credentials."""

import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from core.graph import MAX_INDEX_BYTES
from core.service import Desktop
from core.storage import Library, write_json


class ResilienceTests(unittest.TestCase):
    def test_exit_prompt_combines_and_deduplicates_warnings(self):
        from knowledge_base import exit_prompt

        self.assertEqual(exit_prompt("ready"), "")
        message = exit_prompt("temporary|editing|busy", True)
        for word in ("未保存的编辑", "计费", "手动复制", "仍要退出吗"):
            self.assertEqual(message.count(word), 1)
        self.assertIn("billed", exit_prompt("ready", True, True))
        self.assertIn("drafts", exit_prompt("unknown", False, True))
        self.assertIn("未能确认", exit_prompt(None))

    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.docs = self.root / "notes"
        self.config = self.root / "config.json"
        write_json(self.config, {"output_dir": str(self.docs)})
        self.service = Desktop(self.root, lambda: None)

    def test_bad_pinned_session_and_wallpaper_are_not_fatal(self):
        uid = str(uuid4())
        self.service.pin(uid, {"uid": uid, "draft": "完整草稿", "items": []})
        bad = self.root / "pinned" / (str(uuid4()) + ".json")
        bad.write_text("{")
        self.assertEqual(self.service.pins()[0]["draft"], "完整草稿")
        self.assertEqual(bad.read_text(), "{")
        write_json(bad, {"uid": bad.stem, "index": 2, "items": [{}]})
        self.assertEqual(len(self.service.pins()), 1)
        for changes in (
            {"mode": "broken"},
            {"prompt": 42},
            {"items": [{"question": "hello", "summary": {}}]},
        ):
            write_json(bad, {"uid": bad.stem, **changes})
            self.assertEqual(len(self.service.pins()), 1)
        (self.root / "wallpaper.json").write_text("[]")
        self.assertEqual(self.service.wallpaper(None), "")
        self.assertEqual(len(self.service.warnings()), 2)

    def test_webview_scratch_retries_after_lock_and_ignores_other_files(self):
        from knowledge_base import webview_profile

        cleanup = TemporaryDirectory.cleanup
        attempts = []

        def locked(folder):
            attempts.append(folder.name)
            if len(attempts) == 1:
                raise PermissionError("browser is closing")
            cleanup(folder)

        with patch.object(TemporaryDirectory, "cleanup", locked):
            with webview_profile() as path:
                (Path(path) / "cache").write_text("temporary")
            self.assertFalse(Path(path).exists())
        self.assertEqual(attempts, [path, path])
        self.assertTrue(self.config.exists())

    def test_malformed_config_is_preserved_before_user_save(self):
        for raw in ("{", '{"api_profiles":[{}]}', '{"custom_prompts":5}'):
            self.config.write_text(raw)
            service = Desktop(self.root, lambda: None)
            self.assertTrue(service.warnings())
            self.assertEqual(self.config.read_text(), raw)
            service.configure({"theme": "深色"})
            self.assertIn(
                raw, [p.read_text() for p in self.root.glob("config.original-*.json")]
            )
            self.assertEqual(
                json.loads(self.config.read_text(encoding="utf-8"))["theme"], "深色"
            )

    def test_broken_metadata_read_only_fallback(self):
        note = self.service.save_note("", "sample", "", "contents", "")
        path = self.docs / ".knowledge_base_meta.json"
        write_json(path, {"documents": {"sample.md": {"tags": 42}}})
        response = self.service.documents("contents")
        self.assertTrue(response["warning"])
        self.assertEqual(response["files"][0]["key"], note)
        target = self.service.save_note("", "second", "", "[[sample]]", "")
        graph = self.service.graph()
        self.assertTrue(graph["warning"])
        self.assertEqual(self.service.reference(target, "sample", True)["key"], note)
        self.assertEqual(graph["edges"][0]["to"], note)
        with self.assertRaises(ValueError):
            self.service.change("tags", [note], "won't overwrite")
        self.assertEqual(self.service.read(note), "contents")
        self.assertIn("42", path.read_text())
        write_json(path, {"documents": {}})
        self.assertNotIn("warning", self.service.graph())

    def test_forced_search_updates_same_time_same_size(self):
        note = self.service.save_note("", "sample", "", "PWM", "")
        path = self.docs / note
        self.assertEqual(self.service.documents("pwm")["files"][0]["excerpt"], "PWM")
        st = path.stat()
        path.write_text("LED")
        os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))
        self.assertEqual(self.service.documents("pwm", True)["files"], [])
        self.assertEqual(self.service.documents("led")["files"][0]["excerpt"], "LED")
        path.unlink()
        self.service.documents("")
        self.assertEqual(self.service._library._cached_size, 0)

    def test_graph_search_cache_does_not_mix_truncation(self):
        key = self.service.save_note(
            "", "huge", "", "A" * MAX_INDEX_BYTES + "\n[[next]]", ""
        )
        self.service.save_note("", "next", "", "OK", "")
        for library in (self.service._library, Library(self.docs)):
            if library is not self.service._library:
                library.scan("[[next]]")
            self.assertEqual(library.graph()["edges"], [])
            self.assertEqual(library.scan("[[next]]")["files"][0]["key"], key)
            self.assertEqual(library.graph(True)["edges"], [])

    def test_editor_changes_win_over_autosave(self):
        messages = [{"content": "PWM"}, {"content": "value"}]
        key = self.service.export(messages, "full", "md", "handle")
        self.service.save_note(
            key, "", "", "manual", self.service.note(key)["revision"]
        )
        self.assertNotEqual(self.service.export(messages, "full", "md", "handle"), key)
        self.assertEqual(self.service.read(key), "manual")

    def test_external_created_reference_picked_up(self):
        key = self.service.save_note("", "first", "", "[[new]]", "")
        self.assertEqual(self.service.reference(key, "new", True)["key"], "")
        (self.docs / "new.md").write_text("created elsewhere")
        self.assertEqual(self.service.reference(key, "new", True)["key"], "new.md")

    def test_pinned_autosave_resumes_with_revision_check(self):
        uid = str(uuid4())
        handle = str(uuid4())
        messages = [
            {"role": "user", "content": "PWM"},
            {"role": "assistant", "content": "123"},
        ]
        key = self.service.export(messages, "full", "md", handle)
        state = {
            "uid": uid,
            "items": [{"question": "PWM", "messages": messages, "handle": handle}],
        }
        self.service.pin(uid, state)
        again = Desktop(self.root, lambda: None)
        self.assertEqual(again.pins()[0], state)
        self.assertEqual(again.export(messages, "full", "md", handle), key)
        new_key = again.change("rename", [key], "renamed")
        again.pin(uid, state)
        latest = Desktop(self.root, lambda: None)
        latest.pins()
        self.assertEqual(latest.export(messages, "full", "md", handle), new_key)
        path = self.docs / new_key
        st = path.stat()
        path.write_bytes(path.read_bytes().replace(b"123", b"abc"))
        os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))
        self.assertNotEqual(latest.export(messages, "full", "md", handle), new_key)
        self.assertIn("abc", latest.read(new_key))

    def test_deleted_auto_filename_is_never_recreated_in_missing_folder(self):
        handle = str(uuid4())
        messages = [{"content": "PWM"}, {"content": "123"}]
        key = self.service.export(messages, "full", "md", handle)
        self.service.change("mkdir", [""], "folder")
        new_key = self.service.change("move", [key], "folder")
        (self.docs / new_key).unlink()
        (self.docs / "folder").rmdir()
        self.assertNotEqual(
            self.service.export(messages, "full", "md", handle), new_key
        )
        self.assertFalse((self.docs / "folder").exists())

    def test_same_root_preserves_auto_save_handle(self):
        messages = [{"content": "PID"}, {"content": "one"}]
        key = self.service.export(messages, "full", "md", "handle")
        self.service._choose = lambda: str(self.docs)
        self.service.directory(True)
        messages.append({"content": "follow-up"})
        self.assertEqual(self.service.export(messages, "full", "md", "handle"), key)
        self.assertIn("follow-up", self.service.read(key))

    def test_pinned_links_cannot_cross_libraries_even_after_early_exit(self):
        uid, handle = str(uuid4()), str(uuid4())
        messages = [
            {"role": "user", "content": "PWM"},
            {"role": "assistant", "content": "one"},
        ]
        key = self.service.export(messages, "full", "md", handle)
        item = {
            "question": "PWM",
            "messages": messages,
            "file": key,
            "autoFile": key,
            "savedFile": key,
            "savedTurns": 2,
            "handle": handle,
            "summaryFile": key,
        }
        self.service.pin(uid, {"uid": uid, "items": [item]})
        # The user chose another folder. Simulate exit before JS updates any pin.
        other = self.root / "alternate"
        other.mkdir()
        (other / key).write_text("different", encoding="utf8")
        self.service._choose = lambda: str(other)
        self.service.directory(True)
        restarted = Desktop(self.root, lambda: None)
        pin = restarted.pins()[0]["items"][0]
        self.assertEqual(pin["messages"], messages)
        for field in ("file", "autoFile", "summaryFile", "savedFile", "savedTurns"):
            self.assertFalse(pin.get(field))
        self.assertNotEqual(restarted.export(messages, "full", "md", handle), key)
        self.assertEqual(restarted.read(key), "different")

    def test_missing_export_is_not_marked_saved_in_restored_chat(self):
        uid = str(uuid4())
        self.service.pin(
            uid,
            {
                "uid": uid,
                "items": [
                    {
                        "question": "draft",
                        "file": "deleted.md",
                        "savedFile": "deleted.md",
                        "savedTurns": 2,
                    }
                ],
            },
        )
        restored = self.service.pins()[0]["items"][0]
        self.assertFalse(restored.get("file"))
        self.assertFalse(restored.get("savedFile"))
        self.assertFalse(restored.get("savedTurns"))

    def test_config_and_pins_not_retargeted_by_directory_alias(self):
        self.docs.mkdir()
        key = self.service.export(
            [{"content": "PID"}, {"content": "A"}], "full", "md", "h"
        )
        self.service._choose = lambda: str(self.docs) + os.sep
        self.assertEqual(self.service.directory(True)["output_dir"], str(self.docs))
        self.assertEqual(self.service._library.remember("h")["key"], key)

    def test_bad_folder_and_old_alias_do_not_break_startup_or_graph(self):
        write_json(self.config, {"output_dir": "bad\0path"})
        self.assertTrue(Desktop(self.root, lambda: None).warnings())
        key = self.service.save_note("", "sheet", "", "# LED", "")
        write_json(
            self.docs / ".knowledge_base_meta.json",
            {"documents": {key: {"previous": ["", "/", "prior.md"]}}},
        )
        self.assertEqual(len(self.service.graph()["files"]), 1)
        self.assertEqual(self.service.reference(key, "prior", True)["key"], key)

    def test_failed_config_write_does_not_mutate_application(self):
        before = self.service.config()
        with (
            patch("core.service.write_json", side_effect=PermissionError),
            self.assertRaises(PermissionError),
        ):
            self.service.configure({"theme": "深色"})
        self.assertEqual(self.service.config(), before)
