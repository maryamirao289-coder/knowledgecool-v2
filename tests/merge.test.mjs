import test from "node:test";
import assert from "node:assert/strict";
import { mergePlan, mergedText } from "../ui/merge.js";

const all = (parts, pick) => mergedText(parts.map((p) => ({ ...p, pick })));
test("non-overlapping edits can be combined, with LF normalization", () => {
  const base = "# PID\r\n\r\n比例\r\n\r\n积分\r\n\r\n微分\r\n";
  const draft = base.replace("比例", "P 项").replace("微分", "D 项");
  const disk = base.replace("积分", "I 项").replace("PID", "控制器");
  const plan = mergePlan(base, draft, disk);
  assert.equal(mergedText(plan), "# 控制器\n\nP 项\n\nI 项\n\nD 项\n");
  assert.equal(all(plan, "mine"), draft.replaceAll("\r", ""));
  assert.equal(all(plan, "disk"), disk.replaceAll("\r", ""));
});
test("different changes in the same place need an explicit choice", () => {
  const text = "开始\nA\nB\nC\n\n尾声";
  for (const [a, b] of [
    [text.replace("B", "B1"), text.replace("B", "B2")],
    [text.replace("A\nB", "A1"), text.replace("B\nC", "C2")],
    [text + "\n1", text + "\n2"],
    ["头一\n" + text, "头二\n" + text],
    [text.replace("B\n", ""), text.replace("B", "XX")],
    ["", text.replace("A", "其他")],
  ]) {
    const plan = mergePlan(text, a, b);
    assert.equal(mergedText(plan), null);
    assert.equal(all(plan, "mine"), a);
    assert.equal(all(plan, "disk"), b);
  }
  assert.equal(mergedText(mergePlan(text, "", "")), "");
  assert.equal(mergedText(mergePlan(text, "第一版", "第一版")), "第一版");
});
test("choosing only one side always gives back the exact text including empty lines", () => {
  let state = 219389,
    next = (n) => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) % n;
  const value = () =>
    ["", "a", "a", "", "x", "控制", "⚡️", "  ", "A " + next(12)][next(9)];
  for (let i = 0; i < 2000; i++) {
    const orig = Array.from({ length: next(20) + 1 }, value);
    const change = () => {
      const copy = [...orig];
      for (let j = 0; j <= i % 4; j++)
        copy.splice(
          next(copy.length + 1),
          next(5),
          ...Array.from({ length: next(4) }, value),
        );
      return copy.join("\n");
    };
    const a = change(),
      b = change(),
      base = orig.join("\n"),
      plan = mergePlan(base, a, b);
    assert.equal(all(plan, "mine"), a);
    assert.equal(all(plan, "disk"), b);
    assert.equal(mergedText(mergePlan(base, a, base)), a);
    assert.equal(mergedText(mergePlan(base, a, a)), a);
  }
});
test("large repeated notes do not create an unbounded number of controls", () => {
  const base = Array.from({ length: 50000 }, (_, i) => i + " 项\n").join("");
  const local = base.replaceAll("7 项", "7 做题");
  const saved = base.replaceAll("3 项", "3 已查阅");
  const plan = mergePlan(base, local, saved);
  assert.ok(plan.length < 8);
  assert.equal(mergedText(plan), null);
  assert.equal(all(plan, "mine"), local);
  assert.equal(all(plan, "disk"), saved);
});
