import test from "node:test";
import assert from "node:assert/strict";
import {
  network,
  subgraph,
  related,
  shortestPath,
  matchNodes,
} from "../ui/network.js";
import { layout } from "../ui/layout.js";

const a = "control/PWM.md",
  b = "control/LED.md",
  c = "power/Buck.md",
  d = "module/PID.md",
  e = "memo.txt";
const data = {
  files: [
    { key: a, tags: ["调制", "调制"] },
    { key: b, tags: ["调制"] },
    { key: c, tags: ["电路"] },
    { key: d, tags: [] },
    { key: e, tags: [] },
  ],
  concepts: { STM32: [a, b], SPI: [a, d] },
  edges: [
    { from: a, to: c, kind: "mention" },
    { from: b, to: c, kind: "link", section: "电路" },
    { from: b, to: d, kind: "manual" },
    { from: "missing", to: b, kind: "link" },
    { from: a, to: a, kind: "link" },
  ],
};
const graph = network(data);
const view = (extra = {}) =>
  subgraph(graph, {
    folder: "",
    layers: new Set(["tag", "term", "link", "mention", "manual"]),
    isolated: true,
    focus: "",
    depth: 1,
    ...extra,
  });

test("deduplicates tags, rejects dangling edges and supports case-insensitive multi-term search", () => {
  assert.equal(
    graph.adjacency.get(a).filter((e) => e.kind === "tag").length,
    1,
  );
  assert(
    !graph.edges.some(
      (edge) => edge.from === edge.to || edge.from === "missing",
    ),
  );
  assert.deepEqual(
    matchNodes(graph.nodes, "pwM 调制").map((n) => n.id),
    [a],
  );
  assert.deepEqual(matchNodes(graph.nodes, "stm32")[0].id, "term:STM32");
});

test("an exact file title wins over a common term with more connections", () => {
  const g = network({ files: data.files, concepts: { PWM: [a, b, c, d, e] } });
  assert.equal(matchNodes(g.nodes, "PWM")[0].id, a);
  assert.equal(matchNodes(g.nodes, "PWM")[1].id, "term:PWM");
});

test("folder and hidden layers are respected in both inspector and graph", () => {
  const layers = new Set(["tag"]);
  const scoped = view({ folder: "control", layers });
  assert.deepEqual([...scoped.nodes.keys()].sort(), [a, b, "tag:调制"].sort());
  const result = related(graph, a, { layers, nodes: scoped.nodes });
  assert.deepEqual([...result.keys()], ["similar"]);
  assert.deepEqual(result.get("similar"), [{ id: b, term: "调制" }]);
  assert(!view({ isolated: false }).nodes.has(e));
  assert.equal(view({ isolated: false, layers: new Set() }).nodes.size, 0);
});

test("a hub connects notes in one focus step", () => {
  const layers = new Set(["tag", "link"]);
  const scoped = view({ focus: a, layers });
  assert(scoped.nodes.has(b));
  assert(!scoped.nodes.has(c));
  assert(view({ focus: a, layers, depth: 2 }).nodes.has(c));
  assert.deepEqual([...view({ focus: e, isolated: false }).nodes.keys()], [e]);
  assert.equal(related(graph, c).get("back")[0].id, b);
  assert.equal(related(graph, b).get("link")[0].section, "电路");
});

test("shortest routes retain direction and honor explicit-only paths", () => {
  assert.deepEqual(shortestPath(view(), a, c).nodes, [a, c]);
  assert.equal(shortestPath(view(), a, c, true), null);
  const path = shortestPath(view(), c, d, true);
  assert.deepEqual(path.nodes, [c, b, d]);
  assert.equal(path.edges[0].from, b);
  assert.equal(shortestPath(view(), a, e), null);
  assert.equal(shortestPath(view(), a, a), null);
  assert.equal(shortestPath(view({ folder: "control" }), a, c), null);
});

test("layout is finite and stable for dense graphs and isolated components", () => {
  const ids = Array.from({ length: 175 }, (_, j) => String(j));
  const input = {
    items: ids.map((id, i) => ({ id, width: 50 + (i % 5) * 20 })),
    edges: ids.slice(2, 150).map((id) => [id, Number(id) % 2 ? "1" : "0"]),
    aspect: 0.7,
    focus: "0",
  };
  const points = layout(input);
  assert.deepEqual(points, layout(input));
  assert.equal(new Set(points.map(([id]) => id)).size, ids.length);
  assert(points.every(([, x, y]) => Number.isFinite(x) && Number.isFinite(y)));
  assert.deepEqual(layout({ items: [], edges: [] }), []);
});
