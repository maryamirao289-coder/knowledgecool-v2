import test from "node:test";
import assert from "node:assert/strict";
import { createPinStore, snapshot } from "../ui/pins.js";

function chat() {
  return {
    uid: "a",
    mode: "keyword",
    pinned: true,
    items: [{ question: "PWM", messages: [], draft: "" }],
    draft: "a",
  };
}
test("skips private, transient and duplicate fields on pinned chats", async () => {
  const s = {
    ...chat(),
    prompt: "custom instructions",
    promptName: "old",
    request: "req",
    partial: "text",
    image: "pic",
    error: "reason",
  };
  Object.assign(s.items[0], {
    interrupted: "unfinished",
    graphic: {},
    position: 3,
  });
  assert.equal(
    Object.keys(snapshot(s)).sort().join(","),
    "draft,items,mode,uid",
  );
  assert.deepEqual(Object.keys(snapshot(s).items[0]).sort(), [
    "draft",
    "messages",
    "question",
  ]);
  assert.equal(snapshot({ ...s, mode: "custom" }).prompt, s.prompt);
  s.mode = "vision";
  s.items[0].messages = [{ role: "user", image: "pic", content: "text" }];
  const writes = [];
  const { persist, flushPins } = createPinStore(
    (_, data) => writes.push(data),
    assert.fail,
  );
  await persist(s);
  s.items[0].position = 70;
  await flushPins([s]);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].image, "pic");
  assert.equal("image" in writes[0].items[0].messages[0], false);
  s.items[0].messages = [
    ...s.items[0].messages,
    { role: "assistant", content: "answer" },
  ];
  await persist(s);
  assert.equal(writes[1].items[0].messages.length, 2);
});
test("the last edit wins while another write is in progress", async () => {
  const writes = [],
    s = chat();
  const gate = Promise.withResolvers();
  const { persist, flushPins } = createPinStore(async (_, state) => {
    writes.push(state);
    await gate.promise;
  }, assert.fail);
  persist(s);
  await Promise.resolve();
  for (let i = 0; i < 100; i++) {
    s.items[0].draft = "edit " + i;
    persist(s);
  }
  const closing = flushPins([s]);
  gate.resolve();
  await closing;
  assert.deepEqual(
    writes.map((r) => r.items[0].draft),
    ["", "edit 99"],
  );
});
test("source changes are detected and pending drafts cannot resurrect an unpinned chat", async () => {
  const writes = [],
    s = {
      ...chat(),
      mode: "description",
      sources: [{ key: "C.md", text: "body" }],
    };
  const { persist, remove, flushPins } = createPinStore(
    (_, state) => writes.push(state),
    assert.fail,
  );
  await persist(s);
  s.sources[0].key = "D.md";
  await persist(s);
  s.draft = "last";
  persist(s);
  s.pinned = false;
  await remove(s.uid);
  await flushPins([s]);
  assert.deepEqual(
    writes.map((r) => r?.sources[0].key),
    ["C.md", "D.md", undefined],
  );
});
test("a failed last write is reported to exit checks and can be retried", async () => {
  const s = chat(),
    failures = [];
  let calls = 0;
  const { flushPins } = createPinStore(
    () => {
      if (!calls++) throw Error("locked");
    },
    (e) => failures.push(e.message),
  );
  await assert.rejects(flushPins([s]), /locked/);
  assert.deepEqual(failures, ["locked"]);
  await flushPins([s]);
  assert.equal(calls, 2);
});
