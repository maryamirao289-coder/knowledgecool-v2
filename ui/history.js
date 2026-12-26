import { $, esc, i, modal, field, button as b } from "./view";
import { tr } from "./lang";
import { title } from "./sessions";
import { buildBranch, searchChats, active } from "./branches";
import "./history.css";

const normal = (s) => s.replace(/\s+/g, " ").trim();
const input = (value, placeholder = "") =>
  `<input id="chatName" autocomplete="off" maxlength="64" value="${esc(value)}" placeholder="${esc(placeholder)}">`;
export function renameChat(chat, save) {
  modal(
    tr("重命名会话"),
    field(
      tr("会话名称"),
      input(chat.label || "", title({ ...chat, label: "" }).slice(0, 64)),
    ) +
      `<small>${tr("留空恢复原题。名称只在侧栏显示，不改变模型上下文或导出标题。")}</small>`,
    async () => {
      const previous = chat.label;
      chat.label = normal($("#chatName").value);
      try {
        await save(chat);
      } catch (error) {
        chat.label = previous;
        throw error;
      }
    },
  );
  $("#chatName").select();
}
export function forkChat(chat, answer, open) {
  const item = active(chat),
    question = item?.messages[answer - 1];
  if (question?.role !== "user" || !item.messages[answer]) return;
  const n = (answer + 1) / 2;
  const label =
    tr("分支") + " · " + [...normal(question.content)].slice(0, 36).join("");
  modal(
    tr("从这里开始新会话"),
    `
     <div class="forkQuestion">${esc(question.content)}</div>
     <div class="forkChoices">
      <label><input type="radio" name="forkKind" id="afterAnswer" checked>
       <span><strong>${tr("从这条回答继续")}</strong><small>${tr("保留问答轮数")} · ${n}</small></span></label>
      <label><input type="radio" name="forkKind" id="beforeAnswer">
       <span><strong>${tr("改写这轮问题")}</strong><small>${tr("保留问答轮数")} · ${n - 1} · ${tr("原问题放入输入框")}</small></span></label>
     </div>
     ${field(tr("会话名称"), input(label.slice(0, 64)))}
     <small>${tr("新会话沿用当前模型，默认临时、关闭自动保存。创建时不请求模型，原会话和文件保持不变。")}</small>
     ${chat.sources?.length || chat.image ? `<small>${tr("随会话复制图片或笔记摘录，发送时会一并提交。")}</small>` : ""}`,
    () => {
      open(
        buildBranch(
          chat,
          item,
          answer,
          $("#beforeAnswer").checked,
          normal($("#chatName").value),
        ),
      );
    },
    tr("创建分支"),
  );
}
function partTitle(hit) {
  const label = {
    user: "提问",
    assistant: "回答",
    title: "会话名称",
    draft: "草稿",
    follow: "追问草稿",
    question: "提问",
    summary: "综合总结",
    partial: "未完成的回答",
  }[hit.part];
  return [
    hit.chat.batch ? "#" + (hit.index + 1) : "",
    tr(label) + (hit.turn != null ? " " + (Math.floor(hit.turn / 2) + 1) : ""),
  ]
    .filter(Boolean)
    .join(" · ");
}
export function findChat(chats, open, archived) {
  let results = [],
    selected = 0;
  modal(
    tr("查找会话"),
    `<div id="chatFinder">
   <label class="search">${i("search")}<input id="findChats" type="search" maxlength="128" autocomplete="off" placeholder="${tr("搜索已打开会话中的问题、回答和总结")}" role="combobox" aria-expanded="true" aria-controls="chatMatches"></label>
   <div class="scroll" role="listbox" id="chatMatches"></div>
   <div class="row"><small id="chatHitCount" role="status" class="grow"></small> <small>${tr("↑ ↓ 选择 · Enter 跳转")}</small>${b("lookupArchive", "archive", tr("会话归档"))}</div>
   </div>`,
    () => {
      if (results[selected]) open(results[selected], input.value.trim());
    },
    tr("打开"),
  );
  const input = $("#findChats"),
    list = $("#chatMatches"),
    submit = $("dialog footer .primary");
  $("dialog footer").hidden = true;
  $('dialog [data-act="lookupArchive"]').onclick = () => archived(input.value);
  function move(delta) {
    if (!results.length) return;
    list.children[selected].setAttribute("aria-selected", "false");
    selected = (selected + delta + results.length) % results.length;
    const row = list.children[selected];
    row.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
  }
  function update() {
    results = searchChats(chats, input.value, 81);
    const more = results.length > 80;
    if (more) results.length = 80;
    selected = 0;
    submit.disabled = !results.length;
    input.removeAttribute("aria-activedescendant");
    $("#chatHitCount").textContent = more
      ? tr("仅显示前 80 条，请缩小搜索范围")
      : tr("匹配结果") + " · " + results.length;
    list.innerHTML =
      results
        .map(
          (
            hit,
            i,
          ) => `<button type="button" role="option" id="found${i}" data-result="${i}" tabindex="-1">
      <span class="row"><strong class="grow truncate">${esc(title(hit.chat).slice(0, 110))}</strong><small>${partTitle(hit)}</small></span>
      <span class="excerpt">${esc(hit.snippet)}</span></button>`,
        )
        .join("") ||
      `<p class="empty">${tr("当前打开的会话中没有匹配内容")}</p>`;
    const term = input.value.trim();
    if (term)
      for (const span of list.querySelectorAll(".excerpt")) {
        const text = span.textContent,
          index = text.toLowerCase().indexOf(term.toLowerCase());
        if (index < 0) continue;
        const mark = document.createElement("mark");
        mark.textContent = text.slice(index, index + term.length);
        span.replaceChildren(
          text.slice(0, index),
          mark,
          text.slice(index + term.length),
        );
      }
    list.scrollTop = 0;
    move(0);
  }
  input.oninput = (e) => {
    if (!e.isComposing) update();
  };
  list.onclick = (e) => {
    const hit = e.target.closest("[data-result]");
    if (hit) {
      selected = Number(hit.dataset.result);
      submit.click();
    }
  };
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    if (["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) {
      e.preventDefault();
      if (e.key === "Enter") submit.click();
      else move(e.key === "ArrowDown" ? 1 : -1);
    }
  };
  update();
  input.focus();
}
export function revealChat(hit, query) {
  const node =
    hit.part === "draft"
      ? $("#draft")
      : hit.part === "follow"
        ? $("#follow")
        : hit.part === "summary"
          ? $("#summary")
          : hit.part === "partial"
            ? $(".incomplete article")
            : hit.part === "assistant"
              ? $('article[data-index="' + hit.turn + '"]')
              : hit.part === "user"
                ? document.querySelectorAll(".question")[hit.turn / 2]
                : hit.part === "question"
                  ? $(".question")
                  : null;
  if (!node) return;
  if (node.matches("textarea")) {
    node.focus();
    const pos = node.value.toLowerCase().indexOf(query.toLowerCase());
    if (query && pos >= 0) node.setSelectionRange(pos, pos + query.length);
    return;
  }
  // Use native text ranges so heading links, formula and copy buttons survive.
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let focus = node;
  if (query)
    while (walker.nextNode()) {
      const t = walker.currentNode;
      if (t.parentElement.closest(".katex,button")) continue;
      const start = t.data.toLowerCase().indexOf(query.toLowerCase());
      if (start < 0 || start + query.length > t.length) continue;
      const range = new Range();
      range.setStart(t, start);
      range.setEnd(t, start + query.length);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      focus = t.parentElement;
      break;
    }
  focus.scrollIntoView({ block: "center", inline: "nearest" });
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    focus.animate(
      [{ backgroundColor: "var(--soft)" }, { backgroundColor: "transparent" }],
      { duration: 1300 },
    );
}
