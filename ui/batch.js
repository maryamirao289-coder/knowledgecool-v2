import { tr } from "./lang";
import { $, i, esc, num, button as b, modal, icons, select } from "./view";
import { active, splitQuestions, saving } from "./sessions";
import "./batch.css";

export function draftCount(w) {
  const el = $("#draftCount");
  if (!el) return;
  const questions = splitQuestions(w.draft);
  const unique = [...new Set(questions)];
  const copies = questions.length - unique.length;
  el.innerHTML = `<small>${num(questions.length)} ${tr("个独立问题")}</small>
    ${copies ? b("dedup", "files", tr("移除重复") + " · " + copies, "soft") : ""}
    ${questions.length ? b("previewBatch", "list", tr("预览并选题"), "soft") : ""}
    <small class="truncate">${tr("每行一题，依次发送。")}</small>`;
  if (questions.length) icons();
}

// Preview is local. Skipping an item leaves it in the queue for later rather
// than silently deleting a draft. A long paste always gets a review step.
export function previewBatch(w, questions, profile, run) {
  if (!questions.length) return;
  const selected = new Set(questions.keys());
  const first = new Map();
  questions.forEach((q, j) => {
    if (!first.has(q)) first.set(q, j);
  });
  const limit = 80;
  let offset = 0;
  modal(
    tr("预览并选题"),
    `<div id="batchReview">
      <div class="row wrap"><strong class="truncate grow" title="${esc(profile)}">${esc(profile)}</strong>
        ${b("selectBatch", "", tr("全选"), "soft")}
        ${b("clearBatch", "", tr("取消选择"))}
        ${questions.length === first.size ? "" : b("uniqueBatch", "files", tr("仅选首次出现"), "soft")}
      </div>
      <div class="scroll" id="reviewRows"></div>
      <div class="row">
        <strong id="reviewNumber" class="grow" role="status"></strong>
        ${questions.length > limit ? b("reviewPrev", "chevron-left", "", "icon", tr("上一页")) + "<small id='reviewPage'></small>" + b("reviewNext", "chevron-right", "", "icon", tr("下一页")) : ""}
      </div>
      <small>${tr("按原顺序独立请求，未勾选的题目留在队列中。")} ${tr(w.save ? "每题成功后自动保存完整会话。" : "本次未开启自动保存。")}</small>
     </div>`,
    () => {
      if (!selected.size || w.running || w.items.length) return false;
      run(selected.size === questions.length ? null : selected);
    },
    tr("仅生成所选"),
  );
  const list = $("#reviewRows"),
    submit = $("dialog footer .primary");
  function count() {
    $("#reviewNumber").textContent =
      tr("已选 ") + num(selected.size) + " / " + num(questions.length);
    submit.disabled = !selected.size;
  }
  function render() {
    list.innerHTML = questions
      .slice(offset, offset + limit)
      .map((q, j) => {
        const n = offset + j,
          copy = first.get(q) !== n;
        return `<label class="row"><input type="checkbox" data-id="${n}" ${selected.has(n) ? "checked" : ""}>
        <small>${n + 1}</small><span class="grow">${esc(q)}</span>
        ${copy ? `<small class="red">${tr("重复")} · ${first.get(q) + 1}</small>` : ""}</label>`;
      })
      .join("");
    list.scrollTop = 0;
    if (questions.length > limit) {
      $('[data-act="reviewPrev"]').disabled = offset === 0;
      $('[data-act="reviewNext"]').disabled =
        offset + limit >= questions.length;
      $("#reviewPage").textContent =
        1 + offset / limit + " / " + Math.ceil(questions.length / limit);
    }
    count();
  }
  list.onchange = (e) => {
    const n = Number(e.target.dataset.id);
    if (e.target.checked) selected.add(n);
    else selected.delete(n);
    count();
  };
  $("#batchReview").onclick = (e) => {
    const action = e.target.closest("[data-act]")?.dataset.act;
    if (!action) return;
    if (action === "reviewPrev") offset -= limit;
    else if (action === "reviewNext") offset += limit;
    else {
      selected.clear();
      if (action === "selectBatch")
        questions.forEach((_, j) => selected.add(j));
      if (action === "uniqueBatch") first.forEach((j) => selected.add(j));
    }
    render();
  };
  render();
  list.querySelector("input")?.focus();
}
export function progress(w) {
  const counts = {
    done: 0,
    stopped: 0,
    error: 0,
    pending: 0,
    total: 0,
    estimated: false,
  };
  for (const t of w.items) {
    if (t.messages.length) counts.done++;
    else if (t.error === "已中止") counts.stopped++;
    else if (t.error) counts.error++;
    if (t.pending) counts.pending++;
    counts.total += t.usage || 0;
    counts.estimated ||= t.estimate;
  }
  return counts;
}

function phase(t) {
  if (t.pending) return "进行中";
  if (t.messages.length) return "有回答";
  if (t.error === "已中止") return "已中止";
  if (t.error) return "失败";
  return "待处理";
}

export function batchBar(w) {
  if (!w.batch) return "";
  return `<div class="row wrap batchActions">
    ${w.blocked && !w.running ? `<div class="row blockedBatch" role="status">${i("circle-stop")}<span class="grow truncate" title="${esc(tr(w.blocked.error))}">${tr("接口异常，已暂停队列")} · ${tr(w.blocked.error)}</span>${b("blockedQuestion", "", tr("查看此题"), "soft")}</div>` : ""}
    ${b("batchQueue", "list", tr("题目列表"))}
    ${b("previousQuestion", "chevron-left", "", "icon", tr("上一题"))}
    <small id="questionNumber"></small>
    ${b("nextQuestion", "chevron-right", "", "icon", tr("下一题"))}
    <span class="grow"></span>
    <small id="batchTotals"></small>
    <div id="pendingBatch" class="row"></div>
    ${!w.running && w.items.some((x) => !x.messages.length) ? b("resume", "rotate-cw", tr("继续未完成") + " (" + w.items.filter((x) => !x.messages.length).length + ")", "soft") : ""}
    ${!w.running && w.items.some((x) => x.messages.length) ? b("saveBatch", "download", tr("选题导出")) : ""}
  </div>`;
}
export function updateBatch(w) {
  if (!w.batch || !$("#pendingBatch")) return;
  const { total, estimated } = progress(w);
  const n = w.items.findIndex((t) => t.pending);
  $("#batchTotals").textContent =
    tr("本批合计") + " " + (estimated ? "≈" : "") + num(total) + " Token";
  $("#questionNumber").textContent = `${w.index + 1} / ${w.items.length}`;
  $("[data-act=previousQuestion]").disabled = w.index === 0;
  $("[data-act=nextQuestion]").disabled = w.index === w.items.length - 1;
  $("#pendingBatch").innerHTML =
    w.running && n >= 0
      ? `${b("pendingQuestion", "loader-circle", tr("进行中") + " · " + (n + 1), "soft", w.items[n].question, n)}
    ${w.remaining > 0 ? b("pauseBatch", w.pause ? "rotate-cw" : "clock-3", tr(w.pause ? "取消暂停" : "本题后暂停"), w.pause ? "on" : "", tr("完成当前请求后暂停，保留其余问题。")) : ""}`
      : "";
  if (w.running) icons();
  const panel = $("#batchQueue");
  if (panel?.isConnected) panel.refresh?.(w);
}

export function queueDialog(w, show, resume) {
  modal(
    tr("批量题目"),
    `
    <div id="batchQueue">
      <div class="row wrap">
        <label class="search grow">${i("search")}<input type="search" id="filterQuestion" placeholder="${tr("查找问题")}" maxlength="120" autocomplete="off"></label>
        ${select("queueFilter", { all: tr("全部题目"), unfinished: tr("未完成"), done: tr("有回答"), failed: tr("失败") }, "all")}
      </div>
      <div class="scroll" id="queueBody"></div>
      <small id="queueHint"></small>
    </div>`,
    () => {
      const pending = w.items.filter(
        (t) => marked.has(t) && !t.messages.length,
      );
      if (!pending.length || w.running || saving(w))
        throw Error(tr("请勾选未完成的问题"));
      resume(pending);
    },
    tr("仅生成所选"),
  );
  const panel = $("#batchQueue"),
    list = $("#queueBody"),
    search = $("#filterQuestion"),
    selectPhase = $("#queueFilter"),
    hint = $("#queueHint"),
    submit = $("dialog footer .primary");
  const marked = new Set();
  function status() {
    for (const item of marked) if (item.messages.length) marked.delete(item);
    const p = progress(w);
    hint.textContent = `${p.done}/${w.items.length} ${tr("有回答")} · ${p.error} ${tr("失败")} · ${tr("已选 ")}${marked.size}`;
    submit.disabled = w.running || !marked.size;
    submit.hidden = w.running || p.done === w.items.length;
    $("#back").textContent = submit.hidden ? tr("完成") : tr("取消");
  }
  function refresh(source = w) {
    if (source !== w || !panel.isConnected) return;
    const query = search.value.trim().toLowerCase(),
      filter = selectPhase.value,
      scroll = list.scrollTop;
    list.innerHTML =
      w.items
        .map((t, j) => {
          if (query && !t.question.toLowerCase().includes(query)) return "";
          if (
            (filter === "done" && !t.messages.length) ||
            (filter === "unfinished" && t.messages.length) ||
            (filter === "failed" && phase(t) !== "失败")
          )
            return "";
          return `<div class="row ${w.index === j ? "active" : ""}">
        <input type="checkbox" data-id="${j}" aria-label="${esc(t.question)}" ${w.running || t.messages.length ? "disabled" : ""} ${marked.has(t) ? "checked" : ""}>
        <button type="button" data-idx="${j}" class="grow" title="${esc(t.question)}">
          <span class="truncate">${j + 1}. ${esc(t.question)}</span>
          <small class="${t.error && !t.messages.length ? "red" : ""}">${tr(phase(t))}${t.messages.length ? " · " + num(t.usage) + " Token" : ""}</small>
        </button>
      </div>`;
        })
        .join("") || `<small>${tr("没有匹配的问题")}</small>`;
    list.scrollTop = scroll;
    status();
  }
  panel.refresh = refresh;
  search.oninput = () => {
    list.scrollTop = 0;
    refresh();
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      list.querySelector("button")?.click();
    }
  };
  selectPhase.onchange = () => {
    list.scrollTop = 0;
    refresh();
  };
  list.onclick = (e) => {
    const btn = e.target.closest("[data-idx]");
    if (btn) {
      $("dialog").close();
      show(Number(btn.dataset.idx));
    }
  };
  list.onchange = (e) => {
    const box = e.target,
      t = w.items[Number(box.dataset.id)];
    if (!box.disabled) {
      if (box.checked) marked.add(t);
      else marked.delete(t);
    }
    status();
  };
  refresh();
  search.focus();
}

export function editFailed(w, draw) {
  const t = active(w);
  if (w.running || t.messages.length || saving(w)) return;
  if (!w.batch) {
    if (t.interrupted) {
      modal(
        tr("返回编辑"),
        tr("编辑会清除此题未完成的片段，可先取消并复制片段。"),
        reset,
        tr("返回编辑"),
      );
    } else reset();
    function reset() {
      w.items = [];
      w.index = 0;
      w.draft = t.question;
      if (w.mode === "vision") {
        if (w.originalImage) w.image = w.originalImage;
        delete w.originalImage;
        w.compress = false;
      }
      draw();
      $("#draft")?.focus();
    }
    return;
  }
  modal(
    tr("编辑此题"),
    `<textarea id="editQuestion" rows="4">${esc(t.question)}</textarea>
    <small>${tr("只修改当前题，保存后不会立即请求模型。")}</small>${t.interrupted ? `<small>${tr("编辑会清除此题未完成的片段，可先取消并复制片段。")}</small>` : ""}`,
    () => {
      const value = $("#editQuestion").value.trim();
      if (!value) throw Error(tr("请输入问题"));
      if (value === t.question) return;
      if (w.running || t.messages.length) throw Error(tr("当前会话正在生成"));
      if (w.blocked === t) w.blocked = null;
      t.question = value;
      t.interrupted = t.error = "";
      t.retryKind = null;
      w.draft = w.items.map((x) => x.question).join("\n");
      draw();
    },
  );
  $("#editQuestion").focus();
}
