// Local end-to-end checks: Edge -> real Desktop API -> disposable notes.
import { chromium } from "playwright-core";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer as createGateway } from "node:http";

const python =
  process.env.KC_PYTHON ||
  (existsSync(".venv/Scripts/python.exe")
    ? ".venv/Scripts/python.exe"
    : "python");
const child = spawn(python, ["tests/bridge.py"], {
  stdio: ["pipe", "pipe", "inherit"],
  windowsHide: true,
});
const pending = [];
createInterface({ input: child.stdout }).on("line", (line) => {
  const { resolve, reject } = pending.shift();
  const reply = JSON.parse(line);
  if (reply.error) reject(Error(reply.error));
  else resolve(reply.result);
});
child.on("exit", () => {
  for (const { reject } of pending) reject(Error("Bridge exited"));
});
function rpc(name, ...args) {
  return new Promise((resolve, reject) => {
    pending.push({ resolve, reject });
    child.stdin.write(JSON.stringify([name, args]) + "\n");
  });
}
const server = await createServer({
  root: "ui",
  server: { host: "127.0.0.1", port: 5199 },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "msedge", headless: true });
  await mkdir(".qa", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1400, height: 886 },
  });
  page.setDefaultTimeout(7000);
  page.setDefaultNavigationTimeout(35000);
  const errors = [];
  page.on("pageerror", (err) => {
    errors.push(err.message);
    console.log("pageerror", err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "log")
      console.log("console", msg.text().slice(0, 160));
  });
  await page.exposeFunction("bridge", rpc);
  await page.addInitScript(() => {
    window.pywebview = {
      api: new Proxy(
        {},
        {
          get:
            (_, method) =>
            (...args) =>
              window.bridge(method, ...args),
        },
      ),
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  const click = (action) =>
    page.locator(`[data-act="${action}"]`).first().click();
  const shot = async (name) => {
    await page.waitForTimeout(220);
    await page.screenshot({
      path: ".qa/" + name + ".png",
      style: "#toast{visibility:hidden}",
    });
  };
  const ready = () => page.waitForSelector('canvas[data-layout="ready"]');
  const chooseNode = async (q) => {
    await page.fill("#mapSearch", q);
    await shot("graph-search");
    await page.locator("#mapResults button").first().click();
    await page.waitForSelector(".nodeDetails");
  };
  await page.waitForSelector("#draft");
  await page.keyboard.press("F1");
  await page.waitForSelector("dialog #quickHelp");
  await shot("help");
  await page.keyboard.press("Escape");
  await click("graph");
  await page.waitForSelector(".mapEmpty");
  await shot("graph-empty");
  await page.click(".mapEmpty [data-act=exampleNotes]");
  await page.waitForSelector("dialog[open]");
  await page.click("dialog #back");
  assert.equal((await rpc("documents", "")).files.length, 0);
  await click("firstNote");
  await page.waitForSelector("dialog #noteName");
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog", { state: "hidden" });
  await rpc("seed");
  await click("home");
  await page.fill("#draft", "PWM");
  await page.waitForSelector('#quickNotes [data-note="控制/PWM.md"]');
  await shot("suggest");
  await page.click("#quickNotes [data-note]");
  await page.waitForSelector(".reader article .katex");
  await click("focus");
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#search:focus");
  await click("home");
  assert.equal(await page.inputValue("#draft"), "PWM");
  await click("fullSearch");
  assert.equal(await page.inputValue("#search"), "PWM");
  await page.waitForSelector(".entry mark");
  await click("home");
  await page.check("#batch");
  assert.equal(await page.isVisible("#quickNotes"), false);
  await page.uncheck("#batch");
  await page.fill("#draft", "");
  await click("graph");
  await page.waitForSelector(".mapGuide");
  await click("refreshMap");
  await page.waitForSelector(".mapGuide");
  await ready();
  await shot("graph");
  assert.equal(await page.locator("[data-act=relayout] svg").count(), 1);
  await page.click('[data-act="reviewNotes"][data-val="missingDocs"]');
  assert.match(await page.innerText(".reviewNotes .nodeItem"), /未整理/);
  await page.click(".reviewNotes .nodeItem");
  await page.waitForSelector(".inspector .unresolved");
  assert.equal(await page.textContent(".nodeDetails h2"), "串口");
  await click("mapOverview");
  await page.click('[data-act="reviewNotes"][data-val="unlinkedDocs"]');
  assert.equal(await page.locator(".reviewNotes .nodeItem").count(), 1);
  await page.click(".reviewNotes .nodeItem");
  assert.equal(await page.textContent(".nodeDetails h2"), "其他");
  await click("mapOverview");
  await click("relayout");
  await ready();
  await chooseNode("PWM");
  assert.equal(await page.textContent(".nodeDetails h2"), "PWM");
  await shot("graph-node");
  await click("askKeyword");
  await page.waitForSelector("#draft");
  assert.equal(await page.inputValue("#draft"), "PWM");
  assert.equal(await page.locator(".history [data-act=session]").count(), 2);
  assert.equal((await rpc("statistics")).length, 0);
  await click("graph");
  await ready();
  assert.equal(await page.textContent(".nodeDetails h2"), "PWM");
  await click("findPath");
  await page.fill("#targetSearch", "其他.txt");
  await page.click("dialog .primary");
  await page.waitForFunction(() =>
    document.querySelector("#dialog-error")?.innerText.includes("连通"),
  );
  await page.fill("#targetSearch", "PID.md");
  await page.check("#explicitLinks");
  await page.click("dialog .primary");
  await page.waitForSelector(".routeDetails");
  assert.equal(await page.locator(".routeStep").count(), 3);
  await shot("route");
  await page.locator(".routeStep [data-act=openDoc]").last().click();
  await page.waitForSelector('.readerBar strong[title="控制/PID.md"]');
  await click("returnGraph");
  await page.waitForSelector(".routeDetails");
  await click("clearPath");
  await chooseNode("PWM");
  const center = async () => {
    await ready();
    await page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        ),
    );
    const r = await page.locator("#map").boundingBox();
    return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
  };
  // Exercise hit-testing after the panel changes size.
  await click("closeInspector");
  let [x, y] = await center();
  await page.mouse.move(x, y);
  await page.waitForSelector(".nodeTip:not([hidden])");
  assert.match(await page.textContent(".nodeTip"), /PWM/);
  await page.mouse.dblclick(x, y, { delay: 75 });
  await page.waitForSelector('.readerBar strong[title="控制/PWM.md"]');
  await click("returnGraph");
  [x, y] = await center();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 62, y + 58, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(x - 61, y + 59);
  await page.waitForSelector(".nodeTip:not([hidden])");
  assert.match(await page.textContent(".nodeTip"), /PWM/);
  const startZoom = await page.textContent(".zoomPercent");
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(
    (v) => document.querySelector(".zoomPercent").textContent !== v,
    startZoom,
  );
  const movedZoom = await page.textContent(".zoomPercent");
  await click("refreshMap");
  await page.waitForFunction(
    () => !document.querySelector("[data-act=refreshMap]").disabled,
  );
  await center();
  assert.equal(await page.textContent(".zoomPercent"), movedZoom);
  await page.mouse.move(x - 61, y + 59);
  await page.waitForSelector(".nodeTip:not([hidden])");
  assert.match(await page.textContent(".nodeTip"), /PWM/);
  await page.mouse.click(x - 61, y + 59);
  await page.waitForSelector(".nodeDetails", { state: "visible" });
  await click("focusNode");
  await ready();
  await shot("graph-focus");
  await page.selectOption("#depth", "2");
  await click("global");
  await click("layers");
  await page.check('[data-layer="folder"]');
  await page.uncheck('[data-layer="mention"]');
  await shot("graph-filter");
  await click("layers");
  await page.selectOption("#mapFolder", "电路");
  assert.match(await page.innerText(".mapStatus"), /5 /);
  await page.selectOption("#mapFolder", "");
  await chooseNode("PWM");
  await click("linkDoc");
  await page.fill("#findTarget", "其他.txt");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  await page.waitForSelector("[data-act=unlink]");
  assert.equal(
    (await rpc("graph")).edges.filter((e) => e.kind === "manual").length,
    2,
  );
  await click("unlink");
  await page.click("dialog .danger");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(
    (await rpc("graph")).edges.filter((e) => e.kind === "manual").length,
    1,
  );
  await click("openDoc");
  await page.waitForSelector("article .katex");
  assert.equal(await page.innerText(".readerBar strong"), "PWM.md");
  await shot("reader");
  await page.keyboard.press("Control+f");
  await page.waitForSelector("#findText:focus");
  await page.fill("#findText", "周期");
  await page.waitForFunction(
    () => document.querySelectorAll(".readingBody mark").length >= 2,
  );
  await page.keyboard.press("Enter");
  assert.match(await page.innerText("#matchBar"), /2 \/ /);
  await page.keyboard.press("Shift+Enter");
  assert.match(await page.innerText("#matchBar"), /1 \/ /);
  await page.keyboard.press("Escape");
  await page.waitForSelector("#findText", { state: "hidden" });
  assert.equal(await page.locator(".readingBody mark").count(), 0);
  assert.equal(await page.inputValue("#search"), "");
  assert.ok(await page.locator(".readingBody article .katex").count());
  await page.locator("article .noteLink").first().click();
  await page.waitForSelector('.readerBar strong[title="控制/占空比.md"]');
  assert.ok(
    await page
      .locator(".readingBody>.scroll.grow")
      .evaluate((el) => el.scrollTop > 60),
  );
  await page.keyboard.press("Alt+ArrowLeft");
  await page.waitForSelector('.readerBar strong[title="控制/PWM.md"]');
  await click("nextDoc");
  await page.waitForSelector('.readerBar strong[title="控制/占空比.md"]');
  await click("relations");
  await page.waitForSelector('[data-kind="back"]');
  await shot("reader-relations");
  await page.locator('[data-kind=back] [data-val="控制/PWM.md"]').click();
  await page.waitForSelector('.readerBar strong[title="控制/PWM.md"]');
  assert.equal(await page.innerText(".backlinkTarget"), "计算占空比");
  await page.locator(".readerBar [data-act=localGraph]").first().click();
  await ready();
  await page.waitForSelector("#depth");
  await click("openDoc");
  await page.waitForSelector('.readerBar strong[title="控制/PWM.md"]');
  await click("editNote");
  await page.waitForSelector("#noteBody");
  await shot("edit");
  await page.fill("#noteBody", "# 临时修改\n\n我的笔记");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".discard");
  await click("keepEditing");
  await rpc("external", "控制/PWM.md", "# 稳妥保留外部修改");
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() =>
    document.querySelector("#dialog-error")?.textContent.includes("外部更改"),
  );
  assert.equal(await rpc("read", "控制/PWM.md"), "# 稳妥保留外部修改");
  await page.check("#saveAs");
  await page.fill("#noteName", "PWM 备份");
  await page.click("dialog footer .primary");
  await page.waitForSelector('.readerBar strong[title="控制/PWM 备份.md"]');
  await click("newNote");
  await page.fill("#noteName", "电源控制实录");
  await page.fill(
    "#noteBody",
    "# 电源控制实录\n\n## 一、小结\n\n使用 [[控制/PWM]] 调试。周期、周期。\n\n",
  );
  await page.locator("#noteBody").press("Control+End");
  await click("insertRef");
  await page.fill("#findNote", "LDO");
  await click("addRef");
  await page.waitForSelector("#notePreview article [data-note]:nth-of-type(1)");
  await page.keyboard.press("Control+s");
  await page.waitForSelector('.readerBar strong[title="电源控制实录.md"]');
  const written = await rpc("read", "电源控制实录.md");
  assert.ok(written.includes("[[控制/PWM]]") && written.includes("LDO.md"));
  assert.equal(await page.locator("article .noteLink").count(), 2);
  await page.fill("#search", "周期");
  await page.waitForSelector("article mark");
  await click("nextMark");
  assert.match(await page.innerText("#matchBar"), /2 \/ 2/);
  await shot("reader-search");
  await click("prevMark");
  assert.match(await page.innerText("#matchBar"), /1 \/ 2/);
  await page.fill("#search", "");
  await page.waitForSelector(".snippet", { state: "hidden" });
  await click("docMenu");
  await click("rename");
  await page.fill("#value", "笔记改名");
  await page.click("dialog footer .primary");
  await page.waitForSelector('.readerBar strong[title="笔记改名.md"]');
  await click("editNote");
  await page.fill("#noteBody", "临时内容");
  await page.click("dialog #back");
  await click("discard");
  assert.equal(await rpc("read", "笔记改名.md"), written);
  await click("returnGraph");
  await ready();
  if (await page.locator("#depth").count()) await click("global");
  await page.selectOption("#language", "en");
  await page.waitForSelector("html[lang=en]");
  await click("theme");
  await page.selectOption("#appearance", "深色");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  await page.setViewportSize({ width: 865, height: 615 });
  await ready();
  await shot("graph-small");
  await click("closeInspector");
  await click("fit");
  await shot("graph-dark");
  await click("zoomIn");
  await click("zoomOut");
  await page.locator("#map").focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForSelector(".nodeDetails");
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.selectOption("#language", "zh");
  await page.waitForSelector("html[lang=zh-CN]");
  await page.waitForSelector("#mapFolder");
  await rpc("seed", 70);
  await click("refreshMap");
  await page.waitForFunction(() =>
    document.querySelector(".mapStatus")?.innerText.includes("86 "),
  );
  await ready();
  await click("fit");
  await shot("graph-large");
  await chooseNode("PWM");
  await page.waitForSelector("[data-kind=back] [data-act=moreLinks]");
  assert.equal(await page.locator("[data-kind=back] .relationRow").count(), 12);
  await page.click("[data-kind=back] [data-act=moreLinks]");
  assert.equal(await page.locator("[data-kind=back] .relationRow").count(), 60);
  await chooseNode("串口");
  await click("resolveRef");
  await page.waitForSelector("#noteBody");
  assert.equal(await page.inputValue("#noteName"), "未整理");
  assert.equal(await page.inputValue("#noteFolder"), "嵌入式");
  await page.click("dialog #back");
  assert.ok(
    !(await rpc("documents", "")).files.some((f) =>
      f.key.endsWith("未整理.md"),
    ),
  );
  await click("openDoc");
  await page.locator("article .noteLink").last().click();
  await page.waitForSelector("#noteBody");
  await page.fill("#noteBody", "# 未整理\n\n待补充");
  await page.keyboard.press("Control+s");
  await page.waitForSelector('.readerBar strong[title="嵌入式/未整理.md"]');
  assert.equal((await rpc("graph")).missing["嵌入式/串口.md"], undefined);
  await rpc("save_note", "", "同名", "控制", "# 甲", "");
  await rpc("save_note", "", "同名", "电路", "# 乙", "");
  await rpc("save_note", "", "目录", "", "[[同名]]", "");
  await page.fill("#search", "目录.md");
  await page.waitForSelector('.readerBar strong[title="目录.md"]');
  await page.locator("article .noteLink").click();
  await page.waitForSelector("#resolveTarget");
  await page.selectOption("#resolveTarget", "电路/同名.md");
  await page.click("dialog .primary");
  await page.waitForSelector('.readerBar strong[title="电路/同名.md"]');
  assert.equal(await rpc("read", "目录.md"), "[[同名]]");
  await click("newNote");
  await page.fill("#noteName", "自动补全测试");
  await page.fill("#noteBody", "# 快速引用\n\n参考 [[同名");
  await page.waitForSelector("#refMatches [aria-selected=true]");
  assert.equal(await page.locator("#refMatches button").count(), 2);
  const choice = await page
    .locator("#refMatches button")
    .last()
    .getAttribute("title");
  await page.keyboard.press("ArrowDown");
  await shot("completion");
  await page.keyboard.press("Enter");
  assert.ok(
    (await page.inputValue("#noteBody")).includes("[[/" + choice + "|同名]]"),
  );
  await page.keyboard.press("Control+z");
  assert.ok((await page.inputValue("#noteBody")).endsWith("[[同名"));
  await page.fill("#noteBody", "提到 [[PID");
  await page.waitForSelector("#refMatches button");
  await page.click("#refMatches button");
  assert.equal(await page.inputValue("#noteBody"), "提到 [[/控制/PID.md|PID]]");
  await page.click("dialog #back");
  await click("discard");
  const selectPair = async () => {
    await page.check('.entry input[data-key="目录.md"]');
    await page.check('.entry input[data-key="笔记改名.md"]');
  };
  await selectPair();
  await click("tagMany");
  await page.fill("#batchValue", "专项 #测试");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  await page.selectOption("#tagFilter", "专项");
  await page.waitForFunction(
    () => document.querySelectorAll(".entry").length === 2,
  );
  await click("all");
  await click("tagMany");
  await page.selectOption("#tagMode", "remove_tags");
  await page.fill("#batchValue", "测试");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  await selectPair();
  await click("moveMany");
  await page.selectOption("#batchValue", "控制");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await page.inputValue("#folderFilter"), "控制");
  const rows = (await rpc("documents", "专项")).files;
  assert.deepEqual(rows.map((f) => f.key).sort(), [
    "控制/目录.md",
    "控制/笔记改名.md",
  ]);
  assert.ok(rows.every((f) => f.tags.length === 1 && f.tags[0] === "专项"));
  assert.equal(await rpc("read", "控制/笔记改名.md"), written);
  await rpc(
    "save_note",
    "",
    "长篇",
    "控制",
    "# 长篇\n\n" + "识别".repeat(150010),
    "",
  );
  await page.fill("#search", "长篇");
  await page.waitForSelector(".largeInfo");
  await page.keyboard.press("Control+f");
  await page.fill("#findText", "识别");
  await page.waitForFunction(() =>
    document.querySelector("#matchBar").textContent.includes("2500+"),
  );
  assert.equal(await page.locator("article mark").count(), 2500);
  await page.keyboard.press("Escape");
  await click("raw");
  await page.waitForSelector("article h1");
  assert.ok((await page.innerText("article")).length > 300000);
  await rpc("empty");
  await page.reload();
  await page.waitForSelector("#draft");
  await page.setViewportSize({ width: 1480, height: 930 });
  await click("graph");
  await page.click(".mapEmpty [data-act=exampleNotes]");
  await page.waitForSelector("dialog[open]");
  await page.click("dialog .primary");
  await page.waitForSelector(
    '.readerBar strong[title="电子入门/从这里开始.md"]',
  );
  await page.click("article .noteLink");
  await page.waitForSelector('.readerBar strong[title="电子入门/信号/PWM.md"]');
  const demo = await rpc("graph");
  assert.equal(demo.files.length, 8);
  assert.deepEqual(demo.missing, {});
  assert.deepEqual(demo.skipped, []);
  await page.waitForSelector("article h1");
  let formulaCount = 0,
    refCount = 0;
  for (const file of demo.files) {
    await page.click(`.entry button[data-val="${file.key}"]`);
    await page.waitForSelector(`.readerBar strong[title="${file.key}"]`);
    await page.waitForSelector("article h1");
    formulaCount += await page.locator("article .katex").count();
    refCount += await page.locator("article .noteLink").count();
    assert.equal(await page.locator("article .katex-error").count(), 0);
    if (file.key.endsWith("PWM.md")) {
      await shot("example-pwm");
      await click("editNote");
      await page.waitForSelector("#notePreview article .katex");
      await page.waitForFunction(
        () => document.querySelector("#noteBody").scrollTop === 0,
      );
      await shot("example-editor");
      await page
        .locator("#noteBody")
        .evaluate((el) => (el.scrollTop = el.scrollHeight));
      await page.waitForFunction(
        () => document.querySelector("#notePreview").scrollTop > 50,
      );
      await page.keyboard.press("Escape");
    }
    if (file.key.endsWith("定时计数.md"))
      assert.equal(await page.locator("article .codecopy").count(), 1);
  }
  assert.ok(formulaCount >= 30 && refCount >= 15);
  await click("graph");
  await ready();
  await shot("example-map");
  await chooseNode("PWM");
  await click("findPath");
  await page.fill("#targetSearch", "PI 调节");
  await page.check("#explicitLinks");
  await page.click("dialog .primary");
  await page.waitForSelector(".routeDetails");
  await shot("example-route");
  console.log("Example notes", { formulas: formulaCount, links: refCount });
  // Exercise the whole path through the actual HTTP adapter and local files.
  // The seventh reply ends mid-stream. The eighth should still be requested.
  const requests = [];
  const gateway = createGateway(async (req, res) => {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    requests.push({
      path: req.url,
      auth: !!req.headers.authorization,
      payload,
    });
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
    if (req.url === "/v1/responses") {
      const text = "这是模拟视觉回答。";
      const event = (type, detail) =>
        res.write(
          "event: " +
            type +
            "\ndata: " +
            JSON.stringify({ type, ...detail }) +
            "\n\n",
        );
      event("response.output_text.delta", { delta: text.slice(0, 4) });
      event("response.output_text.delta", { delta: text.slice(4) });
      event("response.output_text.done", { text });
      event("response.completed", {
        response: {
          status: "completed",
          output_text: text,
          usage: { input_tokens: 40, output_tokens: 6 },
        },
      });
      return res.end();
    }
    const broken = requests.length === 7;
    const answer = broken
      ? "未完成片段"
      : requests.length === 11
        ? "# PWM 技术文档\n\n按主题整理"
        : "完整回答 " + payload.messages.at(-1).content;
    const emit = (part) => res.write("data: " + JSON.stringify(part) + "\n\n");
    emit({ choices: [{ delta: { content: answer } }] });
    if (broken) return res.end();
    emit({ choices: [{ delta: {}, finish_reason: "stop" }] });
    emit({
      choices: [],
      usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
    });
    res.end("data: [DONE]\n\n");
  });
  try {
    await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
    await rpc("test_endpoint", gateway.address().port);
    await page.reload();
    await page.waitForSelector("#draft");
    await page.check("#save");
    await page.check("#batch");
    const topics = ["ADC", "DAC", "I2C", "SPI", "UART", "GPIO", "PWM", "PID"];
    await page.fill("#draft", topics.join("\n"));
    await click("send");
    await page.waitForSelector("[data-act=resume]");
    assert.equal(requests.length, 8);
    for (const [index, { path, auth, payload }] of requests.entries()) {
      assert.equal(path, "/v1/chat/completions");
      assert.equal(auth, false);
      assert.equal(payload.stream_options.include_usage, true);
      assert.equal(payload.messages.length, 2);
      assert.equal(payload.messages[1].content, topics[index]);
    }
    assert.equal((await rpc("documents", "")).files.length, 15);
    assert.equal((await rpc("documents", "未完成片段")).files.length, 0);
    await page.selectOption("#items", "6");
    assert.match(await page.innerText(".incomplete"), /未完成片段/);
    await click("resume");
    await page.waitForSelector("[data-act=saveBatch]");
    assert.equal(requests.length, 9);
    assert.equal(requests[8].payload.messages[1].content, "PWM");
    assert.equal((await rpc("documents", "")).files.length, 16);
    await page.fill("#follow", "高电平多长？");
    await click("send");
    await page.waitForFunction(
      () => document.querySelectorAll(".answerMeta").length === 2,
    );
    assert.deepEqual(
      requests[9].payload.messages.slice(1).map((m) => m.content),
      ["PWM", "完整回答 PWM", "高电平多长？"],
    );
    assert.equal((await rpc("documents", "")).files.length, 16);
    await click("summary");
    await page.waitForSelector("#summary");
    const summary = JSON.stringify(requests[10].payload.messages);
    assert.match(summary, /高电平多长/);
    assert.match(summary, /完整回答 PWM/);
    assert.doesNotMatch(summary, /未完成片段|完整回答 PID|完整回答 ADC/);
    assert.equal((await rpc("documents", "")).files.length, 17);
    const log = await rpc("statistics");
    assert.equal(log.length, 11);
    assert.equal(log.filter((row) => row.status === "失败").length, 1);
    assert.equal(log[6].attempts, 1);
    assert.equal(
      log.reduce((sum, r) => sum + (r.usage.total || 0), 0),
      200,
    );
    assert.doesNotMatch(JSON.stringify(log), /未完成片段|高电平多长/);
    console.log(
      "HTTP batch: 8 initial calls, 1 interrupted, 1 manual retry, 1 isolated follow-up and 1 summary passed",
    );
    await click("new");
    await click("settings");
    await page.selectOption("#apiFormat", "responses");
    await page.click("dialog footer .primary");
    await page.waitForSelector("dialog", { state: "hidden" });
    await page.click("[data-val=vision]");
    const original = await page.evaluate(() => {
      const img = document.createElement("canvas");
      img.width = 4096;
      img.height = 430;
      img.getContext("2d").fillText("PWM 0.25 / 1ms", 100, 80);
      return img.toDataURL("image/png");
    });
    await page.setInputFiles("#upload", {
      name: "signal.png",
      mimeType: "image/png",
      buffer: Buffer.from(original.split(",")[1], "base64"),
    });
    await page.waitForSelector(".vision img");
    assert.equal(await page.isChecked("#compress"), false);
    await page.fill("#draft", "图上的周期是多长？");
    await click("send");
    await page.waitForSelector(".answerMeta");
    await page.fill("#follow", "换算成频率");
    await click("send");
    await page.waitForFunction(
      () => document.querySelectorAll(".answerMeta").length === 2,
    );
    await click("summary");
    await page.waitForSelector("#summary");
    assert.equal(requests.length, 14);
    for (const { path, payload, auth } of requests.slice(11)) {
      assert.equal(path, "/v1/responses");
      assert.equal(auth, false);
      assert.equal(payload.stream, true);
      assert.equal(payload.store, false);
      assert.equal(payload.stream_options, undefined);
    }
    for (const { payload } of requests.slice(11, 13)) {
      const [question, picture] = payload.input[1].content;
      assert.equal(question.type, "input_text");
      assert.equal(picture.type, "input_image");
      assert.equal(picture.image_url, original);
    }
    assert.equal(requests[12].payload.input.at(-1).content, "换算成频率");
    const visionSummary = JSON.stringify(requests[13].payload.input);
    assert.match(visionSummary, /图上的周期是多长/);
    assert.match(visionSummary, /换算成频率/);
    assert.doesNotMatch(visionSummary, /base64|input_image/);
    const usage = await rpc("statistics");
    assert.equal(usage.length, 14);
    assert.ok(
      usage.slice(-3).every((r) => r.status === "成功" && r.usage.total === 46),
    );
    assert.equal((await rpc("documents", "base64")).files.length, 0);
    assert.deepEqual(await rpc("pins"), []);
    console.log(
      "Responses over HTTP: full-resolution image, follow-up, text-only summary and usage passed",
    );
  } finally {
    gateway.closeAllConnections();
    gateway.close();
  }
  assert.deepEqual(errors, []);
  console.log("Graph, desktop bridge and workspace checks passed");
} finally {
  child.stdin.end();
  await browser?.close();
  await server.close();
}
