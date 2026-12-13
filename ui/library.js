import { tr, english } from "./lang";
import {
  api,
  $,
  i,
  esc,
  button as b,
  select,
  input,
  identity,
  modal,
  toast,
  icons,
  date,
  copy,
} from "./view";
import { render, highlight } from "./markdown";

const initial = () => ({
  query: "",
  key: "",
  folder: "",
  tag: "",
  sort: "new",
  raw: false,
  checked: new Set(),
  focus: false,
  toc: innerWidth > 1120,
});
let state = initial(),
  version = 0;
export function resetLibrary() {
  state = initial();
}
const basename = (k) => k.split("/").pop();
const stem = (k) => basename(k).replace(/\.(md|txt)$/i, "");
export async function library(main, cfg) {
  const s = state,
    id = ++version;
  if (innerWidth <= 1120) s.toc = false;
  main.innerHTML = `<section class="catalog">
 <div class="row"><label class="search grow">${i("search")}${input("search", s.query, tr("标题、正文、标签  Ctrl K"))}</label>${b("refresh", "refresh-cw", "", "icon", tr("刷新"))}</div>
 <div class="row filters"></div><div id="bulk" class="row"></div><div class="scroll grow" id="documents"></div>
 <footer class="row">${b("mkdir", "folder-plus", tr("新文件夹"))}<span class="grow"></span>${b("folder", "folder-open", english() ? "Folder" : "切换目录")}</footer></section>
 <section class="reader"></section>`;
  const catalog = $(".catalog"),
    reader = $(".reader");
  const current = () => id === version && catalog.isConnected;
  let data,
    shown,
    token = 0,
    request = 0;
  function list() {
    shown = data.files.filter(
      (f) =>
        (!s.folder || f.key.startsWith(s.folder + "/")) &&
        (!s.tag || f.tags.includes(s.tag)),
    );
    if (s.sort === "name")
      shown.sort((a, b) => a.key.localeCompare(b.key, "zh-CN"));
    if (!shown.some((f) => f.key === s.key)) s.key = shown[0]?.key || "";
    s.checked = new Set(
      [...s.checked].filter((k) => shown.some((f) => f.key === k)),
    );
    $("#documents").innerHTML =
      shown
        .map(
          ({ key, tags, mtime }) =>
            `<div class="entry row ${s.key === key ? "current" : ""}"><input type="checkbox" data-key="${esc(key)}" ${s.checked.has(key) ? "checked" : ""}><button class="grow" data-act="doc" data-val="${esc(key)}" title="${esc(key)}"><strong class="truncate">${esc(stem(key))}</strong><small class="truncate">${date(mtime)} · ${esc(tags.map((t) => "#" + t).join(" ") || key.split(".").pop().toUpperCase())}</small></button></div>`,
        )
        .join("") || `<p class="empty">${tr("未找到文档")}</p>`;
    $("#bulk").innerHTML =
      `<small>${s.checked.size ? tr("已选 ") + s.checked.size : shown.length + tr(" 篇文档")}</small><div class="grow"></div>${b("all", "", s.checked.size ? tr("取消选择") : tr("全选"))}${s.checked.size ? b("delete", "trash-2", tr("移至回收站"), "red") : select("sort", { new: tr("最近更新"), name: tr("按名称") }, s.sort)}`;
    icons();
  }
  async function refresh() {
    const seq = ++request;
    const d = await api("documents", s.query);
    if (!current() || seq !== request) return;
    data = d;
    const tags = new Set(data.files.flatMap((f) => f.tags));
    if (s.tag) tags.add(s.tag);
    if (!data.folders.includes(s.folder)) s.folder = "";
    $(".filters").innerHTML =
      select(
        "folderFilter",
        { "": tr("全部文件夹"), ...identity(data.folders) },
        s.folder,
      ) +
      select(
        "tagFilter",
        { "": tr("全部标签"), ...identity([...tags]) },
        s.tag,
      );
    list();
    await preview();
  }
  async function preview() {
    const key = s.key,
      seq = ++token;
    if (!key) {
      s.focus = false;
      main.classList.remove("focus");
      reader.innerHTML = `<div class="empty">${i("book-open")}<h2>${tr("从这里开始阅读")}</h2><p>${tr("选择其他筛选条件，或在工作台保存回答。")}</p><small>${esc(cfg.output_dir)}</small></div>`;
      icons();
      return;
    }
    reader.innerHTML = `<p class="empty">${tr("正在打开文档…")}</p>`;
    let source;
    try {
      source = await api("read", key);
    } catch (err) {
      if (current() && seq === token) {
        s.focus = false;
        main.classList.remove("focus");
        reader.innerHTML =
          '<div class="empty">' +
          tr("无法打开文档 · ") +
          esc(err.message) +
          "</div>";
      }
      return;
    }
    if (!current() || seq !== token) return;
    main.classList.toggle("focus", s.focus);
    const md = /\.md$/i.test(key);
    reader.innerHTML = `<div class="row readerBar wrap">${b("focus", "panel-left", "", "icon", tr("切换文档列表"))}<strong class="grow truncate" title="${esc(key)}">${esc(basename(key))}</strong>
 ${md ? b("raw", s.raw ? "eye" : "code-2", s.raw ? tr("预览") : tr("原文")) : ""}
 ${b("copyDoc", "copy", "", "icon", tr("复制全文"))}${b("tags", "tag", "", "icon", tr("编辑标签"))}${b("rename", "pen-line", "", "icon", tr("重命名"))}${b("move", "folder-input", "", "icon", tr("移动"))}${b("single", "trash-2", "", "icon red", tr("移至回收站"))}${b("toc", "list-tree", "", "icon", tr("切换目录"))}</div>
 <div class="readingBody"><div class="scroll grow"><article></article></div><div class="outline scroll"></div></div>`;
    const article = $("article"),
      toc = $(".outline");
    let headings = [];
    if (md && !s.raw) headings = render(article, source, s.query);
    else {
      article.classList.add("plain");
      article.textContent = source;
      highlight(article, s.query);
    }
    toc.hidden = !s.toc || !headings.length;
    toc.innerHTML =
      `<h4>${tr("文档目录")}</h4>` +
      headings
        .map(
          (h, j) =>
            `<button style="padding-left:${+h.tagName[1] * 9}px" data-act="jump" data-val="${j}">${esc(h.innerText)}</button>`,
        )
        .join("");
    reader.querySelector('[data-act="copyDoc"]').onclick = () => copy(source);
    article.querySelector("mark")?.scrollIntoView({ block: "center" });
    icons();
  }
  let timeout;
  $("#search").oninput = (e) => {
    s.query = e.target.value;
    s.checked.clear();
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      if (current()) refresh();
    }, 210);
  };
  catalog.onchange = (e) => {
    const k = e.target.dataset.key;
    if (k) {
      if (e.target.checked) s.checked.add(k);
      else s.checked.delete(k);
    } else {
      if (e.target.id === "sort") s.sort = e.target.value;
      if (e.target.id === "folderFilter") s.folder = e.target.value;
      if (e.target.id === "tagFilter") s.tag = e.target.value;
    }
    list();
    if (!k) preview();
  };
  main.onclick = (e) => {
    if (!current()) return;
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const { act: a, val: v } = el.dataset;
    if (a === "refresh") return refresh();
    if (a === "doc") {
      s.key = v;
      s.raw = false;
      list();
      return preview();
    }
    if (a === "all") {
      s.checked = s.checked.size ? new Set() : new Set(shown.map((f) => f.key));
      return list();
    }
    if (a === "jump") {
      $(".outline .current")?.classList.remove("current");
      el.classList.add("current");
      $("#section-" + v).scrollIntoView({ block: "start" });
      if (innerWidth <= 1120 && !s.focus) {
        s.toc = false;
        $(".outline").hidden = true;
      }
      return;
    }
    if (a === "toc") {
      s.toc = !s.toc;
      $(".outline").hidden = !s.toc;
      return;
    }
    if (a === "focus") {
      s.focus = !s.focus;
      main.classList.toggle("focus", s.focus);
      return;
    }
    if (a === "raw") {
      s.raw = !s.raw;
      return preview();
    }
    const del = a === "delete" || a === "single";
    const label = {
      tags: tr("编辑标签"),
      move: tr("移动文档"),
      mkdir: tr("新建文件夹"),
      rename: tr("重命名文档"),
    }[a];
    if (!label && !del) return;
    const keys = a === "delete" ? [...s.checked] : [s.key];
    const folders = { "": tr("文档根目录"), ...identity(data.folders) };
    const parent = s.key.split("/").slice(0, -1).join("/");
    let body = del
      ? `<p>${english() ? `Move ${keys.length} documents to the Recycle Bin?` : `将以下 ${keys.length} 篇文档移至 Windows 回收站？`}</p><div class="paths">${keys.map(esc).join("<br>")}</div>`
      : a === "move"
        ? select("value", folders, parent)
        : a === "mkdir"
          ? select("parent", folders, s.folder) +
            input("value", "", tr("文件夹名称"))
          : a === "rename"
            ? input("value", stem(s.key))
            : input(
                "value",
                shown.find((f) => f.key === s.key).tags.join(" "),
                tr("多个标签用空格分开"),
              );
    modal(
      label || tr("移至回收站"),
      body,
      async () => {
        const value = del ? "" : $("#value").value.trim();
        const target = await api(
          "change",
          del ? "delete" : a,
          a === "mkdir" ? [$("#parent").value] : keys,
          value,
        );
        s.checked.clear();
        if (target) s.key = target;
        if (a === "move" || a === "mkdir" || a === "tags") {
          s.folder =
            a === "mkdir"
              ? [$("#parent").value, value].filter(Boolean).join("/")
              : "";
          s.tag = "";
        }
        await refresh();
      },
      del ? tr("确认移入") : tr("保存"),
      del,
    );
  };
  icons();
  await refresh();
}
