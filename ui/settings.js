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
export function settings(cfg, save, folder) {
  const profiles = structuredClone(cfg.api_profiles);
  const bindings = { ...cfg.mode_model_bindings };
  const keys = {
    keyword: "关键词",
    description: "描述问题",
    custom: "自定义",
    detailed: "详细优先",
  };
  let name = cfg.selected_api_profile;
  const themes = ["浅色", "深色", "海蓝", "森林"];
  const vars = Object.keys(profiles);
  for (const k of vars) profiles[k].original = k;
  modal(
    "模型与偏好设置",
    `<div class="row"><div class="grow" id="selector"></div><button id="add" type="button">${i("plus")}新建接口</button><button id="remove" type="button" class="red">删除</button></div>
 <div id="editor"></div>
 <h4>默认模型 <small>详细回答绑定优先于提问模式</small></h4><div id="bind" class="grid"></div>
 <div class="grid">${field("外观主题", select("appearance", identity(themes), cfg.theme))}${field("文档保存位置", `<button type="button" id="choose" title="${esc(cfg.output_dir)}"><span class="truncate">${esc(cfg.output_dir)}</span>${i("folder-open")}</button>`)}</div>`,
    async () => {
      commit();
      await save({
        theme: $("#appearance").value,
        selected_api_profile: name,
        api_profiles: profiles,
        mode_model_bindings: bindings,
      });
      toast("设置已保存");
    },
    "保存全部设置",
  );
  function commit() {
    const next = $("#profileName").value.trim();
    if (
      !next ||
      next === "__proto__" ||
      (next !== name && Object.hasOwn(profiles, next))
    )
      throw Error("请填写唯一的配置名称");
    const p = profiles[name];
    p.base_url = $("#base").value.trim().replace(/\/+$/, "");
    p.model = $("#modelName").value.trim();
    p.provider = $("#provider").value;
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
 ${field("配置名称", input("profileName", name))}${field("服务商预设", select("provider", providers, p.provider || "其他兼容接口"))}
 ${field("API 地址", input("base", p.base_url))}${field("模型名称", input("modelName", p.model))}</div>
 <small class="endpoint"></small>
 ${field("API Key", input("secret", "", p.api_key || p.has_key ? "已保存，留空保留原密钥" : "本地接口可留空", "password"))}
 <div class="row wrap"><label><input id="stream" type="checkbox" ${p.stream ? "checked" : ""}> 流式显示</label><label><input id="clearKey" type="checkbox"> 清除已存密钥</label><small>密钥保存在本机配置中</small></div>`;
    $("#bind").innerHTML = Object.entries(keys)
      .map(([k, label]) =>
        field(
          label,
          select(
            k,
            { "": "跟随当前", ...identity(Object.keys(profiles)) },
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
        "请求地址  " +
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
    name = "新接口";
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
  $("#choose").onclick = async () => {
    await folder();
    $("#choose span").innerText = (await api("config")).output_dir;
  };
  show();
}
export async function consoleView(main, cfg, sessions) {
  main.innerHTML = `<div class="dash"><div class="row"><h2>用量概览</h2><span class="grow"></span>${select("range", { all: "全部时间", 7: "近 7 天", 30: "近 30 天", 1: "今天" }, "all")}${b("settings", "settings", "管理模型", "primary")}</div>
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
      ["layers", "请求总数", num(rows.length)],
      ["zap", "总 Token", sum(rows, "total")],
      ["activity", "成功率", rate(rows)],
      ["clock-3", "平均耗时", avg(rows)],
    ]
      .map(
        ([icon, k, v]) =>
          `<div class="card"><div class="row">${i(icon)}${k}</div><strong>${v}</strong></div>`,
      )
      .join("")}</div>
 <div class="row live"><span class="dot"></span>${live.length ? live.map((t) => esc(t.profile) + " · " + t.pending + " · " + Math.round((Date.now() - t.start) / 1000) + " 秒").join(" / ") : "当前空闲"}</div>
 <h3>各模型用量</h3>
 <div class="card"><table><thead><tr>${["模型 / 接口", "请求", "成功率", "输入", "输出", "总 Token", "平均耗时"].map((k) => "<th>" + k + "</th>").join("")}</tr></thead>
 <tbody>${[...groups]
   .map(([k, list]) => {
     const [p, m] = JSON.parse(k);
     return `<tr><td>${esc(m)}<br><small>${esc(p)}</small></td><td>${list.length}</td><td>${rate(list)}</td><td>${sum(list, "prompt")}</td><td>${sum(list, "completion")}</td><td>${sum(list, "total")}</td><td>${avg(list)}</td></tr>`;
   })
   .join("")}</tbody></table></div>
 <p><small>≈ 代表本地估算。未返回的用量无法计入，计费请以服务商为准。</small></p>
 <h3>近期请求</h3><div class="card"><table><thead><tr><th>时间</th><th>模型</th><th>用途</th><th>结果</th><th>耗时</th><th>Token</th></tr></thead><tbody>${rows
   .slice(-100)
   .reverse()
   .map(
     (r) =>
       `<tr><td>${esc(r.time.replace("T", " "))}</td><td>${esc(r.model)}</td><td>${esc(r.kind)}</td><td class="${r.status === "成功" ? "green" : "red"}">${esc(r.status)}</td><td>${r.seconds}s</td><td>${r.usage?.total ? sum([r], "total") : "—"}</td></tr>`,
   )
   .join(
     "",
   )}</tbody></table>${rows.length ? "" : '<p class="empty">暂无请求记录</p>'}</div>`;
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
