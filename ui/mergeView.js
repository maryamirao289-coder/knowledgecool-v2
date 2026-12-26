import { tr } from "./lang";
import { $, button as b, esc, icons, num } from "./view";
import { mergePlan, mergedText } from "./merge";
import "./merge.css";

export function conflictControls() {
  return `<div class="row wrap" id="editConflict" hidden>
      <strong class="grow" role="status"></strong>
      ${b("compareNote", "panel-right", tr("查看差异"), "soft")}
      ${b("copyDraft", "files", tr("另存草稿副本"))}
    </div><section id="mergePane" hidden></section>`;
}
function markDifference(value, other) {
  if (other == null || value.length + other.length > 25000) return esc(value);
  const a = Array.from(value),
    b = Array.from(other);
  let start = 0,
    end = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  if ((!start && !end) || start + end === a.length) return esc(value);
  return (
    esc(a.slice(0, start).join("")) +
    "<mark>" +
    esc(a.slice(start, a.length - end).join("")) +
    "</mark>" +
    esc(a.slice(a.length - end).join(""))
  );
}
function snippet(lines, other) {
  const value = lines.join("\n");
  if (!lines.length) return `<small>${tr("此处已删除")}</small>`;
  if (!value.trim()) return `<small>${tr("空白行")} × ${lines.length}</small>`;
  // Escape draft and disk contents even if they contain markup.
  return `<pre tabindex="0"><code>${markDifference(value, other)}</code></pre>`;
}
function change(part, index) {
  const version = (
    side,
    title,
  ) => `<div><button type="button" data-side="${side}"
     aria-pressed="${part.pick === side}"><span></span>${tr(title)}</button>${snippet(part[side], part[side === "mine" ? "disk" : "mine"].join("\n"))}</div>`;
  return `<section class="mergeBlock" data-index="${index}">
    <div class="row wrap"><strong>${tr("原文行号")} ${num(part.line)}</strong>
      <small>${tr(part.conflict ? "两边都做了修改" : "已选中有改动的一边")}</small>
    </div>
    ${part.before.length ? `<details><summary>${tr("查看打开时的原文")}</summary>${snippet(part.before)}</details>` : ""}
    <div class="mergeSides">${version("mine", "当前草稿")}${version("disk", "磁盘版本")}</div>
  </section>`;
}
export function reviewChanges(base, draft, latest, finish) {
  const parts = mergePlan(base, draft, latest.text);
  const pane = $("#mergePane");
  $("dialog").classList.add("mergeActive");
  pane.hidden = false;
  pane.innerHTML = `<div class="row wrap"><strong>${tr("核对外部修改")}</strong>
      <span class="grow"></span><small role="status"></small>
    </div>
    <small>${tr("选择每处需要保留的版本。仅更新编辑器，检查后再保存。")}</small>
    <div class="mergeList scroll">${parts.map((p, j) => (p.common ? "" : change(p, j))).join("") || `<p>${tr("当前草稿与磁盘内容一致。")}</p>`}</div>
    <div class="row wrap">
      ${b("mergeBack", "", tr("返回编辑"))}
      <span class="grow"></span>
      ${b("mergeNext", "arrow-down", tr("下一处待选"))}
      ${b("mergeApply", "check", tr("更新草稿"), "primary")}
    </div>`;
  icons();
  const next = pane.querySelector("[data-act=mergeNext]"),
    apply = pane.querySelector("[data-act=mergeApply]"),
    back = pane.querySelector("[data-act=mergeBack]");
  function count() {
    const n = parts.filter((p) => !p.common && !p.pick).length;
    pane.querySelector("[role=status]").textContent = n
      ? tr("待选择") + " " + num(n)
      : tr("已完成核对");
    next.hidden = !n;
    apply.disabled = !!n;
  }
  pane.onclick = (e) => {
    const btn = e.target.closest("[data-side]");
    if (!btn) return;
    const block = btn.closest(".mergeBlock");
    parts[Number(block.dataset.index)].pick = btn.dataset.side;
    for (const choice of block.querySelectorAll("[data-side]"))
      choice.setAttribute("aria-pressed", String(choice === btn));
    count();
  };
  next.onclick = () => {
    const first = pane.querySelector(
      ".mergeBlock:not(:has([aria-pressed=true]))",
    );
    first?.scrollIntoView({ block: "nearest" });
    first?.querySelector("button").focus({ preventScroll: true });
  };
  apply.onclick = () => {
    const result = mergedText(parts);
    if (result !== null) finish(result, latest);
  };
  back.onclick = () => finish(null);
  count();
  $("dialog").scrollTop = 0;
  back.focus({ preventScroll: true });
}

export function closeComparison() {
  const pane = $("#mergePane");
  $("dialog").classList.remove("mergeActive");
  pane.hidden = true;
  pane.onclick = null;
  pane.replaceChildren();
}
