import { $, api, button as b, esc, field, modal, num, toast } from "./view";
import { tr } from "./lang";

const length = (text) => Array.from(text).length;
export function cardDialog(card = {}, saved, decks = []) {
  const editing = !!card.id;
  const text = (id, body, placeholder, rows) =>
    `<textarea spellcheck="false" rows="${rows}" id="${id}" placeholder="${tr(placeholder)}">${esc(body || "")}</textarea>`;
  modal(
    tr(editing ? "编辑复习卡" : "制作复习卡"),
    `<div class="makeCard">
    ${field(tr("正面 · 提问"), text("cardFront", card.front, "例如，PWM 的占空比怎么计算？", 2))}
    ${field(tr("背面 · 答案（支持 Markdown 和公式）"), text("cardBack", card.back, "写下想记住的知识点", 6))}
    <div class="row wrap">
    ${field(
      tr("卡组"),
      `<input autocomplete="off" id="cardDeck" list="cardNames" value="${esc(card.deck || "")}" placeholder="${tr("未分类")}"><datalist id="cardNames">${decks
        .filter(Boolean)
        .map((v) => `<option value="${esc(v)}"></option>`)
        .join("")}</datalist>`,
    )}
    <span class="grow"></span><small id="cardCount"></small>
    </div>
    ${card.source ? `<small class="truncate" title="${esc(card.source)}">${tr("来源笔记")} · ${esc(card.source)}</small>` : ""}
    <small>${tr("保存为当前文档库中的独立明文副本，随备份保留。不会调用模型。")}</small>
    <div id="cardDiscard" hidden class="row wrap"><strong>${tr("放弃尚未保存的编辑？")}</strong><span class="grow"></span>${b("cardStay", "", tr("继续编辑"))}${b("cardLeave", "", tr("放弃更改"), "danger")}</div>
    </div>`,
    async () => {
      const data = values();
      if (!data.front.trim() || !data.back.trim())
        throw Error(tr("请填写正面和背面。"));
      if (overflow(data)) throw Error(tr("卡片过长，请精简后保存。"));
      const updated = await api("review", editing ? "edit" : "create", {
        ...data,
        ...(editing ? { id: card.id, rev: card.rev } : {}),
        source: card.source || "",
      });
      saved?.(updated);
      toast(tr("已保存到复习"));
    },
    tr("保存卡片"),
  );
  const dialog = $("dialog"),
    front = $("#cardFront"),
    back = $("#cardBack"),
    deck = $("#cardDeck"),
    notice = $("#cardDiscard");
  // Assign as values to retain even an initial blank line in a code snippet.
  front.value = card.front || "";
  back.value = card.back || "";
  const values = () => ({
    front: front.value,
    back: back.value,
    deck: deck.value,
  });
  const overflow = ({ front, back, deck }) =>
    length(front) > 500 || length(back) > 12000 || length(deck) > 40;
  const initial = JSON.stringify(values());
  const dirty = () => initial !== JSON.stringify(values());
  dialog.hasUnsavedChanges = dirty;
  const count = $("#cardCount");
  function update() {
    const data = values();
    count.textContent = `${tr("正面")} ${num(length(data.front))} / 500　${tr("背面")} ${num(length(data.back))} / 12,000`;
    if (length(data.deck) > 40)
      count.textContent = tr("卡组名称最多 40 个字符");
    count.classList.toggle("error", overflow(data));
    notice.hidden = true;
  }
  function close(e) {
    e.preventDefault();
    if (dialog.querySelector("form").inert) return;
    if (!dirty()) return dialog.close();
    notice.hidden = false;
    notice.querySelector("button").focus();
  }
  const ac = new AbortController(),
    options = { signal: ac.signal };
  dialog.addEventListener(
    "close",
    () => {
      if (dialog.hasUnsavedChanges === dirty) delete dialog.hasUnsavedChanges;
      ac.abort();
    },
    { once: true },
  );
  dialog.addEventListener("input", update, options);
  dialog.addEventListener("cancel", close, options);
  dialog.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey && e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        dialog.querySelector("form").requestSubmit();
      }
    },
    options,
  );
  $("#cancel").onclick = $("#back").onclick = close;
  $('[data-act="cardStay"]').onclick = () => {
    notice.hidden = true;
    front.focus();
  };
  $('[data-act="cardLeave"]').onclick = () => dialog.close();
  update();
  front.select();
}
