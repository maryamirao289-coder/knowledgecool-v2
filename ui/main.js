import {
  appearance,
  vision,
  bindQuality,
  prepareImage,
  photo,
  illustrate,
  wallpaper,
} from "./extras";
import { forkChat, renameChat, findChat, revealChat } from "./history";
import { archives, closePinned } from "./archives";
import { restoreSession, searchChats } from "./branches";
import { createPinStore } from "./pins";
import { tr, setLanguage, english } from "./lang";
import "./style.css";
import {
  pickSources,
  reviewSources,
  authorizeSources,
  forgetRecipient,
} from "./sources";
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
  copy,
} from "./view";
import {
  workspace,
  active,
  thread,
  execute,
  splitQuestions,
  exportItem,
  saveSummary,
  saving,
  writeEvents,
} from "./sessions";
import {
  conversation,
  partial,
  paintBatch,
  refreshFiles,
  batchExport,
  viewImage,
} from "./conversation";
import "./conversation.css";
import { mountains } from "./art";
import {
  configureNavigation,
  flushNavigation,
  navigation,
  pageHeading,
  toggleSidebar,
  continueReading,
} from "./navigation";
import {
  library,
  resetLibrary,
  selectDocument,
  prepareSearch,
} from "./library";
import { suggestions } from "./suggestions";
import { replaceRange } from "./completion";
import { graphView, resetGraph, focusGraph, remapGraph } from "./graph";
import {
  draftCount,
  editFailed,
  queueDialog,
  updateBatch,
  previewBatch,
} from "./batch";
import { backupDialog } from "./backup";
import { findNote } from "./finder";
import { settings } from "./settings";
import { study } from "./study";
import { consoleView } from "./dashboard";
import { help } from "./help";
import { hasUnsavedChat, needsExitWarning } from "./unsaved";

const {
  persist,
  remove: deletePin,
  forget: forgetPin,
  flushPins,
} = createPinStore(
  (uid, state) => api("pin", uid, state),
  () => toast(tr("会话保存失败")),
);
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
let releaseView;
function go(next) {
  page = next;
  draw();
}
function searchNotes(query) {
  prepareSearch(query);
  go("library");
  $("#search")?.select();
}
function openDocument(key, section = "") {
  selectDocument(key, section, page === "graph");
  go("library");
}
function changePaths(changed) {
  remapGraph(changed);
  for (const session of sessions) {
    let dirty = false;
    for (const entry of session.sources) {
      if (entry.key && changed.has(entry.key)) {
        entry.key = changed.get(entry.key) || "";
        dirty = true;
      }
    }
    for (const t of session.items) {
      for (const key of ["file", "summaryFile", "autoFile", "savedFile"]) {
        if (t[key] && changed.has(t[key])) {
          t[key] = changed.get(t[key]);
          dirty = true;
        }
      }
    }
    if (dirty) persist(session);
  }
}
function startFromNotes(keys, selection = "") {
  if (sessions.length >= 10) return toast(tr("已暂存 10 个会话，请先关闭一个"));
  pickSources({
    keys,
    selection,
    apply: (entries) => act("askSources", entries),
  });
}
function openGraph(key) {
  focusGraph(key);
  go("graph");
}
const model = () => w.profile || cfg.selected_api_profile;
// Serialize preferences and merge only the part that was edited. A late
// response must not overwrite the current library or replace the recipient
// object while a user is confirming which notes to send.
let settingsWrite = Promise.resolve();
function choose(changes) {
  const write = settingsWrite.then(async () => {
    const saved = await api("configure", changes);
    const values = {};
    for (const key of Object.keys(changes)) {
      if (Object.hasOwn(saved, key)) values[key] = saved[key];
      else if (key === "image_api") values[key] = {};
    }
    cfg = { ...cfg, ...values };
    document.documentElement.dataset.theme = cfg.theme;
  });
  settingsWrite = write.catch(() => {});
  return write;
}
function bindings() {
  if (w.manual || w.items.length) return;
  const map = cfg.mode_model_bindings;
  if (w.profile && !Object.hasOwn(cfg.api_profiles, w.profile)) return;
  const name = (w.length === "detailed" && map.detailed) || map[w.mode];
  w.profile =
    name && Object.hasOwn(cfg.api_profiles, name)
      ? name
      : cfg.selected_api_profile;
}
function sidebar() {
  navigation(page, sessions, w);
}
function top() {
  $("#bar").innerHTML = `${pageHeading(page)}
 <div class="grow"></div>${b("finder", "search", tr("快速打开") + "   Ctrl P", "openFinder")}<label class="model">${i("cpu")}${select("model", identity(Object.keys(cfg.api_profiles)), model())}</label>
 ${select("language", { zh: "简体中文", en: "English" }, cfg.language || "zh")}${b("theme", "palette", tr("外观"))}`;
  $("#language").onchange = async (e) => {
    await choose({ language: e.target.value });
    setLanguage(cfg.language);
    draw();
  };
  const valid = Object.hasOwn(cfg.api_profiles, model());
  const canBind =
    !w.items.length && Object.values(cfg.mode_model_bindings).some(Boolean);
  if (canBind && w.manual)
    $("#model").append(new Option(tr("恢复按模式选择"), ""));
  if (!valid) {
    const missing = new Option(
      tr("原接口已删除，请手动选择模型"),
      "",
      true,
      true,
    );
    missing.disabled = true;
    $("#model").prepend(missing);
  }
  $("#model").setAttribute("aria-label", tr("调用模型"));
  $("#model").title =
    tr(canBind && !w.manual ? "按模式选择" : "当前会话模型") +
    " · " +
    (valid
      ? cfg.api_profiles[model()].model
      : tr("原接口已删除，请手动选择模型"));
  $("#model").disabled = w.running;
  $("#model").onchange = (e) => {
    const name = e.target.value;
    const automatic = !name && canBind;
    if (!automatic && !Object.hasOwn(cfg.api_profiles, name)) return;
    w.manual = !automatic;
    w.profile = automatic ? cfg.selected_api_profile : name;
    if (automatic) bindings();
    persist(w);
    // Avoid rebuilding the composer and losing an IME composition, text
    // selection, focus or the click that immediately follows a model switch.
    top();
    icons();
    $("#model").focus({ preventScroll: true });
    const delta = automatic
      ? { manual_model: false }
      : { selected_api_profile: name, manual_model: true };
    return choose(delta);
  };
}
function draw() {
  releaseView?.();
  releaseView = null;
  persist(w);
  main.onclick = null;
  sidebar();
  top();
  main.className = page;
  if (page === "library")
    releaseView = library(main, cfg, {
      openGraph,
      go,
      changePaths,
      startFromNotes,
    });
  else if (page === "graph")
    releaseView = graphView(main, { openDocument, go, startFromNotes });
  else if (page === "study") releaseView = study(main, openDocument);
  else if (page === "console") releaseView = consoleView(main, cfg, sessions);
  else if (w.items.length)
    releaseView = conversation(main, w, { draw, saveControls, connectSave });
  else composer();
  icons();
}
function saveControls() {
  return `<label class="toggle"><input id="save" type="checkbox" ${w.save ? "checked" : ""}>${tr("自动保存完整会话")}</label>
 ${select("fmt", { md: "Markdown", txt: "TXT" }, w.fmt)}
 ${b("folder", "folder-open", "", "icon", cfg.output_dir)}<small id="writeStatus" role="status" hidden>${tr("正在写入本机…")}</small>`;
}
function syncWriteControls() {
  if (page !== "home" || !$("#writeStatus")) return;
  const busy = saving(w);
  const t = active(w);
  $("#writeStatus").hidden = !busy;
  $("#save").disabled = $("#fmt").disabled = busy;
  for (const button of main.querySelectorAll(
    '[data-act="latest"],[data-act="full"],[data-act="retrySave"],[data-act="saveSummary"],[data-act="saveBatch"]',
  )) {
    button.disabled = busy || !!t?.pending;
  }
  if (!t) return;
  const send = main.querySelector('[data-act="send"]');
  if (send) send.disabled = busy || !t.messages.length || w.running;
  for (const button of main.querySelectorAll(
    '[data-act="summary"],[data-act="illustrate"],[data-act="retry"],[data-act="resume"]',
  )) {
    button.disabled = busy || w.running;
  }
}
writeEvents.addEventListener("change", syncWriteControls);
function connectSave() {
  syncWriteControls();
  $("#fmt").setAttribute("aria-label", tr("导出格式"));
  $("#save").onchange = (e) => ((w.save = e.target.checked), persist(w));
  $("#fmt").onchange = (e) => ((w.fmt = e.target.value), persist(w));
}
function changedPrompt() {
  return (
    w.mode === "custom" &&
    !!w.prompt.trim() &&
    w.prompt !==
      (Object.hasOwn(cfg.custom_prompts, w.promptName)
        ? cfg.custom_prompts[w.promptName]
        : "")
  );
}
function confirmDraftChange(message, proceed) {
  modal(
    tr("保留当前草稿？"),
    tr(message),
    () => {
      $("dialog").close();
      proceed();
    },
    tr("放弃并切换"),
    true,
  );
  $("#back").textContent = tr("继续编辑");
  $("#back").focus();
}
function composer() {
  const example =
    w.mode === "vision"
      ? [
          tr("解释图中的电路原理"),
          tr("识别截图中的代码"),
          tr("整理图片中的知识点"),
        ]
      : w.mode === "description"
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
 <span class="grow"></span>${custom || w.mode === "vision" || w.sources.length ? "" : `<label class="toggle"><input id="batch" type="checkbox" ${w.batch ? "checked" : ""}>${tr("批量提问")}</label>`}</div>
 ${
   custom
     ? `<div class="row wrap">${select("prompts", { "": tr("临时 Prompt"), ...identity(Object.keys(cfg.custom_prompts)) }, w.promptName)}
 ${b("storePrompt", "save", tr("保存模板"))}${w.promptName ? b("removePrompt", "trash-2", "", "icon", tr("删除模板")) : ""}</div><textarea id="prompt" rows="3" placeholder="${tr("输入角色、回答方式或格式要求…")}">${esc(w.prompt)}</textarea>`
     : ""
 }
 ${w.mode === "vision" ? vision(w) : ""}
 <textarea id="draft" placeholder="${w.batch ? tr("每行一个独立问题，例如&#10;PID 控制&#10;为什么 LDO 会发热？") : w.mode === "keyword" ? tr("输入一个想了解的概念或术语…") : tr("描述你的问题，或粘贴一段需要解释的内容…")}">${esc(w.draft)}</textarea>
 ${w.batch ? `<div id="draftCount" class="row wrap"></div>` : ""}
 <div class="row wrap bottom"><div class="segment">${Object.entries(lengths)
   .map(([key, label]) =>
     b("length", "", tr(label), w.length === key ? "on" : "", tr(label), key),
   )
   .join("")}</div>
 ${w.mode === "description" && !w.batch ? b("pickSources", "book-open", w.sources.length ? tr("参考笔记") + " · " + w.sources.length : tr("引用笔记"), w.sources.length ? "soft" : "", tr("选择或编辑随问题发送的摘录")) : ""}
 <span class="grow"></span><small>Ctrl + Enter</small>${b("send", "arrow-up", w.batch ? tr("开始批量提问") : tr("发送问题"), "primary send")}</div>
 </section>
 <div class="row preferences wrap">${saveControls()}<span class="truncate" title="${esc(cfg.output_dir)}">${esc(cfg.output_dir.split(/[\\/]/).filter(Boolean).at(-1) || cfg.output_dir)}</span></div>
 <div id="quickNotes" hidden></div><div id="ideas">
 <div class="row exampleTitle">${i("lightbulb")} ${tr("试试这些主题")}</div>
 <div class="examples row wrap">${example.map((t) => b("example", "", t, "", t, t)).join("")}</div>
 </div></div>`;
  connectSave();
  continueReading(cfg.home_recent !== false, openDocument);
  releaseView = suggestions(
    w.mode === "keyword" && !w.batch && cfg.local_suggestions !== false,
    openDocument,
    searchNotes,
  );
  draftCount(w);
  $("#draft").oninput = (e) => {
    w.draft = e.target.value;
    draftCount(w);
  };
  if (custom) {
    $("#prompt").oninput = (e) => (w.prompt = e.target.value);
    $("#prompts").onchange = (e) => {
      const next = e.target.value;
      const use = () => {
        w.promptName = next;
        w.prompt = cfg.custom_prompts[next] || "";
        draw();
        $("#prompt").focus();
      };
      if (!changedPrompt()) return use();
      e.target.value = Object.hasOwn(cfg.custom_prompts, w.promptName)
        ? w.promptName
        : "";
      confirmDraftChange("切换模板会替换尚未保存的提示词。", use);
    };
  } else if (w.mode === "vision") {
    bindQuality(w, persist);
    $("#upload").onchange = (e) => attach(e.target.files[0]);
  } else if ($("#batch"))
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
    if (!sessions.includes(target)) return;
    target.image = data;
    persist(target);
    if (w === target && page === "home") {
      const draft = $("#draft");
      const focused = draft === document.activeElement;
      const { selectionStart, selectionEnd, scrollTop } = draft;
      draw();
      const next = $("#draft");
      if (focused) next.focus({ preventScroll: true });
      next.setSelectionRange(selectionStart, selectionEnd);
      next.scrollTop = scrollTop;
    }
  } catch (error) {
    if (loadingImages.get(target) === job && sessions.includes(target))
      toast(error.message);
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
function notify(s, part = false, changed = null, reset = false) {
  if (!part) persist(s);
  if (part) {
    if (s === w && page === "home" && changed === active(s))
      partial(changed, s.sources, reset);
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
    paintBatch(w, changed);
    return;
  }
  if (s === w && page === "home") draw();
  else {
    if (s === w && $("#model")) $("#model").disabled = !!w.running;
    sidebar();
  }
}
function send(
  summary = false,
  confirmed = false,
  review = false,
  regenerate = false,
) {
  if (saving(w)) return toast(tr("正在保存，请稍候"));
  if (w.running) return toast(tr("当前会话正在生成"));
  if (!Object.hasOwn(cfg.api_profiles, model()))
    return toast(tr("原接口已删除，请手动选择模型"));
  w.profile = model();
  const profile = cfg.api_profiles[model()];
  const stream = profile.stream;
  const current = w,
    name = model();
  const authorized = () =>
    confirmed ||
    authorizeSources(current, name, profile, summary, () => {
      if (
        w !== current ||
        model() !== name ||
        cfg.api_profiles[name] !== profile
      )
        throw Error(tr("接收模型有变化，请重新确认。"));
      return send(summary, true, review, regenerate);
    });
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
    if (!authorized()) return;
    const questions = w.batch ? splitQuestions(w.draft) : [w.draft.trim()];
    if (!questions.length) return toast(tr("请输入问题"));
    const begin = (selected = null) => {
      if (
        w !== current ||
        w.running ||
        w.items.length ||
        model() !== name ||
        cfg.api_profiles[name] !== profile
      )
        throw Error(tr("接收模型有变化，请重新确认。"));
      w.items = questions.map(thread);
      const items = selected
        ? w.items.filter((_, j) => selected.has(j))
        : w.items;
      w.index = w.items.indexOf(items[0]);
      execute(w, items, name, notify, false, stream);
    };
    if (
      w.batch &&
      (review ||
        questions.length >= 10 ||
        new Set(questions).size !== questions.length)
    )
      return previewBatch(w, questions, name + " · " + profile.model, begin);
    return begin();
  }
  const t = active(w);
  if (summary && !t.messages.length) return;
  if (summary && t.summary && !t.summaryFile)
    return toast(tr("上次总结还未保存，请先重新保存总结"));
  if (
    summary &&
    !regenerate &&
    t.summary &&
    t.summaryFile &&
    t.summaryTurns === t.messages.length
  ) {
    modal(
      tr("当前问答已有总结"),
      `<p>${tr("问答没有变化。重新总结会再次调用模型并生成新文件。")}</p>
       <button type="button" class="soft" id="existingSummary">${i("file-text")}${esc(tr("打开总结"))}</button>`,
      () => {
        if (w === current && active(w) === t) {
          $("dialog").close();
          send(true, false, false, true);
        }
      },
      tr("重新总结"),
    );
    $("#existingSummary").onclick = () => {
      $("dialog").close();
      openDocument(t.summaryFile);
    };
    return;
  }
  if (!summary && t.messages.length && !t.draft.trim())
    return $("#follow").focus();
  if (!authorized()) return;
  return execute(w, [t], model(), notify, summary, stream);
}
function showQuestion(index) {
  if (!w.items[index]) return;
  w.index = index;
  draw();
}
function resumeQuestions(items) {
  if (!items.length || w.running) return;
  if (saving(w)) return toast(tr("正在保存，请稍候"));
  if (!Object.hasOwn(cfg.api_profiles, model()))
    return toast(tr("原接口已删除，请手动选择模型"));
  w.index = w.items.indexOf(items[0]);
  return execute(
    w,
    items,
    model(),
    notify,
    false,
    cfg.api_profiles[model()].stream,
  );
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
function browseArchives(query = "") {
  return archives(
    () => sessions.length < 10,
    (record, term) => {
      persist(w);
      w = restoreSession(record, cfg);
      const hit = term && searchChats([w], term, 1)[0];
      if (hit && w.items[hit.index]) w.index = hit.index;
      sessions.unshift(w);
      go("home");
      if (hit)
        requestAnimationFrame(() => {
          if (w === hit.chat && page === "home") revealChat(hit, term);
        });
    },
    query,
  );
}
async function act(a, v) {
  if (a === "sidebar") return toggleSidebar();
  if (["home", "library", "graph", "study", "console"].includes(a))
    return go(a);
  if (a === "archiveChats") return browseArchives();
  if (a === "findChat")
    return findChat(
      [w, ...sessions.filter((s) => s !== w)],
      (hit, term) => {
        persist(w);
        w = hit.chat;
        if (w.items[hit.index]) w.index = hit.index;
        page = "home";
        draw();
        requestAnimationFrame(() => {
          if (w === hit.chat && page === "home") revealChat(hit, term);
        });
      },
      browseArchives,
    );
  if (a === "renameChat")
    return renameChat(v === "" || v == null ? w : sessions[v], async (chat) => {
      await persist(chat);
      sidebar();
    });
  if (a === "branch" && page === "home") {
    if (sessions.length >= 10)
      return toast(tr("已暂存 10 个会话，请先关闭一个"));
    return forkChat(w, Number(v), (child) => {
      persist(w);
      w = child;
      sessions.unshift(w);
      draw();
      requestAnimationFrame(() => $("#follow,#draft")?.focus());
    });
  }
  if (a === "finder") return findNote(openDocument, searchNotes);
  if (a === "help") return help();
  if (a === "settings")
    return settings(
      cfg,
      async (delta, activate) => {
        if (sessions.some((s) => s.running))
          throw Error(tr("有会话正在生成，请完成后再更改接口配置"));
        const names = new Map(
          Object.entries(delta.api_profiles).map(([key, p]) => [
            p.original || key,
            key,
          ]),
        );
        const changed = !!activate;
        await choose({
          ...delta,
          manual_model: !!(changed || cfg.manual_model),
        });
        for (const session of sessions) {
          if (session.profile) {
            const original = session.profile;
            session.profile = names.get(original) || original;
            const edited = delta.api_profiles[session.profile];
            // A replaced key may select a different account at the same URL.
            if (
              !edited ||
              Object.hasOwn(edited, "api_key") ||
              edited.original !== original
            )
              forgetRecipient(session);
          }
          if (session === w && changed) {
            session.profile = delta.selected_api_profile;
            session.manual = true;
          }
          persist(session);
        }
        if (Object.hasOwn(cfg.api_profiles, model())) bindings();
        draw();
      },
      model(),
    );
  if (a === "directory") return api("directory", false);
  if (a === "backup")
    return backupDialog(cfg.output_dir, (ticket) =>
      act("restoredFolder", ticket),
    );
  if (a === "folder" || a === "restoredFolder") {
    if (sessions.some(saving)) {
      toast(tr("正在保存，请稍候"));
      return false;
    }
    if (sessions.some((s) => s.running)) {
      toast(tr("请等生成完成后切换保存位置"));
      return false;
    }
    await settingsWrite;
    await flushPins(sessions);
    const next =
      a === "restoredFolder"
        ? await api("backup", "switch", v)
        : await api("directory", true);
    if (cfg.output_dir === next.output_dir) return;
    cfg = next;
    for (const s of sessions) {
      for (const source of s.sources) source.key = "";
      forgetRecipient(s);
      for (const t of s.items) {
        t.file = "";
        t.summaryFile = "";
        t.autoFile = "";
        t.savedFile = "";
      }
      persist(s);
    }
    resetLibrary();
    resetGraph();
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
          await removePin(s);
          draw();
        },
        tr("确认"),
        true,
      );
    return modal(
      tr("常驻会话"),
      tr(
        "此会话的草稿、图片、引用摘录和问答将以明文保存在本机，下次启动自动恢复。",
      ),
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
  if (a === "new" || a === "askKeyword" || a === "askSources") {
    persist(w);
    if (sessions.length >= 10)
      return toast(tr("已暂存 10 个会话，请先关闭一个"));
    w = Object.assign(workspace(), {
      profile: model(),
      manual: !!w.manual,
      fmt: w.fmt,
      length: w.length,
      mode:
        a === "askKeyword"
          ? "keyword"
          : a === "askSources"
            ? "description"
            : w.mode,
      sources: a === "askSources" ? v : [],
      draft: a === "askKeyword" ? v : "",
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
    if (saving(s)) return toast(tr("正在保存，请稍候"));
    if (s.pinned)
      return closePinned(
        s,
        async () => {
          await persist(s);
          s.pinned = false;
          try {
            await api("chat_archive", "store", s.uid);
          } catch (err) {
            s.pinned = true;
            throw err;
          }
          forgetPin(s.uid);
          close(s);
          toast(tr("已归档，可从侧栏恢复"));
        },
        async () => {
          await removePin(s);
          close(s);
        },
      );
    return s.items.length || hasUnsavedChat(s, cfg.custom_prompts)
      ? modal(
          tr("关闭会话"),
          tr("未保存的内容将随会话关闭而清除。"),
          () => close(s),
          tr("确认关闭"),
          true,
        )
      : close(s);
  }
  if (page !== "home") return;
  if (a === "reviewSources" && w.sources.length)
    return reviewSources(w.sources, Number(v), openDocument);
  if (
    a === "pickSources" &&
    !w.items.length &&
    !w.batch &&
    w.mode === "description"
  ) {
    const current = w;
    return pickSources({
      existing: w.sources,
      apply: (items) => {
        current.sources = items;
        draw();
        $("#draft")?.focus();
      },
    });
  }
  if (a === "mode" || a === "length") {
    if (a === "mode" && w.sources.length && v !== w.mode)
      return toast(tr("请先移除参考笔记，或新建会话。"));
    const change = () => {
      if (a === "mode" && v !== w.mode) {
        if (w.mode === "vision") {
          loadingImages.delete(w);
          w.image = "";
          w.compress = false;
        }
        if (changedPrompt()) {
          w.prompt = cfg.custom_prompts[w.promptName] || "";
        }
      }
      w[a] = v;
      if (["custom", "vision"].includes(w.mode)) w.batch = false;
      bindings();
      const draft = $("#draft");
      const { selectionStart, selectionEnd, scrollTop } = draft;
      draw();
      const next = $("#draft");
      next.focus();
      next.setSelectionRange(selectionStart, selectionEnd);
      next.scrollTop = scrollTop;
    };
    if (a === "mode" && v !== w.mode) {
      if (w.mode === "vision" && (w.image || loadingImages.has(w)))
        return confirmDraftChange(
          "切换模式会移除这张图片，问题文字将保留。",
          change,
        );
      if (changedPrompt())
        return confirmDraftChange(
          "切换模式会丢弃尚未保存的提示词，问题文字将保留。",
          change,
        );
    }
    return change();
  }
  if (a === "example") {
    const draft = $("#draft");
    const append = w.batch && draft.value.length;
    replaceRange(
      draft,
      append ? draft.value.length : 0,
      draft.value.length,
      append && !draft.value.endsWith("\n") ? "\n" + v : v,
    );
    persist(w);
    return;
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
  if (a === "editFailed") return editFailed(w, draw);
  if (a === "dedup" && w.batch && !w.items.length) {
    const draft = $("#draft");
    replaceRange(
      draft,
      0,
      draft.value.length,
      [...new Set(splitQuestions(w.draft))].join("\n"),
    );
    persist(w);
    return;
  }
  if (w.batch) {
    if (a === "previewBatch" && !w.items.length)
      return send(false, false, true);
    if (a === "blockedQuestion" && w.blocked)
      return showQuestion(w.items.indexOf(w.blocked));
    if (a === "batchQueue")
      return queueDialog(w, showQuestion, resumeQuestions);
    if (a === "pendingQuestion") return showQuestion(Number(v));
    if (a === "previousQuestion") return showQuestion(w.index - 1);
    if (a === "nextQuestion") return showQuestion(w.index + 1);
    if (a === "pauseBatch" && w.running && w.remaining) {
      w.pause = !w.pause;
      updateBatch(w);
      return;
    }
  }
  if (a === "stop") {
    if (w.stop || !w.running) return;
    w.stop = true;
    const id = w.request;
    const stopping = id ? api("cancel", id) : null;
    draw();
    if (stopping) await stopping;
    return;
  }
  if (a === "send" || a === "summary" || a === "retry")
    return send(
      a === "summary" || (a === "retry" && active(w)?.retryKind === "AI总结"),
    );
  if (a === "resume" && w.batch && !w.running)
    return resumeQuestions(w.items.filter((t) => !t.messages.length));
  if (a === "readSaved" && v) return openDocument(v);
  if (a === "copyPart") return copy(active(w).interrupted);
  if (a === "viewImage" && w.image)
    return viewImage(
      w.image,
      tr(w.items.length ? "查看发送的图片" : "查看原图"),
    );
  if (a === "removeImage" && !w.items.length) {
    loadingImages.delete(w);
    w.image = "";
    draw();
    $("#draft").focus();
    return;
  }
  if (a === "viewGraphic") return viewImage(active(w).graphic.image);
  if (a === "saveBatch" && !w.running) {
    const current = w;
    return batchExport(current, (item) => {
      persist(current);
      if (w === current && page === "home" && active(w) === item)
        refreshFiles(item);
    });
  }
  if (a === "latest" || a === "full" || a === "retrySave") {
    if (active(w)?.pending) return toast(tr("当前会话正在生成"));
    const current = w,
      t = active(w);
    if (saving(current)) return toast(tr("正在保存，请稍候"));
    if (a === "retrySave") await exportItem(current, t, "full", true);
    else await exportItem(current, t, a);
    persist(current);
    if (page === "home" && active(w) === t) refreshFiles(t);
    return;
  }
  if (a === "saveSummary") {
    const current = w,
      t = active(current);
    if (saving(current) || t.pending) return toast(tr("正在保存，请稍候"));
    await saveSummary(t, current);
    persist(current);
    if (active(w) === t && page === "home") draw();
  }
  if (a === "copy") return copy(active(w).messages[v].content);
}
document.onclick = (e) => {
  const button = e.target.closest("[data-act]");
  if (button && !button.closest("dialog"))
    act(button.dataset.act, button.dataset.val);
};
$("#side").oncontextmenu = (e) => {
  const row = e.target.closest("[data-act=session]");
  if (!row || $("dialog").open) return;
  e.preventDefault();
  act("renameChat", row.dataset.val);
};
document.onkeydown = (e) => {
  if ($("dialog").open || e.isComposing) return;
  if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
    e.preventDefault();
    if (!e.repeat) toggleSidebar();
    return;
  }
  if (e.ctrlKey && !e.altKey && !e.shiftKey && /^[0-9]$/.test(e.key)) {
    e.preventDefault();
    const idx = (Number(e.key) || 10) - 1;
    if (!e.repeat && sessions[idx]) act("session", String(idx));
    return;
  }
  if (e.key === "F2" && page === "home" && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    return act("renameChat");
  }
  if (
    e.ctrlKey &&
    (e.shiftKey || (page === "home" && w.items.length)) &&
    e.key.toLowerCase() === "f"
  ) {
    e.preventDefault();
    return act("findChat");
  }
  if (e.key === "F1") {
    e.preventDefault();
    return help();
  }
  if (page === "library") {
    if (
      e.altKey &&
      !e.ctrlKey &&
      !e.target.matches("input,textarea") &&
      ["ArrowLeft", "ArrowRight"].includes(e.key)
    ) {
      e.preventDefault();
      $(
        e.key === "ArrowLeft" ? "[data-act=prevDoc]" : "[data-act=nextDoc]",
      )?.click();
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      const trigger = $("[data-act=findInNote]");
      if (trigger) trigger.click();
      else $("#search")?.select();
      return;
    }
  }
  if (!e.ctrlKey) return;
  if (e.key === "Enter" && page === "home") {
    e.preventDefault();
    if (e.repeat || e.altKey || w.running) return;
    if (
      w.items.length &&
      (!active(w)?.messages.length || !$("#follow") || $("#follow").disabled)
    )
      return;
    send(false, false, w.batch && !w.items.length);
  }
  if (e.key === "n") {
    e.preventDefault();
    act("new");
  }
  if (e.key.toLowerCase() === "p") {
    e.preventDefault();
    act("finder");
    return;
  }
  if (e.key === "k") {
    e.preventDefault();
    searchNotes();
  }
  if (e.key === "g") {
    e.preventDefault();
    go("graph");
    $("#mapSearch")?.focus();
  }
};
setInterval(() => {
  if ($("#elapsed"))
    $("#elapsed").textContent =
      Math.floor((Date.now() - active(w).start) / 1000) + tr(" 秒");
}, 500);
let draftTimer;
async function removePin(session) {
  session.pinned = false;
  try {
    await deletePin(session.uid);
  } catch (err) {
    session.pinned = true;
    throw err;
  }
}
window.prepareExit = async (all = false) => {
  const dialog = $("dialog");
  const writing = () =>
    sessions.some(saving) ||
    (dialog.open && dialog.querySelector("form")?.inert);
  // Give in-flight local writes a short grace period on a native close.
  // Never tear down a half-written export or an import dialog.
  if (all && writing()) {
    toast(tr("正在保存，请稍候"));
    const deadline = performance.now() + 2000;
    while (writing() && performance.now() < deadline)
      await new Promise((done) => setTimeout(done, 60));
  }
  if (writing()) return "saving";
  clearTimeout(draftTimer);
  const status = [];
  try {
    await Promise.all([flushPins(sessions), settingsWrite, flushNavigation()]);
  } catch {
    status.push("failed");
  }
  if (writing()) return "saving";
  if (dialog.open && dialog.hasUnsavedChanges?.()) status.push("editing");
  if (sessions.some((s) => s.running)) status.push("busy");
  if (needsExitWarning(sessions, cfg)) status.push("temporary");
  return (all ? status.join("|") : status[0]) || "ready";
};
document.addEventListener("input", (e) => {
  if (["draft", "follow", "prompt"].includes(e.target.id) && w.pinned) {
    const target = w;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => persist(target), 300);
  }
});
window.onunhandledrejection = (e) =>
  toast(e.reason?.message || String(e.reason));
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  if (
    !$("dialog").open &&
    page === "home" &&
    w.mode === "vision" &&
    !w.items.length &&
    e.dataTransfer.files[0]
  )
    attach(e.dataTransfer.files[0]);
});
async function boot() {
  cfg = await api("config");
  configureNavigation(cfg);
  document.documentElement.dataset.theme = cfg.theme;
  setLanguage(cfg.language);
  wallpaper(await api("wallpaper", null), cfg);
  w.promptName = cfg.selected_custom_prompt || "";
  w.prompt = cfg.custom_prompts[w.promptName] || "";
  const pins = await api("pins");
  if (pins.length) {
    sessions = pins.map((p) => restoreSession(p, cfg));
    w = sessions[0];
  }
  for (const session of sessions) {
    session.profile ||= active(session)?.profile || cfg.selected_api_profile;
    session.manual ??= !!cfg.manual_model;
  }
  bindings();
  draw();
  document.body.dataset.ready = "true";
  if (window.pywebview.api.warnings) {
    const warnings = await api("warnings");
    if (warnings?.length)
      modal(
        tr("部分数据未载入"),
        warnings.map((text) => "<p>" + esc(tr(text)) + "</p>").join(""),
        () => {},
        tr("知道了"),
      );
  }
}
function start() {
  boot().catch((err) => {
    main.innerHTML =
      '<section class="empty"><h2>' +
      tr("启动未完成") +
      "</h2><p>" +
      esc(err.message) +
      '</p><button type="button" class="soft" id="retryBoot">' +
      tr("重新尝试") +
      "</button></section>";
    $("#retryBoot").onclick = () => location.reload();
  });
}
if (window.pywebview?.api) start();
else window.addEventListener("pywebviewready", start, { once: true });
