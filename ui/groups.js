// Paint visible notes against one stable, library-wide key. Recoloring never
// changes node IDs, links, positions, selected documents or note metadata.
const light = [
  "#485dda",
  "#c0541e",
  "#008581",
  "#a13680",
  "#57822b",
  "#7251bb",
  "#a47304",
];
const dark = [
  "#97b0ff",
  "#ffab77",
  "#50d9cb",
  "#ff91c0",
  "#a4d970",
  "#c7a6ff",
  "#f5d767",
];

export function groupKey(node, by) {
  if (node.kind !== "doc") return "";
  if (by === "folder")
    return node.id.includes("/") ? "f:" + node.id.split("/")[0] : "root";
  if (by === "tag")
    return node.file.tags?.[0] ? "t:" + node.file.tags[0] : "untagged";
  if (by === "favorite") return node.file.favorite ? "starred" : "plain";
  return "";
}
export function groupPalette(nodes, by, night = false) {
  if (!by) return new Map();
  const count = new Map();
  for (const node of nodes.values()) {
    const key = groupKey(node, by);
    if (key) count.set(key, (count.get(key) || 0) + 1);
  }
  const colors = night ? dark : light;
  const neutral = night ? "#a1b0c1" : "#758499";
  const named = [...count.keys()]
    .filter((k) => k.includes(":"))
    .sort(
      (a, b) => count.get(b) - count.get(a) || (a < b ? -1 : a > b ? 1 : 0),
    );
  const map = new Map(
    named.slice(0, colors.length).map((key, index) => [key, colors[index]]),
  );
  if (count.has("starred")) map.set("starred", colors[1]);
  for (const key of ["plain", "root", "untagged"])
    if (count.has(key)) map.set(key, neutral);
  if (named.length > colors.length)
    map.set("rest", night ? "#68bfe9" : "#267ca1");
  return map;
}
export function colorGroups(nodes, by, palette) {
  const groups = new Map();
  for (const [key, color] of palette) groups.set(key, { key, color, count: 0 });
  const items = new Map();
  if (groups.size) {
    for (const node of nodes.values()) {
      const key = groupKey(node, by);
      if (!key) continue;
      const group = groups.get(key) || groups.get("rest");
      if (group) {
        group.count++;
        items.set(node.id, group);
      }
    }
  }
  return { items, legend: [...groups.values()].filter((group) => group.count) };
}
