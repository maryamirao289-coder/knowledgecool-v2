import { $, button as b, i, esc, icons, input, modal } from "./view";
import { tr } from "./lang";
import { matchNodes, shortestPath } from "./network";
import { nodeButton } from "./relations";

export function pathDialog(view, source, show) {
  const doc = view.nodes.get(source);
  if (!doc) return;
  modal(
    tr("查找路径"),
    `
    <div class="linkSource">${i("file-text")}<strong class="truncate">${esc(doc.id)}</strong></div>
    <label class="row search">${i("search")}${input("targetSearch", "", tr("搜索目标笔记"), "search")}</label>
    <div id="routeResults" class="scroll"></div>
    <label class="toggle"><input id="explicitLinks" type="checkbox">${tr("仅沿文档引用和手动关联查找")}</label>
    <small>${tr("只在当前图谱里查找最短路径，引用关系可双向经过。")}</small>`,
    () => {
      const target = $("#routeResults :checked")?.value;
      if (!target) throw Error(tr("请选择关联目标"));
      const explicit = $("#explicitLinks").checked;
      const path = shortestPath(view, source, target, explicit);
      if (!path)
        throw Error(tr("当前范围内没有连通路径。请放宽筛选或添加关联。"));
      show({ source, target, explicit }, path);
    },
    tr("显示路径"),
  );
  const results = $("#routeResults");
  function filter() {
    const query = $("#targetSearch").value.trim();
    const list = (
      query ? matchNodes(view.nodes, query) : [...view.nodes.values()]
    ).filter((n) => n.kind === "doc" && n.id !== source);
    results.innerHTML =
      list
        .slice(0, 120)
        .map(
          (n) =>
            `<label class="row"><input type="radio" name="pathEnd" value="${esc(n.id)}" ${list.length === 1 ? "checked" : ""}><span class="grow truncate">${esc(n.label)}<small class="truncate">${esc(n.id)}</small></span></label>`,
        )
        .join("") || `<p class="empty">${tr("未找到文档")}</p>`;
    $("#dialog-error").textContent = "";
  }
  $("#targetSearch").oninput = filter;
  results.onchange = $("#explicitLinks").onchange = () => {
    $("#dialog-error").textContent = "";
  };
  filter();
  $("#targetSearch").focus();
  icons();
}
export function describePath(route, view) {
  const steps = route.nodes.map((id, j) => {
    const node = view.nodes.get(id);
    const edge = route.edges[j - 1];
    const direction = edge?.to === id;
    const desc =
      edge &&
      {
        manual: "手动关联",
        link: direction ? "引用文档" : "反向链接",
        mention: direction ? "正文提及" : "被正文提及",
        tag: "标签",
        term: "共同术语",
        folder: "同一文件夹",
      }[edge.kind];
    const relation = edge
      ? `<div class="row pathEdge ${edge.kind}">${i("arrow-down")}${tr(desc)}${edge.term ? " · " + esc(edge.term) : ""}</div>`
      : "";
    return `${relation}<div class="row routeStep">${nodeButton(node, "showStep", node.file?.key || "")}
      ${node.kind === "doc" ? b("openDoc", "book-open", "", "icon", tr("打开文档"), id) : ""}</div>`;
  });
  return `<section class="routeDetails"><div class="row infoTitle"><strong class="grow">${tr("关联路径")}</strong>${b("clearPath", "x", "", "icon", tr("退出路径"))}</div>
    <p><small>${route.edges.length} ${tr("条连接")} · ${tr("点击定位，点书本打开笔记")}</small></p>
    ${steps.join("")}
    <div class="row wrap pathActions">${b("fitPath", "scan", tr("查看整条路径"), "soft")}${b("clearPath", "x", tr("退出路径"))}</div></section>`;
}
