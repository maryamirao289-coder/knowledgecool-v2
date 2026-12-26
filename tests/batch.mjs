import assert from "node:assert/strict";
import { workspaceTests } from "./workspace.mjs";
await workspaceTests(async ({ page, click, shot, errors }) => {
  try {
    await page.evaluate(() => {
      const original = window.pywebview.api;
      window.questions = [];
      window.response = null;
      window.pywebview.api = new Proxy(original, {
        get(target, key) {
          if (key === "ask")
            return async (id, profile, opts, messages) => {
              questions.push(messages);
              if (questions.length === 1)
                return new Promise((resolve) => {
                  window.response = () =>
                    resolve({
                      answer: "占空比定义",
                      seconds: 0.2,
                      usage: { total: 40 },
                      model: "模拟模型",
                    });
                });
              if (questions.length === 2 || questions.length === 5)
                return { error: "模拟网络异常", partial: "部分回答" };
              return {
                answer: "独立答复",
                seconds: 0.2,
                usage: { total: 22 },
                model: "模拟模型",
              };
            };
          return target[key];
        },
      });
    });
    const questions = () =>
      page.evaluate(() => questions.map((m) => m.at(-1).content));
    await page.check("#batch");
    await page.fill("#draft", "1. PWM\n2. PID\n- PWM\n- UART\n- CAN");
    await click("dedup");
    assert.equal(await page.inputValue("#draft"), "PWM\nPID\nUART\nCAN");
    await page.keyboard.press("Control+z");
    assert.equal(
      await page.inputValue("#draft"),
      "1. PWM\n2. PID\n- PWM\n- UART\n- CAN",
    );
    await click("dedup");
    assert.deepEqual(await questions(), []);
    await click("send");
    await page.waitForFunction(() => window.response);
    await click("pauseBatch");
    await page.evaluate(() => window.response());
    await page.waitForSelector("[data-act=resume]");
    assert.deepEqual(await questions(), ["PWM"]);
    await click("batchQueue");
    await page.selectOption("#queueFilter", "unfinished");
    assert.equal(await page.locator("#queueBody input").count(), 3);
    await page.check('#queueBody input[data-id="2"]');
    await page.check('#queueBody input[data-id="3"]');
    await shot("batch-queue");
    await page.click("dialog footer .primary");
    await page.waitForSelector(".incomplete");
    await page.waitForSelector("[data-act=editFailed]");
    assert.deepEqual(await questions(), ["PWM", "UART", "CAN"]);
    assert.match(await page.textContent("#batchTotals"), /62/);
    await click("editFailed");
    await page.fill("#editQuestion", "USART");
    await page.click("dialog footer .primary");
    assert.equal((await questions()).length, 3);
    await click("retry");
    await page.waitForSelector(".answerMeta");
    await click("previousQuestion");
    await page.waitForSelector("[data-act=editFailed]");
    await click("nextQuestion");
    await page.waitForSelector(".answerMeta");
    assert.deepEqual(await questions(), ["PWM", "UART", "CAN", "USART"]);
    assert.ok(
      await page.evaluate(() => questions.every((m) => m.length === 1)),
    );
    await page.setViewportSize({ width: 860, height: 610 });
    await shot("batch-compact");
    await click("new");
    await page.fill("#draft", "STM33");
    await click("send");
    await page.waitForSelector(".incomplete");
    await click("editFailed");
    await page.click("dialog footer .primary");
    await page.waitForSelector("#draft");
    assert.equal(await page.inputValue("#draft"), "STM33");
    await page.fill("#draft", "STM32");
    await click("send");
    await page.waitForSelector(".answerMeta");
    assert.deepEqual((await questions()).slice(-2), ["STM33", "STM32"]);
    assert.deepEqual(errors, []);
    console.log(
      "Deduplication, pause, selective resume, edit and independent retries passed",
    );
  } catch (e) {
    console.error(e.message);
    await shot("batch-error").catch(() => {});
    throw e;
  }
});
