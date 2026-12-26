// Merge an explicitly saved arrangement with newly discovered graph nodes.
// Existing points stay fixed. The grid is an occupancy index for new notes.
export function mergePositions(coords, saved, neighbors) {
  const known = new Map(
    saved
      .filter(([id]) => neighbors.has(id))
      .map(([id, x, y]) => [id, [id, x, y]]),
  );
  if (!known.size) return coords;
  const grid = new Set(),
    output = [...known.values()];
  const key = (x, y) => `${Math.round(x / 158)},${Math.round(y / 92)}`;
  for (const [, x, y] of output) grid.add(key(x, y));
  let overflow = 0;
  for (const entry of coords) {
    const [id, x, y] = entry;
    if (known.has(id)) continue;
    let cx = 0,
      cy = 0,
      count = 0;
    for (const other of neighbors.get(id) || []) {
      const nearby = known.get(other);
      if (!nearby) continue;
      cx += nearby[1];
      cy += nearby[2];
      count++;
    }
    const px = count ? cx / count : x,
      py = count ? cy / count : y;
    let nx = px,
      ny = py;
    // Bound attempts for densely connected hubs and distribute any overflow.
    for (let attempt = 0; grid.has(key(nx, ny)) && attempt < 96; attempt++) {
      const step = attempt < 80 ? attempt + 1 : 81 + overflow++;
      const angle = step * 2.3999632297;
      nx = px + Math.cos(angle) * Math.sqrt(step) * 154;
      ny = py + Math.sin(angle) * Math.sqrt(step) * 95;
    }
    grid.add(key(nx, ny));
    output.push([id, nx, ny]);
  }
  return output;
}

export function remapPositions(layout, changes) {
  if (!layout) return null;
  const positions = new Map();
  for (const [id, x, y] of layout.positions) {
    const key = changes.has(id) ? changes.get(id) : id;
    if (key) positions.set(key, [key, x, y]);
  }
  return { ...layout, positions: [...positions.values()], explicit: true };
}
