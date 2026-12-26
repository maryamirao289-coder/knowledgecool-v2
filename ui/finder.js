import { $, api, esc, modal, i, button as b, icons } from "./view";
import { tr } from "./lang";
import { matches } from "./lookup";
import "./finder.css";

export function findNote(open, search) {
  let files = [],
    hits = [],
    active = 0,
    favorites = false;
  modal(
    tr("快速打开"),
    `<div id="finder">
       <div class="row"><label class="search grow">${i("search")}<input type="search" id="finderQuery" placeholder="${tr("输入文件名、路径或 #标签")}" maxlength="160" autocomplete="off" role="combobox" aria-controls="finderList" aria-expanded="true"></label>
       ${b("onlyStars", "star", "", "icon", tr("只看收藏"))}</div>
       <div id="finderList" role="listbox" class="scroll" aria-label="${tr("匹配的笔记")}"></div>
       <div class="row wrap"><small class="grow">${tr("↑ ↓ 选择 · Enter 打开 · 最近阅读仅在本次运行保留")}</small>
       ${b("alsoSearch", "search", tr("全文搜索"))}</div>
    </div>`,
    () => {
      if (hits[active]) open(hits[active].file.key);
    },
    tr("打开文档"),
  );
  const field = $("#finderQuery"),
    rows = $("#finderList"),
    dialog = $("dialog"),
    star = $("#finder [data-act=onlyStars]");
  const submit = dialog.querySelector("footer .primary");
  dialog.querySelector("footer").hidden = true;
  submit.disabled = true;
  field.focus();
  function focus(index) {
    if (!hits.length) return;
    active = (index + hits.length) % hits.length;
    for (const row of rows.children)
      row.setAttribute(
        "aria-selected",
        row.dataset.index === String(active) ? "true" : "false",
      );
    field.setAttribute("aria-activedescendant", "hit" + active);
    rows.children[active]?.scrollIntoView({ block: "nearest" });
  }
  function list() {
    hits = matches(files, field.value, favorites);
    field.removeAttribute("aria-activedescendant");
    rows.innerHTML =
      hits
        .map(({ file, recency }, j) => {
          const parts = file.key.split("/"),
            name = parts.pop();
          const hint = [
            parts.join("/"),
            ...(file.tags || []).map((tag) => "#" + tag),
          ]
            .filter(Boolean)
            .join(" · ");
          return `<button id="hit${j}" data-index="${j}" type="button" role="option" class="row" tabindex="-1" title="${esc(file.key)}">
       ${i(file.favorite ? "star" : Number.isFinite(recency) ? "clock-3" : "file-text")}
       <span class="grow"><strong class="truncate">${esc(name)}</strong><small class="truncate">${esc(hint || tr("文档根目录"))}</small></span>
       ${Number.isFinite(recency) ? `<small>${tr("最近阅读")}</small>` : ""}</button>`;
        })
        .join("") ||
      `<p class="empty">${tr(favorites ? "没有匹配的收藏" : "没有找到笔记")}</p>`;
    submit.disabled = hits.length === 0;
    rows.scrollTop = 0;
    focus(0);
    icons();
  }
  $("#finder [data-act=alsoSearch]").onclick = () => {
    dialog.close();
    search(field.value.trim().replace(/(^|\s)#/g, "$1"));
  };
  rows.onclick = (e) => {
    const row = e.target.closest("[data-index]");
    if (row) {
      active = Number(row.dataset.index);
      submit.click();
    }
  };
  field.oninput = list;
  field.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (hits.length) submit.click();
    }
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      focus(active + (e.key === "ArrowDown" ? 1 : -1));
    }
  };
  star.onclick = () => {
    favorites = !favorites;
    star.classList.toggle("on", favorites);
    star.setAttribute("aria-pressed", String(favorites));
    list();
    field.focus();
  };
  rows.textContent = tr("正在读取目录…");
  api("documents", "")
    .then((data) => {
      if (!field.isConnected) return;
      files = data.files;
      list();
    })
    .catch((err) => {
      rows.textContent = tr(err.message);
    });
}
