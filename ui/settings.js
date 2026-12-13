import { tr, english } from "./lang";
import {
  api,
  $,
  i,
  esc,
  button as b,
  select,
  input,
  identity,
  modal,
  toast,
  icons,
  num,
  field,
} from "./view";
export function settings(cfg, save) {
  const profiles = structuredClone(cfg.api_profiles);
  const bindings = { ...cfg.mode_model_bindings };
  const keys = {
    keyword: tr("关键词"),
    description: tr("描述问题"),
    vision: tr("识图"),
    custom: tr("自定义"),
    detailed: tr("详细优先"),
  };
  let name = cfg.selected_api_profile;
  const img = cfg.image_api || {};
  const vars = Object.keys(profiles);
  for (const k of vars) profiles[k].original = k;
  modal(
    tr("模型管理"),
    `<div class="row"><div class="grow" id="selector"></div><button id="add" type="button">${i("plus")}${tr("新建接口")}</button><button id="remove" type="button" class="red">${tr("删除")}</button></div>
 <div id="editor"></div>
 <h4>${tr("默认模型")} <small>${tr("详细回答绑定优先于提问模式")}</small></h4><div id="bind" class="grid"></div>
 <details><summary>${tr("独立生图接口")}</summary><small>POST /images/generations</small>
 <div class="grid">${field(tr("API 地址"), input("imgBase", img.base_url, "https://api.example.com/v1"))}${field(tr("生图模型"), input("imgModel", img.model))}</div>
 ${field("API Key", input("imgKey", "", img.has_key ? tr("已保存，留空保留原密钥") : "", "password"))}<label><input type="checkbox" id="imgClear"> ${tr("清除已存密钥")}</label></details>`,
    async () => {
      commit();
      await save({
        image_api: {
          base_url: $("#imgBase").value.trim(),
          model: $("#imgModel").value.trim(),
          ...($("#imgKey").value || $("#imgClear").checked
            ? { api_key: $("#imgKey").value.trim() }
            : {}),
        },
        selected_api_profile: name,
        api_profiles: profiles,
        mode_model_bindings: bindings,
      });
      toast(tr("设置已保存"));
    },
    tr("保存全部设置"),
  );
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
    p.vision_responses = $("#visionResponses").checked;
    p.stream = $("#stream").checked;
    if ($("#secret").value || $("#clearKey").checked)
      p.api_key = $("#secret").value.trim();
    if (next !== name) {
      profiles[next] = p;
      delete profiles[name];
      for (const k in bindings) if (bindings[k] === name) bindings[k] = next;
      name = next;
    }
  }
  function show() {
    $("#dialog-error").textContent = "";
    const p = profiles[name];
    const providers = identity(Object.keys(cfg.presets));
    $("#selector").innerHTML = select(
      "profile",
      identity(Object.keys(profiles)),
      name,
    );
    $("#editor").innerHTML = `<div class="grid">
 ${field(tr("配置名称"), input("profileName", name))}${field(tr("服务商预设"), select("provider", providers, p.provider || "其他兼容接口"))}
 ${field(tr("API 地址"), input("base", p.base_url))}${field(tr("模型名称"), input("modelName", p.model))}</div>
 <small class="endpoint"></small>
 ${field("API Key", input("secret", "", p.api_key || p.has_key ? tr("已保存，留空保留原密钥") : tr("本地接口可留空"), "password"))}
 <label><input id="visionResponses" type="checkbox" ${p.vision_responses ? "checked" : ""}> ${tr("识图使用 Responses API（非流式）")}</label>
 <div class="row wrap"><label><input id="stream" type="checkbox" ${p.stream ? "checked" : ""}> ${tr("流式显示")}</label><label><input id="clearKey" type="checkbox"> ${tr("清除已存密钥")}</label><small>${tr("密钥保存在本机配置中")}</small></div>`;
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
    $("#base").oninput = () => {
      let url = $("#base").value.trim().replace(/\/+$/, "");
      $(".endpoint").textContent =
        tr("请求地址  ") +
        url +
        (url.endsWith("/chat/completions") ? "" : "/chat/completions");
    };
    $("#base").oninput();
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
  }
  $("#add").onclick = () => {
    try {
      commit();
    } catch (err) {
      $("#dialog-error").textContent = err.message;
      return;
    }
    name = tr("新接口");
    while (Object.hasOwn(profiles, name)) name += " +";
    profiles[name] = { ...cfg.presets.OpenAI, api_key: "", provider: "OpenAI" };
    show();
  };
  $("#remove").onclick = () => {
    delete profiles[name];
    for (const k in bindings) if (bindings[k] === name) bindings[k] = "";
    name = Object.keys(profiles)[0];
    show();
  };

  show();
}
export async function consoleView(main, cfg, sessions) {
  main.innerHTML = `<div class="dash"><div class="row"><h2>${tr("用量概览")}</h2><span class="grow"></span>${select("range", { all: tr("全部时间"), 7: tr("近 7 天"), 30: tr("近 30 天"), 1: tr("今天") }, "all")}</div>
 <div id="metrics"></div></div>`;
  const panel = $("#metrics");
  let records = await api("statistics");
  if (!panel.isConnected) return;
  function update() {
    const range = $("#range").value;
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    if (range !== "all") since.setDate(since.getDate() - Number(range) + 1);
    const rows = records.filter(
      (r) => range === "all" || new Date(r.time) >= since,
    );
    const groups = new Map();
    const group = (p, m) => {
      const k = JSON.stringify([p, m]);
      if (!groups.has(k)) groups.set(k, []);
      return groups.get(k);
    };
    for (const [p, v] of Object.entries(cfg.api_profiles)) group(p, v.model);
    for (const r of rows) group(r.profile, r.model).push(r);
    function sum(items, key) {
      return (
        (items.some((r) => r.usage?.estimated) ? "≈" : "") +
        num(items.reduce((a, r) => a + (r.usage?.[key] || 0), 0))
      );
    }
    const rate = (items) =>
      items.length
        ? Math.round(
            (items.filter((r) => r.status === "成功").length * 100) /
              items.length,
          ) + "%"
        : "—";
    const avg = (items) =>
      items.length
        ? (items.reduce((a, r) => a + r.seconds, 0) / items.length).toFixed(1) +
          " s"
        : "—";
    const live = sessions.flatMap((w) => w.items.filter((t) => t.pending));
    panel.innerHTML = `<div class="stats">${[
      ["layers", tr("请求总数"), num(rows.length)],
      ["zap", tr("总 Token"), sum(rows, "total")],
      ["activity", tr("成功率"), rate(rows)],
      ["clock-3", tr("平均耗时"), avg(rows)],
    ]
      .map(
        ([icon, k, v]) =>
          `<div class="card"><div class="row">${i(icon)}${k}</div><strong>${v}</strong></div>`,
      )
      .join("")}</div>
 <div class="row live"><span class="dot"></span>${live.length ? live.map((t) => esc(t.profile) + " · " + tr(t.pending) + " · " + Math.round((Date.now() - t.start) / 1000) + tr(" 秒")).join(" / ") : tr("当前空闲")}</div>
 <h3>${tr("各模型用量")}</h3>
 <div class="card"><table><thead><tr>${[tr("模型 / 接口"), tr("请求"), tr("成功率"), tr("输入"), tr("输出"), tr("总 Token"), tr("平均耗时")].map((k) => "<th>" + k + "</th>").join("")}</tr></thead>
 <tbody>${[...groups]
   .map(([k, list]) => {
     const [p, m] = JSON.parse(k);
     return `<tr><td>${esc(m)}<br><small>${esc(p)}</small></td><td>${list.length}</td><td>${rate(list)}</td><td>${sum(list, "prompt")}</td><td>${sum(list, "completion")}</td><td>${sum(list, "total")}</td><td>${avg(list)}</td></tr>`;
   })
   .join("")}</tbody></table></div>
 <p><small>${tr("≈ 代表本地估算。未返回的用量无法计入，计费请以服务商为准。")}</small></p>
 <h3>${tr("近期请求")}</h3><div class="card"><table><thead><tr><th>${tr("时间")}</th><th>${tr("模型")}</th><th>${tr("用途")}</th><th>${tr("结果")}</th><th>${tr("耗时")}</th><th>Token</th></tr></thead><tbody>${rows
   .slice(-100)
   .reverse()
   .map(
     (r) =>
       `<tr><td>${esc(r.time.replace("T", " "))}</td><td>${esc(r.model)}</td><td>${esc(tr(r.kind))}</td><td class="${r.status === "成功" ? "green" : "red"}">${esc(tr(r.status))}</td><td>${r.seconds}s</td><td>${r.usage?.total ? sum([r], "total") : "—"}</td></tr>`,
   )
   .join(
     "",
   )}</tbody></table>${rows.length ? "" : `<p class="empty">${tr("暂无请求记录")}</p>`}</div>`;
    icons();
    return live.length;
  }
  $("#range").onchange = update;
  let live = update();
  const timer = setInterval(async () => {
    if (!panel.isConnected) return clearInterval(timer);
    if (live || sessions.some((w) => w.running)) {
      records = await api("statistics");
      if (panel.isConnected) live = update();
    }
  }, 1200);
}
