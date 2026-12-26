import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { workspaceTests } from "./workspace.mjs";

await workspaceTests(async ({ page, click, rpc, shot, errors }) => {
  const accept = async () => {
    await page.click("dialog[open] footer .primary");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
  };
  const uid = randomUUID();
  const sample = {
    uid,
    mode: "keyword",
    batch: true,
    profile: "本地测试",
    label: "调光电路笔记",
    index: 0,
    items: ["PWM 信号", "MOSFET 驱动"].map((q, index) => ({
      question: q,
      handle: randomUUID(),
      messages: [
        { role: "user", content: q },
        {
          role: "assistant",
          content: index
            ? "MOSFET 驱动器用较大的瞬时电流给栅极充放电。"
            : "占空比决定周期内导通的时间比例。",
        },
      ],
    })),
  };
  await rpc("pin", uid, sample);
  await page.reload();
  await page.waitForSelector(".current .pinned");
  await page.fill("#follow", "追问草稿的最后一个字");
  await page.click(".current [data-act=close]");
  await accept();
  assert.equal((await rpc("pins")).length, 0);
  assert.equal((await rpc("archived_chats", "最后一个字")).items.length, 1);
  await page.reload();
  await page.waitForSelector("#draft");
  await page.fill("#draft", "这个临时会话应留在内存");
  await click("archiveChats");
  await page.waitForSelector(".archiveRow");
  await page.fill("#archiveInput", "不存在的词");
  await page.waitForSelector("#archiveRows .empty");
  await page.fill("#archiveInput", "驱动器");
  await page.waitForSelector(".archiveRow button span mark");
  await shot("archive-matches");
  await page.press("#archiveInput", "Enter");
  await page.waitForSelector(".current .pinned");
  await page.waitForFunction(() =>
    document.querySelector("article")?.textContent.includes("栅极"),
  );
  assert.equal((await rpc("archived_chats")).items.length, 0);
  assert.equal((await rpc("pins"))[0].items[0].draft, "追问草稿的最后一个字");
  assert.equal((await rpc("pins"))[0].profile, "本地测试");
  assert.equal(await page.locator(".history [data-act=session]").count(), 2);
  await page.click(".current [data-act=close]");
  await accept();
  assert.equal(await page.inputValue("#draft"), "这个临时会话应留在内存");
  await click("findChat");
  await page.fill("#findChats", "调光");
  await click("lookupArchive");
  await page.waitForSelector(".archiveRow");
  assert.equal(await page.inputValue("#archiveInput"), "调光");
  await click("discardArchive");
  await page.click("dialog #back");
  await page.waitForSelector(".archiveRow");
  await click("discardArchive");
  await page.click("dialog footer .danger");
  await page.waitForSelector("#archiveRows .empty");
  assert.equal((await rpc("archived_chats")).items.length, 0);
  assert.equal((await rpc("pins")).length, 0);
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  console.log(
    "Archived chat survives restart, preserves drafts, reopens the matching batch item and recycles only on confirmation",
  );
});
