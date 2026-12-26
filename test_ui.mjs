import { withBrowser } from "./tests/edge.mjs";
import assert from "node:assert/strict";
await withBrowser(async (context, url) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1360, height: 850 });
  page.setDefaultTimeout(14000);
  // Allow Vite to pre-bundle dependencies after a fresh source extraction.
  page.setDefaultNavigationTimeout(35000);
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
  await page.goto(url);
  const click = (a) =>
    page
      .locator('[data-act="' + a + '"]')
      .first()
      .click();
  const shot = async (name) => {
    await page.waitForTimeout(250);
    await page.screenshot({
      path: ".qa/" + name + ".png",
      style: "#toast{visibility:hidden}",
    });
  };
  await page.waitForSelector("#draft");
  await shot("home");
  assert.equal(await page.evaluate(() => window.prepareExit()), "ready");
  await page.fill("#draft", "PWM");
  assert.equal(await page.evaluate(() => window.prepareExit()), "temporary");
  await click("send");
  await page.waitForSelector("article .katex");
  await shot("answer");
  await click("latest");
  assert.equal(await page.evaluate(() => window.prepareExit()), "temporary");
  await page.fill("#follow", "举个例子");
  await click("send");
  await page.waitForFunction(
    () => document.querySelectorAll(".answerMeta").length === 2,
  );
  assert.equal(await page.locator("#jumpTurn option").count(), 2);
  await page.selectOption("#jumpTurn", "0");
  await page.waitForFunction(
    () => document.querySelector("#reading").scrollTop < 8,
  );
  await page
    .locator("article")
    .first()
    .evaluate((el) => {
      window.cachedAnswer = el;
    });
  await click("library");
  await page.waitForSelector(".readingBody");
  await click("home");
  await page.waitForSelector("#jumpTurn");
  assert.ok(
    await page.evaluate(
      () => window.cachedAnswer === document.querySelector("article"),
    ),
  );
  await page.selectOption("#jumpTurn", "2");
  await page.waitForFunction(
    () => document.querySelector("#reading").scrollTop > 80,
  );
  await click("latest");
  assert.equal(await page.evaluate(() => window.prepareExit()), "temporary");
  await click("full");
  assert.equal(await page.evaluate(() => window.prepareExit()), "ready");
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
  assert.equal(await page.evaluate(() => window.prepareExit()), "temporary");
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
  await page.waitForSelector("#recentUsage .empty");
  await page.evaluate(() => {
    const mock = [];
    for (let day = 0; day < 9; day++) {
      const time = new Date();
      time.setDate(time.getDate() - day);
      time.setHours(11, 8, 2, 0);
      const prompt = 100 + day * 89,
        completion = [599, 1720, 512, 982, 333, 462, 453, 843, 1090][day];
      mock.push({
        profile: "默认接口",
        model: "qwen-plus",
        time: time.toISOString(),
        usage: { prompt, completion, total: prompt + completion },
        kind: "提问",
        status: "成功",
        attempts: 1,
        seconds: 2.1,
      });
    }
    const item = {
      model: "gpt-6.3-astra",
      profile: "Astra",
      time: new Date().toISOString(),
      kind: "追问",
    };
    mock.push(
      {
        ...item,
        seconds: 5.5,
        status: "成功",
        usage: { prompt: 881, completion: 654, total: 1535, estimated: true },
        attempts: 2,
      },
      { ...item, seconds: 0.75, status: "失败", failure: "429", attempts: 3 },
      { ...item, seconds: 99, status: "已中止", attempts: 1, kind: "AI总结" },
    );
    window.pywebview.api.statistics = () => mock;
  });
  await click("statsRefresh");
  await page.waitForSelector(".bar");
  assert.deepEqual(
    await page
      .locator(".stats strong")
      .allTextContents()
      .then((v) => [v[0], v[2], v[3]]),
    ["12", "90.9%", "2.3 s"],
  );
  await shot("console");
  await page.selectOption("#range", "1");
  assert.equal(await page.locator(".bar").count(), 24);
  await page.selectOption(
    "#modelStats",
    JSON.stringify(["Astra", "gpt-6.3-astra"]),
  );
  assert.deepEqual(await page.locator(".stats strong").allTextContents(), [
    "3",
    "≈1,535",
    "50%",
    "3.1 s",
  ]);
  await page.selectOption("#statusFilter", "失败");
  assert.equal(await page.locator("#recentUsage tbody tr").count(), 1);
  assert.match(await page.innerText("#entries"), /429/);
  await page.selectOption("#kind", "AI总结");
  await page.waitForSelector("#recentUsage .empty");
  await page.selectOption("#statusFilter", "已中止");
  assert.equal(await page.locator("#recentUsage tbody tr").count(), 1);
  await page.setViewportSize({ width: 890, height: 620 });
  await shot("console-compact");
  await page.setViewportSize({ width: 1360, height: 850 });
  await click("home");
  assert.equal(await page.inputValue("#draft"), "测试草稿");
  await click("theme");
  assert.equal(await page.locator("#appearance option").count(), 4);
  await page.uncheck("#warnTemporary");
  await page.selectOption("#appearance", "深色");
  await page.fill("#transparency", "82");
  await page.fill("#blur", "9");
  await page.selectOption("#fit", "contain");
  await page.setInputFiles("#upload", ".qa/home.png");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  await click("theme");
  assert.equal(await page.inputValue("#transparency"), "82");
  assert.equal(await page.isChecked("#warnTemporary"), false);
  assert.equal(await page.evaluate(() => window.prepareExit()), "ready");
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
  const list = page.locator('dialog [data-act="catalog"]');
  await list.locator("svg").waitFor();
  assert.ok((await list.boundingBox()).width > 60);
  assert.match(await list.textContent(), /模型列表/);
  await page.fill("#base", "https://example.org");
  assert.match(await page.innerText("#addressWarning"), /域名/);
  await page.fill("#base", "https://example.org/?key=never-show");
  assert.equal(await page.isVisible(".endpoint"), false);
  assert.doesNotMatch(await page.textContent("#addressWarning"), /never-show/);
  await page.fill("#requestTimeout", "5");
  await page.click("dialog .primary");
  await page.waitForSelector("#dialog-error:not(:empty)");
  await page.fill("#requestTimeout", "480");
  await page.fill("#base", "https://example.org/v1/responses");
  assert.equal(await page.inputValue("#apiFormat"), "responses");
  assert.match(await page.innerText(".endpoint"), /v1\/responses$/);
  assert.equal(await page.isVisible("#visionResponses"), false);
  await page.fill("#base", "https://example.org/v1");
  await page.selectOption("#apiFormat", "chat");
  await page.check("#stream");
  await page.check("#streamUsage");
  await page.uncheck("#stream");
  await page.check("#noRetry");
  await page.click('[data-pref="chat"] #modelName');
  await page.click('[data-act="prefTab"][data-val=modes]');
  await page.waitForSelector("#keyword");
  await page.click('[data-act="prefTab"][data-val=safety]');
  await page.check("#protectKeys");
  await page.click('[data-act="prefTab"][data-val=images]');
  await page.fill("#imgBase", "https://images.example.org/v1");
  await page.fill("#imgModel", "demo");
  await page.click("dialog .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  await click("settings");
  assert(await page.isChecked("#noRetry"));
  assert.equal(await page.inputValue("#requestTimeout"), "480");
  await page.click('[data-act="prefTab"][data-val=safety]');
  assert(await page.isChecked("#protectKeys"));
  await page.uncheck("#protectKeys");
  await page.click("dialog .primary");
  await page.waitForSelector("#dialog-error:not(:empty)");
  await page.click("#back");
  await page.waitForSelector("#settingsDiscard");
  await click("discardSettings");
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
  await page.fill("#draft", "Preserve my original question");
  await click("example");
  await page.keyboard.press("Control+z");
  assert.equal(
    await page.inputValue("#draft"),
    "Preserve my original question",
  );
  await page.click('[data-act="mode"][data-val="custom"]');
  await page.fill("#prompt", "Summarize my notes");
  await click("storePrompt");
  await page.fill("#promptName", "Review");
  await page.click("dialog footer .primary");
  await page.waitForSelector("#prompts option[value=Review]", {
    state: "attached",
  });
  await page.fill("#prompt", "Unsaved changes");
  await page.selectOption("#prompts", "");
  await page.click("dialog #back");
  assert.equal(await page.inputValue("#prompts"), "Review");
  assert.equal(await page.inputValue("#prompt"), "Unsaved changes");
  await page.click("[data-val=vision]");
  await page.waitForSelector("dialog footer .danger");
  await page.keyboard.press("Escape");
  assert.equal(await page.inputValue("#prompt"), "Unsaved changes");
  await page.click("[data-val=vision]");
  await page.click("dialog footer .danger");
  assert.equal(
    await page.inputValue("#draft"),
    "Preserve my original question",
  );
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
  await page.fill("#draft", "Keep my draft");
  await page.click('[data-act="mode"][data-val="keyword"]');
  await page.click("dialog #back");
  assert.equal(await page.getAttribute(".vision img", "src"), original);
  await click("viewImage");
  await page.click(".imageZoom img");
  await page.waitForSelector(".imageZoom.actual");
  assert.equal(
    await page.locator(".imageZoom img").evaluate((el) => el.naturalWidth),
    4096,
  );
  await page.keyboard.press("Escape");
  await click("removeImage");
  assert.equal(await page.locator(".vision img").count(), 0);
  assert.equal(await page.inputValue("#draft"), "Keep my draft");
  await page.setInputFiles("#upload", file);
  await page.waitForSelector(".vision img");
  await page.check("#compress");
  assert.match(await page.innerText("#imageInfo"), /2048 × 256/);
  await page.evaluate(() => {
    const ask = window.pywebview.api.ask;
    window.pywebview.api.ask = async (...args) => {
      window.sentImage = args[3][0].image;
      window.pywebview.api.ask = ask;
      return { error: "Test image upload failure" };
    };
  });
  await click("send");
  await page.waitForSelector('[data-act="editFailed"]');
  assert.match(
    await page.evaluate(() => window.sentImage.slice(0, 26)),
    /^data:image\/jpeg/,
  );
  await click("editFailed");
  await page.waitForSelector(".vision img");
  assert.equal(await page.isChecked("#compress"), false);
  assert.equal(await page.getAttribute(".vision img", "src"), original);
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
  await page.selectOption("#model", "");
  await page.waitForFunction(
    () => document.querySelector("#model").value === "默认接口",
  );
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
  await page.evaluate(() => {
    window.more = [];
    window.pywebview.api.ask = async (id, profile, opts, items) => {
      const text = items.at(-1).content;
      window.more.push(text);
      if (window.more.length === 1)
        return { error: "断流", partial: "只收到这半句", model: "test" };
      return {
        answer: "完整回答 " + text,
        usage: { total: 12 },
        seconds: 1,
        model: "test",
      };
    };
  });
  await click("resume");
  await page.waitForSelector(".incomplete");
  assert.match(await page.innerText(".incomplete"), /只收到这半句/);
  assert.deepEqual(await page.evaluate(() => more), ["one", "two"]);
  await page.waitForSelector("[data-act=resume]");
  await click("resume");
  await page.waitForSelector("[data-act=saveBatch]");
  assert.deepEqual(await page.evaluate(() => more), ["one", "two", "one"]);
  assert.equal(await page.locator(".incomplete").count(), 0);
  await page.fill("#follow", "单独追问");
  await click("send");
  await page.waitForFunction(
    () => document.querySelectorAll(".answerMeta").length === 2,
  );
  await shot("batch");
  const n = await page.evaluate(() => saves.length);
  await click("saveBatch");
  await page.uncheck(".batchList label:first-child input");
  await page.selectOption("#batchFormat", "txt");
  await page.selectOption("#batchStyle", "full");
  await page.click("dialog footer .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await page.evaluate(() => saves.length), n + 1);
  assert.deepEqual(
    await page.evaluate(() => [
      saves.at(-1)[0][0].content,
      saves.at(-1)[0].length,
      saves.at(-1)[1],
      saves.at(-1)[2],
    ]),
    ["two", 2, "full", "txt"],
  );
  assert.equal(await page.evaluate(() => more.length), 4);
  await click("new");
  await page.check("#batch");
  await page.fill("#draft", "1. PWM\n2) LED\n3.3V 电源\n-5V");
  await click("send");
  await page.waitForFunction(() => window.more.length === 8);
  assert.deepEqual(await page.evaluate(() => more.slice(-4)), [
    "PWM",
    "LED",
    "3.3V 电源",
    "-5V",
  ]);
  await click("latest");
  await page.waitForSelector("[data-act=readSaved]");
  await click("readSaved");
  await page.waitForSelector(".reader");
  await click("home");
  await click("pin");
  await page.click("dialog footer .primary");
  await page.waitForSelector(".pinned");
  await page.fill("#follow", "草稿最后的字");
  assert.equal(await page.evaluate(() => window.prepareExit()), "temporary");
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("pins"))[0].items[0].draft,
    ),
    "草稿最后的字",
  );
  // Editing a different provider must not silently reroute existing questions.
  const selected = await page.inputValue("#model");
  const other = selected === "Astra" ? "默认接口" : "Astra";
  await click("settings");
  await page.selectOption("#profile", other);
  await page.fill("#profileName", "另一个接口");
  await page.click("[data-act=prefTab][data-val=modes]");
  assert.ok(
    (await page.locator("#keyword option").allTextContents()).includes(
      "另一个接口",
    ),
  );
  await page.click("dialog footer .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await page.inputValue("#model"), selected);
  await click("settings");
  await page.selectOption("#profile", "另一个接口");
  await page.fill("#secret", "synthetic-only");
  await page.fill("#base", "https://second.example.org/v1");
  assert.equal(await page.inputValue("#secret"), "");
  await page.click("#useProfile");
  await page.click("dialog footer .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await page.inputValue("#model"), "另一个接口");
  await click("settings");
  await page.click("#remove");
  await page.waitForSelector("#removedProfile");
  await click("recoverProfile");
  assert.equal(await page.inputValue("#profile"), "另一个接口");
  assert.equal(await page.isVisible("#removedProfile"), false);
  await page.click("#remove");
  await page.click("dialog footer .primary");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await page.inputValue("#model"), "");
  await page.fill("#follow", "不应转发给其他模型");
  const lastCount = await page.evaluate(() => more.length);
  await click("send");
  assert.equal(await page.evaluate(() => more.length), lastCount);
  await page.selectOption("#model", selected);
  assert.equal(await page.inputValue("#model"), selected);
  await page.evaluate(() => {
    const save = window.pywebview.api.export;
    window.pywebview.api.export = () => {
      window.pywebview.api.export = async (...args) => {
        await new Promise((r) => (window.releaseWrite = r));
        return save(...args);
      };
      throw Error("模拟本地写入失败");
    };
  });
  await page.check("#save");
  await click("send");
  await page.waitForSelector("[data-act=retrySave]");
  const sent = await page.evaluate(() => more.length);
  const writes = await page.evaluate(() => saves.length);
  await click("retrySave");
  await page.waitForFunction(() => !!window.releaseWrite);
  assert.equal(await page.evaluate(() => window.prepareExit()), "saving");
  assert.ok(await page.isVisible("#writeStatus"));
  for (const id of [
    "#save",
    "#fmt",
    "[data-act=retrySave]",
    "[data-act=full]",
    "[data-act=send]",
  ])
    assert.ok(await page.isDisabled(id), id);
  await page.evaluate(() =>
    document.querySelector('[data-act="retrySave"]').click(),
  );
  await click("library");
  await click("home");
  assert.ok(await page.isDisabled("#fmt"));
  await page.evaluate(() => window.releaseWrite());
  await page.waitForSelector("[data-act=retrySave]", { state: "hidden" });
  assert.equal(await page.evaluate(() => more.length), sent);
  assert.equal(await page.evaluate(() => saves.length), writes + 1);
  assert.ok(await page.isEnabled("#fmt"));
  assert.ok(await page.isHidden("#writeStatus"));
  assert.equal(await page.evaluate(() => saves.at(-1)[1]), "full");
  assert.deepEqual(errors, []);
  console.log("Desktop interaction checks passed");
});
