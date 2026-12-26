import test from "node:test";
import assert from "node:assert/strict";
import {
  workspace,
  thread,
  active,
  searchChats,
  buildBranch,
} from "../ui/branches.js";
function sample() {
  const item = {
    ...thread("MOSFET"),
    file: "out.md",
    autoFile: "auto.md",
    savedTurns: 6,
    summary: "old summary",
    usage: 350,
    hidden: "secret",
  };
  item.messages = [
    "MOSFET",
    "栅极电容",
    "参数",
    "Ciss",
    "条件",
    "米勒平台",
  ].map((content, i) => ({ role: i % 2 ? "assistant" : "user", content }));
  return {
    ...workspace(),
    profile: "Custom",
    manual: false,
    mode: "description",
    save: true,
    pinned: true,
    items: [item],
    sources: [{ key: "PWM.md", text: "1200kHz" }],
  };
}
test("branch retains only selected turns with fresh export handles and isolated excerpts", () => {
  const original = sample();
  const branch = buildBranch(original, active(original), 3, false, "分支");
  assert.equal(branch.profile, "Custom");
  assert.ok(branch.manual);
  assert.ok(!branch.pinned && !branch.save);
  assert.notEqual(branch.uid, original.uid);
  const t = active(branch);
  assert.notEqual(t.handle, active(original).handle);
  assert.equal(t.messages.length, 4);
  assert.equal(t.usage, 0);
  for (const prop of ["summary", "file", "savedTurns", "autoFile", "hidden"])
    assert.equal(t[prop], undefined);
  assert.notEqual(t.messages[0], active(original).messages[0]);
  branch.sources[0].text = "new";
  assert.equal(original.sources[0].text, "1200kHz");
  assert.throws(() => buildBranch(original, active(original), 4, true, "x"));
});
test("revising the first question keeps one image but starts without a new answer", () => {
  const s = sample();
  Object.assign(s, {
    mode: "vision",
    image: "http-mock",
    sources: [],
    compress: true,
  });
  const c = buildBranch(s, active(s), 1, true, "");
  assert.equal(c.draft, "MOSFET");
  assert.equal(c.items.length, 0);
  assert.equal(c.image, s.image);
  assert.equal(c.compress, false);
  Object.assign(s, { mode: "custom", prompt: "my own prompt" });
  const revised = buildBranch(s, active(s), 3, true, "");
  assert.equal(active(revised).draft, "参数");
  assert.equal(revised.prompt, s.prompt);
  assert.equal(active(revised).messages.length, 2);
  assert.equal(active(s).messages.length, 6);
});
test("literal chat search identifies the batch item and excludes local references", () => {
  const s = sample();
  s.items.unshift({ ...thread("第一题"), draft: "临时草稿" });
  assert.deepEqual(
    searchChats([s], "CISS").map((h) => [h.index, h.turn, h.part]),
    [[1, 3, "assistant"]],
  );
  assert.equal(searchChats([s], "summary")[0].part, "summary");
  assert.equal(searchChats([s], "临时")[0].part, "follow");
  assert.equal(searchChats([s], "kHz").length, 0);
  assert.equal(searchChats([s], "secret").length, 0);
  assert.equal(searchChats([s], "", 1).length, 1);
  assert.equal(searchChats([s], "[.*$").length, 0);
});
