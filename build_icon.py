import struct
from pathlib import Path


def rounded_rect(x, y, left, top, right, bottom, radius):
    if left + radius <= x <= right - radius and top <= y <= bottom:
        return True
    if top + radius <= y <= bottom - radius and left <= x <= right:
        return True
    for cx, cy in ((left + radius, top + radius), (right - radius, top + radius), (left + radius, bottom - radius), (right - radius, bottom - radius)):
        if (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2:
            return True
    return False


def pixel(x, y, size):
    # A compact knowledge-card mark: three colored note layers on a deep blue tile.
    scale = size / 256.0
    bg = (13, 27, 47, 255)
    if rounded_rect(x, y, int(10 * scale), int(10 * scale), int(246 * scale), int(246 * scale), int(42 * scale)):
        bg = (20, 57, 83, 255)
    if (x - 128 * scale) ** 2 + (y - 128 * scale) ** 2 < (102 * scale) ** 2:
        bg = (23, 67, 93, 255)
    cards = [
        (50, 68, 204, 91, (96, 214, 255, 255)),
        (50, 108, 180, 131, (156, 244, 195, 255)),
        (50, 148, 156, 171, (247, 216, 139, 255)),
    ]
    for left, top, right, bottom, color in cards:
        if rounded_rect(x, y, int(left * scale), int(top * scale), int(right * scale), int(bottom * scale), int(8 * scale)):
            return color
    # Small star/spark at the top-right gives the mark its AI cue.
    cx, cy = 197 * scale, 52 * scale
    if abs(x - cx) + abs(y - cy) < 19 * scale:
        return (246, 234, 177, 255)
    return bg


def dib_for(size):
    rgba = bytearray()
    for y in range(size - 1, -1, -1):
        for x in range(size):
            r, g, b, a = pixel(x, y, size)
            rgba.extend((b, g, r, a))
    mask_row = ((size + 31) // 32) * 4
    mask = bytes(mask_row * size)
    header = struct.pack("<IIIHHIIIIII", 40, size, size * 2, 1, 32, 0, len(rgba), 0, 0, 0, 0)
    return header + rgba + mask


def make_ico(path):
    sizes = [16, 32, 48, 64, 256]
    images = [dib_for(size) for size in sizes]
    header = struct.pack("<HHH", 0, 1, len(images))
    entries = bytearray()
    offset = 6 + 16 * len(images)
    for size, image in zip(sizes, images):
        entries.extend(struct.pack("<BBBBHHII", 0 if size == 256 else size, 0 if size == 256 else size, 0, 0, 1, 32, len(image), offset))
        offset += len(image)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(header + entries + b"".join(images))


if __name__ == "__main__":
    make_ico(Path(__file__).resolve().parent / "assets" / "knowledge_base.ico")
