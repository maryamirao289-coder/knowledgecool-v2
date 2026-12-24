import { $, api, esc, identity, modal, select, toast } from "./view";
import { tr } from "./lang";
import { editor } from "./editor";

// Graph and reader resolve through the same local path rules.
export async function followReference(
  source,
  raw,
  wiki,
  current,
  open,
  created = open,
) {
  let result;
  try {
    result = await api("reference", source, raw, wiki);
    if (!current() || $("dialog").open) return;
    if (result?.key) return open(result.key, result.section);
    if (result?.choices?.length) {
      const choices = result.choices;
      return modal(
        tr("存在同名笔记"),
        `<p>${esc(raw)}</p><label class="field">${tr("选择要查看的文档")}${select("resolveTarget", identity(choices), choices[0])}</label>
        <small>${tr("本次选择不会改写原文。可编辑引用并指定完整路径。")}</small>`,
        () => open($("#resolveTarget").value, result.section),
        tr("打开文档"),
      );
    }
    if (result?.create) {
      const docs = await api("documents", "");
      if (!current() || $("dialog").open) return;
      const { name, folder } = result.create;
      const heading = result.section ? "## " + result.section + "\n\n" : "";
      return editor({
        folder,
        folders: docs.folders,
        files: docs.files,
        name,
        initial: "# " + name + "\n\n" + heading,
        from: source,
        done: (target) => created(target, result.section),
      });
    }
    toast(tr("未找到目标") + " · " + raw);
  } catch (error) {
    if (current()) toast(error.message);
  }
}
