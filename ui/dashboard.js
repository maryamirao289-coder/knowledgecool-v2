import { api, $, i, esc, icons, select, num, toast, button as b } from "./view";
import { tr } from "./lang";
import {
  normalizeRows,
  aggregate,
  rangeRows,
  trend,
  groupKey,
  breakdown,
  toReport,
} from "./usage";
import "./dashboard.css";

const usage = (s, key = "total") => (s.estimated ? "≈" : "") + num(s[key]);
const seconds = (s) => (s.seconds === null ? "—" : s.seconds.toFixed(1) + " s");
const rate = (s) => (s.rate === null ? "—" : s.rate + "%");
const attempts = (s) =>
  s.untracked === s.count && s.count
    ? "—"
    : num(s.retries) + (s.untracked ? " +" : "");
const modelName = (p, m) =>
  `<strong class="truncate" title="${esc(m)}">${esc(m || "—")}</strong><small class="truncate" title="${esc(p)}">${esc(tr(p))}</small>`;
const table = (
  id,
  headers,
  body,
) => `<div class="card usageList" id="${id}"><table>
 <thead><tr>${headers.map((h) => `<th scope="col">${tr(h)}</th>`).join("")}</tr></thead>
 <tbody>${body}</tbody></table>${body ? "" : `<p class="empty">${tr("暂无请求记录")}</p>`}</div>`;

function chart(data) {
  if (!data.length) return "";
  const peak = Math.max(1, ...data.map((s) => s.total));
  const step = Math.ceil(data.length / 7);
  const bar = (key, amount) =>
    amount
      ? `<b class="${key}" style="height:${(100 * amount) / peak}%"></b>`
      : "";
  const split = data.some((s) => s.total > s.prompt + s.completion);
  const legend = [
    ["in", "输入"],
    ["out", "输出"],
    ...(split ? [["unknown", "未分类"]] : []),
  ];
  return `<section class="usageChart card">
    <div class="row wrap"><strong>${tr("Token 趋势")}</strong>
      <span class="grow"></span>
      ${legend.map(([type, label]) => `<small class="row"><i class="${type}"></i>${tr(label)}</small>`).join("")}
    </div>
    <div class="plot" role="list">
      <div class="scale" aria-hidden="true"><small>${num(peak)}</small><small>${num(Math.round(peak / 2))}</small><small>0</small></div>
      <div class="bars">${data
        .map((s, j) => {
          const tooltip = `${s.label} · ${tr("请求")} ${num(s.count)}\n${tr("总 Token")} ${usage(s)}\n${tr("输入")} ${usage(s, "prompt")} · ${tr("输出")} ${usage(s, "completion")}`;
          const show =
            j === data.length - 1 ||
            (j % step === 0 && data.length - 1 - j >= step - 1);
          return `<div class="bar" role="listitem" tabindex="0" title="${esc(tooltip)}" aria-label="${esc(tooltip)}">
          <div class="stacks">${bar("in", s.prompt)}${bar("out", s.completion)}${bar("unknown", Math.max(0, s.total - s.prompt - s.completion))}</div>
          ${show ? `<small>${esc(s.label)}</small>` : ""}
        </div>`;
        })
        .join("")}</div>
    </div>
  </section>`;
}

export function consoleView(main, cfg, sessions) {
  main.innerHTML = `<div class="dash"><div class="row wrap dashHeader"><h2>${tr("用量概览")}</h2><span class="grow"></span>
    <div id="modelFilter"></div>
    ${select("range", { all: tr("全部时间"), 7: tr("近 7 天"), 30: tr("近 30 天"), 1: tr("今天") }, "all")}
    ${b("statsRefresh", "refresh-cw", "", "icon", tr("刷新"))}
  </div>
  <div class="row live"></div><small id="metricsWarning" class="red" hidden></small><div id="metrics" aria-live="polite"></div>
  <section class="recent" hidden>
    <div class="row wrap"><h3>${tr("近期请求")}</h3><small id="recordCount"></small><span class="grow"></span>
      <div id="kindFilter"></div>
      ${select("statusFilter", { "": tr("全部结果"), 成功: tr("成功"), 失败: tr("失败"), 已中止: tr("已中止") }, "")}
      ${b("usageCSV", "download", tr("导出 CSV"), "soft", tr("导出全部符合筛选条件的请求记录"))}
    </div>
    <div id="entries"></div><div class="row usagePaging"></div>
  </section>
  </div>`;
  const panel = $("#metrics"),
    info = $(".live"),
    range = $("#range"),
    status = $("#statusFilter"),
    models = $("#modelFilter"),
    kinds = $("#kindFilter"),
    recent = $(".recent"),
    reload = $("[data-act=statsRefresh]");
  let records = [],
    groupNames,
    rows = [],
    loading = false,
    disposed = false,
    pending = false;
  range.setAttribute("aria-label", tr("统计时间"));
  status.setAttribute("aria-label", tr("结果"));
  let selection = [],
    currentPage = 0,
    exporting = false;
  const exportButton = $("[data-act=usageCSV]");
  function recentRequests(reset = true) {
    if (reset) currentPage = 0;
    if (!$("#kind")) return;
    const type = $("#kind").value;
    const matches = rows.filter(
      (r) =>
        (!status.value || r.status === status.value) &&
        (!type || r.kind === type),
    );
    selection = matches;
    exportButton.disabled = exporting || !matches.length;
    const pages = Math.ceil(matches.length / 100);
    currentPage = Math.min(currentPage, Math.max(0, pages - 1));
    const offset = currentPage * 100;
    $("#recordCount").textContent = matches.length
      ? `${num(offset + 1)}–${num(Math.min(offset + 100, matches.length))} / ${num(matches.length)}`
      : "0";
    const paging = $(".usagePaging");
    paging.hidden = pages < 2;
    paging.innerHTML =
      pages < 2
        ? ""
        : `${b("prevPage", "chevron-left", "", "icon", tr("上一页"))}<small>${currentPage + 1} / ${pages}</small>${b("nextPage", "chevron-right", "", "icon", tr("下一页"))}`;
    if (pages > 1) {
      for (const [key, delta] of [
        ["prevPage", -1],
        ["nextPage", 1],
      ]) {
        const btn = paging.querySelector('[data-act="' + key + '"]');
        btn.disabled = currentPage + delta < 0 || currentPage + delta >= pages;
        btn.onclick = () => {
          currentPage += delta;
          recentRequests(false);
          recent.scrollIntoView({ block: "start" });
        };
      }
      icons();
    }
    $("#entries").innerHTML = table(
      "recentUsage",
      ["时间", "模型 / 接口", "用途", "结果", "重试", "耗时", "Token"],
      matches
        .slice(offset, offset + 100)
        .map((r) => {
          const outcome =
            r.status === "成功"
              ? "green"
              : r.status === "失败"
                ? "red"
                : "quiet";
          const when = r.time.toLocaleString(document.documentElement.lang, {
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
          });
          return `<tr><td title="${esc(r.time.toLocaleString())}">${esc(when)}</td>
      <td>${modelName(r.profile, r.model)}</td><td>${esc(tr(r.kind))}</td>
      <td class="${outcome}">${esc(tr(r.status))}${r.failure ? `<small>${esc(r.failure)}</small>` : ""}</td>
      <td>${r.attempts === null ? "—" : num(Math.max(0, r.attempts - 1))}</td>
      <td>${seconds(r)}${r.first_text != null ? `<small>${tr("首字")} ${r.first_text.toFixed(2)} s</small>` : ""}</td><td>${r.total ? usage(r) : "—"}</td></tr>`;
        })
        .join(""),
    );
  }
  exportButton.onclick = async () => {
    if (!selection.length || exportButton.disabled) return;
    exporting = exportButton.disabled = true;
    try {
      const saved = await api("export_usage", toReport(selection));
      if (saved) toast(tr("已导出") + " · " + saved);
    } catch (err) {
      toast(tr(err.message));
    } finally {
      exporting = false;
      if (!disposed) exportButton.disabled = !selection.length;
    }
  };
  function details(rows) {
    const d = breakdown(rows);
    if (!d.samples && d.cached === null && d.reasoning === null) return "";
    const cells = [
      [tr("首字中位数"), d.median === null ? "—" : d.median.toFixed(2) + " s"],
      [tr("首字 P95"), d.slow === null ? "—" : d.slow.toFixed(2) + " s"],
      [tr("缓存命中 Token"), d.cached === null ? "—" : num(d.cached)],
      [tr("推理 Token"), d.reasoning === null ? "—" : num(d.reasoning)],
    ];
    return `<section class="metricBreakdown card">
      <div>${cells.map(([name, v]) => `<div><small>${esc(name)}</small><strong>${esc(v)}</strong></div>`).join("")}</div>
      <small>${tr("首字延迟按成功返回文本的流式请求统计，样本数")} ${num(d.samples)}${tr("。缓存和推理用量只计接口明确返回的数据，不重复加到总量。")}</small>
    </section>`;
  }
  function update(reset = true) {
    const key = $("#modelStats").value;
    const now = new Date();
    rows = rangeRows(records, range.value, now).filter(
      (r) => !key || r.group === key,
    );
    const s = aggregate(rows);
    const groups = new Map(
      [...groupNames.keys()]
        .filter((k) => !key || k === key)
        .map((k) => [k, []]),
    );
    for (const row of rows) groups.get(row.group).push(row);
    const cards = [
      [
        "layers",
        "请求总数",
        num(s.count),
        tr("成功") +
          " " +
          num(s.success) +
          " · " +
          tr("已中止") +
          " " +
          num(s.stopped),
      ],
      [
        "zap",
        "总 Token",
        usage(s),
        tr("输入") +
          " " +
          usage(s, "prompt") +
          " · " +
          tr("输出") +
          " " +
          usage(s, "completion"),
      ],
      [
        "activity",
        "成功率",
        rate(s),
        tr("失败") +
          " " +
          num(s.failed) +
          " · " +
          tr("自动重试") +
          " " +
          attempts(s),
      ],
      ["clock-3", "平均耗时", seconds(s), tr("不含中止的请求")],
    ];
    panel.innerHTML = `<div class="stats">${cards
      .map(
        ([icon, label, value, note]) =>
          `<div class="card"><div class="row">${i(icon)}${tr(label)}</div><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`,
      )
      .join("")}</div>
      ${chart(trend(rows, range.value, now))}
      ${details(rows)}
      <h3>${tr("各模型用量")}</h3>
      ${table(
        "modelUsage",
        [
          "模型 / 接口",
          "请求",
          "成功率",
          "重试",
          "输入",
          "输出",
          "总 Token",
          "平均耗时",
        ],
        [...groups]
          .map(([k, list]) => {
            const [p, m] = JSON.parse(k),
              v = aggregate(list);
            return `<tr><td>${modelName(p, m)}</td><td>${num(v.count)}</td><td>${rate(v)}</td><td>${attempts(v)}</td><td>${usage(v, "prompt")}</td><td>${usage(v, "completion")}</td><td>${usage(v)}</td><td>${seconds(v)}</td></tr>`;
          })
          .join(""),
      )}
      <p class="usageHint"><small>${tr("成功率和平均耗时均排除主动中止。")} ${tr("≈ 代表本地估算。未返回的用量无法计入，计费请以服务商为准。")}
      ${s.untracked ? tr("部分旧记录缺少重试次数，+ 表示仅统计已知次数。") : ""}</small></p>`;
    recent.hidden = false;
    recentRequests(reset);
    icons();
  }
  async function load() {
    if (disposed) return;
    if (loading) {
      pending = true;
      return;
    }
    loading = reload.disabled = true;
    try {
      const list = await api("statistics", true);
      if (disposed) return;
      const raw = list?.records || list;
      records = normalizeRows(raw);
      $("#metricsWarning").hidden =
        !list?.warning && records.length === raw?.length;
      $("#metricsWarning").textContent = tr(
        "部分历史记录无法读取，已保留原文件，仅展示可用记录。",
      );
      const model = $("#modelStats")?.value || "",
        kind = $("#kind")?.value || "";
      groupNames = new Map();
      const add = (p, m) => groupNames.set(groupKey(p, m), m + " · " + tr(p));
      for (const [p, v] of Object.entries(cfg.api_profiles)) add(p, v.model);
      if (cfg.image_api?.model) add("独立生图接口", cfg.image_api.model);
      for (const r of records) add(r.profile, r.model);
      models.innerHTML = select(
        "modelStats",
        { "": tr("全部模型"), ...Object.fromEntries(groupNames) },
        model,
      );
      $("#modelStats").setAttribute("aria-label", tr("模型 / 接口"));
      const types = [...new Set(records.map((r) => r.kind).filter(Boolean))];
      kinds.innerHTML = select(
        "kind",
        {
          "": tr("全部用途"),
          ...Object.fromEntries(types.map((k) => [k, tr(k)])),
        },
        kind,
      );
      $("#kind").setAttribute("aria-label", tr("用途"));
      update(false);
    } catch (error) {
      if (!disposed) {
        panel.innerHTML = `<p class="empty red">${esc(tr(error.message))}</p>`;
        recent.hidden = true;
      }
    } finally {
      loading = reload.disabled = false;
      if (pending) {
        pending = false;
        load();
      }
    }
  }
  let lastLive = "";
  function monitor() {
    const live = sessions.flatMap((s) => s.items.filter((t) => t.pending));
    info.innerHTML = `<span class="dot"></span>${live.length ? live.map((t) => esc(t.profile) + " · " + esc(tr(t.pending)) + " · " + Math.floor((Date.now() - t.start) / 1000) + tr(" 秒")).join(" / ") : tr("当前空闲")}`;
    const next = JSON.stringify(live.map((t) => [t.handle, t.start]));
    if (lastLive && lastLive !== next) load();
    lastLive = next;
  }
  models.onchange = range.onchange = () => {
    if ($("#modelStats")) update();
  };
  status.onchange = kinds.onchange = () => recentRequests();
  reload.onclick = load;
  monitor();
  load();
  const timer = setInterval(monitor, 800);
  return () => {
    disposed = true;
    clearInterval(timer);
  };
}
