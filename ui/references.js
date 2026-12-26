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
    if (result?.unavailable)
      return toast(tr("已指定的笔记不存在，请在相关文档中解除指定。"));
    if (result?.choices?.length) {
      const choices = result.choices;
      return modal(
        tr("存在同名笔记"),
        `<p>${esc(raw)}</p><label class="field">${tr("选择要查看的文档")}${select("resolveTarget", identity(choices), choices[0])}</label>
        ${
          result.name
            ? `<label class="toggle"><input type="checkbox" id="rememberReference">${tr("为当前笔记记住此同名引用")}</label>
          <small>${tr("适用于这篇笔记中相同短名的各章节。只更新文档库元数据，可在相关文档中解除。")}</small>`
            : `<small>${tr("本次选择不会改写原文。可编辑引用并指定完整路径。")}</small>`
        }`,
        async () => {
          const target = $("#resolveTarget").value;
          if ($("#rememberReference")?.checked)
            await api("change", "bind_ref", [source, target], raw);
          if (current()) return open(target, result.section);
        },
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

export function forgetReference(source, entry, done) {
  if (!entry) return;
  modal(
    tr("解除引用指定"),
    `<p class="fromLink">${esc(source)}<br>[[${esc(entry.name)}]] → ${esc(entry.target)}</p>
    <small>${tr("恢复按路径和名称查找。保留两篇笔记及其正文。")}</small>`,
    async () => {
      await api("change", "forget_ref", [source], {
        name: entry.name,
        target: entry.target,
      });
      await done();
      toast(tr("已解除指定"));
    },
    tr("解除指定"),
    true,
  );
}
