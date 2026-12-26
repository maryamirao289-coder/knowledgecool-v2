"""Local graph view safety and note path reconciliation."""

import math
import unittest
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from core.storage import Library, write_json


class ViewTests(unittest.TestCase):
    def setUp(self):
        t = TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root = Path(t.name)
        self.lib = Library(self.root)
        for name in ["PWM.md", "PID.md"]:
            (self.root / name).write_text("# 私人正文", encoding="utf8")
        self.lib.change("tags", ["PID.md"], "control")
        self.view = {
            "layout": {
                "positions": [
                    ["PWM.md", 1.3, 4],
                    ["PID.md", 8.1, 20],
                    ["tag:control", -8, -3],
                ],
                "width": 1050,
                "height": 624,
                "zoom": 1.75,
                "tx": 24,
                "ty": -98,
                "changed": True,
                "topology": "unneeded",
            },
            "layers": ["manual", "link", "tag"],
            "depth": 2,
            "isolated": False,
            "panel": True,
            "folder": "",
            "focus": "PID.md",
            "selected": "PWM.md",
            "path": {"source": "PWM.md", "target": "PID.md", "explicit": True},
            "message": "not stored",
        }
        self.views = self.lib.graph_views

    def test_legacy_views_keep_node_colors_and_new_modes_round_trip(self):
        self.views("create", "默认", self.view)
        self.assertEqual(self.views("open", "默认")["coloring"], "")
        for mode in ("tag", "folder", "favorite"):
            self.views("replace", "默认", {**self.view, "coloring": mode})
            self.assertEqual(self.views("open", "默认")["coloring"], mode)
        with self.assertRaises(ValueError):
            self.views("replace", "默认", {**self.view, "coloring": "invalid"})

    def test_roundtrip_and_explicit_replace(self):
        self.assertEqual(self.views("list"), [])
        self.views("create", "电机控制", self.view)
        with self.assertRaisesRegex(ValueError, "同名"):
            self.views("create", "电机控制", self.view)
        self.assertEqual(
            Library(self.root).graph_views("open", "电机控制")["layout"]["zoom"], 1.75
        )
        self.assertNotIn("unneeded", self.lib.metadata.read_text(encoding="utf8"))
        self.assertNotIn("not stored", self.lib.metadata.read_text(encoding="utf8"))
        self.assertNotIn("私人正文", self.lib.metadata.read_text(encoding="utf8"))
        self.view["layout"]["zoom"] = 2
        self.views("replace", "电机控制", self.view)
        self.assertEqual(self.views("open", "电机控制")["layout"]["zoom"], 2)
        self.views("remove", "电机控制")
        self.assertEqual(self.views("list"), [])
        self.assertEqual(self.lib.meta()["documents"]["PID.md"]["tags"], ["control"])

    def test_invalid_layout_refused_without_touching_metadata(self):
        earlier = self.lib.metadata.read_bytes()
        for field, values in {
            "width": [0, True, math.inf],
            "zoom": [-1, 0, math.nan, 5],
            "positions": [
                None,
                [],
                [["PID.md", 0]],
                [[{}, 1, 2]],
                [["k", 0, 0], ["k", 0, 0]],
            ],
        }.items():
            for bad in values:
                view = deepcopy(self.view)
                view["layout"][field] = bad
                with self.assertRaises(ValueError):
                    self.views("create", "broken", view)
        self.assertEqual(earlier, self.lib.metadata.read_bytes())

    def test_graph_only_edits_follow_renames_and_deletions(self):
        self.views("create", "local", self.view)
        self.lib.change("rename", ["PID.md"], "PID 整定")
        loaded = self.views("open", "local")
        self.assertEqual(loaded["focus"], "PID 整定.md")
        self.assertEqual(loaded["path"]["target"], "PID 整定.md")
        self.assertIn(["PID 整定.md", 8.1, 20], loaded["layout"]["positions"])
        with patch(
            "core.storage.send_to_recycle_bin", side_effect=lambda p: p.unlink()
        ):
            self.lib.change("delete", ["PWM.md"], "")
        loaded = self.views("open", "local")
        self.assertEqual(loaded["selected"], "")
        self.assertIsNone(loaded["path"])
        self.assertEqual(len(loaded["layout"]["positions"]), 2)

    def test_broken_view_does_not_prevent_note_operations(self):
        meta = self.lib.meta()
        meta["views"] = {"broken": {"layout": 123}}
        write_json(self.lib.metadata, meta)
        with self.assertRaises(ValueError):
            self.views("open", "broken")
        self.lib.change("rename", ["PID.md"], "New")
        self.assertEqual(self.lib.meta()["views"], meta["views"])
        self.assertEqual(len(self.lib.graph()["files"]), 2)


if __name__ == "__main__":
    unittest.main()
