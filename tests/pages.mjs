import assert from "node:assert/strict";
import { workspaceTests } from "./workspace.mjs";
await workspaceTests(async ({ page, rpc, click, shot, errors }) => {
  const filename = "控制器调试日志";
  const source =
    "# 数据日志\n" +
    "第 1 路信号正常\n".repeat(63500) +
    "\n## 最后一次采样\n\n周期抖动超限，需复查分频设置。\n\n" +
    "第 2 路信号正常\n".repeat(80);
  const key = await rpc("save_note", "", filename, "", source, "");
  await page.evaluate(() => {
    window.fullReads = 0;
    window.pageReads = 0;
    const api = window.pywebview.api;
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text) => {
          window.lastCopied = text;
          return Promise.resolve();
        },
      },
    });
    window.pywebview.api = new Proxy(api, {
      get(target, key) {
        if (key === "read" || key === "page")
          return (...args) => {
            if (key === "read") window.fullReads++;
            else window.pageReads++;
            return target[key](...args);
          };
        return target[key];
      },
    });
  });
  await click("library");
  await page.waitForSelector("#notePages");
  assert.equal(await page.inputValue("#pageIndex"), "1");
  assert.equal(await page.evaluate(() => window.fullReads), 0);
  await click("pageNext");
  await page.waitForFunction(
    () => document.querySelector("#pageIndex")?.value === "2",
  );
  await page.fill("#pageIndex", "5");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      window.pageReads >= 3 &&
      document.querySelector("#pageIndex")?.value === "5",
  );
  await click("home");
  await page.click('[data-recent="0"]');
  await page.waitForSelector("#pageIndex");
  assert.equal(await page.inputValue("#pageIndex"), "5");
  assert.equal(await page.evaluate(() => window.fullReads), 0);
  await page.fill("#search", "周期抖动超限");
  await page.waitForSelector(".readingBody article mark");
  assert.ok(Number(await page.inputValue("#pageIndex")) >= 10);
  assert.equal(
    await page.innerText(".readingBody article mark"),
    "周期抖动超限",
  );
  await shot("paged-note");
  await click("copyDoc");
  assert.ok(
    (await page.evaluate(() => window.lastCopied)).includes("复查分频"),
  );
  assert.equal(await page.evaluate(() => window.fullReads), 0);
  assert.equal(
    await page
      .locator(".readerBar [data-act=copyDoc]")
      .first()
      .getAttribute("aria-label"),
    "复制本页",
  );
  await click("loadAll");
  await page.waitForSelector("#notePages", { state: "hidden" });
  await page.waitForSelector(".readingBody article");
  assert.equal(await page.evaluate(() => window.fullReads), 1);
  assert.equal(
    (await page.textContent(".readingBody article")).length,
    source.length,
  );
  assert.equal(await rpc("read", key), source);
  assert.deepEqual(errors, []);
  console.log(
    "Bounded paged reading, jump to hit, page-only copy, explicit full load and source integrity passed",
  );
});
