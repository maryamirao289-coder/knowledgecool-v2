import { $, api, i, esc, icons, modal, num, button as b } from "./view";
import { tr } from "./lang";
import "./backup.css";

const volume = (bytes) =>
  bytes >= 1048576
    ? (bytes / 1048576).toFixed(1) + " MB"
    : Math.ceil(bytes / 1024) + " KB";
function summary(data) {
  const cards = [
    [num(data.count), "篇文档"],
    [num(data.folders), "个文件夹"],
    [num(data.views), "个图谱视图"],
    [num(data.cards), "张复习卡"],
    [volume(data.size), "原文大小"],
  ];
  return `<div class="archiveSummary">${cards.map(([n, k]) => `<div><strong>${n}</strong><small>${tr(k)}</small></div>`).join("")}</div>`;
}
export function backupDialog(root, openLibrary) {
  let stage = "home",
    archive;
  modal(
    tr("备份与恢复"),
    `<div id="backupPanel"></div>`,
    async () => {
      if (stage === "restored") return openLibrary(archive.ticket);
      if (stage === "confirm") await run("restore");
      return false;
    },
    tr("选择恢复位置"),
  );
  const panel = $("#backupPanel"),
    dialog = $("dialog"),
    form = dialog.querySelector("form"),
    primary = dialog.querySelector("footer .primary"),
    back = $("#back"),
    error = $("#dialog-error");
  function render() {
    const done = stage === "restored" || stage === "created";
    primary.hidden = stage === "home" || stage === "created";
    primary.textContent = tr(
      stage === "restored" ? "切换到恢复的知识库" : "选择恢复位置",
    );
    back.textContent = tr(done ? "完成" : "取消");
    if (done) {
      panel.innerHTML = `<div class="archiveSuccess row">${i("folder-open")}<strong>${tr(stage === "restored" ? "已恢复到独立目录" : "备份已生成并校验")}</strong></div>
      <div class="archivePath">${esc(archive.path)}</div>${summary(archive)}
      <small>${tr(stage === "restored" ? "原知识库保持不变。点击完成继续使用原目录。" : "这是未加密的本地 ZIP，请妥善保管。")}</small>`;
    } else if (stage === "confirm") {
      panel.innerHTML = `<strong>${esc(archive.name)}</strong><small>${esc(archive.created.replace("T", " "))}</small>
      ${summary(archive)}
      <p>${tr("请在当前库之外选择一个父目录。软件会校验文件并在其中新建独立目录，不覆盖现有笔记。")}</p>`;
    } else {
      panel.innerHTML = `<small>${tr("当前文档目录")}</small>
      <div class="archivePath">${esc(root)}</div>
      <div id="archiveInfo"></div>
      <div class="archiveText">${tr("包含当前目录的 Markdown、TXT、文件夹、标签、收藏、关联、图谱视图和复习卡。不会打包软件设置、API 密钥配置、常驻或归档会话和用量记录。")}</div>
      <small>${tr("ZIP 未加密。正文中自行写入的敏感信息也会保留。点号开头的目录、符号链接和图片附件不包含在内。")}</small>
      <div class="row wrap">${b("createZip", "download", tr("创建本地备份"), "primary")}${b("readZip", "folder-open", tr("从备份恢复"))}</div>`;
    }
    icons();
  }
  async function run(action) {
    const hold = (e) => e.preventDefault();
    dialog.addEventListener("cancel", hold);
    form.inert = true;
    error.textContent = "";
    const status = document.createElement("div");
    status.className = "row archiveProgress";
    status.innerHTML = `${i("loader-circle")} ${tr("等待选择或正在校验文件…")}`;
    panel.append(status);
    icons();
    try {
      const result = await api("backup", action, archive?.ticket || "");
      if (result && panel.isConnected) {
        archive = result;
        stage = { create: "created", inspect: "confirm", restore: "restored" }[
          action
        ];
        render();
      }
    } catch (err) {
      error.textContent = tr(err.message);
    } finally {
      status.remove();
      dialog.removeEventListener("cancel", hold);
      form.inert = false;
    }
  }
  panel.onclick = (e) => {
    const action = e.target.closest("[data-act]")?.dataset.act;
    if (form.inert) return;
    if (action === "createZip") return run("create");
    if (action === "readZip") return run("inspect");
  };
  render();
  const info = $("#archiveInfo");
  api("backup", "info")
    .then((data) => {
      if (info.isConnected) info.innerHTML = summary(data);
    })
    .catch((err) => {
      info.textContent = tr(err.message);
    });
}
