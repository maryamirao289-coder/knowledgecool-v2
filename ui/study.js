import { api, button as b, esc, i, icons, modal, num, toast } from "./view";
import { tr } from "./lang";
import { render } from "./markdown";
import { cardDialog } from "./cards";
import "./study.css";

const intervals = [1, 3, 7, 30];
const PAGE = 80;
const idOf = (card) => ({ id: card.id, rev: card.rev });
export function study(main, openDocument) {
  const ac = new AbortController();
  const { signal } = ac;
  main.innerHTML = `<div class="studyWrap">
    <div class="studyHead row wrap">
      <strong>${tr("我的复习卡")}</strong>
      <span class="grow"></span><small id="studyStats" aria-live="polite"></small>
      ${b("studyReload", "refresh-cw", "", "icon", tr("刷新"))}
      ${b("newCard", "plus", tr("新建卡片"), "primary")}
    </div>
    <div class="studyGrid">
      <section class="studyList">
        <div class="studyFilters">
          <div class="row">${b("dueOnly", "", tr("待复习"))}${b("allCards", "", tr("全部卡片"))}</div>
          <select id="studyDeck" aria-label="${tr("卡组")}"></select>
          <label class="search row">${i("search")}<input autocomplete="off" id="studyQuery" type="search" placeholder="${tr("搜索正面或答案")}" aria-label="${tr("搜索正面或答案")}"></label>
        </div>
        <div id="studyRows" class="scroll"></div>
        <div id="studyPages" class="row" hidden></div>
      </section>
      <section class="studyStage"></section>
    </div>
  </div>`;
  const root = main.querySelector(".studyWrap"),
    $ = (s) => root.querySelector(s);
  const stage = $(".studyStage"),
    deck = $("#studyDeck"),
    query = $("#studyQuery"),
    rows = $("#studyRows"),
    pages = $("#studyPages");
  let cards = [],
    today = "",
    mode = "due",
    selected = "",
    flipped = false,
    limit = 0,
    visible = [],
    busy = false,
    undoId = "",
    timer;
  let decks = [];
  const current = () => visible.find((c) => c.id === selected);
  const due = (c) => c.due <= today;
  const lock = (state) => {
    busy = state;
    root.setAttribute("aria-busy", String(state));
    root.inert = state;
  };
  function groups(wanted = deck.selectedIndex > 0 ? deck.value : null) {
    const counts = new Map();
    for (const c of cards) counts.set(c.deck, (counts.get(c.deck) || 0) + 1);
    decks = [...counts.keys()].sort((a, b) => a.localeCompare(b));
    deck.replaceChildren(
      new Option(tr("全部卡组"), "*"),
      ...decks.map(
        (d) => new Option((d || tr("未分类")) + " · " + num(counts.get(d)), d),
      ),
    );
    deck.selectedIndex = wanted == null ? 0 : decks.indexOf(wanted) + 1;
  }
  function update(jump = true) {
    const list =
      deck.selectedIndex > 0
        ? cards.filter((c) => c.deck === deck.value)
        : cards;
    const text = query.value.trim().toLowerCase();
    const filtered = text
      ? list.filter(
          (c) =>
            c.front.toLowerCase().includes(text) ||
            c.back.toLowerCase().includes(text),
        )
      : list;
    const pending = filtered.filter(due);
    visible = mode === "due" ? pending : filtered;
    visible.sort(
      (a, b) =>
        a.due.localeCompare(b.due) || a.created.localeCompare(b.created),
    );
    for (const [act, label, count] of [
      ["dueOnly", "待复习", pending.length],
      ["allCards", "全部卡片", filtered.length],
    ]) {
      const btn = $(`[data-act="${act}"]`);
      btn.setAttribute(
        "aria-pressed",
        String((mode === "due") === (act === "dueOnly")),
      );
      btn.innerText = tr(label) + " " + num(count);
    }
    const completed = cards.filter((c) => c.last === today).length;
    $("#studyStats").textContent =
      `${tr("今日已复习")} ${num(completed)}  ·  ${tr("全库待复习")} ${num(cards.filter(due).length)}`;
    if (!current()) {
      selected = visible[0]?.id || "";
      flipped = false;
    }
    if (jump)
      limit = Math.floor(Math.max(0, visible.indexOf(current())) / PAGE) * PAGE;
    drawRows(jump);
    show();
  }
  function drawRows(jump = true) {
    rows.innerHTML =
      visible
        .slice(limit, limit + PAGE)
        .map(
          (
            c,
          ) => `<button type="button" data-act="pickCard" data-val="${c.id}" aria-pressed="${selected === c.id}" title="${esc(c.front)}">
      <span>${esc(c.front)}</span><small class="row"><span class="grow truncate">${esc(c.deck || tr("未分类"))}</span><span>${!c.count ? tr("新卡") : due(c) ? tr("待复习") : esc(c.due)}</span></small></button>`,
        )
        .join("") || `<small>${tr("没有符合条件的卡片")}</small>`;
    pages.hidden = visible.length <= PAGE;
    pages.innerHTML = `${b("studyPrev", "chevron-left", "", "icon", tr("上一页"))}<small>${1 + limit / PAGE} / ${Math.ceil(visible.length / PAGE)}</small>${b("studyNext", "chevron-right", "", "icon", tr("下一页"))}`;
    pages.firstElementChild.disabled = !limit;
    pages.lastElementChild.disabled = limit + PAGE >= visible.length;
    if (jump)
      rows
        .querySelector('[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest" });
    else rows.scrollTop = 0;
    icons();
  }
  const undo = () =>
    undoId ? b("undoGrade", "undo-2", tr("撤销上次安排")) : "";
  function empty() {
    const zero = !cards.length,
      search = !!query.value.trim();
    const title = zero
      ? "从一个问题开始"
      : search
        ? "没有符合条件的卡片"
        : "这组卡片已复习完";
    const next = cards
      .filter((c) => deck.selectedIndex <= 0 || deck.value === c.deck)
      .sort((a, b) => a.due.localeCompare(b.due))[0];
    stage.innerHTML = `<div class="studyEmpty scroll">
      <div class="studyGlyph">${i(zero ? "graduation-cap" : search ? "search-x" : "check")}</div>
      <h2>${tr(title)}</h2>
      <p>${zero ? tr("在回答或笔记中选中想记住的内容，点击「制卡」。也可以直接写一张。") : search ? tr("更换搜索词或卡组试试。") : tr("下次复习") + " · " + esc(next?.due || "")}</p>
      <div class="row wrap">${zero ? b("newCard", "plus", tr("制作第一张卡片"), "primary") : b("showAllCards", "layers", tr("查看全部卡片"))}${undo()}</div>
    </div>`;
  }
  function show() {
    const c = current();
    if (!c) {
      empty();
      icons();
      return;
    }
    const index = visible.indexOf(c);
    stage.innerHTML = `<div class="studyToolbar row">
      <strong class="truncate" title="${esc(c.deck)}">${esc(c.deck || tr("未分类"))}</strong>
      <small>${index + 1} / ${num(visible.length)}</small><span class="grow"></span>
      ${c.source ? b("cardSource", "file-text", tr("原文"), "", c.source) : ""}
      ${b("editCard", "pencil", "", "icon", tr("编辑复习卡"))}
      ${b("deleteCard", "trash-2", "", "icon", tr("删除复习卡"))}
    </div>
    <div id="studyContent" class="scroll" tabindex="0">
      <div class="cardText">
        <small>${tr("正面")}</small><article id="studyFront"></article>
        ${flipped ? `<div class="answerDivider"><small>${tr("背面")}</small></div><article id="studyBack"></article>` : ""}
      </div>
    </div>
    <div class="studyFoot">
      <div class="row wrap">
        <small class="row">${i("calendar-days")}${tr("复习日期")} ${esc(c.due)} · ${tr("已复习")} ${num(c.count)}</small>
        <span class="grow"></span>${undo()}
        ${visible.length > 1 ? b("nextCard", "arrow-right", tr("跳过")) : ""}
      </div>
      ${
        flipped
          ? `<div class="studyGrade"><small>${tr("下次复习")}</small>${intervals.map((n, i) => b("gradeCard", "", tr(["明天", "3 天后", "7 天后", "30 天后"][i]), "", String(i + 1), n)).join("")}</div>`
          : `<button type="button" class="primary" data-act="showBack">${i("eye")}${tr("显示答案")}<kbd>Space</kbd></button>`
      }
    </div>`;
    render($("#studyFront"), c.front);
    if (flipped) {
      render($("#studyBack"), c.back);
      const sc = $("#studyContent");
      if (
        sc.scrollHeight > sc.clientHeight &&
        $("#studyBack").getBoundingClientRect().top >
          sc.getBoundingClientRect().top + sc.clientHeight * 0.6
      )
        sc.scrollTop =
          $("#studyBack").getBoundingClientRect().top -
          sc.getBoundingClientRect().top -
          58;
    }
    icons();
  }
  async function load() {
    if (busy) return;
    lock(true);
    try {
      const data = await api("review", "list");
      if (signal.aborted) return;
      cards = data.cards;
      today = data.today;
      undoId = "";
      groups();
      update();
    } catch (err) {
      if (!signal.aborted) {
        stage.innerHTML = `<div class="studyEmpty error">${esc(tr(err.message))}</div>`;
        rows.replaceChildren();
        cards = [];
        visible = [];
      }
    } finally {
      lock(false);
    }
  }
  function next() {
    const index = visible.indexOf(current());
    return visible[(index + 1) % visible.length]?.id || "";
  }
  function save(result) {
    if (signal.aborted) return;
    const pos = cards.findIndex((c) => c.id === result.id);
    if (pos < 0) cards.unshift(result);
    else cards[pos] = result;
    selected = result.id;
    flipped = false;
    query.value = "";
    if (!due(result)) mode = "all";
    groups(deck.selectedIndex > 0 ? result.deck : null);
    update();
  }
  async function schedule(days) {
    const c = days ? current() : cards.find((c) => c.id === undoId);
    if (!c || busy || (days && !flipped)) return;
    const following = next();
    lock(true);
    try {
      const result = await api("review", days ? "grade" : "undo", {
        ...idOf(c),
        days,
      });
      if (signal.aborted) return;
      cards[cards.indexOf(c)] = result;
      undoId = days ? c.id : "";
      selected = days ? following : result.id;
      flipped = !days;
      if (days) today = result.last;
      if (!days) {
        if (deck.selectedIndex > 0 && deck.value !== result.deck) groups(null);
        const text = query.value.trim().toLowerCase();
        if (
          text &&
          !result.front.toLowerCase().includes(text) &&
          !result.back.toLowerCase().includes(text)
        )
          query.value = "";
        if (!due(result)) mode = "all";
      }
      update();
    } catch (err) {
      toast(err.message);
    } finally {
      lock(false);
    }
  }
  function run(action, v) {
    if (busy) return;
    const c = current();
    switch (action) {
      case "studyReload":
        return load();
      case "showAllCards":
        query.value = "";
        deck.selectedIndex = 0;
        mode = "all";
        break;
      case "dueOnly":
      case "allCards":
        mode = action === "dueOnly" ? "due" : "all";
        break;
      case "studyPrev":
      case "studyNext":
        limit += action === "studyPrev" ? -PAGE : PAGE;
        return drawRows(false);
      case "newCard":
        return cardDialog(
          { deck: deck.selectedIndex > 0 ? deck.value : "" },
          save,
          decks,
        );
      case "editCard":
        return cardDialog(c, save, decks);
      case "deleteCard":
        return modal(
          tr("删除复习卡"),
          `<strong>${esc(c.front)}</strong><small>${tr("卡片和复习进度将永久删除，来源笔记与会话保持不变。")}</small>`,
          async () => {
            await api("review", "delete", idOf(c));
            if (signal.aborted) return;
            cards = cards.filter((row) => row !== c);
            if (undoId === c.id) undoId = "";
            groups();
            update();
          },
          tr("删除"),
          true,
        );
      case "pickCard":
        selected = v;
        break;
      case "showBack":
        flipped = true;
        return show();
      case "nextCard":
        selected = next();
        break;
      case "cardSource":
        return openDocument(c.source);
      case "gradeCard":
        return schedule(Number(v));
      case "undoGrade":
        return schedule(0);
      default:
        return;
    }
    flipped = false;
    update();
  }
  root.onclick = (e) => {
    const btn = e.target.closest("button[data-act]");
    if (btn) run(btn.dataset.act, btn.dataset.val);
  };
  query.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!signal.aborted && !busy) update();
    }, 110);
  };
  deck.onchange = () => update();
  document.addEventListener(
    "keydown",
    (e) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.repeat ||
        document.querySelector("dialog").open ||
        e.target.closest("input,select,textarea") ||
        !current() ||
        busy
      )
        return;
      if (
        !flipped &&
        e.code === "Space" &&
        (!e.target.closest("button") || e.target.closest('[data-act="study"]'))
      ) {
        e.preventDefault();
        run("showBack");
      } else if (flipped && /^[1-4]$/.test(e.key)) {
        e.preventDefault();
        run("gradeCard", intervals[Number(e.key) - 1]);
      }
    },
    { signal },
  );
  load();
  return () => {
    clearTimeout(timer);
    ac.abort();
  };
}
