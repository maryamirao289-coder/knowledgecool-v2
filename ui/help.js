import { $, esc, i, modal } from "./view";
import { tr } from "./lang";
import { version } from "../package.json";
import "./help.css";

export function help() {
  const chats = [
    [
      "message-circle",
      "问答与追问",
      "在「模型管理」填写接口和模型。批量提问每行一题，选择某一题后可单独追问。",
    ],
    [
      "list",
      "批量提问",
      "点「预览并选题」核对题目。遇到重复题或一次输入至少 10 题时自动预览。可在题目列表中只重试失败项。",
    ],
    [
      "git-branch",
      "会话分支",
      "从任意回答创建临时分支，保留到该轮的对话，或改写当轮问题。侧栏的搜索可跨会话定位回答。",
    ],
    [
      "book-open",
      "引用笔记提问",
      "从「描述问题」附上笔记，或在阅读页选中文字后点击提问。发送前可裁剪摘录并核对模型，追问沿用相同摘录。",
    ],
    [
      "file-text",
      "把回答存成笔记",
      "保存最新回答和完整会话都在本机完成。AI 综合总结会把本题全部问答发给所选模型。",
    ],
    [
      "archive",
      "会话归档",
      "常驻会话关闭时选「归档并关闭」，从侧栏的归档图标或「查找会话」中恢复。恢复不调用模型。未完成片段需先复制。",
    ],
  ];
  const notes = [
    [
      "search",
      "整理与查找",
      "Ctrl + K 搜索文件名、标签或正文。Ctrl + P 快速打开笔记。编辑时输入 [[ 插入引用。遇到外部修改，先对比差异再保存。",
    ],
    [
      "waypoints",
      "把笔记连起来",
      "在正文里写 [[占空比]]，或用 [[PWM#周期|查看周期]] 指向章节。单击图谱节点看关联，双击打开文档。虚线表示本地推测的关系。",
    ],
    [
      "graduation-cap",
      "复习",
      "从问答或笔记中选中内容制卡，保存到当前文档库。空格翻看答案，数字 1 至 4 安排复习。删除来源笔记会保留卡片。",
    ],
    [
      "download",
      "备份与恢复",
      "在文档列表底部创建本地 ZIP 备份。恢复到独立目录后可切换文档库。备份不含模型配置、会话、图片附件和用量记录。",
    ],
    [
      "pin",
      "哪些内容会留下",
      "临时会话随窗口退出清除。常驻会话的问答和图片以明文保存在本机，导出的文档另行保留。控制台只记录用量等统计信息。",
    ],
  ];
  const keys = [
    ["Ctrl + N", "新建会话"],
    ["Ctrl + B", "切换侧栏"],
    ["Ctrl + 1 … 0", "切换会话"],
    ["Ctrl + Shift + F", "查找会话"],
    ["F2", "重命名会话"],
    ["Ctrl + Enter", "发送或追问"],
    ["Ctrl + K", "全文搜索"],
    ["Ctrl + P", "快速打开"],
    ["Ctrl + G", "知识图谱"],
    ["Ctrl + S", "保存笔记"],
    ["Ctrl + H", "查找替换"],
    ["Ctrl + Shift + E", "代码块"],
    ["Ctrl + Shift + M", "独立公式"],
    ["Alt + ← / →", "阅读历史"],
    ["Ctrl + F", "文内查找"],
    ["Enter", "下一处匹配"],
    ["↑ ↓ ← →", "切换图谱节点"],
    ["Enter", "打开所选节点"],
  ];
  modal(
    tr("使用指南"),
    `
    <div id="quickHelp">
      <small>KnowledgeCool · v${esc(version)}</small>
      <div class="row helpSelect" role="group" aria-label="${tr("使用指南")}">
       <button type="button" class="on" aria-pressed="true" data-guide="0">${tr("问答与保存")}</button>
       <button type="button" aria-pressed="false" data-guide="1">${tr("笔记与数据")}</button>
       <button type="button" aria-pressed="false" data-guide="2">${tr("快捷键")}</button>
      </div>
      <div class="helpContent scroll">
      ${[...chats, ...notes]
        .map(
          (
            [icon, title, body],
            index,
          ) => `<div class="tipRow" data-topic="${index < chats.length ? 0 : 1}"><span>${i(icon)}</span>
        <div><strong>${tr(title)}</strong><p>${tr(body)}</p></div></div>`,
        )
        .join("")}
      <div class="hotkeys" data-topic="2">${keys.map(([key, label]) => `<div class="row"><kbd>${key}</kbd>${tr(label)}</div>`).join("")}</div>
    </div></div>`,
    () => {},
    tr("关闭"),
  );
  $("#back").hidden = true;
  const show = (tab) => {
    $("#quickHelp")
      .querySelectorAll("[data-guide]")
      .forEach((button) => {
        const on = button.dataset.guide === tab;
        button.classList.toggle("on", on);
        button.setAttribute("aria-pressed", String(on));
      });
    for (const el of $("#quickHelp").querySelectorAll("[data-topic]"))
      el.hidden = el.dataset.topic !== tab;
    $(".helpContent").scrollTop = 0;
  };
  $(".helpSelect").onclick = (e) => {
    const button = e.target.closest("[data-guide]");
    if (button) show(button.dataset.guide);
  };
  show("0");
}
