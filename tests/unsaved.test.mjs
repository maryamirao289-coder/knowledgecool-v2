import test from "node:test";
import assert from "node:assert/strict";
import { hasUnsavedChat, needsExitWarning } from "../ui/unsaved.js";

test("temporary drafts are not silently discarded; pinned chats are flushed separately", () => {
  const empty = { items: [], draft: "  " };
  assert.equal(hasUnsavedChat(empty), false);
  assert.equal(hasUnsavedChat({ ...empty, image: "screenshot" }), true);
  assert.equal(
    hasUnsavedChat({ ...empty, mode: "custom", prompt: "new template" }),
    true,
  );
  assert.equal(
    hasUnsavedChat(
      { ...empty, mode: "custom", prompt: "text", promptName: "a" },
      { a: "text" },
    ),
    false,
  );
  const saved = { ...empty, draft: "PWM", pinned: true };
  assert.equal(needsExitWarning([empty, saved], {}), false);
  assert.equal(
    needsExitWarning(
      [{ ...saved, items: [{ interrupted: "unfinished" }] }],
      {},
    ),
    true,
  );
  const chats = [saved, { ...empty, draft: "PID" }];
  assert.equal(needsExitWarning(chats, {}), true);
  assert.equal(needsExitWarning(chats, { warn_temporary: false }), false);
});

test("a full export covers only the saved rounds of its own question", () => {
  const saved = { messages: [{}, {}], savedFile: "PWM.md", savedTurns: 2 };
  const check = (change) =>
    hasUnsavedChat({ items: [saved, { ...saved, ...change }] });
  assert.equal(check({}), false);
  assert.equal(hasUnsavedChat({ image: "capture", items: [saved] }), true);
  assert.equal(check({ messages: [{}, {}, {}, {}] }), true);
  assert.equal(check({ messages: [] }), true);
  assert.equal(check({ savedFile: "" }), true);
  assert.equal(check({ draft: "follow-up" }), true);
  assert.equal(check({ interrupted: "partial" }), true);
  assert.equal(check({ summary: "successful summary", summaryFile: "" }), true);
  assert.equal(check({ summary: "summary", summaryFile: "summary.md" }), false);
});
