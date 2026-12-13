import { chromium } from "playwright-core";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const server = await createServer({
  root: "ui",
  server: { host: "127.0.0.1", port: 5198 },
});
await server.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  await mkdir(".qa", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1360, height: 850 },
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 180));
  });
  await page.addInitScript(() => {
    const cfg = {
      theme: "浅色",
      selected_api_profile: "默认接口",
      api_profiles: {
        Astra: { model: "gpt-6.3-astra", base_url: "https://example.org/v1" },
        默认接口: { model: "qwen-plus", base_url: "https://example.org/v1" },
      },
      presets: { OpenAI: {} },
      custom_prompts: {},
      mode_model_bindings: {
        keyword: "默认接口",
        vision: "默认接口",
        detailed: "默认接口",
      },
      output_dir: "D:\\文档\\知识库",
    };
    const content =
      "# PWM 脉宽调制\n\n高电平时间为 \\(t_{\\text{on}}\\)。\n\n## 工作原理\n\n\\[D=\\frac{t_{\\text{on}}}{T}\\times 100\\%\\]\n\n### 计算示例\n\n**电压**与 $V_{out}$ 的关系。\n\n```python\nprint(1)\n```";
    window.calls = [];
    window.saves = [];
    window.pywebview = {
      api: {
        config: () => cfg,
        pins: () => JSON.parse(localStorage.getItem("pins") || "[]"),
        pin: (id, state) =>
          localStorage.setItem("pins", JSON.stringify(state ? [state] : [])),
        wallpaper: (data) => {
          if (data !== null) localStorage.setItem("bg", data);
          return localStorage.getItem("bg");
        },
        illustrate: async (...args) => {
          window.pic = args;
          return { name: "image.png", image: localStorage.getItem("bg") };
        },
        configure: (d) => Object.assign(cfg, d),
        documents: () => ({
          files: [
            { key: "控制/PWM.md", tags: ["电子"], mtime: 1700000000 },
            { key: "控制/PID.md", tags: [], mtime: 1700000000 },
          ],
          folders: ["控制"],
        }),
        read: () => content,
        statistics: () => [],
        progress: () => "",
        export: (...args) => {
          window.saves.push(args);
          return "测试.md";
        },
        ask: async (...args) => {
          window.calls.push(args);
          await new Promise((r) => setTimeout(r, 80));
          return {
            answer: content,
            usage: { total: 100 },
            model: "qwen-plus",
            seconds: 1.1,
          };
        },
      },
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  const click = (a) =>
    page
      .locator('[data-act="' + a + '"]')
      .first()
      .click();
  const shot = async (name) => {
    await page.waitForTimeout(250);
    await page.screenshot({ path: ".qa/" + name + ".png" });
  };
  await page.waitForSelector("#draft");
  await shot("home");
  await page.fill("#draft", "PWM");
  await click("send");
  await page.waitForSelector("article .katex");
  await shot("answer");
  await page.fill("#follow", "举个例子");
  await click("send");
  await page.waitForFunction(
    () => document.querySelectorAll(".answerMeta").length === 2,
  );
  await click("latest");
  await click("full");
  await page.evaluate(() => {
    const original = window.pywebview.api.export;
    window.pywebview.api.export = (...args) => {
      window.pywebview.api.export = original;
      throw Error("模拟写入失败");
    };
  });
  await click("summary");
  await page.waitForSelector("#summary");
  await click("saveSummary");
  await page.waitForSelector("[data-act=saveSummary]", { state: "hidden" });
  assert.deepEqual(
    await page.evaluate(() => calls.map((c) => c[3].length)),
    [1, 3, 4],
  );
  assert.deepEqual(await page.evaluate(() => saves.map((c) => c[1])), [
    "latest",
    "full",
    "summary",
  ]);
  await page.fill("#follow", "再解释一下");
  await click("send");
  await page.waitForFunction(
    () => document.querySelectorAll(".answerMeta").length === 3,
  );
  assert.equal(await page.locator("#summary").count(), 0);
  await click("new");
  await page.fill("#draft", "测试草稿");
  await click("library");
  await page.waitForSelector("article .katex");
  assert.equal(await page.locator("article .katex").count(), 3);
  assert.equal(await page.locator("article img").count(), 0);
  await shot("library");
  const position = () =>
    page.locator(".readingBody>.scroll.grow").evaluate((el) => el.scrollTop);
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator("[data-act=jump]").last().click();
    assert.ok((await position()) > 100);
    await page.locator("[data-act=jump]").first().click();
    assert.ok((await position()) < 50);
  }
  await page.evaluate(() => {
    window.pywebview.api.read = () =>
      '<img src="x" onerror="alert(1)">\n\n## 工作原理';
  });
  await click("refresh");
  await page.waitForSelector("article img", { state: "hidden" });
  await page.waitForSelector("article h2");
  assert.equal(await page.locator("article img").count(), 0);
  await page.fill("#search", "工作原理");
  await page.waitForSelector("mark");
  await click("console");
  await shot("console");
  await click("home");
  assert.equal(await page.inputValue("#draft"), "测试草稿");
  await click("theme");
  assert.equal(await page.locator("#appearance option").count(), 4);
  await page.selectOption("#appearance", "深色");
  await page.fill("#transparency", "82");
  await page.fill("#blur", "9");
  await page.selectOption("#fit", "contain");
  await page.setInputFiles("#upload", ".qa/home.png");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  await click("theme");
  assert.equal(await page.inputValue("#transparency"), "82");
  assert.equal(await page.inputValue("#blur"), "9");
  await page.fill("#blur", "1");
  await page.click("#back");
  await page.waitForFunction(
    () => document.body.style.getPropertyValue("--blur") === "9px",
  );
  assert.equal(
    await page.evaluate(
      () => getComputedStyle(document.body, "::before").backdropFilter,
    ),
    "blur(9px)",
  );
  await page.setViewportSize({ width: 890, height: 620 });
  await shot("small");
  await click("settings");
  await shot("settings");
  await page.click("dialog summary");
  await page.fill("#imgBase", "https://images.example.org/v1");
  await page.fill("#imgModel", "demo");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  await page.check("#batch");
  await page.fill("#draft", "PID\nLED");
  await click("send");
  await page.waitForFunction(
    () =>
      window.calls.length === 6 && !document.querySelector("#follow").disabled,
  );
  await page.selectOption("#items", "1");
  await page.fill("#follow", "第二个追问");
  await click("send");
  await page.waitForFunction(() => window.calls.length === 7);
  assert.equal(await page.evaluate(() => calls.at(-1)[3][0].content), "LED");
  await page.waitForFunction(() => !document.querySelector("#follow").disabled);
  await click("new");
  await page.selectOption("#language", "en");
  await page.waitForSelector("html[lang=en]");
  await page.setViewportSize({ width: 1320, height: 860 });
  await page.waitForSelector("#toast.show", { state: "hidden" });
  await shot("english");
  assert.equal(await page.locator("[data-act=settings]").count(), 1);
  await page.click("[data-val=vision]");
  const original = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 4096;
    canvas.height = 512;
    canvas.getContext("2d").fillText("const answer = 42;", 10, 20);
    return canvas.toDataURL();
  });
  const file = {
    name: "code.png",
    mimeType: "image/png",
    buffer: Buffer.from(original.split(",")[1], "base64"),
  };
  await page.setInputFiles("#upload", file);
  await page.waitForSelector(".vision img");
  assert.equal(await page.isChecked("#compress"), false);
  await page.check("#compress");
  assert.match(await page.innerText("#imageInfo"), /2048 × 256/);
  await page.uncheck("#compress");
  assert.match(await page.innerText("#imageInfo"), /4096 × 512/);
  await page.fill("#draft", "Describe this");
  await click("send");
  await page.waitForSelector(".answerMeta");
  assert.ok(
    await page.evaluate(() =>
      calls.at(-1)[3][0].image.startsWith("data:image/png"),
    ),
  );
  assert.equal(await page.evaluate(() => calls.at(-1)[3][0].image), original);
  await click("illustrate");
  assert.equal(await page.locator("#design option").count(), 4);
  await page.selectOption("#design", "custom");
  await page.fill("#instructions", "pastel");
  await page.click("dialog .primary");
  await page.waitForSelector(".graphic");
  assert.equal(await page.evaluate(() => pic[2]), "pastel");
  await click("pin");
  await page.click("dialog .primary");
  await page.waitForSelector(".pinned");
  await page.reload();
  await page.waitForSelector(".answerMeta");
  assert.equal(await page.locator(".question").innerText(), "Describe this");
  await page.fill("#follow", "check again");
  await click("send");
  await page.waitForFunction(
    () => document.querySelectorAll(".answerMeta").length === 2,
  );
  assert.equal(await page.evaluate(() => calls.at(-1)[3][0].image), original);
  await click("pin");
  await page.click("dialog .danger");
  await page.waitForSelector(".pinned", { state: "hidden" });
  await page.reload();
  await page.waitForSelector("#draft");
  await page.selectOption("#model", "Astra");
  await page.click("[data-val=detailed]");
  await page.click("[data-val=vision]");
  await page.setInputFiles("#upload", file);
  await page.waitForSelector(".vision img");
  await page.check("#compress");
  await page.fill("#draft", "compressed");
  await click("send");
  await page.waitForSelector(".answerMeta");
  assert.deepEqual(
    await page.evaluate(async () => {
      const img = new Image();
      img.src = calls.at(-1)[3][0].image;
      await img.decode();
      return [img.width, img.height];
    }),
    [2048, 256],
  );
  await click("new");
  await click("library");
  await click("home");
  assert.equal(await page.inputValue("#model"), "Astra");
  await click("new");
  await page.selectOption("#model", "默认接口");
  await page.click('[data-act=session][data-val="1"]');
  assert.equal(await page.inputValue("#model"), "Astra");
  await page.click("[data-val=keyword]");
  await page.check("#batch");
  await page.fill("#draft", "one\\ntwo".replace("\\n", "\n"));
  await page.evaluate(() => {
    window.count = 0;
    window.pywebview.api.ask = (id) =>
      new Promise((r) => {
        window.count++;
        window.pywebview.api.cancel = (key) => {
          if (key === id) r({ error: "已中止" });
        };
      });
  });
  await click("send");
  await click("stop");
  await page.waitForSelector("[data-act=retry]");
  assert.equal(await page.evaluate(() => window.count), 1);
  assert.deepEqual(errors, []);
  console.log("Desktop interaction checks passed");
} finally {
  await browser.close();
  await server.close();
}
