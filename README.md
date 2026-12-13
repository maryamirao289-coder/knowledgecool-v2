# KnowledgeCool V2 · 知识库

Windows 桌面问答与本地文档管理工具。前往 [Releases 下载 Windows 版本](https://github.com/maryamirao289-coder/knowledgecool-v2/releases/latest)，双击下载的 EXE 即可启动。需要 Microsoft Edge WebView2 运行时。使用成品无需安装 Python 或 Node.js。

## 从提问到整理

1. 打开左下角「模型管理」，填写服务商提供的 API 地址、模型名和密钥。核对下方的完整请求地址后保存。支持 OpenAI Chat Completions 兼容接口，地址可以包含 `/v1` 或完整的 `/chat/completions` 路径。服务商支持 SSE 时可勾选「流式显示」。
2. 在工作台选择关键词、描述问题、自定义 Prompt 或识图提问，选择简短、适中或详细。自定义 Prompt 可以命名保存。顶部可切换接口，模型管理中也可按模式绑定默认模型，详细回答的绑定优先。
3. 按 `Ctrl + Enter` 发送。在下方输入框追问会携带当前题目的历史问答。`Ctrl + N` 新建会话，左侧最多暂存 10 个会话，可以在后台生成期间切换。点击会话旁的图钉，确认后即可常驻并在下次启动恢复。未常驻的会话退出即清除。
4. 在关键词或描述问题模式勾选「批量提问」，每行输入一题。各题依次请求，保持独立上下文。可以在当前题结束后停止，从下拉列表选择单题重试、追问或导出。部分临时网络错误最多尝试 3 次。

| 操作 | 保存内容 | 额外请求 AI |
| --- | --- | --- |
| 保存最新回答 | 标题和最后一条回答，支持 Markdown 或 TXT | 无 |
| 保存完整会话 | 当前题全部问题与回答，支持 Markdown 或 TXT | 无 |
| AI 综合总结 | 将当前题全部轮次重组为 Markdown 技术文档 | 有 |

勾选自动保存后，每次回答完成会更新该题的完整会话文件。检测到文件已被外部修改时会另存。总结已生成但写入失败时，可以重新保存已有总结。

## 识图与生图

- 识图提问支持选取或粘贴一张不超过 10 MB 的 PNG、JPEG 或 WebP。请选用支持 Chat Completions 图像输入的模型。追问会携带原图，导出文本和综合总结使用文字内容。
- 在左下角「模型管理」展开「独立生图接口」，填写生图地址、模型及单独的密钥。程序请求 `/images/generations`，支持返回 `data[0].b64_json` 或公开 HTTPS 图片链接。
- 回答后点「生图」，可选全部问答、最新回答或已有总结。风格提供工程拆解图、科普海报、手绘笔记和自定义。点击「生成并保存」会向独立生图服务发送所选文字，可能另外计费。生成图片保存在当前文档目录，点「打开保存位置」查看。控制台 Token 仅统计问答和文本总结。
- 新导出的 Markdown 和 TXT 标注生成模型，完整会话按轮标注，旧文件保持原样。

## 文档和控制台

- 默认保存到当前用户的 `Documents\知识库`。点击文件夹图标切换保存位置。旧版文档可直接打开，无需转换。
- 按 `Ctrl + K` 搜索文件名、正文和标签。支持多级文件夹、多标签、重命名、移动和勾选多篇文档移入 Windows 回收站。
- Markdown 可切换原文与预览，支持章节定位、代码高亮和复制。问答和预览均使用本地 KaTeX，支持 `$...$`、`$$...$$`、`\(...\)` 和 `\[...\]`。外部编辑器需自行支持对应的数学扩展。
- 控制台按时间范围和模型汇总 Token、请求数、成功率和平均耗时。`≈` 表示本地估算，用量以服务商账单为准。
- 顶部语言菜单可切换简体中文和 English。右上角「外观」统一切换浅色、深色、海蓝、森林主题，可上传和移除背景、实时预览透明度和模糊程度、选择填充或完整显示。

## 数据位置

程序沿用旧版路径。`%APPDATA%\知识库\config.json` 包含**明文 API 密钥**、自定义模板和偏好，请勿分享或提交。`usage_stats.json` 记录请求时间、模型、类型、用量和结果等统计信息，不记录正文。标签保存在文档目录的 `.knowledge_base_meta.json`。

常驻会话的草稿、问答和上传图片以明文保存在 `%APPDATA%\知识库\pinned`，取消常驻或关闭常驻会话会删除对应副本。自定义背景保存在同级 `wallpaper.json`。未常驻且未选择保存时，程序只在当前会话内存中维护问答。提问、追问和 AI 总结会把相应内容发送至所选服务商或中转站，服务端如何留存由该服务决定。切换接口后再追问也会向新接口发送当前题的完整上下文。

## 源码与构建

侧栏与 Windows 图标共用 `ui/art.js` 的书本标志。修改后执行 `node build_icon.mjs` 重新生成多尺寸 ICO，再运行打包脚本。

- `knowledge_base.py` 管理桌面窗口和打包自检。
- `core/chat.py` 处理提示词、请求、流式响应和用量。`core/storage.py` 负责文件和检索。`core/service.py` 提供桌面界面调用的接口。
- `ui/` 包含会话、工作台、阅读器、Markdown 排版、控制台和设置等模块。Vite 将静态资源打包到 `ui-dist/`。

在 Windows 项目目录执行以下命令。构建环境使用 Python 3.11 和 Node.js 24。

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
powershell.exe -ExecutionPolicy Bypass -File .\build_windows.ps1
```

构建脚本会嵌入 `assets\knowledge_base.ico`，通过隔离的启动自检后更新根目录的 `知识库.exe`。构建前请退出运行中的旧版。单独调试源码时先执行 `npm.cmd run build`，再执行 `.\.venv\Scripts\python.exe knowledge_base.py`。

## 回归测试

```powershell
.\.venv\Scripts\python.exe -m unittest -v
node test_ui.mjs
.\.venv\Scripts\python.exe knowledge_base.py --ui-self-test
```

界面测试需要本机 Edge。测试使用模拟接口和临时文档，不请求真实模型。
