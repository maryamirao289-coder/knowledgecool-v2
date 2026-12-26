import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";

await workspaceTests(async ({ rpc, page, errors, click, shot }) => {
  await rpc("seed");
  await click("library");
  const pick = (key) =>
    page.locator('[data-act="doc"][data-val="' + key + '"]').click();
  const showing = (key) =>
    page.waitForSelector('.readerBar strong[title="' + key + '"]');
  const entries = (n) =>
    page.waitForFunction(
      (n) => document.querySelectorAll("#documents .entry").length === n,
      n,
    );
  const fit = async () => {
    const clips = await page.evaluate(() => {
      const clips = [];
      for (const el of document.querySelectorAll(
        "#bar,.readerBar,#bulk,.searchOptions,.filters,.catalog,.reader,.readingBody,dialog[open],#finder",
      )) {
        if (el.clientWidth && el.scrollWidth > el.clientWidth + 2)
          clips.push([el.id || el.className, el.clientWidth, el.scrollWidth]);
      }
      return clips;
    });
    assert.deepEqual(clips, []);
  };
  try {
    await pick("控制/PWM.md");
    await showing("控制/PWM.md");
    await click("favorite");
    await page.waitForSelector("[data-act=favorite].on");
    await click("onlyFavorites");
    await entries(1);
    assert.equal(
      (await rpc("documents", "")).files.filter((x) => x.favorite).length,
      1,
    );
    // Global search must not be silently narrowed by previous library filters.
    await page.selectOption("#folderFilter", "控制");
    await page.selectOption("#tagFilter", "控制");
    await page.selectOption("#scopeFilter", "tag");
    await entries(1);
    await page.keyboard.press("Control+k");
    await page.waitForSelector("#search:focus");
    await entries(14);
    assert.equal(await page.inputValue("#folderFilter"), "");
    assert.equal(await page.inputValue("#tagFilter"), "");
    assert.equal(await page.inputValue("#scopeFilter"), "all");
    assert.equal(
      await page.getAttribute("[data-act=onlyFavorites]", "aria-pressed"),
      "false",
    );
    await page.check('.entry input[data-key="控制/PWM.md"]');
    const pending = await page.evaluate(() => {
      const input = document.querySelector("#search");
      input.focus();
      input.value = "串口";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return ["#documents", "#bulk"].map(
        (s) => document.querySelector(s).inert,
      );
    });
    assert.deepEqual(pending, [true, true]);
    await page.keyboard.press("Enter");
    await entries(1);
    await showing("嵌入式/串口.md");
    assert.equal(await page.locator("#documents input:checked").count(), 0);
    assert.equal(await page.locator("#bulk").evaluate((el) => el.inert), false);
    await page.fill("#search", "PWM");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#documents .snippet");
    assert.equal(
      await page
        .locator("#documents .entry")
        .first()
        .locator("button")
        .getAttribute("data-val"),
      "控制/PWM.md",
    );
    await shot("organized-library");
    await page.selectOption("#scopeFilter", "name");
    await entries(1);
    await page.selectOption("#scopeFilter", "tag");
    await entries(0);
    await page.fill("#search", "电源");
    await page.keyboard.press("Enter");
    await entries(3);
    await page.selectOption("#scopeFilter", "body");
    await page.fill("#search", "MOSFET");
    await page.keyboard.press("Enter");
    await entries(2);
    await page.keyboard.press("Control+p");
    await page.waitForSelector("#finderList [data-index]");
    await page.fill("#finderQuery", "PID");
    assert.equal(await page.textContent("#hit0 strong"), "PID.md");
    await page.keyboard.press("Enter");
    await showing("控制/PID.md");
    await page.keyboard.press("Control+p");
    await page.waitForSelector("#hit0");
    assert.equal(await page.textContent("#hit0 strong"), "PID.md");
    await page.fill("#finderQuery", "#电源");
    assert.equal(await page.locator("#finderList button").count(), 3);
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.getAttribute("#hit1", "aria-selected"), "true");
    await page.fill("#finderQuery", "");
    await shot("quick-open");
    await click("onlyStars");
    assert.equal(await page.locator("#finderList button").count(), 1);
    await page.keyboard.press("Enter");
    await showing("控制/PWM.md");
    await click("onlyFavorites");
    await click("favorite");
    await entries(0);
    await click("onlyFavorites");
    await entries(14);
    await pick("控制/PWM.md");
    await showing("控制/PWM.md");
    await page.setViewportSize({ width: 880, height: 610 });
    await page.check('.entry input[data-key="控制/PWM.md"]');
    await shot("organized-small");
    await fit();
    await page.selectOption("#language", "en");
    await page.waitForSelector('html[lang="en"] .readerBar');
    await fit();
    await page.keyboard.press("Control+p");
    await page.waitForSelector("#hit0");
    await fit();
    await page.keyboard.press("Escape");
    await shot("organized-small-en");
    assert.deepEqual(errors, []);
    console.log(
      "Favorites, scopes, keyboard lookup and compact bilingual layouts passed",
    );
  } catch (err) {
    console.error(err.message);
    await shot("organizing-error").catch(() => {});
    throw err;
  }
});
