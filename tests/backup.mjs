import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";

await workspaceTests(async ({ rpc, page, errors, click, shot }) => {
  const ready = () => page.waitForSelector("#archiveInfo strong");
  const success = () => page.waitForSelector(".archiveSuccess");
  try {
    await rpc("seed");
    await rpc("change", "favorite", ["控制/PID.md"], true);
    await click("library");
    await click("backup");
    await ready();
    assert.equal(await page.textContent("#archiveInfo strong"), "14");
    await shot("backup");
    await click("createZip");
    await success();
    const root = (await rpc("config")).output_dir;
    await page.click("#back");
    await rpc("external", "控制/PID.md", "# 修改之后的正文");
    await click("backup");
    await ready();
    await click("createZip");
    await page.waitForFunction(() =>
      document.querySelector("#dialog-error")?.textContent.includes("已存在"),
    );
    await click("readZip");
    await page.waitForSelector("dialog footer .primary:visible");
    await page.click("dialog footer .primary");
    await success();
    assert.equal((await rpc("config")).output_dir, root);
    assert.match(await rpc("read", "控制/PID.md"), /修改之后/);
    await shot("backup-restored");
    await page.click("dialog footer .primary");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    assert.notEqual((await rpc("config")).output_dir, root);
    assert.match(await rpc("read", "控制/PID.md"), /比例/);
    await click("onlyFavorites");
    await page.waitForSelector('.readerBar strong[title="控制/PID.md"]');
    assert.equal((await rpc("documents", "")).files.length, 14);
    assert.deepEqual(await rpc("statistics"), []);
    assert.deepEqual(errors, []);
    console.log(
      "Backup, collision protection, restore and opt-in library switching passed",
    );
  } catch (err) {
    console.error(err.message);
    await shot("backup-error").catch(() => {});
    throw err;
  }
});
