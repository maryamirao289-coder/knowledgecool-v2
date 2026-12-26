"""Local note references. No model, file access or network requests here."""

import posixpath
import re
from collections import defaultdict
from dataclasses import dataclass
from pathlib import PurePosixPath
from urllib.parse import unquote

# Allow the timestamp suffix produced by Library.export without hiding the real key.
_EXPORT = re.compile(r"_(\d{8}_\d{6})(?:_\d+)?$")
_FENCE = re.compile(r"^ {0,3}(\x60{3,}|~{3,})")
_CODE = re.compile(r"(\x60++)[^\x60]*\1")
_HEADING = re.compile(r"^ {0,3}#\s+(.+?)\s*#*\s*$")
_REFERENCE = re.compile(
    r"(?<![!\\])(?:\[\[([^\]\n|]{1,512})(?:\|[^\]\n]*)?\]\]"
    r"|\[[^\[\]\n]{0,512}\]\(\s*(?:<([^>\n]{1,512})>|((?:[^\s()\\]|\\.|\([^()\n]*\)){1,512}))"
    r"(?:\s+[\x22'][^\n]*?[\x22'])?\s*\))"
)
_TERM = re.compile(r"(?<![a-zA-Z0-9_])[a-zA-Z][a-zA-Z0-9]{1,19}(?![a-zA-Z0-9_])")
_SKIP = frozenset(
    [
        "OK",
        "ID",
        "VS",
        "MD",
        "TXT",
        "HTTP",
        "HTTPS",
        "URL",
        "WWW",
        "COM",
        "UTF",
        "GB",
        "KB",
        "MB",
        "MS",
        "HZ",
        "KHZ",
        "MHZ",
        "GHZ",
        "MAX",
        "MIN",
        "OR",
        "AND",
        "NOT",
        "ON",
        "OFF",
        "THE",
        "IN",
        "OUT",
        "TO",
        "AS",
        "FROM",
        "BY",
        "FOR",
        "LF",
        "CRLF",
    ]
)
_SCHEME = re.compile(r"^[a-zA-Z][\w+.-]*:")
_SUFFIXES = (".md", ".txt")
MAX_INDEX_BYTES = 1024 * 1024


def label(key):
    stem = PurePosixPath(key).stem
    return _EXPORT.sub("", stem) or stem


def normalize(value):
    return " ".join(value.strip().casefold().split())


def destination(raw, wiki):
    """Only resolve text pointing to local note keys. Never follow a URL."""
    raw = raw.strip()
    if not wiki:
        raw = re.sub(r"\\([() ])", r"\1", raw)
    raw, _, section = raw.partition("#")
    name = unquote(raw).strip().replace("\\", "/")
    if (
        name.startswith("//")
        or name.endswith("/")
        or name.split("/")[-1] in (".", "..")
        or _SCHEME.match(name)
        or any(c in name for c in "\0\r\n?*<>|:")
        or (not wiki and name and not name.lower().endswith(_SUFFIXES))
    ):
        return None
    if not name and not section:
        return None
    return name, unquote(section).strip()


def short_name(raw):
    """Only ambiguous short wiki names can be bound. Explicit paths keep priority."""
    if not isinstance(raw, str) or not 0 < len(raw) <= 512:
        return ""
    dest = destination(raw, True)
    if not dest or not dest[0] or "/" in dest[0]:
        return ""
    return normalize(dest[0])


def bindings(record):
    values = record.get("resolutions")
    if not isinstance(values, dict):
        return {}
    return {
        name: target
        for name, target in values.items()
        if isinstance(name, str)
        and name
        and len(name) <= 1536
        and "/" not in name
        and normalize(name) == name
        and isinstance(target, str)
        and target
    }


@dataclass(frozen=True)
class Facts:
    title: str
    references: tuple
    terms: tuple
    text: str


def parse(text, markdown=True):
    """Keep references, not links from code samples or remote resources."""
    title = ""
    refs, terms = {}, {}
    ordinary = []
    fence = None
    comment = False
    for line in text.splitlines():
        if markdown:
            marker = _FENCE.match(line)
            if fence:
                if (
                    marker
                    and marker[1][0] == fence[0]
                    and len(marker[1]) >= len(fence)
                    and not line[marker.end() :].strip()
                ):
                    fence = None
                continue
            if marker:
                fence = marker[1]
                continue
            if line.startswith(("    ", "\t")):
                continue
            if comment:
                _, sep, line = line.partition("-->")
                if not sep:
                    continue
                comment = False
            line = re.sub(r"<!--.*?-->", " ", line)
            if "<!--" in line:
                line = line.split("<!--", 1)[0]
                comment = True
            line = _CODE.sub(" ", line)
            if not title and (heading := _HEADING.match(line)):
                title = heading[1].replace("**", "")[:160]
        if line.startswith(("模型 · ", "Model · ", "### 回答 ", "### Answer ")):
            continue
        if "[" in line:
            for match in _REFERENCE.finditer(line):
                wiki = match[1] is not None
                raw = next(x for x in match.groups() if x is not None)
                if len(refs) < 512 and destination(raw, wiki):
                    refs[(raw, wiki)] = None
            line = _REFERENCE.sub(" ", line)
        if line:
            ordinary.append(line[:8192])
    # Limit automatic suggestions to the most informative opening part of a note.
    sample = "\n".join(ordinary)[:16384]
    for term in _TERM.findall(sample):
        if term.upper() in _SKIP or sum(c.isupper() for c in term) < 2:
            continue
        terms[term.upper()] = terms.get(term.upper(), 0) + 1
        if len(terms) >= 128:
            break
    return Facts(title, tuple(refs), tuple(terms.items()), sample.casefold())


class Resolver:
    """Resolve current names first. Do not guess between duplicate note names."""

    def __init__(self, files, records, facts):
        self.bindings = {}
        self.keys = set(facts)
        self.paths = defaultdict(set)
        self.names = defaultdict(set)
        self.aliases = defaultdict(set)
        self.old_names = defaultdict(set)
        self.previous = defaultdict(list)
        for f in files:
            key = f["key"]
            if selected := bindings(records.get(key, {})):
                self.bindings[key] = selected
            self._register(self.paths, key, key, full=True)
            self._register(self.names, key, key)
            for name in (label(key), facts[key].title):
                if name:
                    self.names[normalize(name)].add(key)
            for old in records.get(key, {}).get("previous", []):
                if (
                    isinstance(old, str)
                    and PurePosixPath(old).name
                    and not PurePosixPath(old).is_absolute()
                    and ".." not in PurePosixPath(old).parts
                ):
                    self._register(self.aliases, old, key, full=True)
                    self._register(self.old_names, old, key)
                    self.previous[key].append(old)

    @staticmethod
    def _register(index, path, key, full=False):
        path = PurePosixPath(path)
        index[normalize(path.as_posix() if full else path.name)].add(key)
        index[normalize(path.with_suffix("").as_posix() if full else path.stem)].add(
            key
        )

    def resolve(self, source, raw, wiki):
        dest = destination(raw, wiki)
        if dest is None:
            return None
        name, heading = dest
        if not name:
            return {"key": source, "section": heading}
        if wiki and "/" not in name and source in self.bindings:
            chosen = self.bindings[source].get(normalize(name))
            if chosen:
                if chosen in self.keys:
                    return {"key": chosen, "section": heading}
                # A manually chosen target was removed outside the app. Never
                # silently switch the link to an unrelated namesake.
                return {"key": "", "section": heading, "unavailable": chosen}
        rooted = name.startswith("/")
        relative = name.startswith(("./", "../"))
        base = posixpath.dirname(source)
        local = posixpath.normpath(name[1:] if rooted else posixpath.join(base, name))
        outside = local == ".." or local.startswith("../")
        if outside and (rooted or source not in self.previous):
            return None
        candidates = [] if outside else [normalize(local)]
        if wiki and not relative and not rooted:
            candidates.append(normalize(posixpath.normpath(name)))
        for path in candidates:
            hits = self.paths.get(path)
            if hits:
                return self._one(hits, heading)
        if wiki and "/" not in name:
            hits = self.names.get(normalize(name))
            if hits:
                return self._one(hits, heading)
        # A moved source may contain a relative link written at its previous path.
        if not rooted:
            for old in reversed(self.previous.get(source, ())):
                path = normalize(
                    posixpath.normpath(posixpath.join(posixpath.dirname(old), name))
                )
                hits = self.paths.get(path) or self.aliases.get(path)
                if hits:
                    return self._one(hits, heading)
        for path in candidates:
            hits = self.aliases.get(path)
            if hits:
                return self._one(hits, heading)
        if wiki and "/" not in name:
            hits = self.old_names.get(normalize(name))
            if hits:
                return self._one(hits, heading)
        if outside:
            return None
        return {"key": "", "section": heading, "local": local}

    @staticmethod
    def _one(hits, section):
        if len(hits) == 1:
            return {"key": next(iter(hits)), "section": section}
        return {
            "key": "",
            "ambiguous": True,
            "section": section,
            "choices": sorted(hits),
        }


def build_graph(files, records, facts):
    """Return only titles, relationships and their evidence to the UI."""
    resolver = Resolver(files, records, facts)
    keys = set(facts)
    edges = []
    missing = defaultdict(list)
    known = set()
    labels = defaultdict(set)
    concepts = defaultdict(dict)
    exports = defaultdict(list)
    for f in files:
        key = f["key"]
        f["label"] = label(key)
        note = facts[key]
        short = _EXPORT.sub("", PurePosixPath(key).stem)
        short = re.sub(r"_(?:综合总结|Summary)$", "", short)
        if _EXPORT.search(PurePosixPath(key).stem) and short:
            exports[normalize(short)].append((short, key))
        for alias in (short, note.title):
            if 2 <= len(alias) <= 32:
                labels[normalize(alias)].add(key)
        for ref, wiki in note.references:
            dest = resolver.resolve(key, ref, wiki)
            if not dest:
                continue
            target = dest["key"]
            if not target:
                missing[key].append(
                    {
                        "text": ref,
                        "wiki": wiki,
                        "ambiguous": bool(dest.get("ambiguous")),
                    }
                )
            elif target != key and (key, target, "link") not in known:
                known.add((key, target, "link"))
                edges.append(
                    {
                        "from": key,
                        "to": target,
                        "kind": "link",
                        "section": dest["section"],
                        "reference": ref,
                    }
                )
        for other in records.get(key, {}).get("links", []):
            if (
                isinstance(other, str)
                and other in keys
                and other != key
                and (other, key, "manual") not in known
                and (key, other, "manual") not in known
            ):
                known.add((key, other, "manual"))
                edges.append({"from": key, "to": other, "kind": "manual"})
        for term, count in note.terms:
            concepts[term][key] = count

    # Look for exact document terms in other notes using a prefix lookup. This
    # avoids comparing every pair of full notes when a folder grows.
    words = {}
    for name, targets in labels.items():
        if len(targets) != 1 or name.upper() in _SKIP or name.isnumeric():
            continue
        if len(name) < 3 and name.isascii():
            continue
        if not re.search(r"[a-z\u3400-\u9fff]", name):
            continue
        branch = words
        for char in name:
            branch = branch.setdefault(char, {})
        branch[None] = (name, next(iter(targets)))
    pairs = {frozenset((e["from"], e["to"])) for e in edges}
    for key, note in facts.items():
        seen = set()
        text = note.text
        for j, first in enumerate(text):
            branch = words.get(first)
            if not branch:
                continue
            cursor, best = j + 1, None
            while branch:
                if None in branch:
                    best = branch[None]
                if cursor == len(text):
                    break
                branch = branch.get(text[cursor])
                cursor += 1
            if best:
                word, other = best
                if other == key or other in seen:
                    continue
                end = j + len(word)
                if (
                    word[0].isascii()
                    and j
                    and text[j - 1].isascii()
                    and text[j - 1].isalnum()
                ):
                    continue
                if (
                    word[-1].isascii()
                    and end < len(text)
                    and text[end].isascii()
                    and text[end].isalnum()
                ):
                    continue
                seen.add(other)
                pair = frozenset((key, other))
                if pair not in pairs:
                    edges.append(
                        {"from": key, "to": other, "kind": "mention", "term": word}
                    )
                    pairs.add(pair)
            if len(seen) >= 10:
                break

    # Shared acronyms become hubs, rather than cliques of pairwise links.
    shared = {}
    counts = defaultdict(int)
    # The original conversation and its exported summary have the same
    # base title. Connect them through a suggestion hub, without inventing a
    # direct reference or silently resolving ambiguous wiki links.
    grouped = set()
    for name, group in exports.items():
        if len(group) < 2:
            continue
        term = group[0][0]
        hits = dict.fromkeys(key for _, key in group)
        for key in concepts.get(term.upper(), {}):
            hits[key] = None
        shared[term] = list(hits)
        grouped.add(name)
        for key in hits:
            counts[key] += 1
    for term, notes in sorted(
        concepts.items(), key=lambda item: (-len(item[1]), item[0])
    ):
        if (
            len(notes) < 2
            or term.casefold() in grouped
            or len(labels.get(term.casefold(), ())) == 1
        ):
            continue
        hits = [k for k in notes if counts[k] < 4]
        if len(hits) < 2:
            continue
        shared[term] = hits
        for k in hits:
            counts[k] += 1
    return {
        "edges": edges,
        "missing": dict(missing),
        "concepts": shared,
        "resolutions": {
            source: [
                {"name": name, "target": target, "available": target in keys}
                for name, target in selected.items()
            ]
            for source, selected in resolver.bindings.items()
        },
    }, resolver
