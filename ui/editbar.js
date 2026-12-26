import { $, button as b, i } from "./view";
import { tr } from "./lang";
import { formatEdit, findEdits, replaceEdits } from "./editing";
import { replaceRange, caret, textMirror } from "./completion";
import "./editbar.css";
const commands = {
  heading: ["heading-2", "二级标题", "Ctrl + 2"],
  bold: ["bold", "加粗", "Ctrl + B"],
  italic: ["italic", "斜体", "Ctrl + I"],
  bullet: ["list", "项目列表", "Ctrl + Shift + L"],
  inline: ["code-2", "行内代码", "Ctrl + E"],
  block: ["square-code", "代码块", "Ctrl + Shift + E"],
  math: ["radical", "行内公式", "Ctrl + M"],
  formula: ["sigma", "独立公式", "Ctrl + Shift + M"],
};
const shortcut = {
  b: "bold",
  i: "italic",
  2: "heading",
  e: "inline",
  m: "math",
};
const shiftShortcut = { l: "bullet", e: "block", m: "formula" };
export function editActions() {
  return `<div class="editFormats row" role="group" aria-label="Markdown">${Object.entries(
    commands,
  )
    .map(([key, [icon, title, keys]]) =>
      b("formatText", icon, "", "icon", tr(title) + "  " + keys, key),
    )
    .join("")}</div>
 ${b("findEdit", "search", "", "icon", tr("查找替换") + "  Ctrl + H")}`;
}
export function editPanel() {
  return `<div id="editSearch" hidden>
   <div class="row">
    <label class="search grow">${i("search")}<input type="search" autocomplete="off" spellcheck="false" maxlength="300" id="editQuery" placeholder="${tr("查找文字")}"><small role="status" id="editCount"></small></label>
    <label class="toggle"><input type="checkbox" id="matchCase">${tr("区分大小写")}</label>
    ${b("editPrev", "chevron-up", "", "icon", tr("上一处匹配"))}
    ${b("editNext", "chevron-down", "", "icon", tr("下一处匹配"))}
    ${b("endFind", "x", "", "icon", tr("关闭"))}
   </div>
   <div class="row" id="replaceRow">
    <input class="grow" id="editWith" autocomplete="off" spellcheck="false" maxlength="3000" placeholder="${tr("替换为，留空即删除")}">
    ${b("replaceOne", "", tr("替换"))}
    ${b("replaceAll", "", tr("全部替换"), "soft")}
   </div>
 </div>`;
}
function reveal(text, from, to) {
  text.setSelectionRange(from, to);
  const y = caret(text).y;
  if (y < 0 || y > text.clientHeight - 32)
    text.scrollTop += y - text.clientHeight / 3;
}
export function bindEditing(dialog, text, options, makeVisible) {
  const panel = $("#editSearch"),
    format = $(".editFormats"),
    search = $("#editQuery"),
    replacement = $("#editWith"),
    count = $("#editCount"),
    caseBox = $("#matchCase"),
    trigger = $('[data-act="findEdit"]'),
    picker = $("#refPicker");
  let hits = [],
    index = 0,
    timer;
  const actions = panel.querySelectorAll('button:not([data-act="endFind"])');
  // Browsers hide a textarea selection when a search field has focus.
  // Paint matches on a non-interactive mirror without modifying note text.
  let mirror;
  function resetMirror() {
    mirror?.remove();
    mirror = null;
  }
  function paintMatches() {
    resetMirror();
    if (
      panel.hidden ||
      !hits.length ||
      text.hidden ||
      text.value.length > 300000
    )
      return;
    mirror = textMirror(text);
    mirror.className = "noteHits";
    mirror.setAttribute("aria-hidden", "true");
    mirror.style.visibility = "visible";
    mirror.style.height = text.clientHeight + "px";
    const value = text.value;
    let pos = 0;
    for (let n = 0; n < hits.length; n++) {
      if (n === 2500 && index >= n) n = index;
      else if (n >= 2500) break;
      const start = hits[n];
      const mark = document.createElement("span");
      mark.textContent = value.slice(start, start + search.value.length);
      if (index === n) mark.className = "focusHit";
      mirror.append(value.slice(pos, start), mark);
      pos = start + search.value.length;
    }
    mirror.append(value.slice(pos), "\u200B");
    text.parentElement.append(mirror);
    mirror.scrollTop = text.scrollTop;
  }
  text.addEventListener(
    "scroll",
    () => {
      if (mirror) mirror.scrollTop = text.scrollTop;
    },
    options,
  );
  const observer = new ResizeObserver(() => {
    if (!panel.hidden) paintMatches();
  });
  observer.observe(text);
  dialog.addEventListener("close", () => observer.disconnect(), { once: true });
  function update(show = true) {
    clearTimeout(timer);
    if (panel.hidden) return;
    hits = findEdits(text.value, search.value, caseBox.checked);
    index = hits.findIndex((pos) => pos >= text.selectionStart);
    if (index < 0) index = 0;
    for (const action of actions) action.disabled = !hits.length;
    if (show) showHit();
    else {
      label();
      paintMatches();
    }
  }
  function label() {
    count.textContent = (hits.length ? index + 1 : 0) + " / " + hits.length;
  }
  function showHit() {
    label();
    if (hits.length)
      reveal(text, hits[index], hits[index] + search.value.length);
    paintMatches();
  }
  function navigate(delta) {
    update(false);
    if (!hits.length) return;
    index = (index + delta + hits.length) % hits.length;
    showHit();
  }
  function show(replace = false) {
    makeVisible();
    const selected = text.value.slice(text.selectionStart, text.selectionEnd);
    if (selected && selected.length <= 300 && !selected.includes("\n"))
      search.value = selected;
    panel.hidden = false;
    picker.hidden = true;
    $("#replaceRow").hidden = !replace;
    trigger.classList.add("on");
    update();
    search.select();
    search.focus();
  }
  function hide(focus = true) {
    clearTimeout(timer);
    panel.hidden = true;
    resetMirror();
    trigger.classList.remove("on");
    if (focus) text.focus();
  }
  function replace(all) {
    update(false);
    if (!hits.length) return;
    const value = text.value,
      key = search.value,
      insert = replacement.value;
    if (all) {
      const size = value.length + (insert.length - key.length) * hits.length;
      // A short token can otherwise expand into gigabytes on a wrong click.
      if (size > Math.max(8 * 1024 * 1024, value.length)) {
        count.textContent = tr("替换后文本过大，请缩小范围");
        return;
      }
      const start = hits[0];
      const next = replaceEdits(value, key, insert, caseBox.checked);
      if (next !== value) replaceRange(text, 0, value.length, next);
      reveal(text, start, start + insert.length);
      update(false);
      return;
    }
    const start = hits[index];
    replaceRange(text, start, start + key.length, insert);
    text.setSelectionRange(start + insert.length, start + insert.length);
    update();
  }
  function apply(action) {
    if (format.hidden || !Object.hasOwn(commands, action)) return;
    const example =
      action === "formula"
        ? "D=\\frac{t_{on}}{T}"
        : action === "math"
          ? "x^2"
          : tr(commands[action][1]);
    const result = formatEdit(
      text.value,
      text.selectionStart,
      text.selectionEnd,
      action,
      example,
    );
    if (!result) return;
    const { from, to, text: entry, anchor, focus } = result;
    replaceRange(text, from, to, entry);
    reveal(text, anchor, focus);
  }
  dialog.addEventListener(
    "click",
    (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      switch (btn.dataset.act) {
        case "formatText":
          apply(btn.dataset.val);
          break;
        case "findEdit":
          if (panel.hidden) show(true);
          else hide();
          break;
        case "editPrev":
          navigate(-1);
          break;
        case "editNext":
          navigate(1);
          break;
        case "endFind":
          hide();
          break;
        case "replaceOne":
          replace(false);
          break;
        case "replaceAll":
          replace(true);
          break;
        case "insertRef":
          hide(false);
          break;
      }
    },
    options,
  );
  dialog.addEventListener(
    "keydown",
    (e) => {
      if (e.isComposing || e.defaultPrevented || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && (k === "f" || k === "h")) {
        e.preventDefault();
        show(k === "h");
        return;
      }
      if (e.ctrlKey && e.target === text && !format.hidden) {
        const action = (e.shiftKey ? shiftShortcut : shortcut)[k];
        if (action) {
          e.preventDefault();
          apply(action);
          return;
        }
      }
      if (panel.hidden) return;
      if (k === "escape") {
        e.preventDefault();
        hide();
        return;
      }
      if (
        (k === "enter" &&
          panel.contains(e.target) &&
          e.target.matches("input")) ||
        k === "f3"
      ) {
        e.preventDefault();
        if (e.target === replacement && k === "enter") replace(false);
        else navigate(e.shiftKey ? -1 : 1);
      }
    },
    options,
  );
  text.addEventListener(
    "input",
    () => {
      if (panel.hidden) return;
      clearTimeout(timer);
      resetMirror();
      timer = setTimeout(() => update(false), 120);
    },
    options,
  );
  dialog.addEventListener("close", () => clearTimeout(timer), { once: true });
  search.oninput = (e) => {
    if (!e.isComposing) update();
  };
  caseBox.onchange = () => update();
  return function enable(md, preview) {
    format.hidden = !md || preview;
    if (preview) hide(false);
  };
}
