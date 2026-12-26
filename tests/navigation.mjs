import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";
await workspaceTests(async ({ page, click, rpc, shot, errors }) => {
  const pick = (key) => page.click('[data-act="doc"][data-val="' + key + '"]');
  const fit = async () => {
    const clips = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "#side,#bar,.hero,.compose,.start,nav,.history,.preferences,.suggestions,.readerBar",
        ),
      ]
        .filter(
          (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2,
        )
        .map((el) => [el.id || el.className, el.clientWidth, el.scrollWidth]),
    );
    assert.deepEqual(clips, []);
  };
  const theme = async (name) => {
    await click("theme");
    await page.selectOption("#appearance", name);
    await page.click("dialog footer .primary");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
  };
  try {
    await page.setViewportSize({ width: 1400, height: 886 });
    await shot("workbench-light");
    await page.fill("#draft", "PID 控制");
    await page.keyboard.press("Control+b");
    assert.equal(await page.locator("body").getAttribute("class"), "compact");
    assert.equal(await page.evaluate(() => document.activeElement.id), "draft");
    await click("new");
    await page.fill("#draft", "LDO");
    await page.keyboard.press("Control+2");
    assert.equal(await page.inputValue("#draft"), "PID 控制");
    await page.keyboard.press("Control+1");
    assert.equal(await page.inputValue("#draft"), "LDO");
    assert.equal((await rpc("config")).compact_sidebar, true);
    await page.reload();
    await page.waitForSelector(".compact #draft");
    assert.equal(await page.locator(".recentSection").count(), 0);
    await click("sidebar");
    await rpc("seed");
    const key = await rpc(
      "save_note",
      "",
      "串口通信与波特率",
      "嵌入式",
      "# 串口通信\n\n" + "串口通信示例\n\n".repeat(170),
      "",
    );
    await click("library");
    await pick("控制/PID.md");
    await page.waitForSelector('.readerBar strong[title="控制/PID.md"]');
    await pick("控制/PWM.md");
    await page.waitForSelector('.readerBar strong[title="控制/PWM.md"]');
    await pick(key);
    await page.waitForSelector('.readerBar strong[title="' + key + '"]');
    const body = ".readingBody > .scroll.grow";
    await page.locator(body).evaluate((el) => {
      el.scrollTop = 1400;
      el.dispatchEvent(new Event("scroll"));
    });
    await click("home");
    assert.equal(await page.locator("[data-recent]").count(), 3);
    assert.equal(await page.inputValue("#draft"), "");
    await shot("workbench-recent");
    await page.click('[data-recent="0"]');
    await page.waitForSelector('.readerBar strong[title="' + key + '"]');
    assert.ok(await page.locator(body).evaluate((el) => el.scrollTop > 1350));
    await click("home");
    await click("forgetRecent");
    assert.equal(await page.locator(".recentSection").count(), 0);
    await click("library");
    await page.waitForSelector(".readingBody article");
    await click("home");
    await click("theme");
    await page.uncheck("#homeRecent");
    await page.selectOption("#appearance", "深色");
    await page.click("dialog footer .primary");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    assert.equal(await page.locator(".recentSection").count(), 0);
    await shot("workbench-night");
    await click("sidebar");
    await theme("森林");
    await shot("workbench-forest");
    await page.setViewportSize({ width: 880, height: 610 });
    await fit();
    await page.selectOption("#language", "en");
    await page.waitForSelector("html[lang=en] .hero");
    await fit();
    await theme("海蓝");
    await click("sidebar");
    await fit();
    await shot("workbench-small-blue");
    await click("library");
    await page.waitForSelector(".readerBar");
    await fit();
    assert.deepEqual(errors, []);
    console.log(
      "Compact rail, hotkeys, bilingual home, four palettes and in-memory reading positions passed",
    );
  } catch (err) {
    await shot("nav-failure").catch(() => {});
    throw err;
  }
});
