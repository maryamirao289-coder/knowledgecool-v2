import { tr, english } from "./lang";
import {
  $,
  api,
  button as b,
  esc,
  input,
  modal,
  select,
  identity,
  toast,
} from "./view";

export function selectionTools() {
  return (
    b("askMarked", "message-circle", "", "icon", tr("引用所选笔记提问")) +
    b("tagMany", "tags", "", "icon", tr("批量编辑标签")) +
    b("moveMany", "folder-input", "", "icon", tr("批量移动文档")) +
    b("delete", "trash-2", "", "icon red", tr("移至回收站"))
  );
}

export function organize(action, data, state, done) {
  const tags = action === "tagMany";
  const keys = [...state.checked];
  const folders = { "": tr("文档根目录"), ...identity(data.folders) };
  const label = tr(tags ? "批量编辑标签" : "批量移动文档");
  const controls = tags
    ? select(
        "tagMode",
        { add_tags: tr("添加标签"), remove_tags: tr("移除标签") },
        "add_tags",
      ) + input("batchValue", "", tr("多个标签用空格分开"))
    : select("batchValue", folders, state.folder);
  const count = english()
    ? keys.length + " selected"
    : tr("已选 ") + keys.length + tr(" 篇文档");
  modal(
    label,
    `
    <div class="row"><strong>${count}</strong></div>
    <div class="paths">${keys.slice(0, 60).map(esc).join("<br>")}${keys.length > 60 ? "<br>…" : ""}</div>
    <div class="row organize">${controls}</div>
    <small>${tr(tags ? "只修改指定标签，保留其他标签。" : "已在目标文件夹的文档会跳过。如遇同名文件，本次移动将取消。")}</small>`,
    async () => {
      const value = $("#batchValue").value.trim();
      const result = await api(
        "change",
        tags ? $("#tagMode").value : "move_many",
        keys,
        value,
      );
      await done(tags ? null : new Map(Object.entries(result)), value);
      toast(
        tags
          ? tr("已更新标签")
          : tr("移动完成") + " · " + Object.keys(result).length,
      );
    },
    tr(tags ? "保存" : "移动"),
  );
  if (tags) $("#batchValue").focus();
}
