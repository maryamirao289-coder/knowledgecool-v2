import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";

await workspaceTests(async ({ rpc, page, click, errors, shot }) => {
  const received = [];
  let fail = true;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const messages = JSON.parse(body).messages;
    received.push(messages);
    res.writeHead(fail ? 401 : 200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify(
        fail
          ? { error: "synthetic-only" }
          : {
              choices: [
                { message: { content: "技术说明 " + received.length } },
              ],
              usage: {
                prompt_tokens: 13,
                completion_tokens: 4,
                total_tokens: 17,
              },
            },
      ),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const confirm = async () => {
    await page.click("dialog footer .primary");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
  };
  const questions = () => received.map((m) => m.at(-1).content);
  try {
    await rpc("test_endpoint", server.address().port);
    await page.reload();
    await page.waitForSelector("#draft");
    await page.check("#batch");
    const all = Array.from({ length: 85 }, (_, j) => "独立题 " + j);
    await page.fill("#draft", all.join("\n"));
    await click("send");
    await page.waitForSelector("#batchReview");
    await click("clearBatch");
    assert.ok(await page.isDisabled("dialog footer .primary"));
    await click("reviewNext");
    assert.equal(await page.locator("#reviewRows input").count(), 5);
    await page.check('#reviewRows [data-id="81"]');
    await click("reviewPrev");
    assert.match(await page.innerText("#reviewNumber"), /1 \/ 85/);
    await page.keyboard.press("Escape");
    assert.equal(await page.inputValue("#draft"), all.join("\n"));
    await page.fill("#draft", "LDO\nBuck\nPWM\nBuck\nPID");
    await click("send");
    await click("uniqueBatch");
    await page.uncheck('#reviewRows [data-id="0"]');
    await shot("batch-preview");
    assert.equal(received.length, 0);
    await confirm();
    await page.waitForSelector(".blockedBatch");
    assert.deepEqual(questions(), ["Buck"]);
    assert.doesNotMatch(
      await page.textContent(".blockedBatch"),
      /synthetic-only/,
    );
    await page.selectOption("#items", "4");
    await page.keyboard.press("Control+Enter");
    await click("blockedQuestion");
    assert.equal(await page.inputValue("#items"), "1");
    assert.equal(received.length, 1);
    fail = false;
    await click("batchQueue");
    await page.check('#queueBody input[data-id="1"]');
    await page.check('#queueBody input[data-id="2"]');
    await confirm();
    await page.waitForSelector("[data-act=saveBatch]");
    assert.deepEqual(questions(), ["Buck", "Buck", "PWM"]);
    assert.ok(received.every((m) => m.length === 2));
    assert.equal(await page.locator(".blockedBatch").count(), 0);
    await click("summary");
    await page.waitForSelector("#summary");
    await click("summary");
    await page.waitForSelector("#existingSummary");
    assert.equal(received.length, 4);
    await page.click("#existingSummary");
    await page.waitForSelector(".readingBody article");
    assert.equal(received.length, 4);
    await click("home");
    await click("summary");
    await confirm();
    await page.waitForFunction(() =>
      document.querySelector("#summary")?.textContent.includes("技术说明 5"),
    );
    assert.equal(received.length, 5);
    await click("new");
    await page.check("#batch");
    await page.fill("#draft", "SPI\nI2C");
    await page.keyboard.press("Control+Enter");
    await page.waitForSelector("#batchReview");
    assert.equal(received.length, 5);
    await page.keyboard.press("Escape");
    await click("previewBatch");
    await confirm();
    await page.waitForSelector("[data-act=saveBatch]");
    assert.deepEqual(questions().slice(-2), ["SPI", "I2C"]);
    assert.deepEqual(errors, []);
    console.log(
      "Batch preflight, explicit subset, 401 circuit break, resume and summary reuse passed.",
    );
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
