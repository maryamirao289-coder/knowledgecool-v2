"""Bounded UTF-8 reading for large Markdown and text files."""

from pathlib import Path

PAGE_BYTES = 128 * 1024
OVERLAP = 4096


def _boundary(stream, offset, size):
    # Align to a codepoint boundary without splitting a CRLF pair.
    if offset <= 0 or offset >= size:
        return min(size, max(0, offset))
    stream.seek(offset - 1)
    window = stream.read(5)
    if window.startswith(b"\r\n"):
        return offset + 1
    for extra, byte in enumerate(window[1:]):
        if byte & 0xC0 != 0x80:
            return offset + extra
    # A multibyte character may also be the final character in the file.
    return size if size - offset < 4 else offset


def read_page(path: Path, index=0, hit=None):
    if (
        type(index) is not int
        or index < 0
        or hit is not None
        and (type(hit) is not int or hit < 0)
    ):
        raise ValueError("页码无效")
    with path.open("rb") as stream:
        size = stream.seek(0, 2)
        count = max(1, (size + PAGE_BYTES - 1) // PAGE_BYTES)
        if (
            count > 1
            and size % PAGE_BYTES in (1, 2, 3)
            and _boundary(stream, (count - 1) * PAGE_BYTES, size) == size
        ):
            count -= 1
        if hit is not None:
            index = hit // PAGE_BYTES
        index = min(count - 1, index)
        start = index * PAGE_BYTES
        end = (index + 1) * PAGE_BYTES if index < count - 1 else size
        # The initial search view may straddle a page edge. Standalone page
        # reads always abut exactly, so manual navigation never drops bytes.
        if hit is not None and hit - start < OVERLAP:
            start -= OVERLAP
        if hit is not None and end - hit < OVERLAP:
            end += OVERLAP
        start = _boundary(stream, start, size)
        end = _boundary(stream, end, size)
        stream.seek(start)
        data = stream.read(end - start)
    text = data.decode("utf-8" if start else "utf-8-sig", errors="replace")
    return {
        "index": index,
        "count": count,
        "size": size,
        "text": text.replace("\r\n", "\n").replace("\r", "\n"),
    }
