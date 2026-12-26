// A three-way, line-based preview. Keep originals in memory only. No write
// happens here, and an overlapping change always needs a human decision.
const lines = (text) => text.replace(/\r\n?/g, "\n").split("\n");
function unique(sequence) {
  const positions = new Map();
  sequence.forEach((s, i) => {
    if (s.trim()) positions.set(s, positions.has(s) ? -1 : i);
  });
  return positions;
}

// Patience diff anchors, restricted to unambiguous lines in both versions.
// Gaps without anchors become a single conservative edit (including moves).
function anchors(a, b) {
  const left = unique(a),
    right = unique(b),
    tails = [];
  for (const [line, x] of left) {
    const y = right.get(line);
    if (x < 0 || !(y >= 0)) continue;
    let lo = 0,
      hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (tails[mid].y < y) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = { x, y, prev: tails[lo - 1] };
  }
  const result = [];
  for (let p = tails.at(-1); p; p = p.prev) result.push(p);
  return result.reverse();
}
function changes(base, version, side, compact) {
  const edits = [];
  let start = 0,
    from = 0;
  const matches = compact ? [] : anchors(base, version);
  matches.push({ x: base.length, y: version.length });
  for (const { x, y } of matches) {
    let end = x,
      to = y;
    while (start < end && from < to && base[start] === version[from]) {
      start++;
      from++;
    }
    while (start < end && from < to && base[end - 1] === version[to - 1]) {
      end--;
      to--;
    }
    if (end !== start || from !== to)
      edits.push({ start, end, lines: version.slice(from, to), side });
    start = x + 1;
    from = y + 1;
  }
  return edits;
}
function apply(base, group, start, end, side) {
  let result = [],
    pos = start;
  for (const edit of group) {
    if (edit.side !== side) continue;
    for (let i = pos; i < edit.start; i++) result.push(base[i]);
    for (const line of edit.lines) result.push(line);
    pos = edit.end;
  }
  for (let i = pos; i < end; i++) result.push(base[i]);
  return result;
}
const equal = (a, b) => a.length === b.length && a.every((s, i) => s === b[i]);

export function mergePlan(original, draft, external) {
  const base = lines(original),
    mine = lines(draft),
    disk = lines(external);
  const diff = (compact) =>
    [
      ...changes(base, mine, "mine", compact),
      ...changes(base, disk, "disk", compact),
    ].sort((a, b) => a.start - b.start || a.end - b.end);
  // Bound the number of review cards and avoid allocating unbounded maps.
  let edits = diff(
    base.length + mine.length + disk.length > 65000 ||
      original.length + draft.length + external.length > 2000000,
  );
  if (edits.length > 160) edits = diff(true);
  const parts = [];
  let pos = 0;
  for (let i = 0; i < edits.length;) {
    const start = edits[i].start,
      group = [edits[i++]];
    let end = group[0].end;
    while (
      i < edits.length &&
      (edits[i].start < end ||
        (edits[i].start === start && start === end && edits[i].end === end))
    ) {
      end = Math.max(end, edits[i].end);
      group.push(edits[i++]);
    }
    const before = base.slice(start, end);
    const local = apply(base, group, start, end, "mine");
    const saved = apply(base, group, start, end, "disk");
    if (start > pos) parts.push({ common: base.slice(pos, start) });
    if (equal(local, saved)) parts.push({ common: local });
    else {
      const pick = equal(local, before)
        ? "disk"
        : equal(saved, before)
          ? "mine"
          : "";
      parts.push({
        line: start + 1,
        before,
        mine: local,
        disk: saved,
        pick,
        conflict: !pick,
      });
    }
    pos = end;
  }
  if (pos < base.length) parts.push({ common: base.slice(pos) });
  return parts;
}

export function mergedText(parts) {
  if (parts.some((p) => !p.common && !["mine", "disk"].includes(p.pick)))
    return null;
  return parts.flatMap((p) => p.common || p[p.pick]).join("\n");
}
