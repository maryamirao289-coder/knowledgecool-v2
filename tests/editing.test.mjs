import assert from "node:assert/strict";
import test from "node:test";
import { formatEdit, findEdits, replaceEdits } from "../ui/editing.js";
const wrap = (text, from, to, type, example = "hint") => {
  const result = formatEdit(text, from, to, type, example);
  const next = text.slice(0, result.from) + result.text + text.slice(result.to);
  return [next, next.slice(result.anchor, result.focus)];
};
test("format, unwrap, line boundaries, nested fences and formula placeholders", () => {
  assert.deepEqual(wrap("PWM 和 LDO", 0, 3, "bold"), ["**PWM** 和 LDO", "PWM"]);
  assert.deepEqual(wrap("**PWM** 和 LDO", 2, 5, "bold"), ["PWM 和 LDO", "PWM"]);
  assert.deepEqual(wrap("a\nb\nc", 0, 4, "bullet"), [
    "- a\n- b\nc",
    "- a\n- b",
  ]);
  assert.deepEqual(wrap("### A", 4, 4, "heading"), ["## A", "## A"]);
  assert.deepEqual(wrap("", 0, 0, "formula", "x"), ["$$\nx\n$$", "x"]);
  const snippet = "a\n\x60\x60\x60\nb";
  assert.deepEqual(wrap(snippet, 0, snippet.length, "block"), [
    "\x60\x60\x60\x60\n" + snippet + "\n\x60\x60\x60\x60",
    snippet,
  ]);
  assert.deepEqual(wrap("ab", 1, 1, "math"), ["a$hint$b", "hint"]);
});
test("locate exact UTF-16 offsets and always treat replacements literally", () => {
  const text = "🌙 LDO.LDO ldo $$$ / \\. 传感器";
  assert.deepEqual(findEdits(text, "ldo"), [3, 7, 11]);
  assert.deepEqual(findEdits(text, "ldo", true), [11]);
  assert.deepEqual(findEdits(text, "."), [6, text.indexOf("\\.") + 1]);
  assert.deepEqual(findEdits(text, ""), []);
  assert.equal(
    replaceEdits(text, "LDO", "$&$1\\frac", true),
    "🌙 $&$1\\frac.$&$1\\frac ldo $$$ / \\. 传感器",
  );
  assert.equal(replaceEdits(text, "$$$", "").includes("$"), false);
});
