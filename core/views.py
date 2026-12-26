"""Named graph views. Keep positions and filters, never the note bodies."""

import math
from datetime import datetime

LAYERS = ("link", "manual", "tag", "mention", "term", "folder")
MAX_VIEWS = 32
MAX_POINTS = 60_000
INVALID = "图谱视图数据异常，已保留原文件。"


def _check(predicate):
    if not predicate:
        raise ValueError(INVALID)


def _name(name):
    if (
        not isinstance(name, str)
        or not name.strip()
        or len(name.strip()) > 60
        or any(ord(c) < 32 for c in name)
    ):
        raise ValueError("请输入 1 到 60 个字符的视图名")
    return name.strip()


def _key(value):
    _check(isinstance(value, str) and len(value) <= 2048 and "\0" not in value)
    return value


def _number(value, low=-10_000_000, high=10_000_000):
    _check(
        type(value) in (float, int) and low <= value <= high and math.isfinite(value)
    )
    return round(value, 4)


def _model(snapshot):
    _check(isinstance(snapshot, dict))
    graph = snapshot.get("layout")
    _check(isinstance(graph, dict))
    coords = graph.get("positions")
    _check(isinstance(coords, list) and len(coords) <= MAX_POINTS)
    indexed = {}
    for item in coords:
        _check(isinstance(item, list) and len(item) == 3)
        key, x, y = item
        _check(_key(key) and key not in indexed)
        indexed[key] = [key, _number(x), _number(y)]
    layout = {
        "width": _number(graph.get("width"), 1, 100_000),
        "height": _number(graph.get("height"), 1, 100_000),
        "zoom": _number(graph.get("zoom"), 0.01, 4.5),
        "tx": _number(graph.get("tx")),
        "ty": _number(graph.get("ty")),
        "changed": graph.get("changed") is True,
        "focusPath": graph.get("focusPath") is True,
        "positions": list(indexed.values()),
    }
    coloring = snapshot.get("coloring", "")
    _check(coloring in ("", "folder", "tag", "favorite"))
    layers = snapshot.get("layers")
    _check(
        isinstance(layers, list)
        and len(layers) <= len(LAYERS)
        and all(l in LAYERS for l in layers)
    )
    depth = snapshot.get("depth")
    _check(type(depth) is int and depth in (1, 2, 3))
    path = snapshot.get("path")
    if path is not None:
        _check(isinstance(path, dict))
        path = {
            "source": _key(path.get("source")),
            "target": _key(path.get("target")),
            "explicit": path.get("explicit") is True,
        }
    return {
        "layout": layout,
        "layers": list(dict.fromkeys(layers)),
        "coloring": coloring,
        "depth": depth,
        "path": path,
        "focus": _key(snapshot.get("focus", "")),
        "folder": _key(snapshot.get("folder", "")),
        "selected": _key(snapshot.get("selected", "")),
        "isolated": snapshot.get("isolated") is True,
        "panel": snapshot.get("panel") is not False,
    }


def _records(meta):
    views = meta.get("views", {})
    _check(isinstance(views, dict) and len(views) <= MAX_VIEWS)
    return views


def _info(name, record):
    _check(isinstance(record, dict))
    layout = record.get("layout")
    _check(isinstance(layout, dict) and isinstance(layout.get("positions"), list))
    return {
        "name": _name(name),
        "count": len(layout["positions"]),
        "local": bool(record.get("focus")),
        "path": bool(record.get("path")),
        "updated": _key(record.get("updated", "")),
    }


def request(meta, action, name="", payload=None):
    views = _records(meta)
    if action == "list":
        entries = [_info(k, v) for k, v in views.items()]
        return sorted(entries, key=lambda e: e["updated"], reverse=True)
    name = _name(name)
    if action == "create":
        if any(n.casefold() == name.casefold() for n in views):
            raise ValueError("已有同名视图，请更换名称。")
        if len(views) >= MAX_VIEWS:
            raise ValueError("视图过多，请先删除不需要的视图。")
    elif name not in views:
        raise ValueError("图谱视图不存在")
    if action == "open":
        return _model(views[name])
    if action == "remove":
        del views[name]
        return
    if action not in ("create", "replace"):
        raise ValueError("未知视图操作")
    data = _model(payload)
    count = len(data["layout"]["positions"])
    if not count:
        raise ValueError("当前图谱没有可保存的节点")
    total = count + sum(_info(k, v)["count"] for k, v in views.items() if k != name)
    if total > MAX_POINTS:
        raise ValueError("视图过多，请先删除不需要的视图。")
    data["updated"] = datetime.now().isoformat(timespec="microseconds")
    views[name] = data
    meta["views"] = views
    return _info(name, data)


def remap(meta, changes):
    """Apply along with the library's existing atomic document metadata write."""
    if not isinstance(meta.get("views"), dict):
        return
    for item in meta["views"].values():
        try:
            model = _model(item)
        except ValueError:
            continue  # a damaged view must not prevent unrelated note operations

        def rename(key):
            return changes.get(key, key)

        for key in ("selected", "focus"):
            item[key] = rename(model[key])
        path = model["path"]
        if path:
            path.update(source=rename(path["source"]), target=rename(path["target"]))
            item["path"] = path if path["source"] and path["target"] else None
        coords = model["layout"]["positions"]
        # A newly created note may legitimately reuse a former filename.
        item["layout"]["positions"] = list(
            {rename(k): [rename(k), x, y] for k, x, y in coords if rename(k)}.values()
        )
