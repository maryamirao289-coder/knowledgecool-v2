import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";

await workspaceTests(async ({ rpc, page, errors, click, shot }) => {
  const sent = [];
  const gateway = createServer(async (req, res) => {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) body += chunk;
    sent.push(JSON.parse(body));
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
    res.end(
      "data: " +
        JSON.stringify({
          choices: [
            {
              delta: {
                content:
                  "**占空比**即高电平时间与周期之比 [1]。由此得到 $D=30\\%$ [2]。",
              },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 40, completion_tokens: 13, total_tokens: 53 },
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  await new Promise((r) => gateway.listen(0, "127.0.0.1", r));
  const accept = () => page.click("dialog[open] footer .primary");
  const answer = (n) =>
    page.waitForFunction(
      (n) => document.querySelectorAll(".answerMeta").length === n,
      n,
    );
  try {
    await rpc("seed");
    await rpc("test_endpoint", gateway.address().port);
    const config = await rpc("config");
    const profiles = config.api_profiles;
    profiles["工程助手"] = { ...profiles["模拟接口"], model: "technical" };
    await rpc("configure", { api_profiles: profiles });
    await page.reload();
    await click("library");
    await page.click('[data-act="doc"][data-val="控制/PWM.md"]');
    await page.waitForSelector(".readingBody article h2");
    await page.evaluate(() => {
      const article = document.querySelector(".readingBody article");
      const range = document.createRange();
      range.selectNodeContents(article.querySelector("h2"));
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    });
    await click("askNote");
    await page.waitForSelector("#sourceText");
    assert.equal(await page.inputValue("#sourceText"), "工作原理");
    await page.keyboard.press("Escape");
    await page.check('.entry input[data-key="控制/PWM.md"]');
    await page.check('.entry input[data-key="控制/占空比.md"]');
    await click("askMarked");
    await page.waitForSelector("#sourceTabs button:nth-child(2)");
    await page.click("#sourceTabs button:first-child");
    await page.evaluate(() => {
      const area = document.querySelector("#sourceText");
      area.focus();
      const start = area.value.indexOf("高电平");
      area.setSelectionRange(start, start + 3);
    });
    await click("cropSource");
    assert.equal(await page.inputValue("#sourceText"), "高电平");
    await page.fill("#sourceText", "只发送这段高电平文字");
    await page.click("#sourceTabs button:nth-child(2)");
    await shot("source-picker");
    await accept();
    await page.waitForSelector('[data-act="pickSources"]');
    assert.equal(await page.locator("#batch").count(), 0);
    await page.fill("#draft", "结合笔记举例说明占空比。");
    await click("send");
    await page.waitForSelector(".sourceDestination");
    await shot("source-confirm");
    await page.click("#back");
    assert.equal(sent.length, 0);
    await click("send");
    await accept();
    await answer(1);
    assert.equal(sent.length, 1);
    assert.equal(await page.locator(".sources .noteSource").count(), 2);
    const first = sent[0].messages[1].content;
    assert.match(first, /只发送这段高电平文字/);
    assert.doesNotMatch(first, /控制\/PWM|嵌入式|调光|MOSFET/);
    assert.match(first, /高电平为 0.3 ms/);
    await shot("source-answer");
    await page.locator("article .sourceCitation").last().click();
    assert.match(
      await page.textContent("dialog details[open] pre"),
      /高电平为 0.3 ms/,
    );
    await page.keyboard.press("Escape");
    await page.fill("#follow", "换算成百分比呢？");
    await click("send");
    await answer(2);
    assert.equal(sent[1].messages[1].content, first);
    assert.equal(sent[1].messages.at(-1).content, "换算成百分比呢？");
    // Hold the preference acknowledgement until the next question is typed.
    await page.evaluate(() => {
      const original = window.pywebview.api;
      const gate = new Promise((resolve) => (window.releaseModel = resolve));
      window.pywebview.api = new Proxy(original, {
        get(target, key) {
          if (key !== "configure") return target[key];
          return async (...args) => {
            const updated = await target[key](...args);
            await gate;
            return updated;
          };
        },
      });
      window.followInput = document.querySelector("#follow");
    });
    await page.selectOption("#model", "工程助手");
    await page.fill("#follow", "再算一个。");
    await click("send");
    await page.waitForSelector(".sourceDestination");
    await page.evaluate(() => window.releaseModel());
    await page.waitForTimeout(200);
    assert.ok(
      await page.evaluate(
        () => window.followInput === document.querySelector("#follow"),
      ),
    );
    assert.equal(await page.inputValue("#follow"), "再算一个。");
    assert.match(await page.textContent(".sourceDestination"), /technical/);
    assert.equal(sent.length, 2);
    await accept();
    await answer(3);
    assert.equal(sent[2].model, "technical");
    await click("summary");
    await page.waitForSelector("#summary");
    assert.equal(sent.length, 4);
    assert.doesNotMatch(JSON.stringify(sent[3]), /只发送这段/);
    assert.match(JSON.stringify(sent[3]), /再算一个/);
    await click("full");
    await page.waitForSelector(".savedNotes button:nth-child(2)");
    const exports = (await rpc("documents", "参考笔记")).files;
    assert.equal(exports.length, 2);
    for (const f of exports) {
      const text = await rpc("read", f.key);
      assert.doesNotMatch(text, /只发送这段/);
      assert.match(text, /PWM\.md/);
    }
    assert.equal(sent.length, 4);
    assert.deepEqual(await rpc("pins"), []);
    await click("reviewSources");
    assert.match(await page.textContent(".sourceDetail pre"), /只发送这段/);
    await page.keyboard.press("Escape");
    await click("settings");
    await page.fill("#secret", "mock-rotated-test-token");
    await accept();
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    await page.fill("#follow", "更换接收账户后再确认。");
    await click("send");
    await page.waitForSelector("dialog[open] .sourceDestination");
    assert.equal(sent.length, 4);
    assert.doesNotMatch(await page.innerText("dialog"), /mock-rotated/);
    await page.keyboard.press("Escape");
    await click("settings");
    await page.check("#clearKey");
    await accept();
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    await page.click(".noteSource");
    await page.waitForSelector(".readingBody article h1");
    assert.match(await page.textContent(".readingBody article h1"), /PWM/);
    // Simulate removing two originals through the UI. The session must keep
    // independent, correctly indexed snapshots without sending another request.
    for (const key of ["控制/PWM.md", "控制/占空比.md"]) {
      await page.click('[data-act="doc"][data-val="' + key + '"]');
      await page.waitForSelector('.readerBar strong[title="' + key + '"]');
      await click("docMenu");
      await click("single");
      await page.click("dialog footer .danger");
      await page.waitForSelector("dialog[open]", { state: "hidden" });
    }
    await click("home");
    await page.locator(".noteSource").nth(1).click();
    assert.match(
      await page.textContent("dialog details[open] pre"),
      /高电平为 0.3 ms/,
    );
    await page.keyboard.press("Escape");
    assert.equal(sent.length, 4);
    await page.reload();
    await page.click('[data-act="mode"][data-val="description"]');
    await click("pickSources");
    await page.fill("#sourceSearch", "电源");
    await page.click('[data-pick="电路/Buck.md"]');
    await page.waitForSelector("#sourceText");
    await page.fill("#sourceText", "A".repeat(12001));
    assert.ok(await page.isDisabled("dialog footer .primary"));
    await page.fill("#sourceText", "参考片段");
    await accept();
    await click("pickSources");
    await click("dropSource");
    await accept();
    await page.waitForSelector("#batch");
    await page.fill("#draft", "普通提问");
    await click("send");
    await answer(1);
    assert.equal(sent.length, 5);
    assert.equal(sent[4].messages[1].content, "普通提问");
    assert.deepEqual(errors, []);
    console.log(
      "Reader selection, local excerpts, recipient confirmation, follow-up, summaries, citation links and removal passed",
    );
  } catch (err) {
    console.error(err.message);
    await shot("learning-error").catch(() => {});
    console.error(
      "last toast",
      await page.textContent("#toast"),
      "requests",
      sent.length,
    );
    throw err;
  } finally {
    gateway.closeAllConnections();
    gateway.close();
  }
});
