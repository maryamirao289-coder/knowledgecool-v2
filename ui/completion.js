import { tr } from "./lang";
import { pretty } from "./relations";
import { esc } from "./view";

export const wikiEntry = (key) => {
  const path = key.replace(/[%#\[\]|]/g, (c) => encodeURIComponent(c));
  const name = pretty(key).replaceAll("]", "］");
  return "[[/" + path + "|" + name + "]]";
};

export function insertLink(
  text,
  key,
  from = text.selectionStart,
  to = text.selectionEnd,
) {
  replaceRange(text, from, to, wikiEntry(key));
}

export function replaceRange(text, from, to, entry) {
  text.focus();
  text.setSelectionRange(from, to);
  // Native insertion keeps the previous typing in the editor's undo stack.
  if (!document.execCommand(entry ? "insertText" : "delete", false, entry)) {
    text.setRangeText(entry, from, to, "end");
    text.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

export function textMirror(text) {
  const mirror = document.createElement("div");
  const style = getComputedStyle(text);
  for (const attr of [
    "padding",
    "font",
    "lineHeight",
    "letterSpacing",
    "tabSize",
    "wordBreak",
    "overflowWrap",
    "textIndent",
  ])
    mirror.style[attr] = style[attr];
  Object.assign(mirror.style, {
    position: "absolute",
    top: "0",
    left: "0",
    width: text.clientWidth + "px",
    boxSizing: "border-box",
    whiteSpace: "pre-wrap",
    visibility: "hidden",
    pointerEvents: "none",
  });
  return mirror;
}
export function caret(text) {
  const mirror = textMirror(text);
  const marker = document.createElement("span");
  marker.textContent = "|";
  mirror.append(text.value.slice(0, text.selectionStart), marker);
  text.parentNode.append(mirror);
  const x = marker.offsetLeft - text.scrollLeft,
    y = marker.offsetTop - text.scrollTop;
  mirror.remove();
  return { x, y };
}

// No bridge calls while typing. Search the filenames and tags already supplied
// to the editor. Keep focus on the textarea for IME users and screen readers.
export function completeRefs(text, files, enabled, options) {
  const box = document.createElement("div");
  box.id = "refMatches";
  box.className = "scroll";
  box.hidden = true;
  box.setAttribute("role", "listbox");
  box.setAttribute("aria-label", tr("插入引用"));
  text.parentNode.append(box);
  text.setAttribute("aria-controls", box.id);
  text.setAttribute("aria-autocomplete", "list");
  const list = files.map((f) => ({
    key: f.key,
    label: pretty(f.key),
    name: pretty(f.key).toLowerCase(),
    haystack: [f.key, ...f.tags].join(" ").toLowerCase(),
  }));
  let from,
    to,
    items = [],
    index = 0;
  function hide() {
    box.hidden = true;
    text.removeAttribute("aria-activedescendant");
  }
  function choose(i) {
    if (box.hidden || !items[i]) return;
    hide();
    insertLink(text, items[i].key, from, to);
  }
  function select(i) {
    const buttons = box.querySelectorAll("button");
    index = (i + items.length) % items.length;
    buttons.forEach((b, j) =>
      b.setAttribute("aria-selected", String(j === index)),
    );
    text.setAttribute("aria-activedescendant", buttons[index].id);
    buttons[index].scrollIntoView({ block: "nearest" });
  }
  function show() {
    const end = text.selectionStart;
    if (
      !enabled() ||
      document.activeElement !== text ||
      text.selectionEnd !== end ||
      end > 300000
    )
      return hide();
    const line = text.value.slice(Math.max(0, end - 190), end);
    const match = /(?:^|[^\\!\[])\[\[([^\[\]#|\n]{0,180})$/.exec(line);
    if (!match) return hide();
    const term = match[1].trim().toLowerCase().replace(/^\//, "");
    from = end - match[1].length - 2;
    to = end + (text.value.slice(end, end + 2) === "]]" ? 2 : 0);
    const exact = [],
      prefix = [],
      rest = [];
    for (const row of list) {
      if (row.name === term) exact.push(row);
      else if (row.name.startsWith(term)) prefix.push(row);
      else if (row.haystack.includes(term)) rest.push(row);
      if (exact.length >= 9 || (!term && prefix.length >= 9)) break;
    }
    items = [...exact, ...prefix, ...rest].slice(0, 9);
    if (!items.length) return hide();
    box.innerHTML = items
      .map(
        ({ label, key }, j) =>
          `<button type="button" id="refHit${j}" data-hit="${j}" tabindex="-1" title="${esc(key)}" role="option"><strong class="truncate">${esc(label)}</strong><small class="truncate">${esc(key)}</small></button>`,
      )
      .join("");
    const { x, y } = caret(text);
    const h = text.clientHeight;
    const above = y > h * 0.58;
    const available = Math.max(54, above ? y - 7 : h - y - 35);
    box.style.width = Math.min(text.clientWidth - 10, 355) + "px";
    box.style.maxHeight = Math.min(215, available) + "px";
    box.hidden = false;
    box.style.left =
      Math.max(4, Math.min(x - 18, text.clientWidth - box.offsetWidth - 4)) +
      "px";
    box.style.top =
      Math.max(
        2,
        Math.min(
          h - box.offsetHeight - 2,
          above ? y - box.offsetHeight - 5 : y + 31,
        ),
      ) + "px";
    select(0);
  }
  box.onpointerdown = (e) => e.preventDefault();
  box.onclick = (e) => {
    const hit = e.target.closest("button");
    if (hit) choose(+hit.dataset.hit);
  };
  text.addEventListener(
    "input",
    (e) => (e.isComposing ? hide() : show()),
    options,
  );
  text.addEventListener("compositionend", show, options);
  for (const name of ["pointerdown", "blur", "scroll"])
    text.addEventListener(name, hide, options);
  text.addEventListener(
    "keydown",
    (e) => {
      if (box.hidden || e.isComposing) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return hide();
      if (["ArrowUp", "ArrowDown", "Escape", "Enter", "Tab"].includes(e.key)) {
        e.preventDefault();
        if (e.key === "Escape") hide();
        else if (e.key === "ArrowDown") select(index + 1);
        else if (e.key === "ArrowUp") select(index - 1);
        else choose(index);
      } else if (
        [
          "ArrowLeft",
          "ArrowRight",
          "Home",
          "End",
          "PageDown",
          "PageUp",
        ].includes(e.key)
      )
        hide();
    },
    options,
  );
}
