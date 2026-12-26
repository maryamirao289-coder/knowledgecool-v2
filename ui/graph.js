import {
  $,
  api,
  button as b,
  i,
  esc,
  select,
  identity,
  input,
  icons,
  num,
  toast,
  modal,
} from "./view";
import { tr } from "./lang";
import { network, matchNodes, subgraph, shortestPath } from "./network";
import { describePath, pathDialog } from "./routes";
import { followReference, forgetReference } from "./references";
import { mapCanvas } from "./mapCanvas";
import {
  relationList,
  nodeButton,
  linkDialog,
  unlinkDialog,
  category,
} from "./relations";
import { editor } from "./editor";
import { colorGroups, groupPalette } from "./groups";
import { namedViews } from "./views";
import { remapPositions } from "./positions";
import "./graph.css";

const layers = [
  ["link", "文档引用"],
  ["manual", "手动关联"],
  ["tag", "标签"],
  ["mention", "正文提及"],
  ["term", "共同术语"],
  ["folder", "文件夹"],
];
const initial = () => ({
  layers: new Set(
    layers.filter(([kind]) => kind !== "folder").map(([key]) => key),
  ),
  isolated: true,
  coloring: "",
  selected: "",
  focus: "",
  depth: 1,
  folder: "",
  query: "",
  saved: null,
  overview: null,
  path: null,
  panel: true,
  viewName: "",
});
let state = initial();
export const resetGraph = () => {
  state = initial();
};
export function remapGraph(changes) {
  const rename = (id) => (changes.has(id) ? changes.get(id) : id);
  state.selected = rename(state.selected);
  state.focus = rename(state.focus);
  if (state.path) {
    const source = rename(state.path.source),
      target = rename(state.path.target);
    state.path = source && target ? { ...state.path, source, target } : null;
  }
  state.overview = remapPositions(state.overview, changes);
  state.saved = remapPositions(state.saved, changes);
}
export function focusGraph(id) {
  state = { ...initial(), selected: id, focus: id, coloring: state.coloring };
}
const footer = () =>
  `<div class="mapLegend">${[
    ["doc", "文档"],
    ["tag", "标签"],
    ["term", "术语"],
    ["folder", "文件夹"],
  ]
    .filter(([kind]) => kind === "doc" || state.layers.has(kind))
    .map(
      ([kind, label]) =>
        `<span><i class="mapDot ${kind}"></i>${tr(label)}</span>`,
    )
    .join("")}</div>`;

export function graphView(main, { openDocument, go, startFromNotes }) {
  const s = state;
  let graph,
    data,
    shown,
    board,
    seq = 0,
    disposed = false,
    resultIndex = -1;
  main.innerHTML = `<div class="graphView">
    <div class="mapToolbar row">
      <div class="mapFind grow">
        <label class="search">${i("search")}${input("mapSearch", s.query, tr("查找笔记、标签或术语"), "search")}</label>
        <div id="mapResults" class="scroll" hidden></div>
      </div>
      <div id="folderSelect"></div>
      <div class="layerControl">
        ${b("layers", "sliders-horizontal", tr("筛选"))}
        <div class="mapFilters" hidden>
          <label class="field mapColor">${tr("文档节点着色")}
            ${select("colorNotes", { "": tr("按节点类型"), folder: tr("按顶层文件夹"), tag: tr("按首个标签"), favorite: tr("按收藏状态") }, s.coloring)}
          </label>
          <strong>${tr("显示关系")}</strong>
          ${layers
            .map(
              ([kind, label]) => `<label class="row">
            <input type="checkbox" data-layer="${kind}" ${s.layers.has(kind) ? "checked" : ""}>
            ${tr(label)}<span class="grow"></span><i class="lineSample ${kind}"></i></label>`,
            )
            .join("")}
          <label class="row"><input type="checkbox" id="isolated" ${s.isolated ? "checked" : ""}>${tr("显示孤立文档")}</label>
          <small>${tr("虚线表示自动推测的关系，内容仅在本机分析。")}</small>
        </div>
      </div>
      ${b("mapViews", "layers", tr("视图"), "viewsButton", tr("保存或打开图谱视图"))}
      ${b("mapExport", "download", "", "icon", tr("导出当前图谱视野为 PNG"))}
      ${b("refreshMap", "refresh-cw", "", "icon", tr("重新扫描文档"))}
      ${b("panel", "panel-right", "", "icon", tr("切换信息栏"))}
    </div>
    <div class="mapBody">
     <div class="canvasWrap">
      <canvas id="map" tabindex="0" aria-label="${tr("知识图谱，方向键切换节点，回车打开")}"></canvas>
      <div class="mapStatus"></div>
      <div class="mapNotice" role="status"><div class="row">${i("loader-circle")}${tr("正在整理文档关系…")}</div></div>
      <div class="nodeTip" hidden></div>
      <div class="mapZoom row">
        ${b("zoomOut", "minus", "", "icon", tr("缩小"))}
        <button class="zoomPercent" data-act="fit" title="${tr("适应窗口")}">100%</button>
        ${b("zoomIn", "plus", "", "icon", tr("放大"))}
        ${b("fit", "scan", "", "icon", tr("适应窗口"))}
        ${b("relayout", "rotate-ccw", "", "icon", tr("重新布局"))}
      </div>
      <div class="legendWrap"></div>
     </div>
     <section class="inspector scroll" ${s.panel ? "" : "hidden"}></section>
    </div>
  </div>`;
  const root = main.firstElementChild,
    panel = $(".inspector"),
    canvas = $("#map"),
    notice = $(".mapNotice"),
    search = $("#mapSearch"),
    results = $("#mapResults"),
    filters = $(".mapFilters");
  const current = () => root.isConnected && !disposed;
  const compact = () => innerWidth < 1050;
  if (compact() && !s.selected) {
    panel.hidden = true;
    s.panel = false;
  }

  let panelTimer;
  function showPanel(show) {
    clearTimeout(panelTimer);
    s.panel = show;
    panel.hidden = !show;
    root.querySelector("[data-act=panel]").classList.toggle("on", show);
    root
      .querySelector("[data-act=panel]")
      .setAttribute("aria-pressed", String(show));
  }
  let limits = {},
    route;
  const example = "电子入门/从这里开始.md";
  const exampleButton = () =>
    b(
      "exampleNotes",
      "book-open",
      tr(graph.nodes.has(example) ? "打开电子入门示例" : "添加示例笔记"),
      "soft",
    );
  function showExample() {
    if (graph.nodes.has(example)) return openDocument(example);
    modal(
      tr("添加示例笔记"),
      `<p>${tr("从 PWM 到 PI 调节，跟着一盏灯读懂 8 篇相互关联的笔记。")}</p>
      <p>${tr("将在当前文档目录新建「电子入门」文件夹，写入 8 个中文 Markdown 文件。已有同名文件夹时不会写入。无需 API。")}</p>`,
      async () => {
        const key = await api("install_example");
        if (!current()) return;
        Object.assign(s, initial(), { folder: "电子入门", selected: key });
        openDocument(key);
      },
      tr("添加并打开"),
    );
  }
  let review = "";
  function reviewGroups(docs) {
    const groups = [
      [
        "missingDocs",
        "引用待处理",
        s.layers.has("link")
          ? docs.filter((n) => graph.missing[n.id]?.length)
          : [],
      ],
      [
        "unlinkedDocs",
        "孤立文档",
        docs.filter((n) => shown.neighbors.get(n.id).size === 0),
      ],
    ].filter(([, , items]) => items.length);
    if (!groups.length) {
      review = "";
      return "";
    }
    const list = groups.find(([key]) => key === review)?.[2] || [];
    if (!list.length) review = "";
    const limit = limits[review] || 6;
    return `<section class="reviewNotes">
      <div class="row wrap">${groups.map(([key, title, items]) => `<button type="button" data-act="reviewNotes" data-val="${key}" aria-expanded="${key === review}" class="${key === review ? "on" : ""}">${tr(title)} <b>${num(items.length)}</b></button>`).join("")}</div>
      ${list
        .slice(0, limit)
        .map((n) =>
          nodeButton(
            n,
            "locate",
            review === "missingDocs" ? graph.missing[n.id][0].text : n.id,
          ),
        )
        .join("")}
      ${list.length > limit ? b("moreLinks", "chevron-down", tr("展开其余") + " (" + (list.length - limit) + ")", "moreLinks", "", review) : ""}
    </section>`;
  }
  function setPath(config, path) {
    s.path = config;
    route = path;
    board.path(path);
    board.select(s.selected);
    if (route) showPanel(true);
    describe();
    status();
  }
  function describe(keep = false) {
    if (!keep) limits = {};
    if (!graph || !current()) return;
    if (route) {
      panel.innerHTML = describePath(route, shown);
      panel.scrollTop = 0;
      icons();
      return;
    }
    const node = shown.nodes.get(s.selected);
    const issues = (data.skipped?.length || 0) + (data.truncated?.length || 0);
    const warning =
      (data.warning
        ? `<p class="mapWarnings">${esc(tr(data.warning))}</p>`
        : "") +
      (issues
        ? `<details class="mapWarnings"><summary>${tr("部分文档未完整索引")} (${issues})</summary>
    ${(data.skipped || []).map((k) => `<p>${esc(k)} · ${tr("无法读取")}</p>`).join("")}
    ${(data.truncated || []).map((k) => `<p>${esc(k)} · ${tr("仅分析前 1 MB")}</p>`).join("")}</details>`
        : "");
    const close = b("closeInspector", "x", "", "icon", tr("关闭详情"));
    const summary = `<div class="row infoTitle">${node ? b("mapOverview", "arrow-left", "", "icon", tr("图谱概览")) : ""}<strong class="grow">${tr(node ? "节点详情" : "图谱概览")}</strong>${close}</div>`;
    if (!node) {
      const docs = [...shown.nodes.values()].filter((n) => n.kind === "doc");
      const top = docs
        .slice()
        .sort(
          (a, b) =>
            shown.neighbors.get(b.id).size - shown.neighbors.get(a.id).size,
        )
        .slice(0, 6);
      const isolated = top.every((n) => !shown.neighbors.get(n.id).size);
      panel.innerHTML =
        summary +
        `<div class="mapGuide">
        ${i("waypoints")}
        <h3>${tr("从一个节点开始")}</h3>
        <p>${tr("单击查看关联，双击打开文档。拖动节点调整位置，滚轮缩放。")}</p>
        </div>
        ${warning}
        ${reviewGroups(docs)}
        ${
          top.length
            ? `<div class="relationGroup">
          <h4 class="row">${i("file-text")}${tr(isolated ? "最近更新" : "连接较多的文档")}</h4>
          ${top.map((n) => nodeButton(n, "locate", shown.neighbors.get(n.id).size + " " + tr("条连接"))).join("")}
        </div>`
            : ""
        }
        <div class="mapHelp"><h4>${tr("如何连接笔记")}</h4>
        <p>${tr("编辑笔记时输入 [[文档名]]，或选中节点后添加关联。")}</p>
        <small>${tr("虚线表示自动推测的关系，内容仅在本机分析。")}</small>
        ${exampleButton()}</div>`;
    } else {
      const doc = node.kind === "doc";
      panel.innerHTML =
        summary +
        `<div class="nodeDetails">
        <div class="row"><span class="nodeSymbol ${node.kind}">${i(category[node.kind][0])}</span><small>${tr(category[node.kind][1])}</small></div>
        <h2>${esc(node.label)}</h2>
        <small>${esc(doc ? node.id : node.kind === "folder" ? node.id.slice(7) : "")}</small>
        ${doc && s.layers.has("tag") && node.file.tags.length ? `<div class="row wrap tags">${node.file.tags.map((t) => b("pickNode", "", "#" + t, "soft", "", "tag:" + t)).join("")}</div>` : ""}
        <div class="row wrap nodeActions">
          ${doc ? b("openDoc", "book-open", tr("打开文档"), "primary", "", node.id) : ""}
          ${s.focus === node.id ? "" : b("focusNode", "focus", tr("聚焦"), "soft", "", node.id)}
          ${doc && !data.warning ? b("linkDoc", "link-2", tr("关联文档"), "", "", "" + node.id) : ""}
          ${doc && shown.nodes.size > 1 ? b("findPath", "waypoints", tr("查找路径"), "", "", "" + node.id) : ""}
          ${doc ? b("askNode", "book-open", tr("引用笔记提问"), "", "", node.id) : ""}
          ${node.kind !== "folder" ? b("askKeyword", "message-circle", tr("用关键词提问"), "", tr("仅将名称带入新会话，确认后发送"), node.label) : ""}
        </div></div>
        ${relationList(graph, node.id, "pickNode", { layers: s.layers, nodes: shown.nodes }, limits)}
        ${warning}`;
    }
    if (!keep) panel.scrollTop = 0;
    icons();
  }
  let highlighted = "",
    paletteBy,
    paintFor,
    legendKey,
    painted;
  function paintGroups() {
    if (paintFor !== graph || paletteBy !== s.coloring) {
      paletteBy = s.coloring;
      paintFor = graph;
      highlighted = "";
      painted = groupPalette(
        graph.nodes,
        s.coloring,
        document.documentElement.dataset.theme !== "浅色",
      );
      legendKey = null;
    }
    if (legendKey !== shown) {
      legendKey = shown;
      groups = colorGroups(shown.nodes, s.coloring, painted);
      const names = {
        root: "文档根目录",
        untagged: "无标签",
        plain: "未收藏",
        starred: "已收藏",
        rest: "其他分组",
      };
      for (const entry of groups.legend) {
        entry.label = Object.hasOwn(names, entry.key)
          ? tr(names[entry.key])
          : (entry.key.startsWith("t:") ? "#" : "") + entry.key.slice(2);
      }
    }
    if (!groups.legend.some((g) => g.key === highlighted)) highlighted = "";
    board.groups(groups, highlighted);
    const wrap = $(".legendWrap");
    wrap.classList.toggle("colored", !!s.coloring);
    if (!s.coloring) {
      wrap.innerHTML = footer();
      return;
    }
    const scroll = wrap.scrollTop;
    wrap.innerHTML = `<div class="groupLegend">
      ${groups.legend
        .map(
          (
            { key, color, label, count },
            index,
          ) => `<button type="button" data-act="highlightGroup" data-val="${index}" aria-pressed="${highlighted === key}" title="${esc(label)} · ${tr("点击突出这组文档，再次点击取消")}">
      <i style="background:${color}"></i><span class="truncate">${esc(label)}</span><small>${num(count)}</small></button>`,
        )
        .join("")}
    </div>`;
    wrap.scrollTop = scroll;
  }
  let groups;
  function status() {
    root.querySelector("[data-act=mapExport]").disabled = !shown.nodes.size;
    const n = [...shown.nodes.values()].filter((n) => n.kind === "doc").length;
    const f = graph.nodes.get(s.focus);
    $(".mapStatus").innerHTML = `<div class="row wrap">
      ${
        route
          ? b("clearPath", "arrow-left", tr("退出路径"), "soft")
          : f
            ? b("global", "arrow-left", tr("全局图谱"), "soft") +
              select(
                "depth",
                { 1: tr("一层关联"), 2: tr("两层关联"), 3: tr("三层关联") },
                String(s.depth),
              )
            : `<strong>${tr("全局图谱")}</strong>`
      }
      <small>${num(n)} ${tr("篇文档")} · ${num(shown.edges.length)} ${tr("条连接")}</small>
    </div>`;
    paintGroups();
    if (shown.nodes.size) {
      notice.hidden = true;
      notice.textContent = "";
    } else {
      const empty = !data.files.length;
      notice.hidden = false;
      notice.innerHTML = `<div class="mapEmpty">${i(empty ? "network" : "search-x")}
        <h2>${tr(empty ? "保存第一篇笔记后，这里会出现知识图谱" : "没有符合筛选条件的文档")}</h2>
        <p>${tr(empty ? "保存问答、在「我的文档」中新建笔记，或切换到已有的文档目录。" : "试试开启孤立文档，或查看全部文件夹。")}</p>
        <div class="row">${empty ? b("firstNote", "file-plus-2", tr("新建笔记"), "primary") + exampleButton() + b("folder", "folder-open", tr("选择文档目录")) : b("resetMap", "refresh-cw", tr("重置筛选"), "primary")}</div>
      </div>`;
    }
    icons();
  }
  function openView(view, name) {
    if (!current()) return;
    const { layout, layers: enabled, ...options } = view;
    if (options.folder && !data.folders.includes(options.folder))
      options.folder = "";
    const expectedFocus = options.focus;
    const expectedPath = options.path;
    Object.assign(s, options, {
      layers: new Set(enabled),
      query: "",
      saved: { ...layout, explicit: true },
      overview: null,
      viewName: name,
    });
    $("#mapFolder").value = s.folder;
    $("#colorNotes").value = s.coloring;
    $("#isolated").checked = s.isolated;
    for (const el of root.querySelectorAll("[data-layer]"))
      el.checked = s.layers.has(el.dataset.layer);
    search.value = "";
    results.hidden = true;
    render(true);
    if ((expectedPath && !route) || (expectedFocus && !s.focus))
      toast(tr("部分节点或路径已变化，已打开可用的图谱。"));
    else toast(tr("已打开视图 · ") + name);
  }
  function render(restore = false) {
    if (!current()) return;
    shown = subgraph(graph, s);
    if (s.focus && !shown.nodes.has(s.focus)) {
      s.focus = "";
      shown = subgraph(graph, s);
    }
    if (!shown.nodes.has(s.selected)) s.selected = "";
    board.setGraph(shown, s.focus, restore ? s.saved : null);
    board.select(s.selected);
    route =
      s.path &&
      shortestPath(shown, s.path.source, s.path.target, s.path.explicit);
    if (!route) s.path = null;
    board.path(route, false);
    status();
    describe();
    filter(false);
    showPanel(s.panel);
    if (!shown.nodes.size) {
      panel.hidden = true;
      root.querySelector("[data-act=panel]").classList.remove("on");
      root
        .querySelector("[data-act=panel]")
        .setAttribute("aria-pressed", "false");
    }
  }
  function pick(id, locate = false, pointer = false) {
    clearTimeout(panelTimer);
    if (!graph) return;
    if (route) setPath(null, null);
    if (id && !shown.nodes.has(id)) {
      const node = graph.nodes.get(id);
      if (!node) return;
      s.folder = "";
      s.isolated = true;
      if (node.kind !== "doc") {
        s.layers.add(node.kind);
        root.querySelector('[data-layer="' + node.kind + '"]').checked = true;
      }
      $("#mapFolder").value = "";
      $("#isolated").checked = true;
      s.focus = "";
      render();
    }
    s.selected = id;
    board.select(id);
    if (id) {
      if (pointer && panel.hidden) {
        // Keep the next click on the canvas until a possible double click.
        panelTimer = setTimeout(() => {
          if (current() && id === s.selected) showPanel(true);
        }, 330);
      } else showPanel(true);
    } else if (compact()) showPanel(false);
    if (locate && id) board.center(id, true);
    describe();
  }
  function focus(id) {
    if (!s.focus && id) s.overview = board.snapshot();
    s.path = null;
    s.selected = id || s.selected;
    s.focus = id;
    if (id && compact()) showPanel(false);
    if (!id && s.overview) {
      s.saved = s.overview;
      s.overview = null;
      render(true);
    } else render();
  }
  function open(id) {
    if (!graph || !shown?.nodes.has(id)) return;
    if (graph.nodes.get(id).kind === "doc") openDocument(id);
    else if (id) focus(id);
  }
  function filter(popup = true) {
    if (!graph) return;
    s.query = search.value;
    const q = s.query.trim();
    const items = q ? matchNodes(shown.nodes, q) : [];
    board.match(q ? new Set(items.map((n) => n.id)) : null);
    resultIndex = -1;
    results.hidden = !q || !popup;
    if (results.hidden) return;
    results.innerHTML =
      items
        .slice(0, 60)
        .map((n) =>
          nodeButton(n, "locate", n.file?.key || tr(category[n.kind][1])),
        )
        .join("") || `<p class="empty">${tr("未找到节点，请调整筛选条件")}</p>`;
    results.scrollTop = 0;
    icons();
  }
  async function load(refresh = false) {
    const token = ++seq;
    const refreshButton = root.querySelector("[data-act=refreshMap]");
    refreshButton.disabled = true;
    try {
      const result = await api("graph", refresh);
      if (!current() || token !== seq) return;
      data = result;
      graph = network(data);
      if (!data.folders.includes(s.folder)) s.folder = "";
      $("#folderSelect").innerHTML = select(
        "mapFolder",
        { "": tr("全部文件夹"), ...identity(data.folders) },
        s.folder,
      );
      if (board) s.saved = { ...board.snapshot(), explicit: !!s.viewName };
      else board = mapCanvas(canvas, { select: pick, open });
      render(true);
    } catch (err) {
      if (!current() || token !== seq) return;
      notice.hidden = false;
      notice.innerHTML = `<div class="mapEmpty">${i("network")}<h3>${tr("无法加载知识图谱")}</h3>
        <p>${esc(err.message)}</p>${b("refreshMap", "refresh-cw", tr("重新尝试"), "primary")}</div>`;
      icons();
    } finally {
      if (current() && token === seq) refreshButton.disabled = false;
    }
  }
  search.oninput = () => filter();
  search.onfocus = () => filter();
  search.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      if (!results.hidden) results.hidden = true;
      else {
        search.value = "";
        filter();
      }
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
    const entries = [...results.querySelectorAll("button")];
    if (!entries.length || results.hidden) return;
    e.preventDefault();
    if (e.key === "Enter") return entries[Math.max(0, resultIndex)].click();
    resultIndex =
      (resultIndex + (e.key === "ArrowDown" ? 1 : -1) + entries.length) %
      entries.length;
    entries.forEach((el, j) => el.classList.toggle("on", j === resultIndex));
    entries[resultIndex].scrollIntoView({ block: "nearest" });
  };
  root.onchange = (e) => {
    if (!graph) return;
    const el = e.target;
    if (el.id === "colorNotes") {
      s.coloring = el.value;
      paintGroups();
      return;
    }
    if (el.dataset.layer) {
      if (el.checked) s.layers.add(el.dataset.layer);
      else s.layers.delete(el.dataset.layer);
    } else if (el.id === "isolated") s.isolated = el.checked;
    else if (el.id === "mapFolder") {
      s.folder = el.value;
      s.focus = "";
    } else if (el.id === "depth") s.depth = Number(el.value);
    else return;
    render();
  };
  root.onpointerdown = (e) => {
    if (!e.target.closest(".mapFind")) results.hidden = true;
    if (!e.target.closest(".layerControl")) {
      filters.hidden = true;
      root.querySelector("[data-act=layers]").classList.remove("on");
    }
  };
  root.onkeydown = (e) => {
    if (e.key === "Escape") {
      filters.hidden = true;
      root.querySelector("[data-act=layers]").classList.remove("on");
      results.hidden = true;
      if (e.target !== search && compact()) showPanel(false);
    }
  };
  root.onclick = (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const { act: a, val: v } = el.dataset;
    if (a === "refreshMap") return load(true);
    if (a === "firstNote" && data)
      return editor({
        folder: s.folder,
        folders: data.folders,
        files: data.files,
        done: openDocument,
      });
    if (a === "exampleNotes" && graph) return showExample();
    if (a === "panel") return showPanel(!s.panel);
    if (a === "layers") {
      filters.hidden = !filters.hidden;
      el.classList.toggle("on", !filters.hidden);
      return;
    }
    if (!board) return;
    if (a === "highlightGroup") {
      const group = groups.legend[Number(v)];
      if (!group) return;
      highlighted = highlighted === group.key ? "" : group.key;
      const focused = document.activeElement === el;
      paintGroups();
      if (focused)
        root
          .querySelector('[data-act=highlightGroup][data-val="' + v + '"]')
          ?.focus({ preventScroll: true });
      return;
    }
    if (a === "mapViews") {
      if (canvas.dataset.layout !== "ready")
        return toast(tr("正在整理文档关系…"));
      return namedViews(s, board.snapshot(), openView);
    }
    if (a === "askNode") return startFromNotes([v]);
    if (a === "mapExport") {
      const png = board.image();
      if (!png) return toast(tr("正在整理文档关系…"));
      el.disabled = true;
      return api("export_map", png)
        .then((name) => {
          if (name) toast(tr("已保存 · ") + name);
        })
        .finally(() => {
          if (current()) el.disabled = false;
        });
    }
    if (a === "closeInspector") return showPanel(false);
    if (a === "mapOverview") {
      pick("");
      showPanel(true);
      return;
    }
    if (a === "reviewNotes") {
      review = review === v ? "" : v;
      describe();
      panel
        .querySelector('[data-act=reviewNotes][data-val="' + v + '"]')
        ?.focus({ preventScroll: true });
      return;
    }
    if (a === "pickNode" || a === "locate") {
      results.hidden = true;
      if (a === "locate") {
        search.value = "";
        filter(false);
      }
      return pick(v, true);
    }
    if (a === "findPath") return pathDialog(shown, v, setPath);
    if (a === "clearPath") return setPath(null, null);
    if (a === "fitPath") return board.fitPath();
    if (a === "showStep") {
      s.selected = v;
      board.center(v, true);
      board.select(v);
      return;
    }
    if (a === "moreLinks") {
      const y = panel.scrollTop;
      limits[v] = (limits[v] || (v === review ? 6 : 12)) + 48;
      describe(true);
      panel.scrollTop = y;
      return;
    }
    if (a === "forgetReference")
      return forgetReference(
        s.selected,
        graph?.resolutions[s.selected]?.[v],
        load,
      );
    if (a === "resolveRef") {
      const source = s.selected;
      const ref = graph?.missing[source]?.[v];
      if (ref)
        return followReference(
          source,
          ref.text,
          ref.wiki,
          () => current() && s.selected === source,
          openDocument,
        );
      return;
    }
    if (a === "openDoc") return open(v);
    if (a === "focusNode") return focus(v);
    if (a === "global") return focus("");
    if (a === "zoomIn") return board.scale(1.3);
    if (a === "zoomOut") return board.scale(1 / 1.3);
    if (a === "fit") return board.fit();
    if (a === "relayout") {
      s.saved = null;
      s.viewName = "";
      render();
      if (route) board.fitPath();
      return;
    }
    if (a === "resetMap") {
      resetGraph();
      return go("graph");
    }
    if (a === "linkDoc") {
      const existing = new Set(
        graph.adjacency
          .get(v)
          .filter((e) => e.kind === "manual")
          .map((e) => e.other),
      );
      return linkDialog(v, data.files, load, existing);
    }
    if (a === "unlink") return unlinkDialog(s.selected, v, load);
  };
  icons();
  load();
  return () => {
    disposed = true;
    clearTimeout(panelTimer);
    if (board) {
      s.saved = { ...board.snapshot(), explicit: !!s.viewName };
      board.destroy();
    }
  };
}
