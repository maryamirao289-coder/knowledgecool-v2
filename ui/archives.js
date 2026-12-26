import { $, api, esc, i, button as b, modal, icons, toast } from "./view";
import { tr } from "./lang";
import { title } from "./sessions";
import { highlight } from "./markdown";
import { querySlot } from "./queries";
import "./archives.css";

export function closePinned(s, store, erase) {
  const name = `<strong class="truncate">${esc(title(s).slice(0, 130))}</strong>`;
  modal(
    tr("关闭常驻会话"),
    name +
      `<span>${tr("归档后不再自动打开，随时可从侧栏恢复。已导出的文档不受影响。")}</span>` +
      (s.items.some((t) => t.interrupted)
        ? `<small class="error">${tr("未完成的回答不会归档，需要保留时请先复制。")}</small>`
        : ""),
    store,
    tr("归档并关闭"),
  );
  $("dialog footer").insertAdjacentHTML(
    "afterbegin",
    b("erasePin", "trash-2", tr("删除本地副本"), "erasePin"),
  );
  $('dialog [data-act="erasePin"]').onclick = () =>
    modal(
      tr("删除本地副本"),
      name + tr("关闭并删除本地常驻会话？已导出的文件不受影响。"),
      erase,
      tr("确认关闭"),
      true,
    );
  icons();
}

export function archives(canRestore, open, query = "") {
  let rows = [],
    current = 0,
    shown = 50,
    timer,
    token;
  const full = !canRestore(),
    searches = querySlot(window.pywebview.api);
  modal(
    tr("会话归档"),
    `<div id="archiveBox">
    <label class="search">${i("search")}<input id="archiveInput" type="search" autocomplete="off" maxlength="128" aria-label="${tr("搜索归档")}" placeholder="${tr("搜索标题、问答、草稿和总结")}" value="${esc(query)}"></label>
    <div class="row archiveHelp"><small class="grow" id="archiveCount" role="status"></small><small>${tr("↑ ↓ 选择 · Enter 恢复")}</small></div>
    <div id="archiveRows" class="scroll"></div>
    <small id="archiveTip">${tr(full ? "已暂存 10 个会话，请先关闭一个" : "仅在本机搜索。恢复后重新常驻，不会发送请求。")}</small></div>`,
    async () => {
      const row = rows[current];
      if (!row || token || timer || !canRestore()) return false;
      const data = await api("chat_archive", "restore", row.uid, row.revision);
      open(data, input.value.trim());
    },
    tr("恢复会话"),
  );
  const input = $("#archiveInput"),
    list = $("#archiveRows"),
    count = $("#archiveCount"),
    submit = $("dialog footer .primary");
  if (full) submit.disabled = true;
  function cancel() {
    clearTimeout(timer);
    timer = null;
    searches.cancel();
    token = null;
  }
  $("dialog").addEventListener(
    "close",
    () => {
      if (!input.isConnected || !$("dialog").open) cancel();
    },
    { once: true },
  );
  function select(index, scroll) {
    if (!rows.length) return;
    current = index;
    const old = list.querySelector(".on"),
      next = list.children[current];
    old?.classList.remove("on");
    old?.removeAttribute("aria-current");
    next.classList.add("on");
    next.setAttribute("aria-current", "true");
    if (scroll) next.scrollIntoView({ block: "nearest" });
    submit.disabled = full;
  }
  function paint() {
    list.innerHTML =
      rows
        .slice(0, shown)
        .map((r, index) => {
          const stamp = new Date(r.stamp).toLocaleDateString(
            document.documentElement.lang,
          );
          const info = [
            stamp,
            r.profile,
            r.threads > 1 ? tr("题目数") + " " + r.threads : "",
            tr("问答轮数") + " " + r.rounds,
          ]
            .filter(Boolean)
            .join("   ·   ");
          return `<div class="row archiveRow" data-at="${index}"><button type="button" class="grow" title="${esc(r.title)}">
      <strong class="truncate">${esc(r.title || tr("新会话"))}</strong>
      ${r.sample ? `<span>${esc(r.sample)}</span>` : ""}
      <small class="truncate">${esc(info)}</small></button>
      ${b("discardArchive", "trash-2", "", "icon", tr("移入回收站"))}</div>`;
        })
        .join("") ||
      `<div class="empty">${i("archive")}<span>${tr(input.value.trim() ? "没有匹配的归档" : "关闭常驻会话时，可在这里保留归档。")}</span></div>`;
    if (rows.length > shown)
      list.insertAdjacentHTML(
        "beforeend",
        b("moreArchives", "chevron-down", tr("加载更多")),
      );
    for (const text of list.querySelectorAll(
      ".archiveRow strong, .archiveRow button span",
    ))
      highlight(text, input.value);
    icons();
    select(current, false);
  }
  async function load() {
    timer = null;
    if (!input.isConnected || !$("dialog").open) return;
    const id = (token = Symbol());
    try {
      const data = await searches.run("archived_chats", input.value.trim());
      if (token !== id || !input.isConnected || data.cancelled) return;
      rows = data.items;
      count.textContent =
        tr("匹配结果") +
        " · " +
        rows.length +
        (data.skipped
          ? "   ·   " + tr("已跳过无法读取的会话") + " " + data.skipped
          : "");
      paint();
    } catch (err) {
      if (token === id) count.textContent = tr(err.message);
    } finally {
      if (token === id) token = null;
    }
  }
  function search(delay) {
    cancel();
    current = 0;
    shown = 50;
    rows = [];
    list.scrollTop = 0;
    list.replaceChildren();
    submit.disabled = true;
    count.textContent = tr("正在搜索…");
    if (delay) timer = setTimeout(load, 190);
    else load();
  }
  input.oninput = () => search(true);
  input.onkeydown = (e) => {
    if (
      e.isComposing ||
      !rows.length ||
      !["ArrowDown", "ArrowUp"].includes(e.key)
    )
      return;
    e.preventDefault();
    const j = Math.max(
      0,
      Math.min(current + (e.key === "ArrowDown" ? 1 : -1), rows.length - 1),
    );
    if (j >= shown) {
      shown += 50;
      paint();
    }
    select(j, true);
  };
  list.onclick = (e) => {
    const row = e.target.closest("[data-at]");
    if (e.target.closest('[data-act="moreArchives"]')) {
      shown += 50;
      paint();
      select(shown - 50, true);
      input.focus();
    }
    if (!row) return;
    select(Number(row.dataset.at), false);
    if (!e.target.closest('[data-act="discardArchive"]')) return;
    const selected = rows[current];
    const previous = input.value;
    modal(
      tr("将归档移入回收站？"),
      `<strong class="truncate">${esc(selected.title || tr("新会话"))}</strong>${tr("已导出的文档不受影响。")}`,
      async () => {
        await api("chat_archive", "remove", selected.uid, selected.revision);
        archives(canRestore, open, previous);
        toast(tr("归档已移入回收站"));
      },
      tr("移入回收站"),
      true,
    );
    $("#back").onclick = () => archives(canRestore, open, previous);
  };
  list.ondblclick = (e) => {
    if (e.target.closest("button.grow")) submit.click();
  };
  search(false);
  input.focus();
  input.select();
}
