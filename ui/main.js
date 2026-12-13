import "./style.css";
import {
  api,
  $,
  i,
  esc,
  button as b,
  select,
  identity,
  modal,
  toast,
  icons,
  num,
  copy,
} from "./view";
import {
  workspace,
  active,
  title,
  thread,
  execute,
  splitQuestions,
  exportItem,
  saveSummary,
} from "./sessions";
import { render } from "./markdown";
import { logo, mountains } from "./art";
import { library, resetLibrary } from "./library";
import { consoleView, settings } from "./settings";

const modes = {
  keyword: "关键词",
  description: "描述问题",
  custom: "自定义 Prompt",
};
const lengths = { short: "简短", medium: "适中", detailed: "详细" };
let cfg,
  page = "home",
  w = workspace(),
  sessions = [w];
const main = $("main");
const model = () => cfg.selected_api_profile;
const choose = async (changes) => {
  cfg = await api("configure", changes);
  document.documentElement.dataset.theme = cfg.theme;
};
async function bindings() {
  const map = cfg.mode_model_bindings;
  const name = (w.length === "detailed" && map.detailed) || map[w.mode];
  if (name && name in cfg.api_profiles && name !== model())
    await choose({ selected_api_profile: name });
}
function sidebar() {
  $("#side").innerHTML = `<div class="brand">${logo}知识库</div>
 ${b("new", "plus", "新建会话", "primary new", "新建会话  Ctrl + N")}
 <nav>${[
   ["home", "layers", "工作台"],
   ["library", "library", "我的文档"],
   ["console", "chart-no-axes-column", "控制台"],
 ]
   .map(([p, icon, label]) => b(p, icon, label, p === page ? "selected" : ""))
   .join("")}</nav>
 <div class="minor row">临时会话 <span class="grow"></span>${sessions.length} / 10</div>
 <div class="history grow">${sessions.map((s, j) => `<div class="row ${w === s && page === "home" ? "current" : ""}"><button class="grow" data-act="session" data-val="${j}">${i(s.running ? "loader-circle" : s.batch ? "files" : "message-circle")}<span class="truncate">${esc(title(s))}</span></button>${b("close", "x", "", "icon", "关闭会话", j)}</div>`).join("")}</div>
 <footer>${b("directory", "folder-open", "打开保存位置")}${b("settings", "settings", "设置")}</footer>`;
  icons();
}
function top() {
  $("#bar").innerHTML =
    `<strong>${{ home: "工作台", library: "我的文档", console: "控制台" }[page]}</strong>
 <div class="grow"></div><label class="model">${i("cpu")}${select("model", identity(Object.keys(cfg.api_profiles)), model())}</label>
 ${b("theme", cfg.theme === "浅色" ? "moon" : "sun", "", "icon", "切换深浅色")}${b("settings", "sliders-horizontal", "", "icon", "模型与偏好设置")}`;
  $("#model").onchange = async (e) => {
    await choose({ selected_api_profile: e.target.value });
    draw();
  };
}
function draw() {
  main.onclick = null;
  sidebar();
  top();
  main.className = page;
  if (page === "library") library(main, cfg);
  else if (page === "console") consoleView(main, cfg, sessions);
  else if (w.items.length) conversation();
  else composer();
  icons();
}
function saveControls() {
  return `<label class="toggle"><input id="save" type="checkbox" ${w.save ? "checked" : ""}>自动保存完整会话</label>
 ${select("fmt", { md: "Markdown", txt: "TXT" }, w.fmt)}
 ${b("folder", "folder-open", "", "icon", cfg.output_dir)}`;
}
function connectSave() {
  $("#save").onchange = (e) => (w.save = e.target.checked);
  $("#fmt").onchange = (e) => (w.fmt = e.target.value);
}
function composer() {
  const example =
    w.mode === "description"
      ? ["为什么 LDO 会发热？", "如何选择采样频率？", "光猫与路由器的区别？"]
      : ["PID 控制", "PWM 调制", "大语言模型", "傅里叶变换"];
  const custom = w.mode === "custom";
  main.innerHTML = `<div class="start">
 <section class="hero">${mountains}<div><h1>今天想了解什么？</h1><p>从一个问题开始，积累自己的知识库。</p></div></section>
 <section class="compose card">
 <div class="row wrap"><div class="tabs">${Object.entries(modes)
   .map(([key, label], n) =>
     b(
       "mode",
       ["hash", "align-left", "braces"][n],
       label,
       w.mode === key ? "on" : "",
       label,
       key,
     ),
   )
   .join("")}</div>
 <span class="grow"></span>${custom ? "" : `<label class="toggle"><input id="batch" type="checkbox" ${w.batch ? "checked" : ""}>批量提问</label>`}</div>
 ${
   custom
     ? `<div class="row wrap">${select("prompts", { "": "临时 Prompt", ...identity(Object.keys(cfg.custom_prompts)) }, w.promptName)}
 ${b("storePrompt", "save", "保存模板")}${w.promptName ? b("removePrompt", "trash-2", "", "icon", "删除模板") : ""}</div><textarea id="prompt" rows="3" placeholder="输入角色、回答方式或格式要求…">${esc(w.prompt)}</textarea>`
     : ""
 }
 <textarea id="draft" placeholder="${w.batch ? "每行一个独立问题，例如&#10;PID 控制&#10;为什么 LDO 会发热？" : w.mode === "keyword" ? "输入一个想了解的概念或术语…" : "描述你的问题，或粘贴一段需要解释的内容…"}">${esc(w.draft)}</textarea>
 <div class="row wrap bottom"><div class="segment">${Object.entries(lengths)
   .map(([key, label]) =>
     b("length", "", label, w.length === key ? "on" : "", label, key),
   )
   .join("")}</div>
 <span class="grow"></span><small>Ctrl + Enter</small>${b("send", "arrow-up", w.batch ? "开始批量提问" : "发送问题", "primary send")}</div>
 </section>
 <div class="row preferences wrap">${saveControls()}<span class="truncate" title="${esc(cfg.output_dir)}">${esc(cfg.output_dir)}</span></div>
 <div class="row exampleTitle">${i("lightbulb")} 试试这些主题</div>
 <div class="examples row wrap">${example.map((t) => b("example", "", t, "", t, t)).join("")}</div>
 </div>`;
  connectSave();
  $("#draft").oninput = (e) => {
    w.draft = e.target.value;
  };
  if (custom) {
    $("#prompt").oninput = (e) => (w.prompt = e.target.value);
    $("#prompts").onchange = (e) => {
      w.promptName = e.target.value;
      w.prompt = cfg.custom_prompts[w.promptName] || "";
      draw();
    };
  } else
    $("#batch").onchange = (e) => {
      w.batch = e.target.checked;
      draw();
    };
}
function conversation() {
  const t = active(w);
  const done = w.items.filter((x) => x.messages.length).length;
  const has = !!t.messages.length;
  main.innerHTML = `<div class="conversation">
 <div class="row wrap toolbar">${w.batch ? select("items", Object.fromEntries(w.items.map((x, j) => [j, (x.pending ? "…" : x.error ? "!" : x.messages.length ? "✓" : "○") + " " + (j + 1) + ". " + x.question])), String(w.index)) : `<strong class="truncate">${esc(t.question)}</strong>`}
 <small>${w.batch ? done + "/" + w.items.length + " · " : ""}${t.estimate ? "≈" : ""}${num(t.usage)} Token</small><span class="grow"></span>
 ${w.batch && w.running ? b("stop", "circle-stop", w.stop ? "正在收尾" : "本题后停止") : ""}
 ${has ? b("latest", "download", "保存最新回答") + b("full", "files", "保存完整会话") + b("summary", "sparkles", "AI 综合总结", "soft") : ""}</div>
 <div class="scroll" id="reading"><div class="paper">
 ${t.messages.map((m, j) => (m.role === "user" ? `<div class="question">${esc(m.content)}</div>` : `<div class="answerMeta row">${i("sparkles")}${esc(m.model)}<small>${m.seconds} 秒 · ${m.usage.estimated ? "≈" : ""}${num(m.usage.total)} Token</small><span class="grow"></span>${b("copy", "copy", "复制", "", "复制回答", j)}</div><article data-index="${j}"></article>`)).join("")}
 ${t.summary ? `<details open><summary>综合总结 · ${esc(t.summaryFile || "未保存")}</summary>${t.summaryFile ? "" : b("saveSummary", "save", "重新保存总结", "soft")}<article id="summary"></article></details>` : ""}
 ${!has || t.pending === "追问" ? `<div class="question">${esc(has ? t.draft : t.question)}</div>` : ""}
 ${t.pending ? `<div class="row loading">${i("loader-circle")}${esc(t.profile)} · ${t.pending}中 <span id="elapsed"></span></div><article id="partial"></article>` : ""}
 ${t.error ? `<div class="error">${esc(t.error)}</div>` : ""}
 ${!w.running && (t.error || !has) ? b("retry", "rotate-cw", has ? "重新尝试" : "生成此题", "soft") : !t.pending && !has ? "等待生成…" : ""}
 </div></div>
 <section class="reply card"><div class="row"><textarea id="follow" rows="2" placeholder="继续追问，保留当前问题的完整上下文…" ${!has || w.running ? "disabled" : ""}>${esc(t.draft)}</textarea>${b("send", "arrow-up", "", "primary icon", "发送追问 Ctrl + Enter")}</div>
 <div class="row wrap preferences">${saveControls()}<span class="grow"></span><small>Ctrl + Enter 发送</small></div></section>
 </div>`;
  if (w.batch)
    $("#items").onchange = (e) => {
      w.index = +e.target.value;
      draw();
    };
  $("#follow").oninput = (e) => (t.draft = e.target.value);
  connectSave();
  main
    .querySelectorAll("article[data-index]")
    .forEach((el) => render(el, t.messages[el.dataset.index].content));
  if ($("#summary")) render($("#summary"), t.summary);
  partial(t);
  const nodes = main.querySelectorAll(".question,details,.error");
  const reading = $("#reading");
  if (t.position != null) reading.scrollTop = t.position;
  else if (nodes.length)
    nodes[nodes.length - 1].scrollIntoView({ block: "start" });
  reading.onscroll = () => {
    if (reading.isConnected && !t.pending) t.position = reading.scrollTop;
  };
}
function partial(t) {
  if ($("#partial")) {
    const sc = $("#reading"),
      bottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
    $("#partial").textContent = t.partial;
    if (bottom) sc.scrollTop = sc.scrollHeight;
  }
}
function notify(s, part = false, changed = null) {
  if (part) {
    if (s === w && page === "home" && changed === active(s)) partial(changed);
    return;
  }
  if (
    s === w &&
    page === "home" &&
    s.batch &&
    changed &&
    changed !== active(s) &&
    $("#items")
  ) {
    const select = $("#items");
    const index = w.items.indexOf(changed);
    select.options[index].textContent =
      (changed.pending
        ? "…"
        : changed.error
          ? "!"
          : changed.messages.length
            ? "✓"
            : "○") +
      " " +
      (index + 1) +
      ". " +
      changed.question;
    $(".toolbar small").textContent =
      w.items.filter((x) => x.messages.length).length +
      "/" +
      w.items.length +
      " · " +
      (active(w).estimate ? "≈" : "") +
      num(active(w).usage) +
      " Token";
    return;
  }
  if (s === w && page === "home") draw();
  else sidebar();
}
function send(summary = false) {
  if (w.running) return toast("当前会话正在生成");
  const stream = cfg.api_profiles[model()].stream;
  if (!w.items.length) {
    if (!w.draft.trim()) return $("#draft").focus();
    if (w.mode === "custom" && !w.prompt.trim()) return $("#prompt").focus();
    w.items = (w.batch ? splitQuestions(w.draft) : [w.draft.trim()]).map(
      thread,
    );
    if (!w.items.length) return toast("请输入问题");
    return execute(w, w.items, model(), notify, false, stream);
  }
  const t = active(w);
  if (summary && !t.messages.length) return;
  if (!summary && t.messages.length && !t.draft.trim())
    return $("#follow").focus();
  return execute(w, [t], model(), notify, summary, stream);
}
function close(s) {
  sessions = sessions.filter((x) => x !== s);
  if (!sessions.length) sessions.push(workspace());
  if (w === s) w = sessions[0];
  draw();
}
async function act(a, v) {
  if (["home", "library", "console"].includes(a)) {
    page = a;
    return draw();
  }
  if (a === "settings")
    return settings(
      cfg,
      async (delta) => {
        if (sessions.some((s) => s.running))
          throw Error("有会话正在生成，请完成后再更改接口配置");
        await choose(delta);
        draw();
      },
      () => act("folder"),
    );
  if (a === "directory") return api("directory", false);
  if (a === "folder") {
    if (sessions.some((s) => s.running))
      return toast("请等生成完成后切换保存位置");
    cfg = await api("directory", true);
    resetLibrary();
    return draw();
  }
  if (a === "theme") {
    await choose({ theme: cfg.theme === "浅色" ? "深色" : "浅色" });
    return draw();
  }
  if (a === "new") {
    if (sessions.length === 10) return toast("已暂存 10 个会话，请先关闭一个");
    w = Object.assign(workspace(), {
      fmt: w.fmt,
      length: w.length,
      mode: w.mode,
      prompt: w.prompt,
      promptName: w.promptName,
    });
    sessions.unshift(w);
    page = "home";
    await bindings();
    draw();
    return $("#draft").focus();
  }
  if (a === "session") {
    w = sessions[v];
    page = "home";
    await bindings();
    return draw();
  }
  if (a === "close") {
    const s = sessions[v];
    if (s.running) return toast("会话仍在生成");
    return s.items.length || s.draft
      ? modal(
          "关闭临时会话",
          "未保存的内容将随会话关闭而清除。",
          () => close(s),
          "确认关闭",
          true,
        )
      : close(s);
  }
  if (page !== "home") return;
  if (a === "mode" || a === "length") {
    w[a] = v;
    if (w.mode === "custom") w.batch = false;
    await bindings();
    draw();
    return $("#draft").focus();
  }
  if (a === "example") {
    w.draft = w.batch && w.draft ? w.draft + "\n" + v : v;
    $("#draft").value = w.draft;
    return $("#draft").focus();
  }
  if (a === "storePrompt" && !w.prompt.trim()) return toast("请先填写提示词");
  if (a === "storePrompt" && w.prompt.trim()) {
    modal(
      "保存提示词模板",
      `<input id="promptName" required maxlength="48" placeholder="模板名称" value="${esc(w.promptName)}">`,
      async () => {
        const key = $("#promptName").value.trim();
        if (!key || key === "__proto__") throw Error("请输入模板名");
        if (key !== w.promptName && Object.hasOwn(cfg.custom_prompts, key))
          throw Error("模板已存在，请换一个名称");
        await choose({
          custom_prompts: { ...cfg.custom_prompts, [key]: w.prompt },
          selected_custom_prompt: key,
        });
        w.promptName = key;
        draw();
      },
    );
  }
  if (a === "removePrompt")
    modal(
      "删除当前模板",
      esc(w.promptName),
      async () => {
        const all = { ...cfg.custom_prompts };
        delete all[w.promptName];
        await choose({ custom_prompts: all, selected_custom_prompt: "" });
        w.promptName = "";
        draw();
      },
      "删除",
      true,
    );
  if (a === "stop") {
    w.stop = true;
    draw();
  }
  if (a === "send" || a === "summary" || a === "retry")
    return send(
      a === "summary" || (a === "retry" && active(w)?.retryKind === "AI总结"),
    );
  if (a === "latest" || a === "full") return exportItem(w, active(w), a);
  if (a === "saveSummary") {
    const t = active(w);
    await saveSummary(t);
    if (active(w) === t && page === "home") draw();
  }
  if (a === "copy") return copy(active(w).messages[v].content);
}
document.onclick = (e) => {
  const button = e.target.closest("[data-act]");
  if (button && !button.closest("dialog"))
    act(button.dataset.act, button.dataset.val);
};
document.onkeydown = (e) => {
  if ($("dialog").open || !e.ctrlKey || e.isComposing) return;
  if (e.key === "Enter" && page === "home") {
    e.preventDefault();
    send();
  }
  if (e.key === "n") {
    e.preventDefault();
    act("new");
  }
  if (e.key === "k") {
    e.preventDefault();
    page = "library";
    draw();
    $("#search")?.focus();
  }
};
setInterval(() => {
  if ($("#elapsed"))
    $("#elapsed").textContent =
      Math.floor((Date.now() - active(w).start) / 1000) + " 秒";
}, 500);
window.onunhandledrejection = (e) =>
  toast(e.reason?.message || String(e.reason));
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());
async function boot() {
  cfg = await api("config");
  document.documentElement.dataset.theme = cfg.theme;
  w.promptName = cfg.selected_custom_prompt || "";
  w.prompt = cfg.custom_prompts[w.promptName] || "";
  const m = cfg.mode_model_bindings.keyword;
  if (m && m in cfg.api_profiles) cfg.selected_api_profile = m;
  draw();
  document.body.dataset.ready = "true";
}
if (window.pywebview?.api) boot();
else window.addEventListener("pywebviewready", boot, { once: true });
