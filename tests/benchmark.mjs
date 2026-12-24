// Run manually with node tests/benchmark.mjs. No app data or API calls.
import { performance } from "node:perf_hooks";
import { network, subgraph, matchNodes } from "../ui/network.js";
import { layout } from "../ui/layout.js";
const ms = (t) => Math.round(performance.now() - t);
for (const total of [14, 100, 500, 1500, 3000]) {
  const files = Array.from({ length: total }, (_, i) => ({
    key: `模拟/笔记${i}.md`,
    tags: [`小组${Math.floor(i / 15)}`, "共用"],
  }));
  const edges = files.slice(1).map((f, i) => ({
    from: f.key,
    to: files[Math.floor(i / 2)].key,
    kind: "link",
  }));
  const data = { files, edges, concepts: {}, missing: {} };
  const start = performance.now();
  const graph = network(data);
  const view = subgraph(graph, {
    layers: new Set(["link", "manual", "tag", "term", "mention"]),
    isolated: true,
    depth: 1,
    focus: "",
    folder: "",
  });
  const net = ms(start);
  const t = performance.now();
  const coords = layout({
    items: [...view.nodes.keys()].map((id) => ({ id, width: 95 })),
    edges: view.edges.map((e) => [e.from, e.to]),
    focus: "",
  });
  const time = ms(t);
  const t2 = performance.now();
  for (let i = 0; i < 20; i++) matchNodes(view.nodes, "笔记" + i);
  console.log({
    total,
    nodes: coords.length,
    netMs: net,
    layoutMs: time,
    search20ms: ms(t2),
  });
}
