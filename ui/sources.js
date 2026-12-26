import { $, api, esc, modal, button as b, i, icons, toast } from "./view";
import { tr } from "./lang";
import "./sources.css";

const limit = 12000,
  maxNotes = 5;
const approvals = new WeakMap();
export function forgetRecipient(chat) {
  approvals.delete(chat.sources);
}
const count = (entries) => entries.reduce((n, x) => n + [...x.text].length, 0);
const label = (item) => item.key?.split("/").at(-1) || tr("原文不可用");
const size = (n) => n.toLocaleString("en-US") + tr(" 字");
const invalid = "请选择 1 至 5 篇非空笔记，合计不超过 12,000 字。";
const valid = (items) =>
  items.length <= maxNotes &&
  items.every((x) => x.text.trim() && !x.text.includes("\0")) &&
  count(items) <= limit;

export function sourceStrip(items) {
  if (!items?.length) return "";
  return `<div class="sources row wrap">
  ${b("reviewSources", "book-open", tr("参考笔记") + " · " + size(count(items)), "sourceCount", tr("查看本次引用的原文"))}
  ${items.map((item, j) => b(item.key ? "readSaved" : "reviewSources", "", `[${j + 1}] ${label(item)}`, "noteSource truncate", item.key || tr("查看本次引用的原文"), item.key || j)).join("")}
  </div>`;
}

function details(items) {
  return items
    .map(
      (
        item,
        j,
      ) => `<details class="sourceDetail"><summary>[${j + 1}] ${esc(label(item))} · ${size([...item.text].length)}</summary>
    <pre class="scroll">${esc(item.text)}</pre></details>`,
    )
    .join("");
}

// Only decorate number references in prose. Leave examples, array indices,
// math and legitimate links untouched. Never interpret text as markup.
export function citeSources(el, items) {
  if (!items?.length || el.classList.contains("plain")) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT),
    nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (
      node.data.includes("[") &&
      !node.parentElement.closest("pre,code,.katex,a,button,[data-note]")
    )
      nodes.push(node);
  }
  let total = 0;
  for (const node of nodes) {
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const match of node.data.matchAll(/(?<![\w\[])\[([1-5])\](?!\])/g)) {
      const index = Number(match[1]) - 1;
      if (!items[index] || total >= 300) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sourceCitation";
      button.dataset.act = "reviewSources";
      button.dataset.val = String(index);
      button.textContent = match[0];
      button.title = tr("查看本次引用的原文") + " " + match[0];
      frag.append(node.data.slice(pos, match.index), button);
      pos = match.index + match[0].length;
      total++;
    }
    if (pos) {
      frag.append(node.data.slice(pos));
      node.replaceWith(frag);
    }
    if (total >= 300) return;
  }
}

export function reviewSources(items, index = 0, openDocument) {
  modal(
    tr("引用快照"),
    `<small>${tr("这份副本随当前会话保留，修改原文不会改变已引用的内容。")}</small>${details(items)}`,
    () => {},
    tr("知道了"),
  );
  const rows = [...document.querySelectorAll("dialog .sourceDetail")];
  rows.forEach((row, j) => {
    if (items[j].key && openDocument) {
      row.insertAdjacentHTML(
        "beforeend",
        b("openSource", "arrow-up-right", tr("打开文档"), "soft", items[j].key),
      );
      row.querySelector("button").onclick = () => {
        $("dialog").close();
        openDocument(items[j].key);
      };
    }
  });
  (rows[index] || rows[0]).open = true;
  icons();
  $("#back").hidden = true;
}

function destination(name, profile) {
  let address;
  try {
    const url = new URL(profile.base_url);
    address = url.origin + url.pathname;
  } catch {
    address = tr("地址无效");
  }
  return `<div class="sourceDestination">${i("send")}<div><strong>${esc(name)} · ${esc(profile.model)}</strong><small>${esc(address)}</small></div></div>`;
}

export function authorizeSources(w, name, profile, summary, proceed) {
  if (!w.sources.length) return true;
  if (w.mode !== "description" || w.batch || !valid(w.sources)) {
    toast(tr(invalid));
    return false;
  }
  const target = JSON.stringify([
    name,
    profile.model,
    profile.base_url,
    profile.api_format || "chat",
  ]);
  const approved = approvals.get(w.sources);
  if (approved === target) return true;
  const items = w.sources;
  modal(
    tr("确认接收模型"),
    `${destination(name, profile)}
    <p>${summary ? tr("本次总结仅发送问答记录，其中可能包含引用的内容。") : tr("将发送你的问题和以下摘录。此会话后续追问会再次发送这些摘录，切换接口或模型后会重新确认。")}</p>
    ${summary ? "" : `<strong>${tr("参考笔记")} · ${size(count(items))}</strong>${details(items)}`}`,
    () => {
      if (w.sources !== items || w.running) return;
      proceed();
      if (!summary) approvals.set(items, target);
    },
    tr("确认发送"),
  );
  return false;
}

// Local staging only. Neither picking nor editing an excerpt makes a model call.
export function pickSources({
  existing = [],
  keys = [],
  selection = "",
  apply,
}) {
  if (keys.length > maxNotes) return toast(tr(invalid));
  const items = existing.map((x) => ({ ...x }));
  let selected = 0,
    files = [],
    busy = false;
  modal(
    tr("引用笔记提问"),
    `<small>${tr("只发送你确认的摘录。编辑此处不会修改本地笔记。")}</small>
    <section id="sourcePicker">
      <div class="sourceCatalog">
        <label class="search">${i("search")}<input id="sourceSearch" type="search" maxlength="120" autocomplete="off" placeholder="${tr("搜索文件名或标签")}"></label>
        <div id="sourceList" class="scroll"></div>
      </div>
      <div class="sourceBody">
        <div id="sourceTabs" class="row wrap"></div>
        <div id="sourceEditor"></div>
        <small id="sourceTotal" role="status"></small>
      </div>
    </section>`,
    () => {
      if (busy || !valid(items) || (!items.length && !existing.length))
        throw Error(tr(invalid));
      apply(items.map(({ key, text }) => ({ key, text })));
    },
    tr("带入提问"),
  );
  const panel = $("#sourcePicker"),
    submit = $("dialog footer .primary"),
    error = $("#dialog-error");
  const list = $("#sourceList"),
    search = $("#sourceSearch");
  const alive = () => panel.isConnected && $("dialog").open;
  const showError = (err) => {
    if (alive()) error.textContent = tr(err.message);
  };
  function refresh() {
    const n = count(items);
    $("#sourceTotal").textContent =
      `${items.length} / 5 · ${n.toLocaleString("en-US")} / ${size(limit)}`;
    $("#sourceTotal").classList.toggle("red", !valid(items));
    submit.disabled =
      busy || !valid(items) || (!items.length && !existing.length);
    submit.textContent = tr(
      !items.length && existing.length ? "移除全部引用" : "带入提问",
    );
  }
  function paintList() {
    const q = search.value.trim().toLowerCase().split(/\s+/);
    const found = files.filter((f) =>
      q.every((t) =>
        [f.key, ...(f.tags || [])].join(" ").toLowerCase().includes(t),
      ),
    );
    list.innerHTML =
      found
        .slice(0, 80)
        .map(({ key }) => {
          const active = items.some((x) => x.key === key);
          return `<button type="button" data-pick="${esc(key)}" class="${active ? "on" : ""}" title="${esc(key)}">
        <span class="truncate">${esc(key.split("/").at(-1))}</span><span>${active ? "✓" : "+"}</span>
        <small class="truncate">${esc(key.split("/").slice(0, -1).join("/") || tr("文档根目录"))}</small>
      </button>`;
        })
        .join("") || `<small>${tr("没有找到笔记")}</small>`;
    if (found.length > 80)
      list.insertAdjacentHTML(
        "beforeend",
        `<small>${tr("显示前 80 项，请输入更具体的关键词。")}</small>`,
      );
  }
  function paint() {
    if (!alive()) return;
    paintList();
    $("#sourceTabs").innerHTML = items
      .map((x, j) =>
        b(
          "sourceTab",
          "",
          `[${j + 1}] ${label(x)}`,
          `truncate ${j === selected ? "on" : ""}`,
          x.key,
          j,
        ),
      )
      .join("");
    const item = items[selected],
      editor = $("#sourceEditor");
    if (!item) {
      editor.innerHTML = `<div class="empty">${i("book-open")}${tr("从列表选择笔记，可同时引用 5 篇。")}</div>`;
    } else {
      editor.innerHTML = `<div class="row"><small class="grow truncate" title="${esc(item.key)}">${esc(item.key || tr("原文不可用"))}</small>
        ${b("cropSource", "scan", tr("仅保留选区"))}${b("dropSource", "x", "", "icon", tr("移除此篇"))}</div>
        ${item.clipped ? `<small class="sourceWarning">${tr("原文较长，仅载入前 12,000 字。可在阅读页选中需要的段落再引用。")}</small>` : ""}
        <textarea id="sourceText" aria-label="${tr("参考笔记")}" spellcheck="false"></textarea>`;
      const area = $("#sourceText");
      area.value = item.text;
      area.oninput = () => {
        item.text = area.value;
        error.textContent = "";
        refresh();
      };
    }
    icons();
    refresh();
  }
  async function add(key, part = "") {
    if (busy || !alive()) return;
    const index = items.findIndex((item) => item.key === key);
    if (index >= 0) {
      selected = index;
      paint();
      return;
    }
    if (items.length >= maxNotes) return showError(Error(invalid));
    busy = true;
    refresh();
    try {
      const data = part
        ? {
            text: [...part.slice(0, limit * 2)].slice(0, limit).join(""),
            clipped: part.length > limit * 2 || [...part].length > limit,
          }
        : await api("excerpt", key);
      if (!alive()) return;
      items.push({ key, ...data });
      selected = items.length - 1;
    } catch (err) {
      showError(err);
    } finally {
      busy = false;
      paint();
    }
  }
  search.oninput = () => {
    paintList();
    list.scrollTop = 0;
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      list.querySelector("button")?.click();
    }
  };
  panel.onclick = (e) => {
    const btn = e.target.closest("button");
    if (!btn || busy) return;
    error.textContent = "";
    if (btn.dataset.pick) return add(btn.dataset.pick);
    if (btn.dataset.act === "sourceTab") selected = Number(btn.dataset.val);
    else if (btn.dataset.act === "dropSource") {
      items.splice(selected, 1);
      selected = Math.max(0, Math.min(selected, items.length - 1));
    } else if (btn.dataset.act === "cropSource") {
      const area = $("#sourceText"),
        part = area.value.slice(area.selectionStart, area.selectionEnd);
      if (!part.trim()) return showError(Error("请先选中一段文字"));
      items[selected].text = part;
      items[selected].clipped = false;
    } else return;
    paint();
  };
  paint();
  api("documents", "")
    .then((data) => {
      if (alive()) {
        files = data.files;
        paintList();
      }
    })
    .catch(showError);
  (async () => {
    for (const key of keys) await add(key, selection);
  })();
  if (!keys.length) search.focus();
}
