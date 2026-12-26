"""Full-text matching with bounded reads and case-fold aware excerpts."""

from .graph import label

CHUNK = 64 * 1024
SCOPES = ("all", "name", "tag", "body")


def _original_index(text, folded, offset):
    if len(text) != len(folded):
        # Some characters expand when folded, e.g. ß → ss. Convert to the
        # original index only on a hit, without a whole-file lookup table.
        lo, hi = 0, min(len(text), offset + 1)
        while lo < hi:
            mid = (lo + hi) // 2
            if len(text[: mid + 1].casefold()) <= offset:
                lo = mid + 1
            else:
                hi = mid
        offset = lo
    return offset


def _snippet(text, folded, offset, *, more_before=False, more_after=False):
    offset = _original_index(text, folded, offset)
    start, end = max(0, offset - 18), offset + 65
    return (
        ("…" if start or more_before else "")
        + " ".join(text[start:end].split())
        + ("…" if end < len(text) or more_after else "")
    )


def match_text(text, folded, required, terms):
    if any(t not in folded for t in required):
        return None
    hits = (folded.find(t) for t in terms)
    offset = min((h for h in hits if h >= 0), default=-1)
    return _snippet(text, folded, offset) if offset >= 0 else ""


def match_file(path, required, terms, location=None):
    """Keep overlap for split matches and enough context for the first hit."""
    missing = set(required)
    keep = max(map(len, terms)) + 96
    sample, tail, skipped = "", "", False
    byte_pos = 0
    # Keep corrupt byte positions stable for search → page jumps, replacing
    # undecodable bytes only in the short excerpt returned to the UI.
    with path.open(
        "r", encoding="utf-8", errors="surrogateescape", newline=""
    ) as stream:
        while True:
            block = stream.read(CHUNK)
            if not block:
                break
            if not byte_pos and block.startswith("\ufeff"):
                byte_pos = 3
                block = block[1:]
            text = tail + block
            folded = text.casefold()
            missing = {term for term in missing if term not in folded}
            if not sample:
                offset = min(
                    (i for t in required if (i := folded.find(t)) >= 0), default=-1
                )
                if offset >= 0:
                    if location is not None:
                        at = _original_index(text, folded, offset)
                        location["hit"] = byte_pos + len(
                            text[:at].encode("utf-8", "surrogateescape")
                        )
                    # Read a little more near the boundary for a complete excerpt.
                    if offset + 65 > len(folded) and len(block) == CHUNK:
                        extra = stream.read(66)
                        text += extra
                        folded = text.casefold()
                        missing = {term for term in missing if term not in folded}
                    sample = (
                        _snippet(
                            text,
                            folded,
                            offset,
                            more_before=skipped,
                            more_after=len(block) == CHUNK,
                        )
                        .encode("utf-8", "surrogateescape")
                        .decode("utf-8", "replace")
                    )
            if sample and not missing:
                return sample
            skipped = skipped or len(text) > keep
            if not sample and len(text) > keep:
                byte_pos += len(text[:-keep].encode("utf-8", "surrogateescape"))
            tail = text[-keep:]
    return None if missing else sample


def rank(key, tags, phrase):
    title = label(key).casefold()
    if title == phrase:
        return 0
    if title.startswith(phrase):
        return 1
    if any(t.casefold() == phrase for t in tags):
        return 2
    if phrase in title:
        return 3
    if phrase in key.casefold() or any(phrase in t.casefold() for t in tags):
        return 4
    return 5
