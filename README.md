# KnowledgeCool · 知识库

**从一个技术名词出发，把散落在聊天记录里的答案，变成一张可以点开的知识图谱。**

在 Windows 上输入 `PWM`，追问「占空比怎么影响 LED 亮度？」，把结论保存为电脑上的 Markdown。下次只记得「调光」两个字，也可以从正文或图谱找回这篇笔记，沿着引用读到定时器和反馈控制。

**[下载 Windows x64 单文件 EXE](https://github.com/maryamirao289-coder/knowledgecool-v2/releases/download/v2.2.0/KnowledgeCool-v2.2.0-Windows-x64.exe)**　·　[2.2.0 下载与更新说明](https://github.com/maryamirao289-coder/knowledgecool-v2/releases/tag/v2.2.0)　·　[验证记录](docs/verification.md)　·　[MIT 许可](LICENSE)

![知识图谱中选中 PWM 后，相关的文档和标签亮起，右侧列出引用与被引用关系](docs/graph.png)

## 第一次打开

下载 EXE 后直接双击。也可下载 [含文档的 Windows 压缩包](https://github.com/maryamirao289-coder/knowledgecool-v2/releases/download/v2.2.0/KnowledgeCool-2.2.0-Windows-x64.zip)，解压后运行 `知识库.exe`。两种方式都需要 Microsoft Edge WebView2 运行时，无需安装 Python 或 Node.js。按 `F1` 查看应用内指南。

| 想做什么 | 从这里开始 | 需要模型吗 |
| --- | --- | --- |
| 先看笔记怎样连起来 | 按 `Ctrl + G`，添加 8 篇电子入门示例，选中 `PWM` | 无需配置 |
| 整理自己的笔记 | 在「我的文档」选择已有文件夹，`Ctrl + K` 搜索正文，编辑时输入 `[[` 插入引用 | 无需配置 |
| 学一个新术语 | 在「模型管理」填入自己的接口和密钥，选择「关键词」，按 `Ctrl + Enter` 提问 | 按所选服务商计费 |
| 留下这次讨论 | 直接保存回答或完整会话，或让 AI 把多轮问答整理成一篇技术文档 | 只有 AI 综合总结会额外请求模型 |

> **从旧版本升级**　先退出旧版，备份 `%APPDATA%\知识库` 和文档目录（含隐藏的 `.knowledge_base_meta.json`），再替换程序。原有目录和配置继续沿用。Windows 账户密钥保护需手动开启，[了解数据存放位置](#本地数据与隐私)。

## 试走一条路径，从 PWM 到 PI 调节

1. 按 `Ctrl + G`。空库可直接点「添加示例笔记」。已有文档时，单击画布空白处，在右侧「图谱概览」底部找到示例入口。信息栏可以用右上角按钮展开。
2. 确认后，在当前文档目录新建 `电子入门` 文件夹并加入 8 篇中文笔记。若目标文件夹已存在，程序保留现有内容。文档根目录不会改变。
3. 打开「从这里开始」，点击「PWM」或「四分之一对应多长时间」。试试文内查找、目录、反向链接，或按 `Alt + ←` 回到前文。
4. 回到图谱，在搜索框定位 `PWM`。点「查找路径」，目标选 `PI 调节`，勾选「仅沿文档引用和手动关联查找」。从路径中的书本图标打开任意一篇笔记。

### 建立和浏览关联

- **写入笔记**。编辑 Markdown 时输入 `[[` 触发补全，方向键选择，回车插入。也可写 `[[占空比]]`、`[[信号/PWM#计算平均值|平均电压]]`、`[[../控制/亮度反馈]]` 或 `[定时计数](../实现/定时计数.md)`。同名时可指定从文档根目录开始的路径，如 `[[/电路/PWM.md]]`。
- **手动关联**。选中节点，点击「关联文档」。这会记录双向关系，保留两篇文档的正文。单击节点查看详情，双击文档打开阅读。通过「聚焦」选择一至三层关联，通过「全局图谱」返回。
- **发现关联**。实线表示引用、手动关联或分类，虚线表示根据文中提及和共同术语推测出的关系。标签、文件夹和各类关系可分别筛选。概览可查找引用待处理的笔记，以及当前筛选下没有连接的文档。缺少目标时可选择补建，确认保存前不会写文件。
- **调整画布**。拖动空白处平移，拖动节点调整位置，滚轮缩放。方向键选择节点，回车打开，`0` 适应窗口。关系不变时，切换页面或重新扫描会尽量保留位置。右下角「重新布局」恢复自动排版。布局只在本次运行内保留。下载按钮将画布当前视野导出为 PNG，请选用新文件名。
- **本机分析**。图谱读取当前目录及子文件夹中的 Markdown、TXT，每篇最多分析前 1 MiB 和 512 个不同引用。推测关系只取开头部分内容，可能漏判或误判。跳过名称以点开头的子目录和重解析点。全文检索独立读取完整文档。图谱、搜索、补全均不调用模型。

## 从提问到整理

1. 点击左下角「模型管理」，在「接口配置」填写服务商给出的地址、模型名和 API Key。支持 Chat Completions 和 Responses API 两种格式。可填写基础路径或完整端点，核对预览中的请求地址。若服务商要求 `/v1`，填入 `https://example.com/v1` 这样的基础路径。只填站点域名可能返回网页。
2. 可以保存多个接口。浏览或编辑其他配置不会切换会话模型。要切换请点击「设为当前」并保存，或使用工作台顶部的模型列表。可绑定各模式默认模型，详细回答的绑定优先。手动选择优先于自动绑定。未开始的会话可选择「恢复按模式选择」。原接口被删除时需重新选择。
3. 选择关键词、描述问题、自定义 Prompt 或识图提问，选择简短、适中或详细。自定义 Prompt 可保存模板。关键词输入时可提示本机已有的文件名和标签。在图谱或文档中点「用关键词提问」只会带入名称，确认发送后才请求模型。
4. 按 `Ctrl + Enter` 发送。在下方追问会携带本题的历史问答。`Ctrl + N` 新建会话，左侧最多暂存 10 个会话。需要下次继续时，点会话旁的图钉并确认常驻。
5. 关键词和描述问题模式可勾选「批量提问」，每行一题，按顺序独立请求。可选中某一题追问、单独重试，或用「继续未完成」处理没有完整回答的题目。「选题导出」为每道选中的题另存一个文件。

| 操作 | 保存的内容 | 需要额外请求模型 |
| --- | --- | --- |
| 保存最新回答 | 标题和最后一条回答，Markdown 或 TXT | 否 |
| 保存完整会话 | 本题全部问题与回答，Markdown 或 TXT | 否 |
| AI 综合总结 | 结合本题所有轮次、修正与结论，重新组织成 Markdown 技术文档 | 是 |

导出文档标注生成模型，不附加 Token 用量。开启「自动保存完整会话」后，每轮成功会更新该题的本地文件。检测到外部修改时另存，避免覆盖。若总结生成成功但写入失败，可直接重试保存。

### 请求中断与用量

- 点击「中止回答」会断开当前连接，停止重试和该批次剩余请求。已经送达上游的请求无法撤回，停止后的费用由服务商决定。
- 部分临时错误在收到正文前最多尝试 3 次，可按接口勾选「禁用自动重试」。识图不自动重试。已收到部分正文后发生中断，会保留未完成文字供复制，仅在本次会话显示，不进入追问、总结和自动保存。
- 控制台按时间、模型和接口查看请求数、用量、重试、耗时和成功率，可按用途与结果筛选最近请求。平均耗时和成功率排除主动中止。`≈` 代表估算，未返回的用量可能缺失，实际以服务商为准。
- 服务商支持时可开启流式显示。Chat 接口可按需勾选「请求流式 Token 统计」。Responses 模式发送 `store: false`，服务商的数据留存仍以其政策为准。[Chat 流式事件说明](https://developers.openai.com/api/reference/resources/chat/subresources/completions/streaming-events/) · [Responses 流式事件说明](https://developers.openai.com/api/docs/guides/streaming-responses)

### 识图和生图

- 识图提问支持选择、拖入或粘贴一张不超过 10 MB 的 PNG、JPEG、WebP。默认使用原图。勾选「压缩发送」后才会转成 JPEG，最长边 2048 像素。识图追问携带首次发送的图，导出和综合总结使用文字。文字模型需具备相应的多模态能力，中转站也需支持所选格式。
- 如果只有视觉通道使用 Responses，可在 Chat 配置中勾选「识图使用 Responses API（非流式）」。若全部请求使用 Responses，请直接选择对应请求格式。
- 「模型管理」的「生图」使用独立的接口、模型和密钥。请求 `/images/generations`，接受 `data[0].b64_json` 或公开 HTTPS 图片链接。生成时会发送所选问答文字或总结，可能额外计费，图片会保存到文档目录。

## 阅读和编辑

![本地 PWM 笔记的公式、代码块、文内引用和目录](docs/reader.png)

- 默认使用 `%USERPROFILE%\Documents\知识库`，点击文件夹图标可选择其他已有目录。切换目录也会改变后续保存位置。
- `Ctrl + K` 搜索文件名、正文和标签。多个词用空格分开。勾选多篇可批量移动、添加或移除标签，或移至 Windows 回收站。应用内改名和移动会更新手动关联，记录近期旧路径供查找，保留正文原样。
- `Ctrl + F` 查找当前文档，`Enter`、`Shift + Enter` 前后定位，`Esc` 关闭。每篇最多高亮 2500 处，超过后显示加号。超过 30 万字符的 Markdown 默认打开原文，可手动预览。
- 新建或编辑 UTF-8 笔记，切换编辑、分栏和预览，`Ctrl + S` 保存。检测到其他软件同时修改时，可以选择「另存为 Markdown」保存自己的更改。
- Markdown 支持章节定位、代码高亮及复制。问答和预览通过本地 KaTeX 排版公式，支持 `$...$`、`$$...$$`、`\(...\)` 和 `\[...\]`。外部编辑器也需要支持相应的数学扩展。
- 顶部可切换中文或 English。「外观」提供浅色、深色、海蓝、森林主题、背景图、透明度、模糊程度、本地笔记提示和临时会话退出提醒。

## 本地数据与隐私

| 位置 | 内容 |
| --- | --- |
| `%APPDATA%\知识库\config.json` | 接口、密钥、自定义模板与偏好。原配置损坏时，下次保存设置前先备份为 `config.original-*.json` |
| `%APPDATA%\知识库\pinned\` | 仅常驻会话的草稿、文字、图片及保存记录。取消常驻或确认关闭该常驻会话会移除对应副本 |
| `%APPDATA%\知识库\usage_stats.json` | 时间、模型、用途、用量、耗时、结果等统计。程序不在此写入问答正文、密钥和图片 |
| `%APPDATA%\知识库\wallpaper.json` | 用户选定的自定义背景 |
| 文档目录的 `.knowledge_base_meta.json` | 标签、手动关联、近期旧路径。备份文档时请一并保留 |

**默认沿用明文配置**。可在「模型管理 → 密钥保护」启用 Windows DPAPI，保存后保护问答和生图密钥。换电脑或 Windows 账户后可能需要重新填写。它只覆盖当前配置中的密钥，常驻会话、笔记和已有备份仍是明文。不要分享或提交这些文件。[Microsoft DPAPI 说明](https://learn.microsoft.com/en-us/windows/win32/SecCrypto/example-c-program-using-cryptprotectdata)

未常驻且未导出的会话正文只由应用在当前运行中维护，退出时清除。关闭前默认提醒尚未保存的临时内容。WebView2 使用一次性临时目录，正常退出后会尝试清理。提问、追问、总结及生图会把相关内容发送给所选接口，切换模型后继续追问也会向新接口发送本题历史。请确认中转站可信。

## 源码与构建

```powershell
git clone https://github.com/maryamirao289-coder/knowledgecool-v2.git
cd knowledgecool-v2
```

要复现 2.2.0，请在新克隆的目录中执行 `git switch --detach v2.2.0`。也可以直接下载 [2.2.0 源码包](https://github.com/maryamirao289-coder/knowledgecool-v2/releases/download/v2.2.0/KnowledgeCool-2.2.0-source.zip) 并解压。

[版本记录](CHANGELOG.md) · [报告问题](https://github.com/maryamirao289-coder/knowledgecool-v2/issues) · [全部发布版本](https://github.com/maryamirao289-coder/knowledgecool-v2/releases)

反馈问题时，请附上版本、操作步骤、预期和实际结果。截图前请遮住密钥、私人路径和问答内容。

开发环境使用 Python 3.11、Node.js 24、Windows x64 和 Edge。构建前退出正在运行的旧版。在源码目录执行以下命令。

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build_windows.ps1
.\.venv\Scripts\python.exe -X utf8 .\tools\package_release.py
```

构建脚本读取 `package.json` 版本，嵌入多尺寸图标和示例，隔离自检成功后更新根目录的 `知识库.exe`。旧文件备份在 `build\previous-<哈希前缀>.exe`。发布脚本在 `dist` 生成单文件 EXE、Windows 压缩包、源码包和 `SHA256SUMS.txt`，清单还包含仓库根目录 `CHANGELOG.md` 的校验值。单独调试时先执行 `npm.cmd run build`，再执行 `.\.venv\Scripts\python.exe knowledge_base.py`。

| 模块 | 职责 |
| --- | --- |
| `knowledge_base.py`、`core/service.py` | 桌面窗口、生命周期、界面调用、任务及统计 |
| `core/chat.py`、`transport.py`、`media.py`、`key_storage.py` | 提示词、两种接口协议、取消请求、图片及密钥 |
| `core/storage.py`、`graph.py`、`examples.py` | 文件、缓存、全文检索、引用解析、示例安装 |
| `ui/` | 工作台、阅读器、编辑器、Canvas 图谱、后台布局、控制台和设置。Vite 输出到 `ui-dist/` |
| `ui/art.js`、`build_icon.mjs` | 侧栏和 EXE 图标。修改图形后执行 `node build_icon.mjs` 重新生成 ICO |

### 测试与性能复测

```powershell
.\.venv\Scripts\python.exe -m unittest -q
npm.cmd test
npm.cmd run test:ui
npm.cmd run build
.\.venv\Scripts\python.exe -X utf8 knowledge_base.py --ui-self-test
.\.venv\Scripts\python.exe -X utf8 tests\benchmark.py
npm.cmd run benchmark
```

界面测试需要本机 Edge。自检使用临时目录，网络场景用模拟响应或本机回环服务，不请求真实模型。基准结果随机器、文档内容和磁盘负载变化。
