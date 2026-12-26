import { cardDialog } from "./cards";
import { selectionText } from "./formulas";
import { batchBar, updateBatch } from "./batch";
import { sourceStrip, citeSources } from "./sources";
import { tr } from "./lang";
import {
  $,
  button as b,
  esc,
  i,
  icons,
  modal,
  num,
  select,
  toast,
} from "./view";
import { active, exportItem } from "./sessions";
import { render } from "./markdown";
import { BlockCursor } from "./streamBlocks";

// Replies are immutable. Keep their rendered DOM only as long as the message
// object lives. Moving the node preserves its copy handlers without reparsing.
const answersCache = new WeakMap();
function paintAnswer(el, owner, content, sources) {
  const previous = answersCache.get(owner);
  const language = document.documentElement.lang;
  if (
    previous &&
    previous.language === language &&
    previous.content === content
  ) {
    el.replaceWith(previous.node);
    return;
  }
  formatAnswer(el, content, sources);
  answersCache.set(owner, { content, language, node: el });
}
function formatAnswer(el, content, sources) {
  render(el, content);
  citeSources(el, sources);
  // Section IDs used by the reader would repeat across answers.
  el.querySelectorAll("[id^=section-]").forEach((h) => h.removeAttribute("id"));
}

function pendingLabel(item, index) {
  const mark = item.pending
    ? "…"
    : item.error
      ? "!"
      : item.messages.length
        ? "✓"
        : "○";
  return mark + " " + (index + 1) + ". " + item.question;
}

function status(w) {
  const t = active(w);
  const done = w.items.filter((x) => x.messages.length).length;
  const failed = w.items.filter((x) => x.error && !x.messages.length).length;
  return (
    (w.batch
      ? done +
        "/" +
        w.items.length +
        (failed ? " · " + failed + " " + tr("失败") : "") +
        " · "
      : "") +
    (t.estimate ? "≈" : "") +
    num(t.usage) +
    " Token"
  );
}

function files(t) {
  const links = [];
  if (t.file)
    links.push(
      b(
        "readSaved",
        "file-text",
        tr("打开已存回答"),
        "savedNote",
        t.file,
        t.file,
      ),
    );
  if (t.autoFile && t.autoFile !== t.file)
    links.push(
      b(
        "readSaved",
        "files",
        tr("自动保存的会话"),
        "savedNote",
        t.autoFile,
        t.autoFile,
      ),
    );
  if (t.summaryFile)
    links.push(
      b(
        "readSaved",
        "book-open",
        tr("打开总结"),
        "savedNote",
        t.summaryFile,
        t.summaryFile,
      ),
    );
  if (t.autoFailed)
    links.unshift(
      `<div class="row retrySave" role="alert">${i("circle-stop")}${tr("完整会话未写入磁盘")}${b("retrySave", "save", tr("重试保存"), "soft", tr("仅保存到本机，不调用模型"))}</div>`,
    );
  if (!links.length) return "";
  return `<div class="savedNotes row wrap">${links.join("")}</div>`;
}

export function paintBatch(w, t) {
  const list = $("#items");
  const index = w.items.indexOf(t);
  if (list?.options[index])
    list.options[index].textContent = pendingLabel(t, index);
  const count = $(".toolStatus");
  if (count) count.textContent = status(w);
  updateBatch(w);
}

// Only append completed blocks. Avoid rebuilding formulas, copied code and
// text ranges the user is still reading when the next delta arrives.
const streams = new WeakMap();
export function partial(t, sources, reset = false, mounting = false) {
  const node = $("#partial");
  if (!node || !t.partial) return;
  const sc = $("#reading"),
    selection = window.getSelection(),
    selecting = !selection.isCollapsed && sc.contains(selection.anchorNode),
    follow =
      !selecting && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 52;
  let state = streams.get(node);
  if (!state || reset) {
    const tail = document.createElement("div");
    tail.className = "plain streamTail";
    node.replaceChildren(tail);
    state = { cursor: new BlockCursor(), tail, size: 0 };
    streams.set(node, state);
  }
  const { cursor, tail, size } = state;
  const start = cursor.ready;
  // Avoid replacing a selected text node mid-copy. Only render the final
  // version of extremely large blocks, which can expand to huge DOMs.
  const end =
    (selecting && selection.containsNode(tail, true)) ||
    t.partial.length - start > 100000
      ? start
      : cursor.advance(t.partial);
  if (end > start) {
    const source = t.partial.slice(start, end);
    if (source.trim()) {
      const chunk = document.createElement("div");
      formatAnswer(chunk, source, sources);
      tail.before(chunk);
      if (chunk.querySelector("[data-lucide]")) icons();
    }
    tail.textContent = t.partial.slice(end);
  } else if (tail.lastChild) tail.lastChild.appendData(t.partial.slice(size));
  else tail.textContent = t.partial.slice(size);
  state.size = t.partial.length;
  // A remounted reader has no scroll position until the caller restores it.
  if (mounting) return;
  if (follow) {
    sc.scrollTop = sc.scrollHeight;
    t.position = null;
  } else t.position = sc.scrollTop;
  t.followLiveTail = follow;
}

export function conversation(main, w, { draw, saveControls, connectSave }) {
  const t = active(w);
  const has = !!t.messages.length;
  const unfinished = w.items.filter((x) => !x.messages.length);
  const itemSelect = w.batch
    ? select(
        "items",
        Object.fromEntries(w.items.map((x, j) => [j, pendingLabel(x, j)])),
        String(w.index),
      )
    : `<strong class="truncate" title="${esc(t.question)}">${esc(t.question)}</strong>`;
  const rounds =
    has && t.messages.length > 2
      ? select(
          "jumpTurn",
          Object.fromEntries(
            t.messages.flatMap((m, j) =>
              m.role === "user"
                ? [[j, j / 2 + 1 + ". " + m.content.slice(0, 45)]]
                : [],
            ),
          ),
          String(t.messages.length - 2),
        )
      : "";
  const actions = has
    ? b("latest", "download", tr("保存最新回答")) +
      b("full", "files", tr("保存完整会话")) +
      b("illustrate", "image", tr("生图")) +
      b("summary", "sparkles", tr("AI 综合总结"), "soft")
    : "";
  const batchActions = batchBar(w);
  const answers = t.messages
    .map((m, j) =>
      m.role === "user"
        ? `<div class="question">${esc(m.content)}</div>`
        : `<div class="answerMeta row">${i("sparkles")}<strong class="truncate" title="${esc(m.model)}">${esc(m.model)}</strong>
       <small>${m.seconds != null ? esc(m.seconds) + tr(" 秒") + " · " : ""}${m.usage?.estimated ? "≈" : ""}${num(m.usage?.total)} Token</small>
       <span class="grow"></span>${b("answerCard", "graduation-cap", tr("制卡"), "", tr("用本轮问答制作复习卡"), j)}${b("branch", "git-branch", tr("分支"), "", tr("从这里开始新会话"), j)}${b("copy", "copy", tr("复制"), "", tr("复制回答"), j)}
     </div><article data-index="${j}"></article>`,
    )
    .join("");
  const summary = t.summary
    ? `<details open class="chatSummary"><summary>${tr("综合总结")} · ${esc(t.summaryFile || tr("未保存"))}</summary>
    ${t.summaryTurns && t.summaryTurns < t.messages.length ? "<small>" + tr("这份总结未包含最新追问") + "</small>" : ""}
    ${t.summaryFile ? "" : b("saveSummary", "save", tr("重新保存总结"), "soft")}<article id="summary"></article></details>`
    : "";
  const retry =
    !w.running && (t.error || !has)
      ? b("retry", "rotate-cw", has ? tr("重新尝试") : tr("生成此题"), "soft") +
        (!has
          ? b("editFailed", "pencil", tr(w.batch ? "编辑此题" : "返回编辑"))
          : "")
      : !t.pending && !has
        ? tr("等待生成…")
        : "";
  const interrupted = t.interrupted
    ? `<div class="incomplete">
    <div class="row">${i("circle-stop")}${tr("未完成的回答")}<span class="grow"></span>${b("copyPart", "copy", tr("复制"))}</div>
    <article class="plain">${esc(t.interrupted)}</article>
    <small>${tr("仅在本次会话中显示，不参与追问、总结或自动保存。")}</small></div>`
    : "";
  main.innerHTML = `<div class="conversation">
    <div class="row wrap toolbar">
      <div class="row turnTools">${itemSelect}${rounds}<small class="toolStatus">${status(w)}</small></div>
      ${
        w.running || actions
          ? `<div class="row wrap exportTools">
        ${w.running ? b("stop", "circle-stop", w.stop ? tr("正在中止") : tr("中止回答"), "danger") : ""}
        ${actions}
      </div>`
          : ""
      }
    </div>
    ${batchActions}
    <div class="scroll" id="reading"><div class="paper">
      ${w.originDepth != null ? `<div class="branchNotice row wrap">${i("git-branch")}${tr("继承问答轮数")} · ${w.originDepth} <span>${tr("用量仅统计分支创建后的请求")}</span></div>` : ""}
      ${sourceStrip(w.sources)}
      ${w.image ? `<button class="photoPreview" data-act="viewImage" title="${tr("查看发送的图片")}"><img class="attachment" alt="${tr("提问图片")}" src="${esc(w.image)}"></button>` : ""}
      ${answers}${summary}
      ${!has || t.pending === "追问" ? `<div class="question">${esc(has ? t.draft : t.question)}</div>` : ""}
      ${t.pending ? `<div class="row loading">${i("loader-circle")}${esc(t.profile)} · ${tr(t.pending)}… <span id="elapsed"></span></div><article id="partial"></article>` : ""}
      ${t.graphic ? `<figure><button data-act="viewGraphic" class="photoPreview" title="${tr("查看原图")}"><img class="graphic" alt="${esc(t.graphic.name)}" src="${esc(t.graphic.image)}"></button><figcaption>${esc(t.graphic.name)}</figcaption></figure>` : ""}
      ${interrupted}
      ${t.error ? `<div class="error" role="alert">${esc(tr(t.error))}</div>` : ""}
      ${retry}
      <div id="savedResults">${files(t)}</div>
    </div></div>
    <section class="reply card">
      <div class="row"><textarea id="follow" rows="2" placeholder="${tr("继续追问，保留当前问题的完整上下文…")}" ${!has || w.running ? "disabled" : ""}>${esc(t.draft)}</textarea>
        ${b("bottom", "arrow-down", "", "icon scrollEnd", tr("回到底部"))}
        ${b("send", "arrow-up", "", "primary icon", tr("发送追问 Ctrl + Enter"))}</div>
      <div class="row wrap preferences">${saveControls()}<span class="grow"></span><small>${tr("Ctrl + Enter 发送")}</small></div>
    </section>
  </div>`;
  if (rounds) {
    $("#jumpTurn").setAttribute("aria-label", tr("跳到指定轮次"));
    $("#jumpTurn").title = tr("跳到指定轮次");
    $("#jumpTurn").onchange = (e) => {
      const index = Number(e.target.value) / 2;
      if (index === 0) $("#reading").scrollTop = 0;
      else
        main
          .querySelectorAll(".question")
          [index]?.scrollIntoView({ block: "start" });
    };
  }
  if (w.batch) {
    $("#items").title = t.question;
    $("#items").setAttribute("aria-label", tr("切换题目"));
    $("#items").onchange = (e) => {
      w.index = +e.target.value;
      draw();
    };
  }
  $("#follow").oninput = (e) => {
    t.draft = e.target.value;
  };
  const stop = main.querySelector('[data-act="stop"]');
  if (stop) stop.disabled = !!w.stop;
  connectSave();
  updateBatch(w);
  main.querySelectorAll("article[data-index]").forEach((el) => {
    const index = Number(el.dataset.index);
    const message = t.messages[index];
    const make = main.querySelector(
      '[data-act=answerCard][data-val="' + index + '"]',
    );
    make.onmousedown = (event) => event.preventDefault();
    make.onclick = () =>
      cardDialog({
        front: t.messages[index - 1].content,
        back:
          selectionText(answersCache.get(message)?.node || el).trim() ||
          message.content,
      });
    paintAnswer(el, message, message.content, w.sources);
  });
  if ($("#summary")) paintAnswer($("#summary"), t, t.summary, w.sources);
  else answersCache.delete(t);
  partial(t, w.sources, false, true);
  // SVG controls affect line boxes and available height on small windows.
  // Measure the final layout before restoring either scroll position.
  icons();
  const nodes = main.querySelectorAll(
    ".question,details,.error,figure,.loading",
  );
  const reading = $("#reading"),
    bottom = $(".scrollEnd");
  const jump = $("#jumpTurn"),
    questions = jump ? [...main.querySelectorAll(".question")] : [];
  if (t.position != null) reading.scrollTop = t.position;
  else if ((t.pending && t.partial) || t.followLiveTail)
    reading.scrollTop = reading.scrollHeight;
  else if (nodes.length)
    nodes[nodes.length - 1].scrollIntoView({ block: "start" });
  function syncScroll() {
    if (!reading.isConnected) return;
    t.position =
      t.pending &&
      reading.scrollHeight - reading.scrollTop - reading.clientHeight < 52
        ? null
        : reading.scrollTop;
    // A non-streaming reply should open at its first line. When a live
    // reply finishes, follow its last line only if the user was following it.
    if (t.pending && t.partial) t.followLiveTail = t.position === null;
    if (!t.pending) t.followLiveTail = false;
    if (jump) {
      const limit = reading.getBoundingClientRect().top + 42;
      const idx = questions.findLastIndex(
        (el) => el.getBoundingClientRect().top <= limit,
      );
      const atEnd =
        reading.scrollTop > 0 &&
        reading.scrollHeight - reading.scrollTop - reading.clientHeight < 3;
      jump.selectedIndex = atEnd
        ? jump.options.length - 1
        : Math.min(jump.options.length - 1, Math.max(0, idx));
      jump.title =
        t.messages[jump.selectedIndex * 2]?.content || tr("跳到指定轮次");
    }
    bottom.hidden =
      reading.scrollHeight - reading.scrollTop - reading.clientHeight <
      reading.clientHeight * 0.65;
  }
  reading.onscroll = syncScroll;
  const resize = new ResizeObserver(syncScroll);
  resize.observe(reading);
  bottom.onclick = () => {
    reading.scrollTop = reading.scrollHeight;
  };
  syncScroll();
  return () => {
    resize.disconnect();
    reading.onscroll = null;
    // A cached article must not retain a detached chat, image or draft.
    main
      .querySelectorAll("article[data-index],article#summary")
      .forEach((el) => el.remove());
  };
}

export function refreshFiles(t) {
  if ($("#savedResults")) {
    $("#savedResults").innerHTML = files(t);
    icons();
  }
}

export function batchExport(w, onSaved) {
  const available = w.items.filter((t) => t.messages.length);
  if (!available.length) return;
  modal(
    tr("选题导出"),
    `
      <div class="row wrap">
        ${select("batchStyle", { latest: tr("保存最新回答"), full: tr("保存完整会话") }, "latest")}
        ${select("batchFormat", { md: "Markdown", txt: "TXT" }, w.fmt)}
        <span class="grow"></span>
        <label class="toggle"><input id="toggleAll" type="checkbox" checked>${tr("全选")}</label>
      </div>
      <div class="batchList scroll">${available.map((t, j) => `<label class="row"><input type="checkbox" value="${j}" checked><span class="truncate">${esc(t.question)}</span></label>`).join("")}</div>
      <small>${tr("每题另存一个本地文件，不调用模型。仅列出已有回答的问题。")}</small>
      <small role="status" id="batchState"></small>`,
    async () => {
      const picked = [
        ...document.querySelectorAll(".batchList input:checked:not(:disabled)"),
      ];
      if (!picked.length) throw Error(tr("请至少选择一题"));
      const fmt = $("#batchFormat").value;
      const mode = $("#batchStyle").value;
      const state = $("#batchState");
      let count = 0;
      for (const box of picked) {
        const item = available[+box.value];
        await exportItem({ fmt }, item, mode, false, true);
        box.checked = false;
        box.disabled = true;
        state.textContent = ++count + " / " + picked.length;
        onSaved(item);
      }
      toast(tr("已导出") + " " + count + " " + tr("篇文档"));
    },
    tr("导出"),
  );
  $("#toggleAll").onchange = (e) =>
    document
      .querySelectorAll(".batchList input:not(:disabled)")
      .forEach((el) => (el.checked = e.target.checked));
  $(".batchList").onchange = () => {
    const all = [
      ...document.querySelectorAll(".batchList input:not(:disabled)"),
    ];
    const count = all.filter((el) => el.checked).length;
    $("#toggleAll").checked = count === all.length;
    $("#toggleAll").indeterminate = count > 0 && count < all.length;
  };
}

export function viewImage(data, title = tr("查看原图")) {
  modal(
    title,
    `<div class="imageZoom scroll"><img src="${esc(data)}" alt="${esc(title)}"></div>
    <small>${tr("单击图片切换实际大小与适应窗口")}</small>`,
    () => {},
    tr("关闭"),
  );
  $(".imageZoom img").onclick = () =>
    $(".imageZoom").classList.toggle("actual");
  $("#back").hidden = true;
}
