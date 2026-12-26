import { tr } from "./lang";
import {
  $,
  i,
  icons,
  esc,
  button as b,
  select,
  input,
  identity,
  modal,
  toast,
  field,
} from "./view";
import "./settings.css";
import { modelCatalog } from "./modelCatalog";
import { inspectAddress, readTimeout } from "./endpoint";
export function settings(cfg, save, current = cfg.selected_api_profile) {
  const profiles = structuredClone(cfg.api_profiles);
  const removed = [];
  let closeCatalog = null,
    dirty = false;
  const bindings = { ...cfg.mode_model_bindings };
  const keys = {
    keyword: tr("关键词"),
    description: tr("描述问题"),
    vision: tr("识图"),
    custom: tr("自定义"),
    detailed: tr("详细优先"),
  };
  let name = Object.hasOwn(profiles, current)
    ? current
    : cfg.selected_api_profile;
  let active = Object.hasOwn(profiles, current) ? current : "";
  let preferred = cfg.selected_api_profile,
    explicit = false;
  const img = cfg.image_api || {};
  const vars = Object.keys(profiles);
  for (const k of vars) profiles[k].original = k;
  modal(
    tr("模型管理"),
    `<div class="settingsTabs row" role="group" aria-label="${tr("模型管理")}">
    ${b("prefTab", "cpu", tr("接口配置"), "on", "", "chat")}
    ${b("prefTab", "sliders-horizontal", tr("默认模型"), "", "", "modes")}
    ${b("prefTab", "image", tr("生图"), "", "", "images")}
    ${b("prefTab", "settings", tr("密钥保护"), "", "", "safety")}
  </div>
 <section data-pref="chat"><div class="row"><div class="grow" id="selector"></div><button type="button" id="useProfile"></button><button id="add" type="button">${i("plus")}${tr("新建接口")}</button><button id="remove" type="button" class="red">${tr("删除")}</button></div>
 <div class="row" id="removedProfile" hidden><small class="truncate grow"></small>${b("recoverProfile", "undo-2", tr("撤销删除"))}</div>
 <div id="editor"></div></section>
 <section data-pref="modes" hidden><h4>${tr("默认模型")} <small>${tr("详细回答绑定优先于提问模式")}</small></h4><div id="bind" class="grid"></div><small>${tr("手动选择的模型优先。新会话可从顶部模型列表恢复按模式选择。")}</small></section>
 <section data-pref="images" hidden><h4>${tr("独立生图接口")}</h4><small>POST /images/generations</small>
 <div class="grid">${field(tr("API 地址"), input("imgBase", img.base_url, "https://api.example.com/v1"))}${field(tr("生图模型"), input("imgModel", img.model))}</div>
 ${field("API Key", input("imgKey", "", img.key_locked ? tr("无法读取，请重新输入") : img.has_key ? tr("已保存，留空保留原密钥") : "", "password"))}<label><input type="checkbox" id="imgClear"> ${tr("清除已存密钥")}</label></section>
 <section data-pref="safety" hidden>
   <label class="toggle"><input type="checkbox" id="protectKeys" ${cfg.protect_keys ? "checked" : ""}> <strong>${tr("使用 Windows 账户保护本机 API 密钥")}</strong></label>
   <p class="keyNotice">${tr("保存后，所有问答和生图接口的密钥均由 Windows DPAPI 保护。更换电脑或账户后可能需要重新填写。")}</p>
   <small>${tr("密钥保护不包含常驻会话、笔记或之前的备份。请妥善保留原始密钥。")}</small>
   <div id="keyNotice"></div>
 </section>
 <section id="modelCatalog" hidden></section>
 <div class="row wrap discard" id="settingsDiscard" hidden>
    <strong class="grow">${tr("放弃尚未保存的编辑？")}</strong>
    ${b("staySettings", "", tr("继续编辑"))}${b("discardSettings", "", tr("放弃更改"), "danger")}
 </div>`,
    async () => {
      if (closeCatalog) return false;
      try {
        commit();
      } catch (err) {
        tab("chat");
        throw err;
      }
      if (
        cfg.protect_keys &&
        !$("#protectKeys").checked &&
        !$("#plainConsent")?.checked
      ) {
        tab("safety");
        throw Error(tr("请确认是否使用明文保存密钥"));
      }
      await save(
        {
          protect_keys: $("#protectKeys").checked,
          image_api: {
            base_url: $("#imgBase").value.trim(),
            model: $("#imgModel").value.trim(),
            ...($("#imgKey").value || $("#imgClear").checked
              ? {
                  api_key: $("#imgClear").checked
                    ? ""
                    : $("#imgKey").value.trim(),
                }
              : {}),
          },
          selected_api_profile: explicit
            ? active
            : preferred || Object.keys(profiles)[0],
          api_profiles: Object.fromEntries(
            Object.entries(profiles).map(([key, p]) => {
              const { keyAddress, ...item } = p;
              return [key, item];
            }),
          ),
          mode_model_bindings: bindings,
        },
        explicit ? active : "",
      );
      toast(tr("设置已保存"));
    },
    tr("保存全部设置"),
  );
  const dialog = $("dialog"),
    notice = $("#settingsDiscard");
  const changed = () => dirty;
  const ac = new AbortController(),
    options = { signal: ac.signal };
  const mark = () => {
    dirty = true;
    notice.hidden = true;
  };
  dialog.hasUnsavedChanges = changed;
  dialog.addEventListener(
    "input",
    (e) => {
      if (!["profile", "filterModels", "plainConsent"].includes(e.target.id))
        mark();
    },
    options,
  );
  function cancel(e) {
    e.preventDefault();
    if (dialog.querySelector("form").inert) return;
    if (closeCatalog) return closeCatalog();
    if (!dirty) return dialog.close();
    notice.hidden = false;
    notice.querySelector("button").focus();
  }
  $("#back").onclick = $("#cancel").onclick = cancel;
  dialog.addEventListener("cancel", cancel, options);
  dialog.addEventListener(
    "close",
    () => {
      ac.abort();
      if (dialog.hasUnsavedChanges === changed) delete dialog.hasUnsavedChanges;
      closeCatalog?.();
    },
    { once: true },
  );
  $('[data-act="staySettings"]').onclick = () => {
    notice.hidden = true;
    dialog.scrollTop = 0;
  };
  $('[data-act="discardSettings"]').onclick = () => dialog.close();
  function tab(name) {
    for (const el of document.querySelectorAll("dialog [data-pref]"))
      el.hidden = el.dataset.pref !== name;
    for (const btn of document.querySelectorAll(".settingsTabs button")) {
      const active = btn.dataset.val === name;
      btn.classList.toggle("on", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    $("dialog").scrollTop = 0;
    $("#dialog-error").textContent = "";
  }
  $(".settingsTabs").onclick = (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    if (btn.dataset.val !== "chat" && !$('[data-pref="chat"]').hidden) {
      try {
        commit();
        show();
      } catch (error) {
        $("#dialog-error").textContent = error.message;
        return;
      }
    }
    tab(btn.dataset.val);
  };
  const policy = () => {
    $("#keyNotice").innerHTML = $("#protectKeys").checked
      ? `<small class="green">${tr("保存全部设置后启用保护")}</small>`
      : cfg.protect_keys
        ? `<label class="toggle red"><input type="checkbox" id="plainConsent">${tr("确认关闭保护，改用明文保存密钥")}</label>`
        : `<small>${tr("当前密钥以明文保存在本机配置中。")}</small>`;
  };
  $("#imgClear").onchange = (e) => ($("#imgKey").disabled = e.target.checked);
  $("#imgBase").oninput = () => clearTypedKey($("#imgKey"));
  function clearTypedKey(field) {
    if (!field.value) return;
    field.value = "";
    $("#dialog-error").textContent = tr("接口地址已改动，请重新填写密钥。");
  }
  $("#protectKeys").onchange = policy;
  policy();
  tab("chat");
  function commit() {
    const next = $("#profileName").value.trim();
    if (
      !next ||
      next === "__proto__" ||
      (next !== name && Object.hasOwn(profiles, next))
    )
      throw Error(tr("请填写唯一的配置名称"));
    const p = profiles[name];
    p.base_url = $("#base").value.trim().replace(/\/+$/, "");
    p.model = $("#modelName").value.trim();
    p.provider = $("#provider").value;
    p.api_format = $("#apiFormat").value;
    p.vision_responses =
      p.api_format === "chat" && $("#visionResponses").checked;
    p.stream_usage = $("#streamUsage").checked;
    p.stream = $("#stream").checked;
    p.no_retry = $("#noRetry").checked;
    const timeout = readTimeout($("#requestTimeout").value);
    if (Number.isNaN(timeout))
      throw Error(tr("超时时间请设为 10 到 1800 秒之间的整数"));
    if (timeout == null) delete p.timeout;
    else p.timeout = timeout;
    const inspection = inspectAddress(
      p.base_url,
      p.api_format,
      p.vision_responses,
    );
    if (inspection.error) throw Error(tr(inspection.error));
    if ($("#secret").value || $("#clearKey").checked) {
      p.api_key = $("#clearKey").checked ? "" : $("#secret").value.trim();
      p.has_key = !!p.api_key;
      p.key_locked = false;
      if (p.api_key) p.keyAddress = p.base_url;
    }
    if (p.api_key && p.keyAddress && p.base_url !== p.keyAddress)
      throw Error(tr("地址已改变，请重新填写该接口的密钥"));
    if (next !== name) {
      profiles[next] = p;
      delete profiles[name];
      for (const k in bindings) if (bindings[k] === name) bindings[k] = next;
      if (active === name) active = next;
      if (preferred === name) preferred = next;
      name = next;
    }
  }
  function show() {
    const selected = active === name;
    const use = $("#useProfile");
    use.className = selected ? "activeProfile" : "soft";
    use.textContent = tr(selected ? "当前模型" : "设为当前");
    use.disabled = selected;
    $("#dialog-error").textContent = "";
    const p = profiles[name];
    const format =
      p.api_format ||
      (!p.vision_responses && /\/responses\/?$/.test(p.base_url)
        ? "responses"
        : "chat");
    const providers = identity(Object.keys(cfg.presets));
    $("#selector").innerHTML = select(
      "profile",
      identity(Object.keys(profiles)),
      name,
    );
    $("#editor").innerHTML = `<div class="grid">
 ${field(tr("配置名称"), input("profileName", name))}${field(tr("服务商预设"), select("provider", providers, p.provider || "其他兼容接口"))}
 ${field(tr("API 地址"), input("base", p.base_url))}<div class="field"><label for="modelName">${tr("模型名称")}</label><div class="modelInput row">${input("modelName", p.model)}${b("catalog", "list", tr("模型列表"), "soft", tr("读取模型列表"))}</div></div>
 ${field(tr("请求格式"), select("apiFormat", { chat: "Chat Completions", responses: "Responses API" }, format))}
 ${field("API Key", input("secret", "", p.key_locked ? tr("无法读取，请重新输入") : p.api_key || p.has_key ? tr("已保存，留空保留原密钥") : tr("本地接口可留空"), "password"))}</div>
 <small class="endpoint"></small>
 <small id="addressWarning" role="status" hidden></small>
 <div class="timeoutRow row wrap"><label class="row">${tr("超时秒数")}<input type="text" id="requestTimeout" autocomplete="off" inputmode="numeric" maxlength="5" value="${esc(p.timeout ?? "")}" placeholder="${tr("默认")}"></label><small>${tr("每次连接或读取等待。默认文字 120 秒，识图 300 秒。")}</small></div>
 <div class="profileOptions">
  <label class="toggle"><input id="stream" type="checkbox" ${p.stream ? "checked" : ""}> ${tr("流式显示")}</label>
  <label class="toggle"><input id="noRetry" type="checkbox" ${p.no_retry ? "checked" : ""}> ${tr("禁用自动重试")}</label>
  <label class="toggle"><input id="clearKey" type="checkbox"> ${tr("清除已存密钥")}</label>
  <label class="toggle"><input id="streamUsage" type="checkbox" ${p.stream_usage ? "checked" : ""}> ${tr("请求流式 Token 统计")}</label>
  <label class="toggle"><input id="visionResponses" type="checkbox" ${p.vision_responses ? "checked" : ""}> ${tr("识图使用 Responses API（非流式）")}</label>
 </div>
 <small class="policySummary">${tr(cfg.protect_keys ? "Windows 密钥保护已开启" : "当前密钥以明文保存在本机配置中。")}</small>`;
    $("#bind").innerHTML = Object.entries(keys)
      .map(([k, label]) =>
        field(
          label,
          select(
            k,
            { "": tr("跟随当前"), ...identity(Object.keys(profiles)) },
            bindings[k],
          ),
        ),
      )
      .join("");
    for (const k in keys)
      $("#" + k).onchange = (e) => (bindings[k] = e.target.value);
    $('[data-act="catalog"]').onclick = () => {
      try {
        $("#dialog-error").textContent = "";
        closeCatalog = modelCatalog(
          $("#modelCatalog"),
          p,
          cfg.api_profiles[p.original],
          () => {
            closeCatalog = null;
            if (dialog.open) $('[data-act="catalog"]')?.focus();
          },
        );
      } catch (err) {
        $("#dialog-error").textContent = tr(err.message);
      }
    };
    const endpoint = () => {
      const raw = $("#base").value.trim().replace(/\/+$/, "");
      const responses = $("#apiFormat").value === "responses";
      const visionOnly = !responses && $("#visionResponses").checked;
      $("#visionResponses").parentElement.hidden = responses;
      $("#streamUsage").parentElement.hidden =
        responses || !$("#stream").checked;
      const check = inspectAddress(raw, $("#apiFormat").value, visionOnly);
      const warning = $("#addressWarning");
      const empty = !raw || check.error;
      warning.hidden = !raw || !(check.error || check.warnings?.length);
      warning.textContent = check.error
        ? tr(check.error)
        : check.warnings.map(tr).join(" ");
      $(".endpoint").hidden = !!empty;
      $(".endpoint").textContent = empty
        ? ""
        : tr("请求地址  ") +
          check.url +
          (check.vision ? "\n" + tr("识图") + "  " + check.vision : "");
    };
    $("#stream").onchange =
      $("#visionResponses").onchange =
      $("#apiFormat").onchange =
        endpoint;
    $("#base").oninput = () => {
      clearTypedKey($("#secret"));
      const raw = $("#base").value.trim().replace(/\/+$/, "");
      if (raw.endsWith("/responses")) $("#apiFormat").value = "responses";
      if (raw.endsWith("/chat/completions")) $("#apiFormat").value = "chat";
      endpoint();
    };
    $("#clearKey").onchange = (e) => ($("#secret").disabled = e.target.checked);
    endpoint();
    $("#provider").onchange = (e) => {
      const preset = cfg.presets[e.target.value];
      $("#base").value = preset.base_url;
      $("#modelName").value = preset.model;
      $("#base").oninput();
    };
    $("#profile").onchange = (e) => {
      try {
        commit();
        name = e.target.value;
        show();
      } catch (err) {
        e.target.value = name;
        $("#dialog-error").textContent = err.message;
      }
    };
    $("#remove").disabled = Object.keys(profiles).length === 1;
    const entry = removed.at(-1);
    $("#removedProfile").hidden = !entry;
    if (entry) {
      const caption = $("#removedProfile small");
      caption.textContent = tr("保存后删除") + " · " + entry.name;
      caption.title = entry.name;
    }
    icons();
  }
  $("#add").onclick = () => {
    try {
      commit();
    } catch (err) {
      $("#dialog-error").textContent = err.message;
      return;
    }
    mark();
    name = tr("新接口");
    while (Object.hasOwn(profiles, name)) name += " +";
    profiles[name] = { ...cfg.presets.OpenAI, api_key: "", provider: "OpenAI" };
    show();
  };
  $("#useProfile").onclick = () => {
    try {
      commit();
    } catch (error) {
      $("#dialog-error").textContent = error.message;
      return;
    }
    mark();
    active = name;
    explicit = true;
    show();
  };
  $("#remove").onclick = () => {
    mark();
    // A deletion is provisional until Save. Keep the original identity so
    // Undo restores bindings and protected credentials without reading them.
    removed.push({
      name,
      profile: profiles[name],
      active: active === name,
      preferred: preferred === name,
      explicit,
      modes: Object.keys(bindings).filter((k) => bindings[k] === name),
    });
    if (active === name) {
      active = "";
      explicit = false;
    }
    if (preferred === name) preferred = "";
    delete profiles[name];
    for (const k in bindings) if (bindings[k] === name) bindings[k] = "";
    name = Object.keys(profiles)[0];
    show();
  };
  $('[data-act="recoverProfile"]').onclick = () => {
    try {
      const item = removed.at(-1);
      if (!item) return;
      commit();
      if (Object.hasOwn(profiles, item.name))
        throw Error(tr("已有同名配置，请先重命名。"));
      removed.pop();
      profiles[item.name] = item.profile;
      if (item.active && !active) {
        active = item.name;
        explicit = item.explicit;
      }
      if (item.preferred && !preferred) preferred = item.name;
      for (const mode of item.modes)
        if (!bindings[mode]) bindings[mode] = item.name;
      name = item.name;
      show();
    } catch (error) {
      $("#dialog-error").textContent = error.message;
    }
  };
  show();
}
