import { mergePositions } from "./positions";
import { tr } from "./lang";
import { layout } from "./layout";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const font = '"Segoe UI","Microsoft YaHei UI",sans-serif';
const colors = [
  "doc",
  "tag",
  "term",
  "folder",
  "manual",
  "link",
  "mention",
  "line",
  "text",
  "muted",
  "surface",
  "active",
  "soft",
];
const label = (node) => (node.kind === "tag" ? "#" : "") + node.label;

function arrow(ctx, a, b, r, color) {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const x = b.x - (r + 3) * cos,
    y = b.y - (r + 3) * sin;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - 8 * cos + 3 * sin, y - 8 * sin - 3 * cos);
  ctx.lineTo(x - 8 * cos - 3 * sin, y - 8 * sin + 3 * cos);
  ctx.fillStyle = color;
  ctx.fill();
}

function dot(ctx, node, color, surface, selected, connected) {
  const { x, y, r, kind } = node;
  if (selected || connected) {
    ctx.beginPath();
    ctx.arc(x, y, r + (selected ? 7 : 5), 0, Math.PI * 2);
    ctx.fillStyle = color + "24";
    ctx.fill();
    if (selected) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  ctx.beginPath();
  if (kind === "term") {
    ctx.moveTo(x, y - r - 1);
    ctx.lineTo(x + r + 1, y);
    ctx.lineTo(x, y + r + 1);
    ctx.lineTo(x - r - 1, y);
    ctx.closePath();
  } else if (kind === "folder") {
    ctx.roundRect(x - r, y - r * 0.82, r * 2, r * 1.65, 3);
  } else ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.strokeStyle = surface;
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  if (kind === "tag" || selected) {
    ctx.beginPath();
    ctx.arc(x, y, kind === "tag" ? r * 0.45 : r * 0.27, 0, Math.PI * 2);
    ctx.fillStyle = surface;
    ctx.fill();
  }
}

export function mapCanvas(canvas, options) {
  let ctx = canvas.getContext("2d", { alpha: true });
  const container = canvas.parentElement;
  const style = getComputedStyle(canvas);
  const color = Object.fromEntries(
    colors.map((name) => [
      name,
      style.getPropertyValue("--graph-" + name).trim() ||
        style.getPropertyValue("--" + name).trim(),
    ]),
  );
  let width,
    height,
    dpr,
    frame,
    worker,
    drag,
    hover = "",
    keyboard = "";
  let groups,
    emphasis = "";
  const ink = (node) => groups?.items.get(node.id)?.color || color[node.kind];
  let points = new Map(),
    lines = [],
    selected = "",
    matches = null,
    current;
  let tx = 0,
    ty = 0,
    zoom = 1,
    disposed = false,
    changed = false;
  let drawn = [],
    routeIds,
    routeEdges,
    focusPath = false;
  let cache, pendingSelect, firstClick, lastOpen, topology;
  const tooltip = container.querySelector(".nodeTip");
  const percent = container.querySelector(".zoomPercent");
  const draw = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(paint);
  };
  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    const prevW = width,
      prevH = height;
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    if (changed && prevW && prevH) {
      tx += (width - prevW) / 2;
      ty += (height - prevH) / 2;
      draw();
    } else if (focusPath) fitPath();
    else fit();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  function fit() {
    focusPath = false;
    bounds();
  }
  function fitPath() {
    if (!routeIds) return fit();
    focusPath = true;
    bounds(routeIds);
  }
  function bounds(ids = null) {
    if (!points.size || !width || !height) return draw();
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const p of points.values()) {
      if (ids && !ids.has(p.id)) continue;
      left = Math.min(left, p.x - p.width / 2 - 16);
      top = Math.min(top, p.y - p.r - 20);
      right = Math.max(right, p.x + p.width / 2 + 16);
      bottom = Math.max(bottom, p.y + p.r + 42);
    }
    const pad = width < 520 ? 22 : 48;
    const vPad = height < 420 ? 45 : 62;
    zoom = clamp(
      Math.min(
        (width - pad * 2) / (right - left),
        (height - vPad * 2) / (bottom - top),
      ),
      0.01,
      1.35,
    );
    tx = width / 2 - ((left + right) / 2) * zoom;
    ty = height / 2 - ((top + bottom) / 2) * zoom;
    changed = false;
    draw();
  }
  function center(id, reset = false) {
    const p = points.get(id);
    if (!p) {
      if (current?.nodes.has(id)) pendingSelect = { id, reset };
      return;
    }
    pendingSelect = null;
    if (reset) zoom = clamp(zoom, 0.94, 1.45);
    tx = width / 2 - p.x * zoom;
    ty = height / 2 - p.y * zoom;
    changed = true;
    draw();
  }
  function scale(factor, x = width / 2, y = height / 2) {
    const next = clamp(zoom * factor, 0.01, 4.5);
    tx = x - ((x - tx) * next) / zoom;
    ty = y - ((y - ty) * next) / zoom;
    zoom = next;
    changed = true;
    draw();
  }
  function paint() {
    frame = 0;
    if (!canvas.isConnected || !width || !height) return;
    scene();
  }
  function scene(exporting = false) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineJoin = "round";
    percent.textContent = Math.round(zoom * 100) + "%";
    const hot = exporting ? selected : hover || keyboard || selected;
    const near = current?.neighbors.get(hot);
    const visible = [];
    for (const p of points.values()) {
      p.sx = p.x * zoom + tx;
      p.sy = p.y * zoom + ty;
      p.sr = clamp(p.r * Math.sqrt(zoom), 1.8, 22);
      const grouped =
        !!emphasis && groups?.items.get(p.id)?.key === emphasis && !routeIds;
      const active = p.id === hot || p.id === selected;
      const connected = routeIds ? routeIds.has(p.id) : near?.has(p.id);
      const hit = matches?.has(p.id) || grouped;
      p.priority =
        (active ? 1e6 : 0) +
        (connected ? 1e5 : 0) +
        (hit ? 1e4 : 0) +
        Math.min(1000, p.degree);
      p.dim =
        !active &&
        !connected &&
        (routeIds ||
          ((matches || emphasis) && !hit) ||
          (!!near?.size && !matches && !emphasis && !drag));
      if (p.sx > -160 && p.sx < width + 160 && p.sy > -70 && p.sy < height + 55)
        visible.push(p);
    }
    const drawLine = (e, focus) => {
      const { a, b, kind } = e;
      if (
        Math.min(a.sx, b.sx) > width ||
        Math.max(a.sx, b.sx) < 0 ||
        Math.min(a.sy, b.sy) > height ||
        Math.max(a.sy, b.sy) < 0
      )
        return;
      const important = kind === "link" || kind === "manual";
      const ink = color[kind];
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.lineWidth = focus ? (routeIds ? 3.1 : 2.05) : important ? 1.6 : 1.15;
      ctx.globalAlpha = focus
        ? 0.94
        : routeIds
          ? 0.05
          : a.dim || b.dim
            ? 0.1
            : important
              ? 0.58
              : 0.34;
      ctx.strokeStyle = ink;
      if (kind === "mention" || kind === "term") ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (kind === "link" && (zoom > 0.48 || focus))
        arrow(ctx, { x: a.sx, y: a.sy }, { x: b.sx, y: b.sy }, b.sr, ink);
    };
    const top = [];
    for (const e of lines) {
      if (
        routeEdges ? routeEdges.has(e.edge) : e.a.id === hot || e.b.id === hot
      )
        top.push(e);
      else drawLine(e, false);
    }
    for (const e of top) drawLine(e, true);
    visible.sort((a, b) => b.priority - a.priority);
    for (const p of visible) {
      ctx.globalAlpha = p.dim ? (routeIds ? 0.19 : 0.36) : 1;
      dot(
        ctx,
        { x: p.sx, y: p.sy, r: p.sr, kind: p.kind },
        ink(p),
        color.surface,
        p.id === hot || p.id === selected,
        (routeIds ? routeIds.has(p.id) : near?.has(p.id)) ||
          matches?.has(p.id) ||
          (!!emphasis && groups?.items.get(p.id)?.key === emphasis),
      );
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const placed = [];
    const pointRows = new Map();
    for (const n of visible) {
      const bin = Math.floor(n.sy / 40);
      if (!pointRows.has(bin)) pointRows.set(bin, []);
      pointRows.get(bin).push(n);
    }
    const ySlots = new Map();
    const overlap = (x, y, w, node) => {
      const row = Math.floor(y / 40);
      for (let j = row - 1; j <= row + 1; j++) {
        if (
          pointRows
            .get(j)
            ?.some(
              (p) =>
                p !== node &&
                Math.abs(p.sy - y) < 10 + p.sr &&
                Math.abs(p.sx - x) < w / 2 + p.sr + 3,
            )
        )
          return true;
      }
      const bin = Math.floor(y / 20);
      for (let i = bin - 1; i <= bin + 1; i++) {
        const near = ySlots.get(i);
        if (
          near?.some(
            (p) =>
              Math.abs(p.y - y) < 19 && Math.abs(p.x - x) < (w + p.w) / 2 + 6,
          )
        )
          return true;
      }
      if (!ySlots.has(bin)) ySlots.set(bin, []);
      ySlots.get(bin).push({ x, y, w });
      return false;
    };
    const size = clamp(13.5 * Math.sqrt(zoom), 11.5, 16);
    ctx.font = `500 ${size}px ${font}`;
    for (const n of visible) {
      n.caption = null;
      if (routeIds && n.dim && n.priority < 1e4) continue;
      if (
        zoom < 0.3 &&
        n.priority < 4 &&
        points.size > 150 &&
        placed.length > 30
      )
        continue;
      const active = n.priority >= 1e6 || routeIds?.has(n.id);
      const x = n.sx;
      let y = n.sy + n.sr + 16 + (active ? 3 : 0);
      const w = (n.width * size) / 13.5 + 6;
      if (overlap(x, y, w, n) && !active) {
        y = n.sy - n.sr - 14;
        if (overlap(x, y, w, n)) continue;
      }
      n.caption = { x, y, w };
      placed.push(n);
    }
    for (const n of placed.reverse()) {
      const { x, y } = n.caption;
      ctx.globalAlpha = n.dim ? 0.55 : 1;
      ctx.strokeStyle = color.surface;
      ctx.lineWidth = 4;
      ctx.strokeText(n.captionText, x, y);
      ctx.fillStyle =
        n.kind !== "doc" || n.priority >= 1e6 ? ink(n) : color.text;
      ctx.fillText(n.captionText, x, y);
    }
    ctx.globalAlpha = 1;
    if (exporting) return;
    drawn = visible;
    const p = points.get(hover || keyboard);
    if (p && !drag) {
      tooltip.hidden = false;
      const group = groups?.items.get(p.id);
      tooltip.textContent =
        (p.file?.key || p.label) +
        "  ·  " +
        p.degree +
        " " +
        tr("条连接") +
        (group ? "  ·  " + group.label : "");
      tooltip.style.left =
        clamp(
          p.sx - tooltip.offsetWidth / 2,
          6,
          width - tooltip.offsetWidth - 6,
        ) + "px";
      const y = p.sy - p.sr - tooltip.offsetHeight - 12;
      tooltip.style.top = (y < 5 ? p.sy + 44 : y) + "px";
    } else tooltip.hidden = true;
  }
  function image() {
    if (!points.size || !width || !height || !canvas.dataset.layout) return;
    const source = ctx,
      oldDpr = dpr;
    const output = document.createElement("canvas");
    const legend = groups?.legend || [];
    const cols = Math.max(1, Math.floor((width - 24) / 165));
    const extra = legend.length ? 16 + Math.ceil(legend.length / cols) * 25 : 0;
    const exportHeight = height + extra;
    dpr = Math.min(
      2.5,
      4096 / Math.max(width, exportHeight),
      Math.sqrt(9_000_000 / (width * exportHeight)),
    );
    output.width = Math.round(width * dpr);
    output.height = Math.round(exportHeight * dpr);
    try {
      ctx = output.getContext("2d");
      scene(true);
      if (legend.length) {
        ctx.fillStyle = color.surface;
        ctx.fillRect(0, height, width, extra);
        ctx.textAlign = "left";
        ctx.font = "500 13px " + font;
        const colWidth = (width - 24) / cols;
        legend.forEach((entry, index) => {
          const x = 18 + (index % cols) * colWidth,
            y = height + 18 + Math.floor(index / cols) * 25;
          ctx.fillStyle = entry.color;
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = color.text;
          const tail = " · " + entry.count;
          let text = entry.label;
          if (ctx.measureText(text + tail).width > colWidth - 27) {
            const chars = Array.from(text).slice(0, 36);
            while (
              chars.length &&
              ctx.measureText(chars.join("") + "…" + tail).width > colWidth - 27
            )
              chars.pop();
            text = chars.join("") + "…";
          }
          ctx.fillText(text + tail, x + 12, y);
        });
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = color.surface;
      ctx.fillRect(0, 0, output.width, output.height);
      return output.toDataURL("image/png");
    } finally {
      ctx = source;
      dpr = oldDpr;
      draw();
    }
  }
  function setGraph(graph, focus, saved = null) {
    worker?.terminate();
    current = graph;
    routeIds = routeEdges = null;
    focusPath = false;
    firstClick = lastOpen = pendingSelect = null;
    points = new Map();
    lines = [];
    drawn = [];
    hover = keyboard = "";
    drag = null;
    ctx.font = `500 13.5px ${font}`;
    const items = [];
    for (const n of graph.nodes.values()) {
      let text = label(n),
        title = text;
      if (ctx.measureText(text).width > 154) {
        const chars = [...text].slice(0, 32);
        while (chars.length > 2 && ctx.measureText(chars.join("")).width > 139)
          chars.pop();
        title = chars.join("") + "…";
      }
      const width = Math.max(46, Math.ceil(ctx.measureText(title).width));
      const degree = graph.neighbors.get(n.id).size;
      items.push({ id: n.id, width, degree, captionText: title });
    }
    const request = {
      items,
      edges: graph.edges.map((e) => [e.from, e.to]),
      focus,
      aspect: width / Math.max(1, height),
    };
    // A snapshot is only meaningful for the same connections, including their types.
    // File timestamps can reorder the results of an otherwise identical scan.
    topology = JSON.stringify([
      focus,
      graph.edges
        .map((e) =>
          JSON.stringify(
            e.kind === "manual"
              ? [e.kind, ...[e.from, e.to].sort()]
              : [e.kind, e.from, e.to],
          ),
        )
        .sort(),
    ]);
    const explicit =
      saved?.explicit && saved.positions.some(([id]) => graph.nodes.has(id));
    const reuse =
      saved &&
      (explicit || saved.topology === topology) &&
      saved.positions.length === graph.nodes.size &&
      saved.positions.every(([id]) => graph.nodes.has(id));
    function ready(coords) {
      if (disposed || current !== graph) return;
      if (explicit && !reuse)
        coords = mergePositions(coords, saved.positions, graph.neighbors);
      const locations = new Map(coords.map(([id, x, y]) => [id, { x, y }]));
      for (const item of items) {
        const n = graph.nodes.get(item.id);
        points.set(n.id, {
          ...n,
          ...item,
          ...locations.get(n.id),
          r: Math.min(17, 6.5 + Math.sqrt(item.degree) * 2.3),
        });
      }
      lines = graph.edges.map((e) => ({
        a: points.get(e.from),
        b: points.get(e.to),
        kind: e.kind,
        edge: e,
      }));
      if (reuse || explicit) {
        zoom = saved.zoom;
        tx = saved.tx + (width - saved.width) / 2;
        ty = saved.ty + (height - saved.height) / 2;
        changed = saved.changed;
        focusPath = !!saved.focusPath;
        if (changed || focusPath) draw();
        else fit();
      } else fit();
      container.classList.remove("layingOut");
      canvas.dataset.layout = "ready";
      if (!reuse && routeIds && !(explicit && saved.changed)) fitPath();
      if (pendingSelect) center(pendingSelect.id, pendingSelect.reset);
      cache = null;
    }
    cache = saved;
    container.classList.add("layingOut");
    delete canvas.dataset.layout;
    if (reuse) ready(saved.positions);
    else if (items.length < 55) ready(layout(request));
    else {
      try {
        const job = new Worker(new URL("./layout.worker.js", import.meta.url), {
          type: "module",
        });
        worker = job;
        job.onmessage = (event) => {
          job.terminate();
          ready(event.data);
        };
        job.onerror = (e) => {
          e.preventDefault();
          job.terminate();
          if (!disposed && current === graph) ready(layout(request));
        };
        job.postMessage(request);
      } catch {
        ready(layout(request));
      }
    }
  }
  function hit(x, y) {
    return (
      drawn.find((p) => (p.sx - x) ** 2 + (p.sy - y) ** 2 < (p.sr + 5) ** 2) ||
      drawn.find(
        (p) =>
          p.caption &&
          Math.abs(p.caption.x - x) < p.caption.w / 2 &&
          Math.abs(p.caption.y - y) < 10,
      )
    );
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    keyboard = "";
    const p = hit(e.offsetX, e.offsetY);
    drag = {
      x: e.offsetX,
      y: e.offsetY,
      ox: tx,
      oy: ty,
      node: p,
      px: p?.x,
      py: p?.y,
      moved: false,
    };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
  };
  canvas.onpointermove = (e) => {
    if (!e.isPrimary) return;
    if (drag) {
      const dx = e.offsetX - drag.x,
        dy = e.offsetY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      changed = true;
      if (drag.node) {
        drag.node.x = drag.px + dx / zoom;
        drag.node.y = drag.py + dy / zoom;
      } else {
        tx = drag.ox + dx;
        ty = drag.oy + dy;
      }
      draw();
    } else {
      const p = hit(e.offsetX, e.offsetY);
      const next = p?.id || "";
      if (next !== hover) {
        hover = next;
        keyboard = "";
        canvas.style.cursor = hover ? "pointer" : "grab";
        draw();
      }
    }
  };
  canvas.onpointerup = (e) => {
    if (!drag || !e.isPrimary) return;
    const { node, moved } = drag;
    drag = null;
    canvas.style.cursor = node ? "pointer" : "grab";
    if (!moved) {
      // Showing details changes the canvas width. Anchor the OS double click to
      // the original hit even if the second pointer-up is now over another dot.
      const twice =
        firstClick &&
        e.timeStamp - firstClick.time < 550 &&
        Math.hypot(e.clientX - firstClick.x, e.clientY - firstClick.y) < 5;
      const id = twice ? firstClick.id : node?.id || "";
      lastOpen = id;
      firstClick = { time: e.timeStamp, x: e.clientX, y: e.clientY, id };
      if (!twice) options.select(id, false, true);
    } else firstClick = lastOpen = null;
    draw();
  };
  canvas.onpointercancel = () => {
    drag = null;
    hover = "";
    draw();
  };
  canvas.onpointerleave = () => {
    hover = "";
    draw();
  };
  canvas.ondblclick = (e) => {
    const id = lastOpen ?? hit(e.offsetX, e.offsetY)?.id;
    firstClick = lastOpen = null;
    if (id) options.open(id);
    else fit();
  };
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      scale(
        Math.exp(clamp(-e.deltaY * 0.0018, -0.55, 0.55)),
        e.offsetX,
        e.offsetY,
      );
    },
    { passive: false },
  );
  canvas.onkeydown = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "+" || e.key === "=") scale(1.25);
    else if (e.key === "-") scale(0.8);
    else if (e.key === "0" || e.key === "Home") fit();
    else if (e.key === "Escape") {
      keyboard = hover = "";
      options.select("");
      draw();
    } else if (e.key === "Enter" && (keyboard || selected))
      options.open(keyboard || selected);
    else if (e.key === " " && keyboard) options.select(keyboard);
    else if (e.key.startsWith("Arrow")) {
      const keys = [...points.keys()];
      if (!keys.length) return;
      const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
      const idx = keys.indexOf(keyboard || selected);
      keyboard =
        keys[
          idx < 0
            ? dir === 1
              ? 0
              : keys.length - 1
            : (idx + dir + keys.length) % keys.length
        ];
      hover = "";
      center(keyboard);
      options.select(keyboard);
    } else return;
    e.preventDefault();
  };
  canvas.onblur = () => {
    keyboard = "";
    draw();
  };
  resize();
  return {
    fit,
    scale,
    center,
    setGraph,
    fitPath,
    image,
    groups(palette, key) {
      groups = palette;
      emphasis = key;
      draw();
    },
    path(route, fitNow = true) {
      routeIds = route ? new Set(route.nodes) : null;
      routeEdges = route ? new Set(route.edges) : null;
      hover = keyboard = "";
      if (route && (fitNow || (focusPath && !changed))) fitPath();
      else if (!route && focusPath) fit();
      else draw();
    },
    select(id) {
      if (pendingSelect?.id !== id) pendingSelect = null;
      selected = id;
      draw();
    },
    match(set) {
      matches = set;
      draw();
    },
    snapshot() {
      if (cache) return cache;
      return {
        width,
        height,
        zoom,
        tx,
        ty,
        changed,
        topology,
        focusPath,
        positions: [...points.values()].map((p) => [p.id, p.x, p.y]),
      };
    },
    destroy() {
      disposed = true;
      worker?.terminate();
      observer.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
