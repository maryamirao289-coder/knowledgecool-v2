import { querySlot } from "./queries";
import { $, esc, i, icons, button as b } from "./view";
import { tr } from "./lang";

// Only consult local filenames and tags. Never copy note content into a prompt.
export function suggestions(enabled, open, search) {
  const input = $("#draft"),
    list = $("#quickNotes"),
    examples = $("#ideas");
  if (!enabled || !window.pywebview.api.suggest) return;
  const lookups = querySlot(window.pywebview.api);
  let timer,
    sequence = 0;
  const refresh = () => {
    clearTimeout(timer);
    lookups.cancel();
    const ticket = ++sequence;
    list.hidden = true;
    examples.hidden = false;
    const q = input.value.trim();
    if (!q || q.length > 80 || q.includes("\n")) return;
    timer = setTimeout(async () => {
      if (!input.isConnected) return;
      let items;
      try {
        items = await lookups.run("suggest", q);
      } catch {
        return;
      } // A missing or offline library must not block sending.
      if (!items?.length || ticket !== sequence || !input.isConnected) return;
      list.innerHTML = `<div class="row exampleTitle">${i("library")} ${tr("本地已有笔记")}<span class="grow"></span>${b("fullSearch", "search", tr("全文搜索"))}</div>
        <div class="suggestions">${items.map(({ key, title }) => `<button type="button" data-note="${esc(key)}" title="${esc(key)}">${i("file-text")}<span class="grow"><strong class="truncate">${esc(title)}</strong><small class="truncate">${esc(key)}</small></span>${i("arrow-up-right")}</button>`).join("")}</div>`;
      list.onclick = (e) => {
        const doc = e.target.closest("[data-note]");
        if (doc) open(doc.dataset.note);
        else if (e.target.closest("[data-act=fullSearch]")) search(q);
      };
      examples.hidden = true;
      list.hidden = false;
      icons();
    }, 220);
  };
  input.addEventListener("input", (e) => {
    if (!e.isComposing) refresh();
    else {
      clearTimeout(timer);
      lookups.cancel();
      sequence++;
    }
  });
  input.addEventListener("compositionend", refresh);
  refresh();
  return () => {
    clearTimeout(timer);
    lookups.cancel();
    sequence++;
  };
}
