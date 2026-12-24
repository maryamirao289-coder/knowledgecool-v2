// Deterministic component layout. All distance calculations are in graph units.
// A grid limits repulsion to nearby points, so large libraries remain navigable.
const turn = Math.PI * (3 - Math.sqrt(5));

function relax(nodes, links, anchor) {
  if (nodes.length < 2) return;
  const size = nodes.length;
  const steps = size > 2000 ? 48 : size > 500 ? 90 : 155;
  const cell = size > 500 ? 125 : 195;
  const distance = size <= 11 ? 203 : size <= 30 ? 158 : 135;
  const key = (x, y) => x * 1_000_000 + y;
  for (let step = 0; step < steps; step++) {
    const buckets = new Map();
    const alpha = (1 - step / steps) ** 1.3;
    for (const n of nodes) {
      n.fx = -n.x * 0.004;
      n.fy = -n.y * 0.004;
    }
    for (const n of nodes) {
      const x = Math.floor(n.x / cell),
        y = Math.floor(n.y / cell);
      for (let i = x - 1; i <= x + 1; i++) {
        for (let j = y - 1; j <= y + 1; j++) {
          const bucket = buckets.get(key(i, j));
          if (!bucket) continue;
          for (const s of bucket) {
            const dx = n.x - s.x,
              dy = n.y - s.y;
            const d2 = dx * dx + dy * dy + 0.01;
            if (d2 > cell * cell) continue;
            const d = Math.sqrt(d2);
            const force = (1 - d / cell) * Math.min(0.7, 1070 / (d2 * d));
            let dxForce = dx * force,
              dyForce = dy * force;
            const w = (n.width + s.width) / 2 + 26;
            const overlapX = w - Math.abs(dx),
              overlapY = 64 - Math.abs(dy);
            if (overlapX > 0 && overlapY > 0) {
              if (overlapX < overlapY)
                dxForce += Math.sign(dx || 1) * overlapX * 0.29;
              else dyForce += Math.sign(dy || 1) * overlapY * 0.29;
            }
            n.fx += dxForce;
            n.fy += dyForce;
            s.fx -= dxForce;
            s.fy -= dyForce;
          }
        }
      }
      const k = key(x, y);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(n);
    }
    for (const [a, b] of links) {
      const dx = a.x - b.x,
        dy = a.y - b.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const rest =
        distance + Math.min(175, Math.sqrt(a.degree + b.degree) * 11);
      const f = (1 - rest / d) * 0.048;
      // Prevent high-degree hubs from collapsing onto each other.
      const fa = f / Math.max(1, a.degree / 6);
      const fb = f / Math.max(1, b.degree / 6);
      a.fx -= dx * fa;
      a.fy -= dy * fa;
      b.fx += dx * fb;
      b.fy += dy * fb;
    }
    for (const n of nodes) {
      if (n.id === anchor) continue;
      n.x += Math.max(-22, Math.min(22, n.fx)) * alpha;
      n.y += Math.max(-22, Math.min(22, n.fy)) * alpha;
    }
  }
}

function groupNodes(nodes) {
  const groups = [],
    seen = new Set();
  for (const node of nodes) {
    if (seen.has(node)) continue;
    const group = [node];
    seen.add(node);
    for (const from of group) {
      for (const to of from.links) {
        if (seen.has(to)) continue;
        group.push(to);
        seen.add(to);
      }
    }
    groups.push(group);
  }
  return groups.sort((a, b) => b.length - a.length);
}

function layoutGroup(group, anchor) {
  const links = [];
  const indexed = new Set();
  const ratio = Math.max(0, Math.min(1, (group.length - 2) / 10));
  group.forEach((n, i) => {
    const angle = i * turn + 0.55;
    const radius = i ? 115 + (Math.sqrt(i) - 1) * 57 * ratio : 0;
    n.x = Math.cos(angle) * radius;
    n.y = Math.sin(angle) * radius * 0.86;
    for (const o of n.links) if (!indexed.has(o)) links.push([n, o]);
    indexed.add(n);
  });
  relax(group, links, anchor);
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const n of group) {
    minX = Math.min(minX, n.x - n.width / 2 - 20);
    minY = Math.min(minY, n.y - 34);
    maxX = Math.max(maxX, n.x + n.width / 2 + 20);
    maxY = Math.max(maxY, n.y + 60);
  }
  for (const n of group) {
    n.x -= minX;
    n.y -= minY;
  }
  return { group, width: maxX - minX, height: maxY - minY };
}

export function layout({ items, edges, focus, aspect = 1.25 }) {
  const byId = new Map(
    items.map(({ id, width }) => [id, { id, width, links: new Set() }]),
  );
  for (const [source, target] of edges) {
    const a = byId.get(source),
      b = byId.get(target);
    a.links.add(b);
    b.links.add(a);
  }
  const nodes = [...byId.values()];
  for (const n of nodes) n.degree = n.links.size;
  nodes.sort(
    (a, b) =>
      Number(b.id === focus) - Number(a.id === focus) ||
      b.degree - a.degree ||
      a.id.localeCompare(b.id),
  );
  const groups = groupNodes(nodes).map((g) => layoutGroup(g, focus));
  const area = groups.reduce((n, g) => n + g.width * g.height, 0);
  const target = Math.sqrt(area * Math.max(0.6, Math.min(aspect, 2.2)));
  const result = [];
  let row = [],
    x = 0,
    y = 0,
    height = 0;
  function flush() {
    for (const piece of row) {
      for (const n of piece.group) {
        result.push([
          n.id,
          n.x + piece.left - x / 2,
          n.y + y + (height - piece.height) / 2,
        ]);
      }
    }
    y += height + 12;
    x = height = 0;
    row = [];
  }
  for (const piece of groups) {
    if (x && x + piece.width > target * 1.13) flush();
    piece.left = x;
    row.push(piece);
    x += piece.width + 14;
    height = Math.max(height, piece.height);
  }
  flush();
  return result;
}
