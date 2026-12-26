import test from "node:test";
import assert from "node:assert/strict";
import { querySlot } from "../ui/queries.js";

test("only the request currently owned by this UI is canceled, even if old work finishes late", async () => {
  const calls = [],
    stopped = [];
  const bridge = {
    documents: (q, id) =>
      new Promise((resolve) => calls.push({ q, id, resolve })),
    cancel_search: (id) => stopped.push(id),
  };
  const latest = querySlot(bridge),
    other = querySlot(bridge);
  const old = latest.run("documents", "old");
  const independent = other.run("documents", "other");
  const next = latest.run("documents", "new");
  assert.deepEqual(stopped, [calls[0].id]);
  calls[0].resolve("stale");
  await old;
  latest.cancel();
  assert.deepEqual(stopped, [calls[0].id, calls[2].id]);
  calls[2].resolve(null);
  await next;
  calls[1].resolve("unaffected");
  assert.equal(await independent, "unaffected");
  other.cancel();
  assert.equal(stopped.length, 2);
});

test("early rejection frees the token and an older bridge can omit cancellation", async () => {
  const lookup = querySlot({ documents: () => Promise.reject(Error("test")) });
  await assert.rejects(lookup.run("documents"), /test/);
  lookup.cancel();
});
