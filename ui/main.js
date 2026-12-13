import {
  appearance,
  vision,
  bindQuality,
  prepareImage,
  photo,
  illustrate,
  persist,
  enqueue,
  wallpaper,
} from "./extras";
import { tr, setLanguage, english } from "./lang";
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
  vision: "识图提问",
};
const lengths = { short: "简短", medium: "适中", detailed: "详细" };
let cfg,
  page = "home",
  w = workspace(),
  sessions = [w];
const main = $("main");
const model = () => w.profile || cfg.selected_api_profile;
const choose = async (changes) => {
  cfg = await api("configure", changes);
  document.documentElement.dataset.theme = cfg.theme;
};
function bindings() {
  if (w.manual || w.items.length) return;
  const map = cfg.mode_model_bindings;
  const name = (w.length === "detailed" && map.detailed) || map[w.mode];
  w.profile = name && cfg.api_profiles[name] ? name : cfg.selected_api_profile;
}
function sidebar() {
  $("#side").innerHTML = `<div class="brand">${logo}${tr("知识库")}</div>
 ${b("new", "plus", tr("新建会话"), "primary new", tr("新建会话  Ctrl + N"))}
 <nav>${[
   ["home", "layers", tr("工作台")],
   ["library", "library", tr("我的文档")],
   ["console", "chart-no-axes-column", tr("控制台")],
 ]
   .map(([p, icon, label]) => b(p, icon, label, p === page ? "selected" : ""))
   .join("")}</nav>
 <div class="minor row">${tr("会话")} <span class="grow"></span>${sessions.length} / 10</div>
 <div class="history grow">${sessions.map((s, j) => `<div class="row ${w === s && page === "home" ? "current" : ""}"><button class="grow" data-act="session" data-val="${j}">${i(s.running ? "loader-circle" : s.batch ? "files" : "message-circle")}<span class="truncate">${esc(title(s))}<small class="kind">${tr(s.pinned ? "常驻" : "临时")}</small></span></button>${b("pin", "pin", "", s.pinned ? "icon pinned" : "icon", s.pinned ? tr("取消常驻并删除本地副本") : tr("常驻会话，保存在本机"), j)}${b("close", "x", "", "icon", tr("关闭会话"), j)}</div>`).join("")}</div>
 <footer>${b("directory", "folder-open", tr("打开保存位置"))}${b("settings", "settings", tr("模型管理"))}</footer>`;
  icons();
}
function top() {
  $("#bar").innerHTML =
    `<strong>${{ home: tr("工作台"), library: tr("我的文档"), console: tr("控制台") }[page]}</strong>
 <div class="grow"></div><label class="model">${i("cpu")}${select("model", identity(Object.keys(cfg.api_profiles)), model())}</label>
 ${select("language", { zh: "简体中文", en: "English" }, cfg.language || "zh")}${b("theme", "palette", tr("外观"))}`;
  $("#language").onchange = async (e) => {
    await choose({ language: e.target.value });
    setLanguage(cfg.language);
    draw();
  };
  if (!cfg.api_profiles[model()])
    $("#model").prepend(
      new Option(tr("原接口已删除，请手动选择模型"), "", true, true),
    );
  $("#model").disabled = w.running;
  $("#model").onchange = async (e) => {
    const current = w,
      name = e.target.value;
    current.profile = name;
    current.manual = true;
    persist(current);
    await choose({ selected_api_profile: name, manual_model: true });
    draw();
  };
}
function draw() {
  persist(w);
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
  return `<label class="toggle"><input id="save" type="checkbox" ${w.save ? "checked" : ""}>${tr("自动保存完整会话")}</label>
 ${select("fmt", { md: "Markdown", txt: "TXT" }, w.fmt)}
 ${b("folder", "folder-open", "", "icon", cfg.output_dir)}`;
}
function connectSave() {
  $("#save").onchange = (e) => ((w.save = e.target.checked), persist(w));
  $("#fmt").onchange = (e) => ((w.fmt = e.target.value), persist(w));
}
function composer() {
  const example =
    w.mode === "description"
      ? [
          tr("为什么 LDO 会发热？"),
          tr("如何选择采样频率？"),
          tr("光猫与路由器的区别？"),
        ]
      : [tr("PID 控制"), tr("PWM 调制"), tr("大语言模型"), tr("傅里叶变换")];
  const custom = w.mode === "custom";
  main.innerHTML = `<div class="start">
 <section class="hero">${mountains}<div><h1>${tr("今天想了解什么？")}</h1><p>${tr("从一个问题开始，积累自己的知识库。")}</p></div></section>
 <section class="compose card">
 <div class="row wrap"><div class="tabs">${Object.entries(modes)
   .map(([key, label], n) =>
     b(
       "mode",
       ["hash", "align-left", "braces", "image"][n],
       tr(label),
       w.mode === key ? "on" : "",
       tr(label),
       key,
     ),
   )
   .join("")}</div>
 <span class="grow"></span>${custom || w.mode === "vision" ? "" : `<label class="toggle"><input id="batch" type="checkbox" ${w.batch ? "checked" : ""}>${tr("批量提问")}</label>`}</div>
 ${
   custom
     ? `<div class="row wrap">${select("prompts", { "": tr("临时 Prompt"), ...identity(Object.keys(cfg.custom_prompts)) }, w.promptName)}
 ${b("storePrompt", "save", tr("保存模板"))}${w.promptName ? b("removePrompt", "trash-2", "", "icon", tr("删除模板")) : ""}</div><textarea id="prompt" rows="3" placeholder="${tr("输入角色、回答方式或格式要求…")}">${esc(w.prompt)}</textarea>`
     : ""
 }
 ${w.mode === "vision" ? vision(w) : ""}
 <textarea id="draft" placeholder="${w.batch ? tr("每行一个独立问题，例如&#10;PID 控制&#10;为什么 LDO 会发热？") : w.mode === "keyword" ? tr("输入一个想了解的概念或术语…") : tr("描述你的问题，或粘贴一段需要解释的内容…")}">${esc(w.draft)}</textarea>
 <div class="row wrap bottom"><div class="segment">${Object.entries(lengths)
   .map(([key, label]) =>
     b("length", "", tr(label), w.length === key ? "on" : "", tr(label), key),
   )
   .join("")}</div>
 <span class="grow"></span><small>Ctrl + Enter</small>${b("send", "arrow-up", w.batch ? tr("开始批量提问") : tr("发送问题"), "primary send")}</div>
 </section>
 <div class="row preferences wrap">${saveControls()}<span class="truncate" title="${esc(cfg.output_dir)}">${esc(cfg.output_dir)}</span></div>
 <div class="row exampleTitle">${i("lightbulb")} ${tr("试试这些主题")}</div>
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
  } else if (w.mode === "vision") {
    bindQuality(w, persist);
    $("#upload").onchange = (e) => attach(e.target.files[0]);
  } else
    $("#batch").onchange = (e) => {
      w.batch = e.target.checked;
      draw();
    };
}
const loadingImages = new WeakMap();
async function attach(file) {
  if (!file) return;
  const target = w,
    job = photo(file);
  loadingImages.set(target, job);
  try {
    const data = await job;
    if (loadingImages.get(target) !== job || target.mode !== "vision") return;
    target.image = data;
    persist(target);
    if (w === target && page === "home") draw();
  } finally {
    if (loadingImages.get(target) === job) loadingImages.delete(target);
  }
}
document.addEventListener("paste", (e) => {
  if (
    !$("dialog").open &&
    page === "home" &&
    w.mode === "vision" &&
    !w.items.length &&
    e.clipboardData.files.length
  ) {
    e.preventDefault();
    attach(e.clipboardData.files[0]);
  }
});
function conversation() {
  const t = active(w);
  const done = w.items.filter((x) => x.messages.length).length;
  const has = !!t.messages.length;
  main.innerHTML = `<div class="conversation">
 <div class="row wrap toolbar">${w.batch ? select("items", Object.fromEntries(w.items.map((x, j) => [j, (x.pending ? "…" : x.error ? "!" : x.messages.length ? "✓" : "○") + " " + (j + 1) + ". " + x.question])), String(w.index)) : `<strong class="truncate">${esc(t.question)}</strong>`}
 <small>${w.batch ? done + "/" + w.items.length + " · " : ""}${t.estimate ? "≈" : ""}${num(t.usage)} Token</small><span class="grow"></span>
 ${w.running ? b("stop", "circle-stop", w.stop ? tr("正在中止") : tr("中止回答"), "danger") : ""}
 ${has ? b("latest", "download", tr("保存最新回答")) + b("full", "files", tr("保存完整会话")) + b("illustrate", "image", tr("生图")) + b("summary", "sparkles", tr("AI 综合总结"), "soft") : ""}</div>
 <div class="scroll" id="reading"><div class="paper">${w.image ? `<img class="attachment" src="${esc(w.image)}">` : ""}
 ${t.messages.map((m, j) => (m.role === "user" ? `<div class="question">${esc(m.content)}</div>` : `<div class="answerMeta row">${i("sparkles")}${esc(m.model)}<small>${m.seconds}${tr(" 秒")} · ${m.usage.estimated ? "≈" : ""}${num(m.usage.total)} Token</small><span class="grow"></span>${b("copy", "copy", tr("复制"), "", tr("复制回答"), j)}</div><article data-index="${j}"></article>`)).join("")}
 ${t.summary ? `<details open><summary>${tr("综合总结")} · ${esc(t.summaryFile || tr("未保存"))}</summary>${t.summaryFile ? "" : b("saveSummary", "save", tr("重新保存总结"), "soft")}<article id="summary"></article></details>` : ""}
 ${!has || t.pending === "追问" ? `<div class="question">${esc(has ? t.draft : t.question)}</div>` : ""}
 ${t.pending ? `<div class="row loading">${i("loader-circle")}${esc(t.profile)} · ${tr(t.pending)}… <span id="elapsed"></span></div><article id="partial"></article>` : ""}
 ${t.graphic ? `<figure><img class="graphic" src="${esc(t.graphic.image)}"><figcaption>${esc(t.graphic.name)}</figcaption></figure>` : ""}
 ${t.error ? `<div class="error">${esc(tr(t.error))}</div>` : ""}
 ${!w.running && (t.error || !has) ? b("retry", "rotate-cw", has ? tr("重新尝试") : tr("生成此题"), "soft") : !t.pending && !has ? tr("等待生成…") : ""}
 </div></div>
 <section class="reply card"><div class="row"><textarea id="follow" rows="2" placeholder="${tr("继续追问，保留当前问题的完整上下文…")}" ${!has || w.running ? "disabled" : ""}>${esc(t.draft)}</textarea>${b("send", "arrow-up", "", "primary icon", tr("发送追问 Ctrl + Enter"))}</div>
 <div class="row wrap preferences">${saveControls()}<span class="grow"></span><small>${tr("Ctrl + Enter 发送")}</small></div></section>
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
  const nodes = main.querySelectorAll(
    ".question,details,.error,figure,.loading",
  );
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
  if (!part) persist(s);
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
  if (w.running) return toast(tr("当前会话正在生成"));
  if (!cfg.api_profiles[model()])
    return toast(tr("原接口已删除，请手动选择模型"));
  w.profile = model();
  const stream = cfg.api_profiles[model()].stream;
  if (!w.items.length) {
    if (w.mode === "vision" && loadingImages.has(w))
      return toast(tr("图片正在载入，请稍候"));
    if (w.mode === "vision" && !w.image) return toast(tr("请选择图片"));
    if (!w.draft.trim()) return $("#draft").focus();
    if (w.mode === "custom" && !w.prompt.trim()) return $("#prompt").focus();
    if (w.mode === "vision") {
      try {
        prepareImage(w);
      } catch (err) {
        return toast(err.message);
      }
    }
    w.items = (w.batch ? splitQuestions(w.draft) : [w.draft.trim()]).map(
      thread,
    );
    if (!w.items.length) return toast(tr("请输入问题"));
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
  if (!sessions.length)
    sessions.push({
      ...workspace(),
      profile: cfg.selected_api_profile,
      manual: !!cfg.manual_model,
    });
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
      {
        ...cfg,
        selected_api_profile: cfg.api_profiles[model()]
          ? model()
          : cfg.selected_api_profile,
      },
      async (delta) => {
        if (sessions.some((s) => s.running))
          throw Error(tr("有会话正在生成，请完成后再更改接口配置"));
        const names = new Map(
          Object.entries(delta.api_profiles).map(([key, p]) => [
            p.original || key,
            key,
          ]),
        );
        const changed = delta.selected_api_profile !== names.get(model());
        await choose({
          ...delta,
          manual_model: !!(changed || cfg.manual_model),
        });
        for (const session of sessions) {
          if (session.profile)
            session.profile = names.get(session.profile) || session.profile;
          if (session === w && changed) {
            session.profile = delta.selected_api_profile;
            session.manual = true;
          }
          persist(session);
        }
        draw();
      },
    );
  if (a === "directory") return api("directory", false);
  if (a === "folder") {
    if (sessions.some((s) => s.running))
      return toast(tr("请等生成完成后切换保存位置"));
    cfg = await api("directory", true);
    resetLibrary();
    return draw();
  }
  if (a === "theme")
    return appearance(cfg, async (delta) => {
      await choose(delta);
      draw();
    });
  if (a === "pin") {
    const s = sessions[v];
    if (s.pinned)
      return modal(
        tr("取消常驻"),
        tr("删除本地会话副本，当前窗口仍保留对话。"),
        async () => {
          s.pinned = false;
          await enqueue(s.uid, null);
          draw();
        },
        tr("确认"),
        true,
      );
    return modal(
      tr("常驻会话"),
      tr("此会话的草稿、图片和问答将以明文保存在本机，下次启动自动恢复。"),
      async () => {
        s.pinned = true;
        try {
          await persist(s);
        } catch (err) {
          s.pinned = false;
          throw err;
        }
        draw();
      },
      tr("确认"),
    );
  }
  if (a === "illustrate" && w.running) return toast(tr("当前会话正在生成"));
  if (a === "illustrate" && !w.running)
    return illustrate(cfg, w, active(w), notify);
  if (a === "new") {
    persist(w);
    if (sessions.length >= 10)
      return toast(tr("已暂存 10 个会话，请先关闭一个"));
    w = Object.assign(workspace(), {
      profile: model(),
      manual: w.manual || !!w.items.length,
      fmt: w.fmt,
      length: w.length,
      mode: w.mode,
      prompt: w.prompt,
      promptName: w.promptName,
    });
    sessions.unshift(w);
    page = "home";
    bindings();
    draw();
    return $("#draft").focus();
  }
  if (a === "session") {
    persist(w);
    w = sessions[v];
    page = "home";
    return draw();
  }
  if (a === "close") {
    const s = sessions[v];
    if (s.running) return toast(tr("会话仍在生成"));
    return s.pinned || s.items.length || s.draft
      ? modal(
          tr("关闭会话"),
          s.pinned
            ? tr("关闭并删除本地常驻会话？已导出的文件不受影响。")
            : tr("未保存的内容将随会话关闭而清除。"),
          async () => {
            if (s.pinned) {
              s.pinned = false;
              await enqueue(s.uid, null);
            }
            close(s);
          },
          tr("确认关闭"),
          true,
        )
      : close(s);
  }
  if (page !== "home") return;
  if (a === "mode" || a === "length") {
    w[a] = v;
    if (w.mode !== "vision") w.image = "";
    if (["custom", "vision"].includes(w.mode)) w.batch = false;
    bindings();
    draw();
    return $("#draft").focus();
  }
  if (a === "example") {
    w.draft = w.batch && w.draft ? w.draft + "\n" + v : v;
    $("#draft").value = w.draft;
    return $("#draft").focus();
  }
  if (a === "storePrompt" && !w.prompt.trim())
    return toast(tr("请先填写提示词"));
  if (a === "storePrompt" && w.prompt.trim()) {
    modal(
      tr("保存提示词模板"),
      `<input id="promptName" required maxlength="48" placeholder="${tr("模板名称")}" value="${esc(w.promptName)}">`,
      async () => {
        const key = $("#promptName").value.trim();
        if (!key || key === "__proto__") throw Error(tr("请输入模板名"));
        if (key !== w.promptName && Object.hasOwn(cfg.custom_prompts, key))
          throw Error(tr("模板已存在，请换一个名称"));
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
      tr("删除当前模板"),
      esc(w.promptName),
      async () => {
        const all = { ...cfg.custom_prompts };
        delete all[w.promptName];
        await choose({ custom_prompts: all, selected_custom_prompt: "" });
        w.promptName = "";
        draw();
      },
      tr("删除"),
      true,
    );
  if (a === "stop") {
    if (w.stop || !w.request) return;
    w.stop = true;
    const id = w.request;
    draw();
    await api("cancel", id);
    return;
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
      Math.floor((Date.now() - active(w).start) / 1000) + tr(" 秒");
}, 500);
let draftTimer;
document.addEventListener("input", (e) => {
  if (["draft", "follow", "prompt"].includes(e.target.id) && w.pinned) {
    const target = w;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => persist(target), 160);
  }
});
window.onunhandledrejection = (e) =>
  toast(e.reason?.message || String(e.reason));
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());
async function boot() {
  cfg = await api("config");
  document.documentElement.dataset.theme = cfg.theme;
  setLanguage(cfg.language);
  wallpaper(await api("wallpaper", null), cfg);
  w.promptName = cfg.selected_custom_prompt || "";
  w.prompt = cfg.custom_prompts[w.promptName] || "";
  const pins = await api("pins");
  if (pins.length) {
    sessions = pins.map((p) => ({
      ...workspace(),
      ...p,
      running: false,
      items: p.items.map((t) => ({ ...thread(t.question), ...t, pending: "" })),
    }));
    for (const session of sessions) {
      const first = session.items[0]?.messages[0];
      if (first && session.mode === "vision") first.image = session.image;
    }
    w = sessions[0];
  }
  for (const session of sessions) {
    session.profile ||= active(session)?.profile || cfg.selected_api_profile;
    session.manual ??= !!cfg.manual_model;
  }
  bindings();
  draw();
  document.body.dataset.ready = "true";
}
if (window.pywebview?.api) boot();
else window.addEventListener("pywebviewready", boot, { once: true });
