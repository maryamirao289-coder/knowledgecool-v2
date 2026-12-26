import assert from "node:assert/strict";
import test from "node:test";
import { colorGroups, groupKey, groupPalette } from "../ui/groups.js";
const docs = new Map(
  Array.from({ length: 13 }, (_, n) => {
    const id =
      (n === 0 ? "" : n < 3 ? "控制/子目录/" : "设计" + n + "/") +
      "文档" +
      n +
      ".md";
    return [
      id,
      {
        id,
        kind: "doc",
        file: { tags: n ? ["root", "other"] : [], favorite: n % 2 === 0 },
      },
    ];
  }),
);
docs.set("term:a", { id: "term:a", kind: "term" });
test("primary tags and root, favorite and untagged groups never collide with labels", () => {
  const groups = (by) => colorGroups(docs, by, groupPalette(docs, by));
  assert.deepEqual(
    groups("tag").legend.map((x) => [x.key, x.count]),
    [
      ["t:root", 12],
      ["untagged", 1],
    ],
  );
  assert.deepEqual(
    groups("favorite").legend.map((x) => x.count),
    [7, 6],
  );
  assert.equal(groups("").items.size, 0);
  assert.equal(groupKey(docs.get("term:a"), "folder"), "");
});
test("folder colors are stable under filtering and cover all notes exactly once", () => {
  for (const night of [true, false]) {
    const palette = groupPalette(docs, "folder", night);
    assert.deepEqual(
      groupPalette(new Map([...docs].reverse()), "folder", night),
      palette,
    );
    const { items, legend } = colorGroups(docs, "folder", palette);
    assert.equal(items.size, 13);
    assert.equal(
      legend.reduce((sum, g) => sum + g.count, 0),
      13,
    );
    assert.equal(legend.find((x) => x.key === "f:控制").count, 2);
    assert.ok(legend.some((x) => x.key === "rest"));
    assert.equal(new Set(legend.map((g) => g.color)).size, legend.length);
    const filtered = colorGroups(
      new Map([...docs].slice(7)),
      "folder",
      palette,
    );
    for (const [id, entry] of filtered.items)
      assert.equal(entry.color, items.get(id).color);
  }
});
