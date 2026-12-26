import test from "node:test";
import assert from "node:assert/strict";
import { matches, visit, moveRecent, resetRecent } from "../ui/lookup.js";
const notes = [
  { key: "雷达/PID.md", mtime: 1 },
  { key: "示例/PID 整定.txt", mtime: 2 },
  { key: "示例/调试.md", tags: ["PID", "IIR"], mtime: 4, favorite: true },
];
const keys = (q, favorites = false) =>
  matches(notes, q, favorites).map((x) => x.file.key);
test("quick open prioritizes exact names and supports path and tag narrowing", () => {
  assert.deepEqual(
    keys("ＰＩＤ"),
    notes.map((f) => f.key),
  );
  assert.deepEqual(keys("#pid"), [notes[2].key]);
  assert.deepEqual(keys("示例 #IIR"), [notes[2].key]);
  assert.deepEqual(keys("整定", true), []);
  assert.deepEqual(keys("", true), [notes[2].key]);
});
test("recent entries follow moves and stay inside the current library", () => {
  visit("old.md");
  moveRecent(new Map([["old.md", notes[0].key]]));
  assert.equal(keys("")[0], notes[0].key);
  visit(notes[1].key);
  assert.equal(keys("")[0], notes[1].key);
  moveRecent(new Map([[notes[1].key, ""]]));
  assert.equal(keys("")[0], notes[0].key);
  resetRecent();
  assert.equal(keys("")[0], notes[2].key);
});
