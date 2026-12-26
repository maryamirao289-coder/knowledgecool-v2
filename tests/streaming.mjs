import assert from "node:assert/strict";
import { workspaceTests } from "./workspace.mjs";

await workspaceTests(async ({ page, click, errors, rpc, shot }) => {
  await rpc("test_endpoint", 33331);
  await page.reload();
  await page.waitForSelector("#draft");
  await page.evaluate(() => {
    window.reply = "";
    window.requests = 0;
    window.pywebview.api = new Proxy(window.pywebview.api, {
      get(target, method) {
        if (method === "ask")
          return () =>
            new Promise((resolve) => {
              window.done = resolve;
              window.requests++;
            });
        if (method === "progress")
          return async (_, offset) => {
            const points = Array.from(window.reply);
            return {
              offset,
              delta: points.slice(offset).join(""),
              length: points.length,
            };
          };
        return target[method];
      },
    });
  });
  const append = (next) =>
    page.evaluate((next) => {
      window.reply += next;
    }, next);
  const top = () => page.locator("#reading").evaluate((el) => el.scrollTop);
  await page.fill("#draft", "PWM 占空比与频率");
  await page.check("#save");
  await click("send");
  await page.waitForFunction(() => !!window.done);
  assert.equal(
    await page.evaluate(() => window.prepareExit(true)),
    "busy|temporary",
  );
  await append(
    "## 一、周期与频率\n\n一个 PWM 周期由高电平和低电平组成。设高电平时间为 \\(t_{on}\\)，低电平时间为 \\(t_{off}\\)。\n\n\\[\nf=\\frac{1}{T}\n",
  );
  await page.waitForSelector("#partial .katex");
  assert.equal(await page.locator("#partial .katex-display").count(), 0);
  await page.evaluate(() => {
    window.first = document.querySelector("#partial .katex");
  });
  await append("\\]\n\n**计时器示例**\n\n```c\nuint32_t counter = 1000;\n\n");
  await page.waitForSelector("#partial .katex-display");
  assert.equal(await page.locator("#partial pre").count(), 0);
  await append(
    "uint32_t compare = counter / 4;\n```\n\n分频系数决定了时钟每秒计数的次数，",
  );
  await page.waitForSelector("#partial pre .codecopy svg");
  assert.equal(await page.evaluate(() => window.first.isConnected), true);
  await shot("live-formula");
  await append("接下来调整比较值。\n\n💡 <img src=x onerror=alert(1)> \n\n");
  await page.waitForFunction(() =>
    document.querySelector("#partial").textContent.includes("💡"),
  );
  assert.equal(await page.locator("#partial img").count(), 0);
  await append("问题定位与实测建议。\n\n".repeat(100) + "待结束");
  await page.waitForFunction(
    () => document.querySelector(".streamTail")?.textContent === "待结束",
  );
  assert.ok((await top()) > 600);
  await page.locator("#reading").evaluate((el) => (el.scrollTop = 145));
  await page.waitForFunction(
    () => !document.querySelector(".scrollEnd").hidden,
  );
  await append("。\n\n下一节\n\n");
  await page.waitForFunction(() =>
    document.querySelector("#partial").textContent.includes("下一节"),
  );
  assert.equal(await top(), 145);
  await click("library");
  await click("home");
  await page.waitForSelector("#partial");
  assert.equal(await top(), 145);
  assert.equal(await page.isEnabled("#save"), true);
  await page.uncheck("#save");
  await page.evaluate(() => {
    window.done({
      answer: window.reply,
      model: "测试",
      seconds: 2.4,
      usage: { total: 24 },
    });
  });
  await page.waitForSelector(".answerMeta");
  assert.equal(await top(), 145);
  assert.equal(await page.locator("article .katex").count(), 3);
  assert.equal(await page.locator("article img").count(), 0);
  assert.equal(await page.evaluate(() => window.requests), 1);
  assert.equal((await rpc("documents", "")).files.length, 0);
  // On a follow-up the default live behavior is to keep reading at the end.
  // Replacing the temporary content must not send the user back to its start.
  await page.evaluate(() => {
    window.reply = "";
    window.done = null;
  });
  await page.fill("#follow", "给出具体的定时器计算步骤");
  await click("send");
  await page.waitForFunction(() => !!window.done);
  await append("设时钟为 72 MHz，求重载值。\n\n".repeat(70) + "最终结论");
  const distance = () =>
    page
      .locator("#reading")
      .evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await page.waitForFunction(() =>
    document.querySelector("#partial")?.textContent.includes("最终结论"),
  );
  assert.ok((await distance()) < 3);
  await page.evaluate(() =>
    window.done({
      answer: window.reply,
      model: "测试",
      seconds: 1,
      usage: { total: 42 },
    }),
  );
  await page.waitForSelector('article[data-index="3"]');
  const gap = await distance();
  assert.ok(
    gap < 3,
    "completed live response jumped " + gap + "px away from the last line",
  );
  await click("library");
  await click("home");
  await page.waitForSelector('article[data-index="3"]');
  assert.ok((await distance()) < 3);
  assert.deepEqual(errors, []);
  console.log(
    "Live math and fences, stable DOM, manual scroll and completion passed.",
  );
});
