import { $, api, button as b, esc, icons, modal, toast } from "./view";
import { tr } from "./lang";

export function namedViews(state, snapshot, apply) {
  let entries,
    busy = false,
    confirming = null;
  const ready = !!snapshot?.positions.length;
  const serialize = () => {
    const { positions, zoom, tx, ty, width, height, changed, focusPath } =
      snapshot;
    const { isolated, folder, focus, depth, selected, panel, path } = state;
    return {
      layers: [...state.layers],
      coloring: state.coloring || "",
      isolated,
      folder,
      focus,
      depth,
      selected,
      panel,
      path,
      layout: { positions, zoom, tx, ty, width, height, changed, focusPath },
    };
  };
  modal(
    tr("图谱视图"),
    `
    <small>${tr("视图保存在当前文档目录，记录节点位置、缩放、着色、筛选和路径，不复制正文。")}</small>
    <label class="field">${tr("保存当前视图")}
      <input id="viewName" maxlength="60" placeholder="${tr("例如 电机控制 · 两层关联")}" ${ready ? "" : "disabled"}>
    </label>
    <small>${ready ? tr("输入新的名称可另存一份，也可以更新已有视图。") : tr("当前图谱没有可保存的节点")}</small>
    <section id="viewList" class="scroll">${tr("正在读取目录…")}</section>`,
    async () => {
      const name = $("#viewName").value.trim();
      if (!ready || busy || !name)
        throw Error(tr("请输入 1 到 60 个字符的视图名"));
      await api("graph_views", "create", name, serialize());
      state.viewName = name;
      toast(tr("已保存 · ") + name);
    },
    tr("保存为新视图"),
  );
  const dialog = $("dialog"),
    list = $("#viewList"),
    input = $("#viewName"),
    submit = dialog.querySelector("footer .primary"),
    err = $("#dialog-error");
  const setDisabled = () => {
    submit.disabled = busy || !ready || !input.value.trim();
  };
  input.oninput = () => {
    err.textContent = "";
    setDisabled();
  };
  setDisabled();
  function paint() {
    if (!list.isConnected) return;
    list.innerHTML =
      entries
        .map((item, j) => {
          const { name, count, local, path, updated } = item;
          const label = tr(path ? "关联路径" : local ? "局部图谱" : "全局图谱");
          const confirm = confirming?.index === j;
          const remove = confirming?.action === "remove";
          return `<div class="viewEntry row ${name === state.viewName ? "current" : ""}">
        <div class="grow">
          <strong class="truncate" title="${esc(name)}">${esc(name)}</strong>
          <small class="truncate">${esc(label)} · ${count} ${tr("个节点")} · ${esc(updated.slice(0, 16).replace("T", " "))}</small>
        </div>
        ${
          confirm
            ? `<div class="row">${b("commitView", "", tr(remove ? "确认删除视图" : "确认更新布局"), remove ? "danger" : "primary", "", j)}${b("cancelView", "x", "", "icon", tr("取消"), j)}</div>`
            : `${b("loadView", "eye", tr("打开"), "soft", "", j)}
        ${ready ? b("replace", "save", "", "icon", tr("用当前布局更新此视图"), j) : ""}
        ${b("remove", "trash-2", "", "icon red", tr("删除视图"), j)}`
        }
      </div>`;
        })
        .join("") || `<small>${tr("还没有已保存的视图。")}</small>`;
    icons();
  }
  async function reload() {
    entries = await api("graph_views", "list");
    paint();
  }
  list.onclick = async (e) => {
    const button = e.target.closest("button");
    if (!button || busy) return;
    const action = button.dataset.act,
      index = Number(button.dataset.val),
      name = entries[index].name;
    err.textContent = "";
    if (
      action === "replace" ||
      action === "remove" ||
      action === "cancelView"
    ) {
      confirming = action === "cancelView" ? null : { action, index };
      paint();
      if (confirming) list.querySelector("[data-act=commitView]")?.focus();
      return;
    }
    busy = true;
    setDisabled();
    const form = list.closest("form");
    form.inert = true;
    const hold = (e) => e.preventDefault();
    dialog.addEventListener("cancel", hold);
    try {
      if (action === "loadView") {
        const view = await api("graph_views", "open", name);
        if (!list.isConnected) return;
        apply(view, name);
        dialog.close();
        return;
      }
      if (action === "commitView" && confirming?.index === index) {
        const update = confirming.action === "replace";
        await api(
          "graph_views",
          confirming.action,
          name,
          update ? serialize() : null,
        );
        if (update) state.viewName = name;
        else if (state.viewName === name) state.viewName = "";
        confirming = null;
        await reload();
        if (update) {
          toast(tr("已保存 · ") + name);
          dialog.close();
        }
      }
    } catch (err_) {
      err.textContent = tr(err_.message);
    } finally {
      dialog.removeEventListener("cancel", hold);
      busy = false;
      form.inert = false;
      setDisabled();
    }
  };
  reload().catch((e) => {
    list.textContent = tr(e.message);
  });
  if (ready) input.focus();
}
