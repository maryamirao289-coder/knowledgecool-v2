import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";

await workspaceTests(async ({ rpc, page, click, shot, errors }) => {
  const sent = [];
  const answers = [
    "**PWM** 通过改变每个周期内的高电平时间控制平均输出。占空比为 $D=t_{on}/T$。",
    "## 频率与调光\n\n频率过低时，人眼会感到闪烁。选择合适的频率还要考虑驱动器带宽。",
    "MOSFET 开关过程中，漏极电压和电流会有短暂的重叠，形成开关损耗。",
    "## 电机控制\n\n电机线圈具有电感，会在关断阶段维持电流。",
  ];
  const gateway = createServer(async (req, res) => {
    let text = "";
    req.setEncoding("utf8");
    for await (const chunk of req) text += chunk;
    const result = answers[sent.length] || "补充回答";
    sent.push(JSON.parse(text));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(
      "data: " +
        JSON.stringify({
          choices: [{ delta: { content: result }, finish_reason: "stop" }],
          usage: { prompt_tokens: 33, completion_tokens: 50 },
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  await new Promise((r) => gateway.listen(0, "127.0.0.1", r));
  const accept = async () => {
    await page.click("dialog[open] footer .primary");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
  };
  const ask = async (q, n) => {
    await page.fill(n === 1 ? "#draft" : "#follow", q);
    await click("send");
    await page.waitForFunction(
      (n) =>
        document.querySelectorAll(".answerMeta").length === n &&
        !document.querySelector(".loading"),
      n,
    );
  };
  try {
    await rpc("test_endpoint", gateway.address().port);
    await page.reload();
    await page.waitForSelector("#draft");
    await page.check("#save");
    await ask("PWM", 1);
    await ask("用它给 LED 调光时，频率怎么选？", 2);
    await ask("频率越高越好吗？", 3);
    await page.click('[data-act="answerCard"][data-val="3"]');
    assert.equal(
      await page.inputValue("#cardFront"),
      "用它给 LED 调光时，频率怎么选？",
    );
    assert.equal(await page.inputValue("#cardBack"), answers[1]);
    await accept();
    assert.equal((await rpc("review", "list")).cards.length, 1);
    assert.equal(sent.length, 3);
    await page.keyboard.press("F2");
    await page.fill("#chatName", "PWM 与 LED 调光");
    await accept();
    await click("pin");
    await accept();
    const original = (await rpc("pins"))[0];
    assert.equal(original.label, "PWM 与 LED 调光");
    const path = original.items[0].autoFile;
    const saved = await rpc("read", path);
    assert.match(saved, /MOSFET/);
    await page.click('[data-act="branch"][data-val="3"]');
    await page.check("#beforeAnswer");
    await page.fill("#chatName", "PWM 与电机");
    await shot("chat-branch");
    await accept();
    assert.equal(sent.length, 3);
    assert.equal(await page.locator(".answerMeta").count(), 1);
    assert.equal(
      await page.inputValue("#follow"),
      "用它给 LED 调光时，频率怎么选？",
    );
    assert.equal(await page.isChecked("#save"), false);
    assert.match(await page.innerText(".toolStatus"), /^0 Token/);
    assert.equal(await page.locator(".current button.pinned").count(), 0);
    await page.check("#save");
    await ask("换成驱动直流电机，要注意什么？", 2);
    assert.equal(sent.length, 4);
    assert.deepEqual(
      sent[3].messages.slice(1).map((m) => m.content),
      ["PWM", answers[0], "换成驱动直流电机，要注意什么？"],
    );
    assert.equal(await rpc("read", path), saved);
    assert.match(await page.innerText(".toolStatus"), /^83 Token/);
    await shot("chat-branched");
    await page.keyboard.press("Control+Shift+f");
    await page.fill("#findChats", "mosfet");
    await page.waitForSelector("#chatMatches mark");
    await shot("chat-find");
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () =>
        document.querySelectorAll(".answerMeta").length === 3 &&
        window.getSelection()?.toString() === "MOSFET",
    );
    await page.click('[data-act="branch"][data-val="1"]');
    await accept();
    assert.equal(await page.locator(".answerMeta").count(), 1);
    assert.equal(await page.inputValue("#follow"), "");
    await page.keyboard.press("Control+f");
    await page.fill("#findChats", "电感");
    await page.click("#chatMatches button");
    await page.waitForFunction(
      () => document.querySelectorAll(".answerMeta").length === 2,
    );
    await page.click('[data-act="branch"][data-val="1"]');
    await page.check("#beforeAnswer");
    await accept();
    assert.equal(await page.inputValue("#draft"), "PWM");
    assert.equal(sent.length, 4);
    assert.equal((await rpc("pins")).length, 1);
    await page.reload();
    await page.waitForSelector(".answerMeta");
    assert.equal(await page.locator(".answerMeta").count(), 3);
    assert.match(await page.innerText(".history"), /PWM 与 LED 调光/);
    assert.equal(await rpc("read", path), saved);
    assert.deepEqual(errors, []);
    console.log(
      "Three-turn checkout, partial branch rewrite, independent exports, saved parent and cross-chat jump passed",
    );
  } catch (e) {
    await shot("branches-error");
    throw e;
  } finally {
    gateway.close();
  }
});
