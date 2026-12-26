import { tr } from "./lang";
import { $, button as b, i, icons, esc, api, toast } from "./view";
import { logo } from "./art";
import { title } from "./sessions";
import { recentKeys, resetRecent } from "./lookup";
import "./navigation.css";

const pages = [
  ["home", "layers", "工作台"],
  ["library", "library", "我的文档"],
  ["graph", "waypoints", "知识图谱"],
  ["study", "graduation-cap", "复习"],
  ["console", "chart-no-axes-column", "控制台"],
];
export const pageName = (id) =>
  tr(pages.find(([key]) => key === id)?.[2] || "");
let compact = false;
export function configureNavigation(cfg) {
  compact = cfg.compact_sidebar === true;
  document.body.classList.toggle("compact", compact);
}
function control() {
  const label = tr(compact ? "展开侧栏" : "收起侧栏");
  return b(
    "sidebar",
    compact ? "panel-left-open" : "panel-left-close",
    "",
    "icon",
    label + "  Ctrl + B",
  ).replace(
    "<button",
    `<button aria-controls="side" aria-expanded="${!compact}"`,
  );
}
export function pageHeading(page) {
  return `${control()}<strong>${pageName(page)}</strong>`;
}
let preference = Promise.resolve();
export const flushNavigation = () => preference;
export function toggleSidebar() {
  configureNavigation({ compact_sidebar: !compact });
  const previous = $("#bar [data-act=sidebar]"),
    focused = document.activeElement === previous;
  previous.outerHTML = control();
  icons();
  if (focused) $("#bar [data-act=sidebar]").focus();
  // Do not rebuild the active page, or replace the model/config during a request.
  const state = compact;
  preference = preference
    .then(() => api("configure", { compact_sidebar: state }))
    .catch(() => toast(tr("侧栏显示偏好未能保存")));
}
export function navigation(page, sessions, w) {
  const side = $("#side"),
    scroll = side.querySelector(".history")?.scrollTop || 0;
  side.innerHTML = `<div class="brand">${logo}<span>${tr("知识库")}</span>${b("help", "circle-help", "", "icon help", tr("使用指南") + "  F1")}</div>
  ${b("new", "plus", tr("新建会话"), "primary new", tr("新建会话  Ctrl + N"))}
  <nav>${pages.map(([p, icon, label]) => b(p, icon, tr(label), p === page ? "selected" : "")).join("")}</nav>
  <div class="minor row"><span>${tr("会话")}</span> <small>${sessions.length} / 10</small><span class="grow"></span>${b("findChat", "search", "", "icon", tr("查找会话") + "  Ctrl Shift F")}${b("archiveChats", "archive", "", "icon", tr("会话归档"))}${b("renameChat", "pencil", "", "icon", tr("重命名会话") + "  F2")}</div>
  <div class="history grow">${sessions
    .map((s, j) => {
      const current = s === w && page === "home";
      const label = title(s);
      return `<div class="row ${current ? "current" : ""}">
      <button class="grow" aria-label="${esc(label.slice(0, 210))}" aria-current="${current}" title="${esc(label.slice(0, 210))}  ·  Ctrl + ${(j + 1) % 10}" data-act="session" data-val="${j}">${i(s.running ? "loader-circle" : s.batch ? "files" : s.originDepth != null ? "git-branch" : "message-circle")}<span class="truncate">${esc(label.slice(0, 140))}<small class="kind">${tr(s.pinned ? "常驻" : "临时")}</small></span><span class="railIndex" aria-hidden="true">${j + 1}</span></button>
      ${b("pin", "pin", "", s.pinned ? "icon pinned" : "icon", s.pinned ? tr("取消常驻并删除本地副本") : tr("常驻会话，保存在本机"), j)}
      ${b("close", "x", "", "icon", tr("关闭会话"), j)}
    </div>`;
    })
    .join("")}</div>
  <footer>${b("directory", "folder-open", tr("打开保存位置"))}${b("settings", "settings", tr("模型管理"))}</footer>`;
  side.querySelector("nav .selected")?.setAttribute("aria-current", "page");
  const history = side.querySelector(".history");
  history.scrollTop = scroll;
  history.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  icons();
}

export function continueReading(enabled, open) {
  const notes = enabled ? recentKeys() : [];
  if (!notes.length) return;
  const area = document.createElement("section");
  area.className = "recentSection";
  area.innerHTML = `<div class="row exampleTitle">${i("clock-3")}${tr("继续阅读")}<small>${tr("仅在本次运行保留")}</small>
     <span class="grow"></span>${b("forgetRecent", "x", "", "icon", tr("清空本次阅读记录"))}</div>
    <div class="suggestions">${notes
      .map((key, n) => {
        const name = key.split("/").at(-1);
        return `<button type="button" data-recent="${n}" title="${esc(key)}">${i("file-text")}<span class="grow"><strong class="truncate">${esc(name.replace(/\.(md|txt)$/i, ""))}</strong><small class="truncate">${esc(key === name ? name : key.slice(0, -name.length - 1))}</small></span>${i("arrow-up-right")}</button>`;
      })
      .join("")}</div>`;
  area.onclick = (e) => {
    const item = e.target.closest("[data-recent]");
    if (item) open(notes[Number(item.dataset.recent)]);
    if (e.target.closest("[data-act=forgetRecent]")) {
      resetRecent();
      area.remove();
    }
  };
  $("#ideas").prepend(area);
}
