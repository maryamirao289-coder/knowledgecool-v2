import test from "node:test";
import assert from "node:assert/strict";
import { mergePositions, remapPositions } from "../ui/positions.js";

test("saved notes stay fixed while new nodes get their own positions", () => {
  const previous = [
    ["a", 10, 15],
    ["b", 250, 15],
    ["dead", 0, 0],
  ];
  const next = [
    ["a", 100, 100],
    ["b", 130, 190],
    ["new", 100, 150],
    ["other", 10, 15],
  ];
  const neighbors = new Map([
    ["a", new Set(["new"])],
    ["b", new Set()],
    ["new", new Set(["a"])],
    ["other", new Set()],
  ]);
  const positions = mergePositions(next, previous, neighbors);
  assert.deepEqual(positions.slice(0, 2), previous.slice(0, 2));
  assert.equal(positions.length, 4);
  assert.equal(new Set(positions.map((p) => p.slice(1).join())).size, 4);
  assert.deepEqual(mergePositions(next, [["dead", 0, 0]], neighbors), next);
  const moved = remapPositions(
    { positions },
    new Map([
      ["a", "renamed"],
      ["b", ""],
    ]),
  );
  assert.deepEqual(moved.positions[0], ["renamed", 10, 15]);
  assert.equal(moved.positions.length, 3);
  assert.equal(moved.explicit, true);
});
