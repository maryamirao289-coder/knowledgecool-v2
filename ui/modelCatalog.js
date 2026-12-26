import { tr } from "./lang";
import { $, api, button as b, esc, i, icons, input, num } from "./view";
import { inspectAddress } from "./endpoint";
import "./modelCatalog.css";

// The browser never receives a stored API key. A null key means reuse this
// profile at the exact same address, verified again on the native side.
function requestInfo(profile, stored) {
  const base = $("#base").value.trim().replace(/\/+$/, "");
  const check = inspectAddress(base, "chat");
  if (check.error) throw Error(tr(check.error));
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(
    new URL(base).hostname,
  );
  const typed = $("#secret").value.trim();
  let key = typed || profile.api_key;
  if ($("#clearKey").checked) key = "";
  if (!typed && key && base !== profile.keyAddress)
    throw Error(tr("地址已改变，请重新填写该接口的密钥"));
  if (key == null && stored?.has_key) {
    if (stored.key_locked) throw Error(tr("无法读取，请重新输入"));
    if (base !== stored.base_url.replace(/\/+$/, ""))
      throw Error(tr("地址已改变，请重新填写该接口的密钥"));
  } else if (!key) {
    if (!local) throw Error(tr("请先在设置中填写 API Key"));
    key = "";
  }
  return {
    base,
    key: key ?? null,
    endpoint: check.url.replace(/\/chat\/completions$/, "/models"),
    warnings: check.warnings,
  };
}

export function modelCatalog(panel, profile, stored, onClose) {
  const { base, key, endpoint, warnings } = requestInfo(profile, stored);
  const dialog = panel.closest("dialog");
  const state =
    key === null
      ? "使用此配置已保存的密钥"
      : key
        ? "使用刚填写的密钥"
        : "本地接口，不使用密钥";
  dialog.classList.add("browsingModels");
  panel.hidden = false;
  panel.innerHTML = `<div class="row">
    ${b("catalogBack", "arrow-left", tr("返回配置"))}<span class="grow"></span>
    <strong>${tr("读取模型列表")}</strong></div>
    <div class="catalogURL"><small>${tr(state)}</small><code>GET ${esc(endpoint)}</code></div>
    ${warnings.map((w) => `<small class="modelWarning">${esc(tr(w))}</small>`).join("")}
    <small>${tr("只请求一次模型目录，不发送问题、图片或文档。可用权限与计费以服务商为准。")}</small>
    <div class="row wrap"><small role="status" class="grow"></small>
    ${b("readModels", "list", tr("确认读取"), "primary")}</div>
    <div class="modelChoices" hidden>
      <label class="search">${i("search")}${input("filterModels", "", tr("输入关键词筛选模型"), "search")}</label>
      <div class="scroll" id="modelMatches"></div>
      <small>${tr("选择后仅填入模型名称，保存全部设置后生效。列表不代表模型支持识图。")}</small>
    </div>`;
  const result = $("#modelMatches"),
    filter = $("#filterModels"),
    notice = panel.querySelector("[role=status]"),
    submit = panel.querySelector("[data-act=readModels]"),
    back = panel.querySelector("[data-act=catalogBack]");
  icons();
  let pending,
    models = [],
    matches = [],
    ms = 0,
    offset = 0;
  const limit = 100;
  function close() {
    if (panel.hidden) return;
    if (pending) api("cancel", pending).catch(() => {});
    pending = null;
    dialog.classList.remove("browsingModels");
    panel.hidden = true;
    panel.replaceChildren();
    dialog.removeEventListener("close", close);
    dialog.removeEventListener("cancel", dismiss);
    onClose();
  }
  function dismiss(e) {
    e.preventDefault();
    close();
  }
  dialog.addEventListener("close", close, { once: true });
  dialog.addEventListener("cancel", dismiss);
  back.onclick = close;
  function render() {
    const end = Math.min(offset + limit, matches.length);
    result.innerHTML =
      matches
        .slice(offset, end)
        .map(
          (item, j) =>
            `<button type="button" data-idx="${j + offset}" aria-pressed="${item === $("#modelName").value}">${esc(item)}</button>`,
        )
        .join("") || `<p class="empty">${tr("没有匹配的模型")}</p>`;
    if (offset || end < matches.length)
      result.insertAdjacentHTML(
        "beforeend",
        `<div class="row modelPages">
        ${offset ? b("modelPrev", "chevron-left", tr("上一页")) : ""}
        <small class="grow">${num(offset + 1)} – ${num(end)}</small>
        ${end < matches.length ? b("modelNext", "chevron-right", tr("下一页")) : ""}</div>`,
      );
    result.scrollTop = 0;
    notice.textContent = `${tr("模型")}  ${num(matches.length)} / ${num(models.length)}  ·  ${num(ms)} ms`;
    icons();
  }
  result.onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-idx")) {
      const target = $("#modelName");
      target.value = matches[+button.dataset.idx];
      target.dispatchEvent(new Event("input", { bubbles: true }));
      close();
      target.focus();
      return;
    }
    offset += button.dataset.act === "modelPrev" ? -limit : limit;
    render();
    result.querySelector("button")?.focus();
  };
  filter.oninput = () => {
    offset = 0;
    const terms = filter.value.toLowerCase().trim().split(/\s+/);
    matches = models.filter((m) =>
      terms.every((t) => m.toLowerCase().includes(t)),
    );
    render();
  };
  filter.onkeydown = (e) => {
    if (!e.isComposing && (e.key === "Enter" || e.key === "ArrowDown")) {
      e.preventDefault();
      const choice = result.querySelector("[data-idx]");
      if (e.key === "Enter" && matches.length === 1) choice.click();
      else choice?.focus();
    }
  };
  submit.onclick = async () => {
    if (pending) return;
    const uid = crypto.randomUUID();
    pending = uid;
    submit.disabled = true;
    notice.classList.remove("red");
    notice.textContent = tr("正在读取模型列表…");
    back.textContent = tr("取消读取");
    try {
      const data = await api("models", uid, profile.original || "", base, key);
      if (pending !== uid) return;
      models = data.items;
      ms = data.ms;
      submit.hidden = true;
      $(".modelChoices").hidden = false;
      filter.oninput();
      filter.focus();
    } catch (error) {
      if (pending !== uid) return;
      notice.classList.add("red");
      notice.textContent = tr(error.message);
    } finally {
      if (pending === uid) {
        pending = null;
        submit.disabled = false;
        back.textContent = tr("返回配置");
      }
    }
  };
  dialog.scrollTop = 0;
  back.focus({ preventScroll: true });
  return close;
}
