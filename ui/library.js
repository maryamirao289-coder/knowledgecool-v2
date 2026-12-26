import { querySlot } from "./queries";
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
} from "./view";
import { moveRecent, resetRecent, visit } from "./lookup";
import { catalogList } from "./catalog";
import { display } from "./reader";
import { editor } from "./editor";
import { organize, selectionTools } from "./organize";
import "./reader.css";

const initial = () => ({
  query: "",
  scope: "all",
  stars: false,
  key: "",
  folder: "",
  tag: "",
  sort: "match",
  raw: false,
  fullPreview: "",
  pageIndex: new Map(),
  checked: new Set(),
  focus: false,
  panel: innerWidth > 1120 ? "toc" : "",
  back: [],
  forward: [],
  section: "",
  fromGraph: false,
  positions: new Map(),
});
let state = initial(),
  version = 0;
export function resetLibrary() {
  resetRecent();
  state = initial();
}
function opened() {
  return {
    ...initial(),
    positions: state.positions,
    pageIndex: state.pageIndex,
  };
}
export function prepareSearch(query) {
  if (query !== undefined) state = { ...opened(), query };
  // Ctrl+K is a library-wide search. Keep the current text selected so
  // typing replaces it, but never inherit a hidden subset or selection.
  state.scope = "all";
  state.folder = state.tag = "";
  state.stars = false;
  state.checked.clear();
  state.focus = false;
}
export function selectDocument(key, section = "", fromGraph = false) {
  state = { ...opened(), key, section, fromGraph, explicit: true };
}
const basename = (k) => k.split("/").pop();
const stem = (k) => basename(k).replace(/\.(md|txt)$/i, "");
export function library(
  main,
  cfg,
  { openGraph, go, changePaths, startFromNotes },
) {
  const s = state,
    id = ++version;
  if (innerWidth <= 1120 && !s.focus) s.panel = "";
  main.innerHTML = `<section class="catalog">
 <div class="row"><label class="search grow">${i("search")}${input("search", s.query, tr("搜索文档") + "   Ctrl K", "search")}</label>${b("refresh", "refresh-cw", "", "icon", tr("刷新"))}</div>
 <div class="row filters"></div><div class="row searchOptions">${select("scopeFilter", { all: tr("全部内容"), name: tr("名称与路径"), tag: tr("仅标签"), body: tr("仅正文") }, s.scope)}${b("onlyFavorites", "star", tr("收藏"), s.stars ? "on" : "", tr("只看收藏"))}</div><div id="bulk" class="row"></div><div class="scroll grow" id="documents"></div>
 <footer class="row">${b("newNote", "file-plus-2", tr("新建笔记"), "soft")}${b("mkdir", "folder-plus", tr("新文件夹"))}<span class="grow"></span>${b("backup", "archive", "", "icon", tr("备份与恢复"))}${b("folder", "folder-open", "", "icon", tr("选择文档目录"))}</footer></section>
 <section class="reader"></section>`;
  const catalog = $(".catalog"),
    reader = $(".reader");
  const current = () => id === version && catalog.isConnected;
  $("#search").maxLength = 1024;
  $("#search").setAttribute("aria-label", tr("标题、正文、标签  Ctrl K"));
  $("#search").title = tr("标题、正文、标签  Ctrl K");
  $("#scopeFilter").setAttribute("aria-label", tr("搜索范围"));
  const starBtn = $("[data-act=onlyFavorites]");
  starBtn.setAttribute("aria-pressed", String(s.stars));
  const catalogRows = catalogList($("#documents"), s);
  const searches = querySlot(window.pywebview.api);
  let handleReader,
    data,
    shown,
    token = 0,
    request = 0;
  function list() {
    shown = data.files.filter(
      (f) =>
        (!s.stars || f.favorite) &&
        (!s.folder || f.key.startsWith(s.folder + "/")) &&
        (!s.tag || f.tags.includes(s.tag)),
    );
    if (s.sort === "name")
      shown.sort((a, b) => a.key.localeCompare(b.key, "zh-CN"));
    if (s.sort === "match" && s.query)
      shown.sort((a, b) => (a.rank || 0) - (b.rank || 0));
    const keys = new Set(shown.map((f) => f.key));
    if (s.reselect) {
      s.key = "";
      s.reselect = false;
    }
    if (!keys.has(s.key)) {
      if (s.explicit && s.key) toast(tr("文档不存在") + " · " + s.key);
      s.key = shown[0]?.key || "";
      s.section = s.reference = "";
      s.raw = false;
    }
    s.explicit = false;
    s.checked = new Set([...s.checked].filter((k) => keys.has(k)));
    catalogRows.show(shown, s.query);
    bulk();
  }
  function bulk() {
    $("#bulk").innerHTML =
      `<small>${s.checked.size ? tr("已选 ") + s.checked.size : shown.length + tr(" 篇文档")}</small><div class="grow"></div>${b("all", "", s.checked.size ? tr("取消选择") : tr("全选"))}${s.checked.size ? selectionTools() : select("sort", { ...(s.query ? { match: tr("相关度") } : {}), new: tr("最近更新"), name: tr("按名称") }, !s.query && s.sort === "match" ? "new" : s.sort)}`;
    icons();
  }
  function searching(busy) {
    catalog.classList.toggle("searching", busy);
    // Leave the text field live throughout IME input, but don't allow
    // selecting or deleting stale matches during the debounce or disk scan.
    for (const node of catalog.querySelectorAll("#documents, #bulk")) {
      node.inert = busy;
      node.setAttribute("aria-busy", String(busy));
    }
  }
  async function refresh(force = false) {
    const seq = ++request;
    let d;
    searching(true);
    try {
      d = await searches.run("documents", s.query, force, s.scope);
    } catch (err) {
      if (!current() || seq !== request) return;
      searching(false);
      data = null;
      shown = [];
      ++token;
      handleReader?.dispose();
      handleReader = null;
      reader.replaceChildren();
      main.classList.remove("focus");
      catalogRows.show([], "");
      $("#bulk").replaceChildren();
      $("#documents").innerHTML =
        `<div class="empty error">${esc(err.message)}</div>`;
      return;
    }
    if (!current() || seq !== request) return;
    searching(false);
    data = d;
    if (d.warning) toast(tr(d.warning));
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
  function remap(changed) {
    if (!changed.size) return;
    changePaths(changed);
    moveRecent(changed);
    const next = (key) => (changed.has(key) ? changed.get(key) : key);
    s.key = next(s.key);
    s.back = s.back.map(next).filter(Boolean);
    s.forward = s.forward.map(next).filter(Boolean);
    for (const [key, target] of changed) {
      if (target && s.pageIndex.has(key))
        s.pageIndex.set(target, s.pageIndex.get(key));
      if (key !== target) s.pageIndex.delete(key);
      if (target && s.positions.has(key))
        s.positions.set(target, s.positions.get(key));
      if (key !== target) s.positions.delete(key);
    }
  }
  function remember(key) {
    if (!key || s.back.at(-1) === key) return;
    s.back.push(key);
    if (s.back.length > 60) s.back.shift();
    s.forward = [];
  }
  function navigate(key, section = "", traveling = false, reference = "") {
    if (!current()) return;
    if (!traveling && s.key !== key) remember(s.key);
    s.key = key;
    s.section = section || "";
    s.reference = reference;
    s.raw = false;
    s.explicit = true;
    s.reselect = false;
    s.checked.clear();
    s.query = s.folder = s.tag = "";
    s.stars = false;
    starBtn.classList.remove("on");
    starBtn.setAttribute("aria-pressed", "false");
    $("#search").value = "";
    clearTimeout(timeout);
    return refresh();
  }
  function travel(direction) {
    const [from, to] =
      direction < 0 ? [s.back, s.forward] : [s.forward, s.back];
    if (!from.length) return;
    to.push(s.key);
    return navigate(from.pop(), "", true);
  }
  async function preview(index = null, full = false) {
    handleReader?.dispose();
    handleReader = null;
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
    const note = data?.files.find((file) => file.key === key);
    let source,
      chunk = null;
    try {
      if (!full && note?.size > 1024 * 1024) {
        const hit =
          index == null && Number.isSafeInteger(note.hit) ? note.hit : null;
        chunk = await api("page", key, index ?? s.pageIndex.get(key) ?? 0, hit);
        source = chunk.text;
      } else source = await api("read", key);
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
    if (chunk) s.pageIndex.set(key, chunk.index);
    visit(key);
    handleReader = display(reader, s, source, {
      chunk,
      pageTo: (index, full = false) => {
        if (!current() || seq !== token || key !== s.key) return;
        return preview(index, full);
      },
      favorite: !!note?.favorite,
      navigate,
      openGraph,
      go,
      travel,
      startFromNotes,
    });
  }
  let timeout;
  function queryChanged(e) {
    searches.cancel();
    s.query = e.target.value;
    if (s.sort === "match") s.reselect = true;
    ++request;
    searching(true);
    s.checked.clear();
    if (shown) bulk();
    clearTimeout(timeout);
    if (!e.isComposing)
      timeout = setTimeout(() => {
        if (current()) refresh();
      }, 210);
  }
  $("#search").oninput = queryChanged;
  $("#search").oncompositionend = queryChanged;
  $("#search").onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      clearTimeout(timeout);
      refresh();
    } else if (e.key === "Escape" && s.query) {
      e.preventDefault();
      clearTimeout(timeout);
      s.query = e.target.value = "";
      s.checked.clear();
      refresh();
    }
  };
  catalog.onchange = (e) => {
    if (e.target.id === "scopeFilter") {
      clearTimeout(timeout);
      s.scope = e.target.value;
      s.checked.clear();
      return refresh();
    }
    if (!data || e.target.id === "search") return;
    const k = e.target.dataset.key;
    if (k) {
      if (e.target.checked) s.checked.add(k);
      else s.checked.delete(k);
      return bulk();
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
    if (a === "refresh") {
      clearTimeout(timeout);
      return refresh(true);
    }
    if (!data) return;
    if (a === "onlyFavorites") {
      s.stars = !s.stars;
      starBtn.classList.toggle("on", s.stars);
      starBtn.setAttribute("aria-pressed", String(s.stars));
      list();
      return preview();
    }
    if (a === "favorite") {
      const target = data.files.find((f) => f.key === s.key);
      if (!target || el.disabled) return;
      el.disabled = true;
      const favorite = !target.favorite;
      return api("change", "favorite", [target.key], favorite)
        .then(() => {
          if (!current()) return;
          target.favorite = favorite;
          const oldKey = s.key;
          list();
          if (s.key !== oldKey || !el.isConnected) return preview();
          el.classList.toggle("on", favorite);
          el.setAttribute("aria-pressed", String(favorite));
          el.title = tr(favorite ? "取消收藏" : "收藏此篇");
          el.setAttribute("aria-label", el.title);
        })
        .catch((err) => toast(err.message))
        .finally(() => (el.disabled = false));
    }
    if (handleReader?.(a, v, el)) return;
    if (a === "editNote" || a === "newNote") {
      const key = a === "editNote" ? s.key : "";
      const folder = key ? key.split("/").slice(0, -1).join("/") : s.folder;
      const open = (files) =>
        current() &&
        editor({
          key,
          folder,
          folders: data.folders,
          files,
          done: (target) => navigate(target),
        });
      return s.query
        ? api("documents", "").then((result) => open(result.files))
        : open(data.files);
    }
    if (a === "doc") {
      if (v !== s.key) remember(s.key);
      s.key = v;
      s.raw = false;
      catalogRows.select();
      return preview();
    }
    if (a === "askMarked") return startFromNotes([...s.checked]);
    if (a === "all") {
      s.checked = s.checked.size ? new Set() : new Set(shown.map((f) => f.key));
      catalogRows.select();
      return bulk();
    }
    if (a === "focus") {
      s.focus = !s.focus;
      main.classList.toggle("focus", s.focus);
      return;
    }
    if (a === "raw") {
      s.raw = !s.raw;
      s.fullPreview = s.raw ? "" : s.key;
      return preview(null, true);
    }
    if (a === "tagMany" || a === "moveMany") {
      return organize(a, data, s, async (moved, folder) => {
        s.checked.clear();
        if (moved) {
          remap(moved);
          s.query = s.tag = "";
          s.folder = folder;
          $("#search").value = "";
        }
        await refresh();
      });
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
      ? `<p>${english() ? `Move ${keys.length} documents to the Recycle Bin?` : `将以下 ${keys.length} 篇文档移至 Windows 回收站？`}</p><div class="paths">${keys.map(esc).join("<br>")}</div><small>${tr("已制作的复习卡和独立导出文件会保留。")}</small>`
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
        if (del || a === "rename" || a === "move")
          remap(new Map(keys.map((k) => [k, target || ""])));
        if (a === "move" || a === "mkdir" || a === "rename") {
          s.query = $("#search").value = "";
          s.folder =
            a === "mkdir"
              ? [$("#parent").value, value].filter(Boolean).join("/")
              : a === "move"
                ? value
                : s.folder;
          s.tag = "";
        }
        await refresh();
      },
      del ? tr("确认移入") : tr("保存"),
      del,
    );
  };
  icons();
  refresh();
  return () => {
    handleReader?.dispose();
    clearTimeout(timeout);
    searches.cancel();
    catalogRows.destroy();
  };
}
