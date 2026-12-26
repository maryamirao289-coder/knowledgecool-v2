// Immutable edit operations use UTF-16 offsets, just like a textarea.
function lines(value, start, end) {
  const a = start ? value.lastIndexOf("\n", start - 1) + 1 : 0;
  const next = value.indexOf(
    "\n",
    end > start && value[end - 1] === "\n" ? end - 1 : end,
  );
  const b = next < 0 ? value.length : next;
  return { a, b, selected: value.slice(a, b) };
}
function fence(text, min = 0) {
  let longest = min;
  for (const m of text.matchAll(/\x60+/g))
    longest = Math.max(longest, m[0].length);
  return "\x60".repeat(longest + 1);
}
function change(from, to, text, start = 0, length = text.length) {
  return { from, to, text, anchor: from + start, focus: from + start + length };
}
export function formatEdit(value, start, end, kind, example) {
  const target = value.slice(start, end);
  if (["heading", "bullet"].includes(kind)) {
    const { a, b, selected } = lines(value, start, end);
    const prefix = kind === "heading" ? "## " : "- ";
    const group = (selected || example).split("\n");
    const clear = group.every((s) => !s || s.startsWith(prefix));
    const next = group
      .map((s) => {
        if (!s) return s;
        if (clear) return s.slice(prefix.length);
        if (kind === "heading") return prefix + s.replace(/^#{1,6}\s+/, "");
        return s.startsWith(prefix) ? s : prefix + s;
      })
      .join("\n");
    return selected
      ? change(a, b, next)
      : change(a, b, next, prefix.length, example.length);
  }
  if (
    kind === "block" ||
    kind === "formula" ||
    (kind === "inline" && target.includes("\n"))
  ) {
    let prefix = "$$\n",
      suffix = "\n$$";
    if (kind !== "formula") {
      const delimiter = fence(target, 2);
      prefix = delimiter + "\n";
      suffix = "\n" + delimiter;
    }
    const core = target || example;
    if (start && value[start - 1] !== "\n") prefix = "\n" + prefix;
    if (end !== value.length && value[end] !== "\n") suffix += "\n";
    return change(
      start,
      end,
      prefix + core + suffix,
      prefix.length,
      core.length,
    );
  }
  const mark = { bold: "**", italic: "*", inline: "\x60", math: "$" }[kind];
  if (!mark) return null;
  const n = mark.length;
  if (
    start >= n &&
    value.slice(start - n, start) === mark &&
    value.slice(end, end + n) === mark
  )
    return change(start - n, end + n, target);
  if (target.length > n * 2 && target.startsWith(mark) && target.endsWith(mark))
    return change(start, end, target.slice(n, -n));
  let delimiter = mark;
  const core = target || example;
  if (kind === "inline" && core.includes("\x60")) {
    delimiter = fence(core);
    return change(
      start,
      end,
      delimiter + " " + core + " " + delimiter,
      delimiter.length + 1,
      core.length,
    );
  }
  return change(
    start,
    end,
    delimiter + core + delimiter,
    delimiter.length,
    core.length,
  );
}

function literal(needle, matchCase) {
  return new RegExp(
    needle.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&"),
    matchCase ? "gu" : "giu",
  );
}
export function findEdits(text, needle, matchCase = false) {
  if (!needle) return [];
  const hits = [];
  for (const m of text.matchAll(literal(needle, matchCase))) {
    hits.push(m.index);
  }
  return hits;
}
export function replaceEdits(text, needle, substitution, matchCase = false) {
  if (!needle) return text;
  return text.replace(literal(needle, matchCase), () => substitution);
}
