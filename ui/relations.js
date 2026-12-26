import {
  $,
  api,
  button as b,
  esc,
  i,
  icons,
  modal,
  toast,
  input,
} from "./view";
import { tr } from "./lang";
import { related } from "./network";

export const category = {
  manual: ["link-2", "手动关联"],
  link: ["arrow-up-right", "引用文档"],
  back: ["arrow-left", "反向链接"],
  mention: ["search", "正文提及"],
  similar: ["waypoints", "相同标签或术语"],
  term: ["hash", "共同术语"],
  folder: ["folder", "同一文件夹"],
  tag: ["tag", "标签"],
  doc: ["file-text", "文档"],
};
export const pretty = (key) =>
  key
    .split("/")
    .at(-1)
    .replace(/\.(md|txt)$/i, "")
    .replace(/_\d{8}_\d{6}(?:_\d+)?$/, "");
export const nodeButton = (
  node,
  action = "pickNode",
  hint = "",
  section = "",
  reference = "",
) =>
  `<button type="button" class="nodeItem" data-act="${action}" data-val="${esc(node.id)}" data-section="${esc(section)}" data-ref="${esc(reference)}" title="${esc(node.file?.key || node.label)}">
    <span class="nodeSymbol ${node.kind}">${i(category[node.kind][0])}</span>
    <span class="grow truncate">${esc(node.label)}${hint ? `<small class="truncate">${esc(hint)}</small>` : ""}</span>
  </button>`;

export function relationList(
  graph,
  id,
  action = "pickNode",
  scope = null,
  limits = {},
) {
  const groups = related(graph, id, scope);
  const isDoc = graph.nodes.get(id)?.kind === "doc";
  const blocks = [];
  for (const [kind, [icon, label]] of Object.entries(category)) {
    if (!groups.has(kind)) continue;
    const list = groups.get(kind);
    const limit = limits[kind] || 12;
    const title = isDoc ? tr(label) : tr("关联文档");
    const row = ({ id: other, section, term, reference }) => {
      const n = graph.nodes.get(other);
      const hint = section
        ? "# " + section
        : term ||
          (n.file?.key.includes("/")
            ? n.file.key.split("/").slice(0, -1).join("/")
            : "");
      return `<div class="row relationRow">${nodeButton(n, action, hint, section, reference)}
        ${kind === "manual" ? b("unlink", "unlink-2", "", "icon red", tr("解除手动关联"), other) : ""}</div>`;
    };
    blocks.push(`<section class="relationGroup" data-kind="${kind}">
      <h4 class="row">${i(isDoc ? icon : "file-text")}${title}<span class="grow"></span>${list.length}</h4>
      ${list.slice(0, limit).map(row).join("")}
      ${list.length > limit ? b("moreLinks", "chevron-down", tr("展开其余") + " (" + (list.length - limit) + ")", "moreLinks", "", kind) : ""}
    </section>`);
  }
  const choices = graph.resolutions?.[id];
  if (choices?.length && (!scope || scope.layers.has("link"))) {
    const limit = limits.resolutions || 12;
    blocks.push(`<section class="relationGroup unresolved"><h4 class="row">${i("pin")}${tr("已指定的引用")}<span class="grow"></span>${choices.length}</h4>
      ${choices
        .slice(0, limit)
        .map(
          (
            entry,
            j,
          ) => `<button class="row" type="button" data-act="forgetReference" data-val="${j}" title="${esc(tr("解除引用指定") + " · " + entry.target)}">
        <span class="grow truncate">[[${esc(entry.name)}]]<small class="truncate">${entry.available ? "" : tr("未找到目标") + " · "}${esc(entry.target)}</small></span>${i("undo-2")}</button>`,
        )
        .join("")}
      ${choices.length > limit ? b("moreLinks", "chevron-down", tr("展开其余") + " (" + (choices.length - limit) + ")", "moreLinks", "", "resolutions") : ""}</section>`);
  }
  const missing = graph.missing[id];
  if (missing?.length && (!scope || scope.layers.has("link")))
    blocks.push(`<section class="relationGroup unresolved"><h4 class="row">${i("unlink-2")}${tr("未解析的引用")}<span class="grow"></span>${missing.length}</h4>
    ${missing
      .slice(0, limits.missing || 12)
      .map(
        (m, j) =>
          `<button class="row" type="button" data-act="resolveRef" data-val="${j}" title="${esc(m.text)}"><span class="grow truncate">${esc(m.text)}<small>${tr(m.ambiguous ? "存在同名笔记" : "未找到目标")}</small></span>${i(m.ambiguous ? "list" : "file-plus-2")}</button>`,
      )
      .join("")}
    ${missing.length > (limits.missing || 12) ? b("moreLinks", "chevron-down", tr("展开其余") + " (" + (missing.length - (limits.missing || 12)) + ")", "moreLinks", "", "missing") : ""}</section>`);
  return (
    blocks.join("") ||
    `<p class="empty smallEmpty">${tr("还没有相关文档。可以手动关联，或在笔记中写入 [[文档名]]。")}</p>`
  );
}

export function linkDialog(source, files, done, selected = new Set()) {
  const targets = files.filter((f) => f.key !== source && !selected.has(f.key));
  if (!targets.length) return toast(tr("没有其他可关联的文档"));
  modal(
    tr("关联文档"),
    `<div class="linkSource">${i("file-text")}<strong class="truncate">${esc(pretty(source))}</strong></div>
      <label class="row search">${i("search")}${input("findTarget", "", tr("按文件名或标签搜索"))}</label>
      <div id="linkResults" class="scroll"></div>
      <small>${tr("双向关联只保存在本地，不修改两篇文档的正文。")}</small>`,
    async () => {
      const target = $("#linkResults :checked")?.value;
      if (!target) throw Error(tr("请选择关联目标"));
      await api("change", "link", [source, target], "");
      await done();
      toast(tr("关联已添加"));
    },
    tr("添加关联"),
  );
  function update() {
    const q = $("#findTarget").value.trim().toLowerCase();
    const matches = targets.filter((f) =>
      [f.key, ...f.tags].join(" ").toLowerCase().includes(q),
    );
    $("#linkResults").innerHTML =
      matches
        .slice(0, 150)
        .map(
          (f) =>
            `<label class="row" title="${esc(f.key)}"><input type="radio" name="target" value="${esc(f.key)}" ${matches.length === 1 ? "checked" : ""}><span class="grow truncate">${esc(pretty(f.key))}<small class="truncate">${esc(f.key)}</small></span></label>`,
        )
        .join("") || `<p class="empty">${tr("未找到文档")}</p>`;
    if (matches.length > 150)
      $("#linkResults").insertAdjacentHTML(
        "beforeend",
        `<small>${tr("请缩小搜索范围以查看更多结果")}</small>`,
      );
  }
  $("#findTarget").oninput = update;
  update();
  $("#findTarget").focus();
  icons();
}

export function unlinkDialog(a, bKey, done) {
  modal(
    tr("解除手动关联"),
    `<p>${esc(a)} ↔ ${esc(bKey)}</p><small>${tr("保留两篇文档、标签和正文中的引用。")}</small>`,
    async () => {
      await api("change", "unlink", [a, bKey], "");
      await done();
      toast(tr("已解除关联"));
    },
    tr("解除关联"),
    true,
  );
}
