import { $, esc, i, modal } from "./view";
import { tr } from "./lang";
import { version } from "../package.json";
import "./help.css";

export function help() {
  const topics = [
    [
      "message-circle",
      "问答与追问",
      "在「模型管理」填写接口和模型。批量提问每行一题，选择某一题后可单独追问。",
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
      ${topics
        .map(
          ([icon, title, body]) => `<div class="tipRow"><span>${i(icon)}</span>
        <div><strong>${tr(title)}</strong><p>${tr(body)}</p></div></div>`,
        )
        .join("")}
      <div class="hotkeys">${keys.map(([key, label]) => `<div class="row"><kbd>${key}</kbd>${tr(label)}</div>`).join("")}</div>
    </div>`,
    () => {},
    tr("关闭"),
  );
  $("#back").hidden = true;
}
