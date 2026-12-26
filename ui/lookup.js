// The recent list is deliberately local to this window and this library.
const normalize = (value) => value.normalize("NFKC").toLocaleLowerCase().trim();
let recent = [];
export function resetRecent() {
  recent = [];
}
export function recentKeys(count = 3) {
  return recent.slice(0, count);
}
export function visit(key) {
  if (!key) return;
  recent = [key, ...recent.filter((x) => x !== key)].slice(0, 24);
}
export function moveRecent(changes) {
  recent = [
    ...new Set(
      recent
        .map((key) => (changes.has(key) ? changes.get(key) : key))
        .filter(Boolean),
    ),
  ];
}
export function matches(files, query, favorites = false) {
  const parts = normalize(query).split(/\s+/).filter(Boolean);
  const phrase = parts.join(" ");
  const results = [];
  for (const file of files) {
    if (favorites && !file.favorite) continue;
    const key = normalize(file.key);
    const stem = key
      .split("/")
      .at(-1)
      .replace(/\.(md|txt)$/, "");
    const tags = (file.tags || []).map(normalize);
    const tagged = (t) => tags.some((tag) => tag.includes(t));
    if (
      !parts.every((t) =>
        t.startsWith("#")
          ? t.length === 1
            ? tags.length
            : tagged(t.slice(1))
          : key.includes(t) || tagged(t),
      )
    )
      continue;
    const score = !phrase
      ? 0
      : stem === phrase
        ? 0
        : stem.startsWith(phrase)
          ? 1
          : tags.includes(phrase)
            ? 2
            : stem.includes(phrase)
              ? 3
              : 4;
    const index = recent.indexOf(file.key);
    results.push({ file, score, recency: index < 0 ? Infinity : index });
  }
  return results
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.recency - b.recency ||
        Number(!!b.file.favorite) - Number(!!a.file.favorite) ||
        b.file.mtime - a.file.mtime ||
        a.file.key.localeCompare(b.file.key),
    )
    .slice(0, 50);
}
