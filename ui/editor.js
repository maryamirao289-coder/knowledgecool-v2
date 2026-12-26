import {
  $,
  api,
  button as b,
  esc,
  icons,
  identity,
  input,
  modal,
  select,
  toast,
} from "./view";
import { tr } from "./lang";
import { editActions, editPanel, bindEditing } from "./editbar";
import { render, largeDocument } from "./markdown";
import { pretty } from "./relations";
import { completeRefs, insertLink } from "./completion";

export async function editor({
  key = "",
  folder = "",
  folders = [],
  files = [],
  done,
  initial = "",
  name = "",
  from = "",
}) {
  let original = { text: initial, revision: "" };
  const source = document.querySelector(".reader,.graphView");
  if (key) original = await api("note", key);
  if (!source?.isConnected || $("dialog").open) return;
  const isMd = !key || /\.md$/i.test(key);
  const choices = files.filter((f) => f.key !== key);
  const defaultTitle = name || (key ? pretty(key) : "");
  const newFields = `<div id="noteFields" class="row" ${key ? "hidden" : ""}>
    ${input("noteName", defaultTitle, tr("笔记名称"))}
    ${select("noteFolder", { "": tr("文档根目录"), ...identity(folders) }, folder)}
    <small>.md</small>
  </div>`;
  const toggles = [
    ["edit", "file-pen-line", tr("编辑")],
    ["split", "panel-right", tr("分栏")],
    ["preview", "eye", tr("预览")],
  ];
  let asNew = !key,
    timer;
  modal(
    tr(key ? "编辑笔记" : "新建笔记"),
    `
    ${
      key
        ? `<div class="row"><span class="truncate grow" title="${esc(key)}">${esc(key)}</span>
    <label class="toggle"><input type="checkbox" id="saveAs">${tr("另存为 Markdown")}</label></div>`
        : ""
    }
    ${from ? `<small class="fromLink">${tr("补建引用目标")} · ${esc(from)}</small>` : ""}
    ${newFields}
    <div class="row wrap editorTools">
      <div class="segment">${toggles.map(([v, icon, title]) => b("editorView", icon, title, "", title, v)).join("")}</div>
      <span class="grow"></span>
      ${editActions()}
      ${b("insertRef", "link-2", tr("插入引用"), "soft")}
    </div>
    ${editPanel()}
    <div class="row" id="refPicker" hidden>
      ${input("findNote", "", tr("搜索文档"))}
      ${select("refTarget", {}, "")}
      ${b("addRef", "check", tr("插入"), "soft")}
      ${b("cancelRef", "x", "", "icon", tr("取消"))}
    </div>
    <div class="editorBody">
      <textarea id="noteBody" placeholder="${tr("在这里写笔记，可用 [[文档名]] 引用其他笔记。")}" spellcheck="false"></textarea>
      <div class="scroll" id="notePreview"><article></article></div>
    </div>
    <div class="row wrap"><small class="grow" id="editStatus"></small><small>Ctrl + S</small></div>
    <div class="discard row" hidden><span class="grow">${tr("放弃尚未保存的编辑？")}</span>
      ${b("keepEditing", "", tr("继续编辑"))}${b("discard", "", tr("放弃更改"), "danger")}</div>`,
    async () => {
      const title = $("#noteName").value.trim();
      if (asNew && !title) {
        $("#noteName").focus();
        throw Error(tr("请输入笔记名称"));
      }
      const target = await api(
        "save_note",
        asNew ? "" : key,
        title,
        $("#noteFolder").value,
        text.value,
        asNew ? "" : original.revision,
      );
      clearTimeout(timer);
      toast(tr("已保存 · ") + target);
      await done(target);
    },
    tr("保存笔记"),
  );
  const dialog = $("dialog"),
    text = $("#noteBody"),
    preview = $("#notePreview"),
    status = $("#editStatus"),
    picker = $("#refPicker"),
    add = $('[data-act="insertRef"]'),
    discard = $(".discard"),
    form = dialog.querySelector("form");
  text.value = original.text;
  const before = text.value;
  const changed = () =>
    text.value !== before || ($("#noteName").value !== defaultTitle && asNew);
  dialog.hasUnsavedChanges = changed;
  let mode;
  // Map the editing pane's scroll fraction to the rendered preview.
  // Keep the preview independently scrollable for inspecting a long formula.
  function syncPreview() {
    if (mode !== "split") return;
    const range = text.scrollHeight - text.clientHeight;
    if (range > 0)
      preview.scrollTop =
        (text.scrollTop / range) *
        (preview.scrollHeight - preview.clientHeight);
  }
  text.addEventListener("scroll", syncPreview);
  for (const button of dialog.querySelectorAll("button[data-act]"))
    button.type = "button";
  function update() {
    clearTimeout(timer);
    status.textContent =
      text.value.length.toLocaleString() +
      " " +
      tr("个字符") +
      (changed() ? " · " + tr("未保存") : "");
    if (mode === "edit") return;
    const node = preview.firstElementChild;
    const scroll = preview.scrollTop;
    if (isMd || asNew) render(node, text.value);
    else {
      node.className = "plain";
      node.textContent = text.value;
    }
    preview.scrollTop = scroll;
    syncPreview();
    icons();
  }
  function switchMode(v) {
    mode = v;
    enableEditing(isMd || asNew, mode === "preview");
    text.hidden = mode === "preview";
    preview.hidden = mode === "edit";
    add.disabled = !choices.length || mode === "preview" || (!isMd && !asNew);
    if (add.disabled) picker.hidden = true;
    dialog.querySelectorAll("[data-act=editorView]").forEach((el) => {
      el.classList.toggle("on", el.dataset.val === v);
      el.setAttribute("aria-pressed", String(el.dataset.val === v));
    });
    update();
  }
  function searchTargets() {
    const q = $("#findNote").value.toLowerCase().trim();
    const list = choices.filter((f) => f.key.toLowerCase().includes(q));
    const select = $("#refTarget");
    select.replaceChildren(
      ...list.slice(0, 250).map((f) => new Option(f.key, f.key)),
    );
    $('[data-act="addRef"]').disabled = !list.length;
  }
  function close(e) {
    e?.preventDefault();
    if (form.inert) return;
    if (!changed()) return dialog.close();
    discard.hidden = false;
    $('[data-act="keepEditing"]').focus();
  }
  const ac = new AbortController();
  const options = { signal: ac.signal };
  completeRefs(text, choices, () => !add.disabled, options);
  const enableEditing = bindEditing(dialog, text, options, () => {
    if (mode === "preview") switchMode(innerWidth >= 1080 ? "split" : "edit");
  });
  dialog.addEventListener(
    "close",
    () => {
      clearTimeout(timer);
      delete dialog.hasUnsavedChanges;
      ac.abort();
    },
    { once: true },
  );
  dialog.addEventListener("cancel", close, options);
  $("#cancel").onclick = $("#back").onclick = close;
  dialog.addEventListener(
    "keydown",
    (e) => {
      if (e.isComposing) return;
      if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!dialog.querySelector("footer .primary").disabled)
          form.requestSubmit(dialog.querySelector("footer .primary"));
      } else if (e.key === "Enter" && e.target.id === "findNote") {
        e.preventDefault();
        $('[data-act="addRef"]').click();
      }
    },
    options,
  );
  dialog.addEventListener(
    "click",
    (e) => {
      const el = e.target.closest("[data-act]");
      if (!el) return;
      switch (el.dataset.act) {
        case "editorView":
          switchMode(el.dataset.val);
          break;
        case "discard":
          dialog.close();
          break;
        case "keepEditing":
          discard.hidden = true;
          text.focus();
          break;
        case "insertRef":
          picker.hidden = !picker.hidden;
          if (!picker.hidden) {
            searchTargets();
            $("#findNote").focus();
          }
          break;
        case "cancelRef":
          picker.hidden = true;
          text.focus();
          break;
        case "addRef": {
          const target = $("#refTarget").value;
          if (!target) return;
          insertLink(text, target);
          picker.hidden = true;
          text.focus();
          update();
          break;
        }
      }
    },
    options,
  );
  if (key)
    $("#saveAs").onchange = (e) => {
      asNew = e.target.checked;
      $("#noteFields").hidden = !asNew;
      if (asNew) {
        $("#noteName").focus();
        $("#noteName").select();
      }
      switchMode(mode);
    };
  $("#findNote").oninput = searchTargets;
  text.oninput = () => {
    clearTimeout(timer);
    discard.hidden = true;
    timer = setTimeout(update, 180);
  };
  $("#noteName").oninput = () => {
    discard.hidden = true;
    update();
  };
  switchMode(
    innerWidth >= 1080 && isMd && !largeDocument(text.value) ? "split" : "edit",
  );
  if (asNew && !from) $("#noteName").focus();
  else {
    const caret = key ? 0 : text.value.length;
    text.setSelectionRange(caret, caret);
    text.focus();
    if (key) text.scrollTop = preview.scrollTop = 0;
  }
}
