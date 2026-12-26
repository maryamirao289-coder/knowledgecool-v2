import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";

await workspaceTests(async ({ page, click, shot, rpc, errors }) => {
  const before =
    "# PWM 驱动\n\n## 周期\n周期为 1 ms。\n\n## 高电平\n高电平为 0.4 ms。\n\n## 实测\n示波器通道一。";
  const draft = before.replace("1 ms", "2 ms").replace("通道一", "通道二");
  const disk = before.replace("1 ms", "0.5 ms").replace("0.4 ms", "0.2 ms");
  const expected = draft.replace("0.4 ms", "0.2 ms");
  const key = await rpc("save_note", "", "PWM 驱动", "", before, "");
  const save = () => page.keyboard.press("Control+s");
  const read = () => rpc("read", key);
  await click("library");
  await click("editNote");
  await page.fill("#noteBody", draft);
  await rpc("external", key, disk);
  await save();
  await page.waitForSelector("#editConflict");
  assert.equal(await read(), disk);
  await click("compareNote");
  await page.waitForSelector("#mergePane");
  assert.equal(await page.locator(".mergeBlock").count(), 3);
  assert.equal(await page.isDisabled("[data-act=mergeApply]"), true);
  await save();
  assert.equal(await read(), disk);
  await page.keyboard.press("Escape");
  assert.equal(await page.inputValue("#noteBody"), draft);
  await click("compareNote");
  await page.waitForSelector("#mergePane");
  assert.equal(
    await page.locator(".mergeSides mark").first().textContent(),
    "2",
  );
  await shot("compare");
  await click("mergeNext");
  await page.locator(".mergeBlock").first().locator("[data-side=mine]").click();
  await click("mergeApply");
  assert.equal(await page.inputValue("#noteBody"), expected);
  assert.equal(await read(), disk);
  await page.keyboard.press("Control+z");
  assert.equal(await page.inputValue("#noteBody"), draft);
  await page.keyboard.press("Control+y");
  assert.equal(await page.inputValue("#noteBody"), expected);
  const disk2 = disk + "\n\n追加校验\n<img src=x onerror=alert(1)>";
  await rpc("external", key, disk2);
  await save();
  await page.waitForSelector("#editConflict");
  assert.equal(await read(), disk2);
  await page.setViewportSize({ width: 860, height: 610 });
  await click("compareNote");
  await page.waitForSelector("#mergePane");
  assert.equal(await page.locator("#mergePane img").count(), 0);
  assert.ok(
    await page
      .locator("dialog")
      .evaluate((el) => el.clientWidth === el.scrollWidth),
  );
  await shot("compare-small");
  await click("mergeApply");
  const final = expected + disk2.slice(disk.length);
  assert.equal(await page.inputValue("#noteBody"), final);
  assert.equal(await read(), disk2);
  await save();
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await read(), final);
  await rpc("save_note", "", "PWM 驱动 · 草稿", "", "已占用", "");
  await click("home");
  await click("library");
  await page.click('[data-act="doc"][data-val="PWM 驱动.md"]');
  await page.waitForSelector('.readerBar strong[title="PWM 驱动.md"]');
  await click("editNote");
  await page.fill("#noteBody", "不要丢失的正文");
  await rpc("external", key, "别的版本");
  await save();
  await click("copyDraft");
  assert.equal(await page.inputValue("#noteName"), "PWM 驱动 · 草稿 2");
  await save();
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await read(), "别的版本");
  assert.equal(await rpc("read", "PWM 驱动 · 草稿 2.md"), "不要丢失的正文");
  assert.equal(await rpc("read", "PWM 驱动 · 草稿.md"), "已占用");
  assert.deepEqual(errors, []);
  console.log(
    "External edit comparison, undo, second conflict, literal HTML and duplicate-safe copy passed.",
  );
});
