// Graph data stays independent of the canvas. IDs for hubs cannot collide
// with a real Windows path, which cannot contain a colon.
export const tagId = (name) => "tag:" + name;
export const folderId = (path) => "folder:" + path;
export const conceptId = (term) => "term:" + term;

export function network(data) {
  const nodes = new Map();
  const edges = [];
  const adjacency = new Map();
  function add(id, kind, label, file = null) {
    if (!nodes.has(id)) {
      nodes.set(id, { id, kind, label, file });
      adjacency.set(id, []);
    }
  }
  function connect(edge) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to) || edge.from === edge.to)
      return;
    adjacency.get(edge.from).push({ ...edge, other: edge.to });
    adjacency.get(edge.to).push({ ...edge, other: edge.from });
    edges.push(edge);
  }
  for (const file of data.files) {
    add(
      file.key,
      "doc",
      file.label ||
        file.key
          .split("/")
          .at(-1)
          .replace(/\.(md|txt)$/i, ""),
      file,
    );
    for (const tag of new Set(file.tags)) {
      const id = tagId(tag);
      add(id, "tag", tag);
      connect({ from: file.key, to: id, kind: "tag" });
    }
    const parts = file.key.split("/").slice(0, -1);
    if (parts.length) {
      const path = parts.join("/");
      const id = folderId(path);
      add(id, "folder", parts.at(-1));
      connect({ from: file.key, to: id, kind: "folder" });
    }
  }
  for (const [term, items] of Object.entries(data.concepts || {})) {
    const id = conceptId(term);
    add(id, "term", term);
    for (const k of items) connect({ from: k, to: id, kind: "term" });
  }
  for (const edge of data.edges || []) connect(edge);
  for (const node of nodes.values()) {
    const links = adjacency.get(node.id);
    node.degree = new Set(links.map((edge) => edge.other)).size;
    node.search = [
      node.label,
      node.id,
      ...(node.file?.tags || []),
      ...links
        .filter((e) => e.kind === "term" && node.kind === "doc")
        .map((e) => nodes.get(e.other).label),
    ]
      .join(" ")
      .toLowerCase();
  }
  return {
    nodes,
    edges,
    adjacency,
    missing: data.missing || {},
    resolutions: data.resolutions || {},
    warning: data.warning,
  };
}

export function matchNodes(nodes, query) {
  const exact = query.toLowerCase().trim();
  const terms = exact.split(/\s+/);
  const rank = (n) =>
    n.label.toLowerCase() === exact ? (n.kind === "doc" ? 2 : 1) : 0;
  return [...nodes.values()]
    .filter((n) => terms.every((term) => n.search.includes(term)))
    .sort(
      (a, b) =>
        rank(b) - rank(a) ||
        b.degree - a.degree ||
        a.label.localeCompare(b.label),
    );
}

export function subgraph(graph, state) {
  const { folder, layers, focus, depth } = state;
  const visible = new Set();
  for (const n of graph.nodes.values()) {
    if (n.kind === "doc" && (!folder || n.id.startsWith(folder + "/")))
      visible.add(n.id);
  }
  const ids = new Set(visible);
  const links = new Map();
  const edges = graph.edges.filter((e) => {
    if (!layers.has(e.kind) || !visible.has(e.from)) return false;
    if (!visible.has(e.to) && graph.nodes.get(e.to).kind === "doc")
      return false;
    ids.add(e.to);
    for (const [a, b] of [
      [e.from, e.to],
      [e.to, e.from],
    ]) {
      if (!links.has(a)) links.set(a, new Set());
      links.get(a).add(b);
    }
    return true;
  });
  if (focus && ids.has(focus)) {
    // A tag, term or folder is a connector between documents, so entering it
    // from a document does not use up an extra depth step.
    let frontier = new Set([focus]);
    ids.clear();
    ids.add(focus);
    for (let i = 0; i < depth; i++) {
      const next = new Set();
      const visit = (id) => {
        for (const to of links.get(id) || []) {
          if (ids.has(to)) continue;
          ids.add(to);
          if (visible.has(to)) next.add(to);
          else visit(to);
        }
      };
      for (const id of frontier) visit(id);
      frontier = next;
    }
  } else if (!state.isolated) {
    for (const id of ids) if (!links.has(id)) ids.delete(id);
  }
  const nodes = new Map();
  for (const id of ids) nodes.set(id, graph.nodes.get(id));
  const shown = edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  const neighbors = new Map([...ids].map((id) => [id, new Set()]));
  for (const e of shown) {
    neighbors.get(e.from).add(e.to);
    neighbors.get(e.to).add(e.from);
  }
  return { nodes, edges: shown, neighbors };
}

export function related(graph, id, scope = null) {
  const allowed = (edge) =>
    !scope || (scope.layers.has(edge.kind) && scope.nodes.has(edge.other));
  const relations = (graph.adjacency.get(id) || []).filter(allowed);
  const groups = new Map();
  const direct = new Set([id]);
  for (const e of relations) {
    if (graph.nodes.get(e.other)?.kind !== "doc") continue;
    const kind = e.kind === "link" && e.to === id ? "back" : e.kind;
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push({
      id: e.other,
      section: e.to === id ? "" : e.section,
      term: e.term,
      ...(kind === "back" && e.reference ? { reference: e.reference } : {}),
    });
    direct.add(e.other);
  }
  if (graph.nodes.get(id)?.kind === "doc") {
    const similar = new Map();
    for (const edge of relations) {
      if (edge.kind !== "tag" && edge.kind !== "term") continue;
      for (const link of graph.adjacency.get(edge.other)) {
        if (!allowed(link) || direct.has(link.other)) continue;
        if (!similar.has(link.other)) similar.set(link.other, new Set());
        similar.get(link.other).add(graph.nodes.get(edge.other).label);
      }
    }
    if (similar.size)
      groups.set(
        "similar",
        [...similar]
          .sort((a, b) => b[1].size - a[1].size)
          .map(([id, terms]) => ({ id, term: [...terms].join(" · ") })),
      );
  }
  return groups;
}

// Search only visible relationships. References can be traversed in either
// direction, but the original direction remains available for the explanation.
export function shortestPath(view, source, target, explicit = false) {
  if (!view.nodes.has(source) || !view.nodes.has(target) || source === target)
    return null;
  const links = new Map();
  const add = (a, b, edge) => {
    if (!links.has(a)) links.set(a, []);
    links.get(a).push([b, edge]);
  };
  const kinds = explicit
    ? ["link", "manual"]
    : ["link", "manual", "tag", "term", "mention", "folder"];
  for (const kind of kinds) {
    for (const edge of view.edges) {
      if (edge.kind !== kind) continue;
      add(edge.from, edge.to, edge);
      add(edge.to, edge.from, edge);
    }
  }
  const queue = [source],
    via = new Map([[source, null]]);
  for (const id of queue) {
    for (const [other, edge] of links.get(id) || []) {
      if (via.has(other)) continue;
      via.set(other, { id, edge });
      if (other === target) {
        const nodes = [target],
          edges = [];
        for (let prev = via.get(target); prev; prev = via.get(prev.id)) {
          nodes.push(prev.id);
          edges.push(prev.edge);
        }
        return { nodes: nodes.reverse(), edges: edges.reverse() };
      }
      queue.push(other);
    }
  }
  return null;
}
