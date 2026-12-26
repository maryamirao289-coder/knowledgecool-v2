import { tr } from "./lang";
import { esc, date } from "./view";
import { highlight } from "./markdown";

const overscan = 9;
const smallList = 110;
const title = (key) =>
  key
    .split("/")
    .at(-1)
    .replace(/\.(md|txt)$/i, "");

// Preserve native scrollbar and checkbox behavior. Keep a small window of
// rows and all selection state in the model, independent of the mounted DOM.
export function catalogList(root, state) {
  let items = [],
    positions = [],
    first = 0,
    end = 0,
    frame = 0,
    currentQuery = "";
  const rows = new Map();
  const before = document.createElement("div"),
    after = document.createElement("div");
  before.setAttribute("aria-hidden", "true");
  after.setAttribute("aria-hidden", "true");
  const height = (item) => (item.excerpt ? 114 : 76);
  function entry(index) {
    const { key, tags, mtime, excerpt, favorite } = items[index];
    const row = document.createElement("div");
    row.dataset.index = index;
    row.className = "entry row";
    row.style.height = height(items[index]) + "px";
    row.innerHTML = `<input type="checkbox" aria-label="${esc(key)}" data-key="${esc(key)}">
      <button type="button" class="grow" data-act="doc" data-val="${esc(key)}" title="${esc(key)}">
      <strong class="truncate">${favorite ? '<span class="favoriteMark" aria-label="' + tr("已收藏") + '">★</span>' : ""}${esc(title(key))}</strong>
      <small class="truncate">${date(mtime)} · ${esc(tags.map((t) => "#" + t).join(" ") || key.split(".").pop().toUpperCase())}</small>
      ${excerpt ? `<span class="snippet">${esc(excerpt)}</span>` : ""}</button>`;
    if (currentQuery) highlight(row.querySelector("button"), currentQuery);
    return row;
  }
  function selectRows() {
    for (const [n, row] of rows) {
      const key = items[n].key;
      row.classList.toggle("current", state.key === key);
      row.querySelector("input").checked = state.checked.has(key);
      row
        .querySelector("button")
        .setAttribute("aria-current", state.key === key ? "page" : "false");
    }
  }
  function find(y) {
    let lo = 0,
      hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (positions[mid + 1] <= y) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function viewport() {
    frame = 0;
    if (!root.isConnected || !items.length) return;
    const small = items.length <= smallList;
    const start = small ? 0 : Math.max(0, find(root.scrollTop) - overscan);
    const stop = small
      ? items.length
      : Math.min(
          items.length,
          find(root.scrollTop + root.clientHeight) + overscan + 1,
        );
    if (start === first && stop === end) return;
    const active = document.activeElement;
    if (active && root.contains(active)) {
      const index = Number(active.closest(".entry")?.dataset.index);
      if (index < start || index >= stop) root.focus({ preventScroll: true });
    }
    for (const [n, row] of rows) {
      if (n >= start && n < stop) continue;
      row.remove();
      rows.delete(n);
    }
    // Insert missing neighbors, leaving existing nodes and focus untouched.
    for (let n = stop - 1; n >= start; n--) {
      if (rows.has(n)) continue;
      const row = entry(n);
      rows.set(n, row);
      root.insertBefore(row, rows.get(n + 1) || after);
    }
    before.style.height = positions[start] + "px";
    after.style.height = positions[items.length] - positions[stop] + "px";
    first = start;
    end = stop;
    selectRows();
  }
  function reveal(index) {
    if (index < 0 || index >= items.length) return;
    const top = positions[index],
      bottom = positions[index + 1];
    if (top < root.scrollTop) root.scrollTop = top;
    else if (bottom > root.scrollTop + root.clientHeight)
      root.scrollTop = bottom - root.clientHeight;
    viewport();
  }
  root.tabIndex = -1;
  root.onscroll = () => {
    if (!frame) frame = requestAnimationFrame(viewport);
  };
  root.onkeydown = (event) => {
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.isComposing ||
      !items.length
    )
      return;
    const current = event.target.closest(".entry");
    const index = current
      ? Number(current.dataset.index)
      : find(root.scrollTop);
    const jump = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: items.length - 1,
      PageDown: find(positions[index] + root.clientHeight),
      PageUp: find(positions[index] - root.clientHeight),
    };
    if (!Object.hasOwn(jump, event.key)) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(items.length - 1, jump[event.key]));
    reveal(next);
    rows
      .get(next)
      ?.querySelector(event.target.type === "checkbox" ? "input" : "button")
      ?.focus({ preventScroll: true });
  };
  const observer = new ResizeObserver(viewport);
  observer.observe(root);
  return {
    select: selectRows,
    show(list, query) {
      currentQuery = query.trim();
      const scroll = root.scrollTop;
      items = list;
      positions = [0];
      for (const item of items) positions.push(positions.at(-1) + height(item));
      root.replaceChildren(before, after);
      rows.clear();
      first = end = 0;
      before.style.height = "0";
      after.style.height = positions.at(-1) + "px";
      if (!list.length) {
        root.innerHTML = `<p class="empty">${tr("未找到文档")}</p>`;
        return;
      }
      root.scrollTop = scroll;
      reveal(items.findIndex((f) => f.key === state.key));
      viewport();
    },
    destroy() {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    },
  };
}
