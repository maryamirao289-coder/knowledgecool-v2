import assert from "node:assert/strict";
import { workspaceTests } from "./workspace.mjs";
await workspaceTests(async ({ page, click, shot, rpc, errors }) => {
  const key = "电源与控制";
  const source =
    "# 电源与控制\n\nPWM 控制输出。pwm 控制频率。\n\n## 占空比\n\nD=\\frac{t_{on}}{T}\n\n## 定时器参数\n\nint period = 1000;\nint pulse = 300;";
  const path = await rpc("save_note", "", key, "", source, "");
  const select = async (content) =>
    page.locator("#noteBody").evaluate((el, needle) => {
      const p = el.value.indexOf(needle);
      if (p < 0) throw Error("Selection not found");
      el.focus();
      el.setSelectionRange(p, p + needle.length);
    }, content);
  const text = () => page.inputValue("#noteBody");
  const press = (k) => page.keyboard.press(k);
  try {
    await click("library");
    await click("editNote");
    await page.waitForSelector("#noteBody");
    await select("PWM");
    await press("Control+b");
    assert.match(await text(), /\*\*PWM\*\*/);
    await press("Control+z");
    assert.equal(await text(), source);
    await select("PWM");
    await press("Control+b");
    await select("D=\\frac{t_{on}}{T}");
    await press("Control+Shift+m");
    await page.waitForSelector("#notePreview .katex-display");
    await select("int period = 1000;\nint pulse = 300;");
    await page.click('[data-act="formatText"][data-val="block"]');
    await page.waitForSelector("#notePreview pre code");
    await shot("edit-equation");
    await select("PWM");
    await press("Control+h");
    assert.equal(await page.inputValue("#editQuery"), "PWM");
    assert.equal(await page.innerText("#editCount"), "1 / 2");
    await press("Enter");
    assert.equal(await page.innerText("#editCount"), "2 / 2");
    await page.check("#matchCase");
    assert.equal(await page.innerText("#editCount"), "1 / 1");
    await page.uncheck("#matchCase");
    await page.fill("#editWith", "$&$1\\占空比");
    const before = await text();
    assert.equal(await page.locator(".noteHits .focusHit").count(), 1);
    assert.equal(await page.locator(".noteHits span").count(), 2);
    await shot("edit-search");
    await click("replaceAll");
    assert.equal(
      await text(),
      before.replace(/pwm/gi, () => "$&$1\\占空比"),
    );
    await press("Control+z");
    assert.equal(await text(), before);
    await page.fill("#editQuery", "pwm");
    await page.check("#matchCase");
    await page.fill("#editWith", "信号");
    await click("replaceOne");
    assert.equal(await text(), before.replace("pwm", "信号"));
    await press("Escape");
    assert.equal(await page.locator("#editSearch:visible").count(), 0);
    assert.equal(await page.locator(".discard:visible").count(), 0);
    await page.setViewportSize({ width: 1024, height: 680 });
    await press("Control+f");
    assert.equal(await page.locator("#replaceRow:visible").count(), 0);
    await page.fill("#editQuery", "定时器");
    await press("Escape");
    await press("Control+h");
    await shot("edit-compact");
    assert.ok(
      await page
        .locator("dialog")
        .evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
    );
    await press("Escape");
    await press("Control+s");
    await page.waitForSelector("dialog", { state: "hidden" });
    assert.equal(await rpc("read", path), before.replace("pwm", "信号"));
    await page.selectOption("#language", "en");
    await page.waitForFunction(() => document.documentElement.lang === "en");
    await click("editNote");
    await page.waitForSelector("#noteBody:focus");
    await press("Control+h");
    await page.fill("#editQuery", "PWM");
    await shot("edit-compact-en");
    assert.ok(
      await page
        .locator("dialog")
        .evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
    );
    assert.deepEqual(errors, []);
    console.log(
      "Formatting, native undo, TeX preview, replace all, literal dollar handling, compact and bilingual editor passed",
    );
  } catch (e) {
    await shot("editing-error");
    throw e;
  }
});
