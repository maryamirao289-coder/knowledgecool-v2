import { cardDialog } from "./cards";
import { tr } from "./lang";
import { headingText, selectionText } from "./formulas";
import { api, i, esc, button as b, icons, toast, copy } from "./view";
import { render, highlight, clearHighlight, largeDocument } from "./markdown";
import { relationList, linkDialog, unlinkDialog, pretty } from "./relations";
import { followReference, forgetReference } from "./references";
import { network } from "./network";

function sectionKey(title) {
  return title
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}
const button = (act, icon, title, extra = "") =>
  b(act, icon, "", "icon " + extra, tr(title));

export function display(
  reader,
  s,
  source,
  { navigate, openGraph, go, travel, startFromNotes, favorite, chunk, pageTo },
) {
  const { key } = s,
    md = /\.md$/i.test(key);
  const bodyQuery = s.scope === "tag" || s.scope === "name" ? "" : s.query;
  const large = md && largeDocument(source);
  if (chunk) s.raw = true;
  const copyLabel = chunk ? "复制本页" : "复制全文";
  if (large && s.fullPreview !== key) s.raw = true;
  const parent = key.split("/").slice(0, -1).join("/");
  reader.innerHTML = `<div class="row readerBar">
    ${button("focus", "panel-left", "切换文档列表")}
    ${s.back.length ? button("prevDoc", "chevron-left", "上一篇文档") : ""}
    ${s.forward.length ? button("nextDoc", "chevron-right", "下一篇文档") : ""}
    <strong class="grow truncate" title="${esc(key)}">${esc(key.split("/").at(-1))}</strong>
    ${button("favorite", "star", favorite ? "取消收藏" : "收藏此篇", favorite ? "on" : "")}
    ${md && !chunk ? b("raw", s.raw ? "eye" : "code-2", s.raw ? tr("预览") : tr("原文"), "readerRaw") : ""}
    ${button("askNote", "message-circle", "引用选区或当前笔记提问")}
    ${button("noteCard", "graduation-cap", "用选区或当前笔记制卡")}
    ${button("findInNote", "search", "文内查找  Ctrl F")}
    ${button("editNote", "file-pen-line", "编辑笔记")}
    ${button("copyDoc", "copy", copyLabel, "wideAction")}
    ${button("relations", "link-2", "相关文档")}
    ${button("localGraph", "waypoints", "局部图谱", "wideAction")}
    ${button("toc", "list-tree", "切换目录")}
    <div class="moreWrap">
      ${button("docMenu", "ellipsis", "更多操作")}
      <div class="docMenu" hidden>
        ${b("copyDoc", "copy", tr(copyLabel), "smallAction")}
        ${b("localGraph", "waypoints", tr("局部图谱"), "smallAction")}
        ${b("askKeyword", "message-circle", tr("用关键词提问"), "", tr("仅将名称带入新会话，确认后发送"), pretty(key))}
        ${b("tags", "tag", tr("编辑标签"))}
        ${b("rename", "pen-line", tr("重命名"))}
        ${b("move", "folder-input", tr("移动"))}
        ${b("single", "trash-2", tr("移至回收站"), "red")}
      </div>
    </div>
  </div>
  ${
    chunk
      ? `<div class="largeInfo row wrap" id="notePages">
      <small>${(chunk.size / (1024 * 1024)).toFixed(1)} MiB · ${tr("分页原文")}</small>
      ${button("pageBack", "chevron-left", "上一页")}
      <label class="row"><input id="pageIndex" type="number" min="1" max="${chunk.count}" value="${chunk.index + 1}" aria-label="${tr("跳到页码")}"><span>/ ${chunk.count}</span></label>
      ${button("pageNext", "chevron-right", "下一页")}
      <small class="grow">${tr("文内查找仅限本页")}</small>
      ${b("loadAll", "book-open", tr("加载全文"), "", tr("完整加载可能需要一些时间"))}
      </div>`
      : ""
  }
  ${!chunk && large && s.raw ? `<div class="largeInfo">${tr("长文档已用原文打开。点击「预览」可排版全文，可能需要一些时间。")}</div>` : ""}
  <div class="readInfo row" hidden>
    ${s.fromGraph ? b("returnGraph", "arrow-left", tr("返回图谱"), "soft") : ""}
    <small class="truncate grow" id="crumb" title="${esc(parent)}">${esc(parent)}</small>
    <label class="search grow" id="findLabel" hidden>${i("search")}<input id="findText" type="search" maxlength="256" placeholder="${tr("文内查找  Ctrl F")}"></label>
    <div id="matchBar" class="row" hidden>
      <small></small>${button("prevMark", "chevron-up", "上一处匹配")}${button("nextMark", "chevron-down", "下一处匹配")}
    </div>
    <button type="button" id="closeFind" class="icon" title="${tr("关闭")}" aria-label="${tr("关闭")}" hidden>${i("x")}</button>
  </div>
  <div class="readingBody">
    <div class="scroll grow"><article></article></div>
    <div class="outline scroll"></div>
    <div class="linkPanel scroll" hidden></div>
  </div>`;
  const $ = (sel) => reader.querySelector(sel);
  const article = $("article"),
    scroll = article.parentElement,
    toc = $(".outline"),
    links = $(".linkPanel"),
    menu = $(".docMenu");
  $('[data-act="favorite"]').setAttribute("aria-pressed", String(favorite));
  const active = () => article.isConnected && s.key === key;
  if (chunk) {
    const page = $("#pageIndex");
    $("[data-act=pageBack]").disabled = chunk.index === 0;
    $("[data-act=pageNext]").disabled = chunk.index + 1 >= chunk.count;
    $("#findText").placeholder = tr("查找本页");
    page.onkeydown = (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      const next = Number(page.value) - 1;
      if (!Number.isInteger(next) || next < 0 || next >= chunk.count) {
        page.value = chunk.index + 1;
        page.select();
        return;
      }
      if (next !== chunk.index) pageTo(next);
    };
  }
  for (const el of reader.querySelectorAll(
    '[data-act="askNote"],[data-act="noteCard"]',
  ))
    el.onmousedown = (e) => e.preventDefault();
  let headings = [],
    graph,
    loadId = 0;
  function jump(index) {
    const h = headings[index];
    if (!h) return;
    scroll.scrollTop +=
      h.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 22;
    setCurrent(index, true);
  }
  function toSection(section) {
    if (!section) return;
    const idx = headings.findIndex(
      (h) => sectionKey(headingText(h)) === sectionKey(section),
    );
    if (idx < 0) toast(tr("未找到对应章节") + " · " + section);
    else jump(idx);
  }
  function follow(raw, wiki) {
    return followReference(key, raw, wiki, active, (dest, section) => {
      if (dest === key) return toSection(section);
      return navigate(dest, section);
    });
  }
  if (md && !s.raw) headings = render(article, source, bodyQuery, follow);
  else {
    article.className = "plain";
    article.textContent = source;
    highlight(article, bodyQuery);
  }
  const titleLevel = headings.reduce(
    (min, h) => Math.min(min, +h.tagName[1]),
    6,
  );
  let marks = [...article.querySelectorAll("mark[data-hit]")],
    match = 0,
    findTimer;
  const matchBar = $("#matchBar"),
    find = $("#findText"),
    closeFind = $("#closeFind");
  const info = $(".readInfo"),
    findLabel = $("#findLabel");
  function refreshInfo() {
    const finding = !findLabel.hidden;
    info.hidden = !(s.fromGraph || marks.length || parent || finding);
    matchBar.hidden = !(marks.length || finding);
    for (const btn of matchBar.querySelectorAll("button"))
      btn.disabled = !marks.length;
    if (!marks.length) matchBar.querySelector("small").textContent = "0 / 0";
    $("#crumb").hidden = finding;
    closeFind.hidden = !finding;
    const back = $("[data-act=returnGraph]");
    if (back) back.hidden = finding;
    $("[data-act=findInNote]").classList.toggle("on", finding);
  }
  function applyFind() {
    clearTimeout(findTimer);
    findTimer = null;
    if (!active()) return;
    clearHighlight(article);
    highlight(article, findLabel.hidden ? bodyQuery : find.value);
    marks = [...article.querySelectorAll("mark[data-hit]")];
    match = 0;
    refreshInfo();
    if (!findLabel.hidden) goToMark(0);
    else if (marks.length) labelMatch();
  }
  function openFind() {
    if (findLabel.hidden) {
      findLabel.hidden = false;
      find.value = bodyQuery;
      refreshInfo();
    }
    find.focus();
    find.select();
  }
  closeFind.onclick = () => {
    findLabel.hidden = true;
    applyFind();
    $("[data-act=findInNote]").focus();
  };
  find.oninput = (e) => {
    clearTimeout(findTimer);
    if (!e.isComposing) findTimer = setTimeout(applyFind, 125);
  };
  find.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeFind.click();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (findTimer) applyFind();
      else goToMark(e.shiftKey ? -1 : 1);
    }
  };
  refreshInfo();
  function labelMatch() {
    marks[match].classList.add("activeMark");
    matchBar.querySelector("small").textContent =
      match + 1 + " / " + marks.length + (article.dataset.moreHits ? "+" : "");
  }
  function goToMark(delta) {
    if (!marks.length) return;
    marks[match].classList.remove("activeMark");
    match = (match + delta + marks.length) % marks.length;
    labelMatch();
    marks[match].scrollIntoView({ block: "center", inline: "nearest" });
  }
  toc.innerHTML =
    `<h4 class="row">${tr("文档目录")}<span class="grow"></span><small>${headings.length}</small></h4>` +
    headings
      .map(
        (h, j) =>
          `<button style="--depth:${+h.tagName[1] - titleLevel}" data-act="jump" data-val="${j}">${esc(headingText(h))}</button>`,
      )
      .join("");
  const outlineButtons = [...toc.querySelectorAll("button")];
  let current = -1;
  function setCurrent(index, ensureVisible = false) {
    if (index === current && !ensureVisible) return;
    const old = outlineButtons[current];
    old?.classList.remove("current");
    old?.removeAttribute("aria-current");
    current = index;
    const btn = outlineButtons[index];
    if (!btn) return;
    btn.classList.add("current");
    btn.setAttribute("aria-current", "location");
    if (
      !toc.hidden &&
      (btn.offsetTop - toc.scrollTop < 48 ||
        btn.offsetTop + btn.offsetHeight > toc.scrollTop + toc.clientHeight)
    )
      toc.scrollTop = btn.offsetTop - 65;
  }
  function sync(ensureVisible = false) {
    if (!active() || !headings.length || toc.hidden) return;
    const limit = scroll.getBoundingClientRect().top + 38;
    let lo = 0,
      hi = headings.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (headings[mid].getBoundingClientRect().top <= limit) lo = mid;
      else hi = mid - 1;
    }
    if (
      scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 2 &&
      scroll.scrollTop > 0
    )
      lo = headings.length - 1;
    setCurrent(lo, ensureVisible);
  }
  let frame;
  scroll.onscroll = () => {
    if (!active()) return;
    if (!bodyQuery && !chunk) s.positions.set(key, scroll.scrollTop);
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        sync();
      });
  };
  let limits = {};
  function paintLinks() {
    links.innerHTML = `<div class="row linkHead"><strong class="grow">${tr("相关文档")}</strong>
        ${graph.warning ? "" : button("linkDoc", "link-2", "关联文档")}
        ${button("localGraph", "waypoints", "局部图谱")}</div>${graph.warning ? `<p class="mapWarnings">${esc(tr(graph.warning))}</p>` : ""}${relationList(graph, key, "followDoc", null, limits)}`;
    icons();
  }
  async function loadLinks() {
    const turn = ++loadId;
    links.innerHTML = `<p class="empty smallEmpty">${tr("正在整理文档关系…")}</p>`;
    try {
      const data = await api("graph", false);
      if (!active() || turn !== loadId) return;
      graph = network(data);
      if (!graph.nodes.has(key)) throw Error(tr("文档不存在"));
      limits = {};
      paintLinks();
      links.scrollTop = 0;
    } catch (err) {
      if (active())
        links.innerHTML = `<p class="empty">${esc(err.message)}</p>`;
    }
  }
  function showPanel() {
    toc.hidden = s.panel !== "toc" || !headings.length;
    links.hidden = s.panel !== "links";
    $("[data-act=toc]").disabled = !headings.length;
    $("[data-act=toc]").classList.toggle("on", !toc.hidden);
    $("[data-act=relations]").classList.toggle("on", !links.hidden);
    $("[data-act=toc]").setAttribute("aria-expanded", String(!toc.hidden));
    $("[data-act=relations]").setAttribute(
      "aria-expanded",
      String(!links.hidden),
    );
    if (!links.hidden) loadLinks();
    sync(true);
  }
  function act(a, v, el) {
    if (!active()) return false;
    if (a !== "docMenu") menu.hidden = true;
    switch (a) {
      case "docMenu":
        menu.hidden = !menu.hidden;
        break;
      case "findInNote":
        openFind();
        break;
      case "pageBack":
        if (chunk) pageTo(chunk.index - 1);
        break;
      case "pageNext":
        if (chunk) pageTo(chunk.index + 1);
        break;
      case "loadAll":
        s.fullPreview = "";
        s.raw = true;
        pageTo(null, true);
        break;
      case "noteCard": {
        const selected = selectionText(article).trim();
        if (
          !selected &&
          (chunk || source.length > 24000 || Array.from(source).length > 12000)
        ) {
          toast(tr("长文档请先选中一段内容再制卡。"));
          break;
        }
        cardDialog({
          front: pretty(key),
          back: selected || source,
          source: key,
          deck: Array.from(parent.split("/").at(-1)).slice(0, 40).join(""),
        });
        break;
      }
      case "askNote": {
        startFromNotes([key], selectionText(article).trim());
        break;
      }
      case "copyDoc":
        copy(source);
        break;
      case "localGraph":
        openGraph(key);
        break;
      case "returnGraph":
        go("graph");
        break;
      case "prevDoc":
        travel(-1);
        break;
      case "nextDoc":
        travel(1);
        break;
      case "prevMark":
        if (findTimer) applyFind();
        goToMark(-1);
        break;
      case "nextMark":
        if (findTimer) applyFind();
        else goToMark(1);
        break;
      case "jump":
        jump(+v);
        break;
      case "toc":
      case "relations": {
        const panel = a === "toc" ? "toc" : "links";
        s.panel = s.panel === panel ? "" : panel;
        showPanel();
        break;
      }
      case "moreLinks": {
        const y = links.scrollTop;
        limits[v] = (limits[v] || 12) + 48;
        paintLinks();
        links.scrollTop = y;
        break;
      }
      case "forgetReference":
        forgetReference(key, graph?.resolutions[key]?.[v], loadLinks);
        break;
      case "resolveRef": {
        const ref = graph?.missing[key]?.[v];
        if (ref) follow(ref.text, ref.wiki);
        break;
      }
      case "followDoc":
        navigate(v, el.dataset.section, false, el.dataset.ref);
        break;
      case "linkDoc": {
        if (!graph) break;
        const others = new Set(
          graph.adjacency
            .get(key)
            .filter((e) => e.kind === "manual")
            .map((e) => e.other),
        );
        linkDialog(
          key,
          [...graph.nodes.values()].filter((n) => n.file).map((n) => n.file),
          loadLinks,
          others,
        );
        break;
      }
      case "unlink":
        unlinkDialog(key, v, loadLinks);
        break;
      default:
        return false;
    }
    return true;
  }
  reader.onpointerdown = (e) => {
    if (!e.target.closest(".moreWrap")) menu.hidden = true;
  };
  reader.onkeydown = (e) => {
    if (e.key === "Escape") menu.hidden = true;
    if (
      e.altKey &&
      ["ArrowLeft", "ArrowRight"].includes(e.key) &&
      e.target !== find
    ) {
      e.preventDefault();
      e.stopPropagation();
      travel(e.key === "ArrowLeft" ? -1 : 1);
    }
  };
  // Leave enough space to align even two adjacent headings at the end.
  // Measure the reader viewport after opening the outline or resizing.
  function resize() {
    if (!active()) return;
    if (headings.length) {
      scroll.style.setProperty(
        "--last-heading-space",
        Math.max(80, scroll.clientHeight - 44) + "px",
      );
      sync(true);
    }
  }
  const observer = new ResizeObserver(resize);
  observer.observe(scroll);
  act.dispose = () => {
    observer.disconnect();
    clearTimeout(findTimer);
    if (frame) cancelAnimationFrame(frame);
    scroll.onscroll = null;
    reader.onpointerdown = reader.onkeydown = null;
    loadId++;
  };
  showPanel();
  resize();
  if (s.reference) {
    // Reference identity survives aliases and moved files without duplicating
    // any part of the article in the graph's search results.
    const incoming = s.reference.trim();
    const at = [...article.querySelectorAll(".noteLink")].find(
      (n) => n.dataset.note === incoming,
    );
    if (at) {
      at.classList.add("backlinkTarget");
      at.scrollIntoView({ block: "center" });
    } else if (article.classList.contains("plain")) {
      highlight(article, incoming);
      article.querySelector("mark")?.scrollIntoView({ block: "center" });
    }
    s.reference = "";
  } else if (s.section) {
    toSection(s.section);
    s.section = "";
  } else if (marks.length) goToMark(0);
  else if (!chunk && s.positions.has(key))
    scroll.scrollTop = s.positions.get(key);
  sync();
  icons();
  return act;
}
