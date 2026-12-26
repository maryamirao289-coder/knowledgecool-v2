import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";

await workspaceTests(async ({ page, click, rpc, shot, errors }) => {
  const list = async () => (await rpc("review", "list")).cards;
  const expectRows = async (n) =>
    page.waitForFunction(
      (n) => document.querySelectorAll("#studyRows button").length === n,
      n,
    );
  const save = async () => {
    await page.keyboard.press("Control+Enter");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
  };
  try {
    await rpc("seed");
    await click("study");
    await page.waitForSelector(".studyEmpty");
    await click("newCard");
    await page.fill("#cardFront", "舍弃测试");
    assert.equal(
      await page.evaluate(() => window.prepareExit(true)),
      "editing",
    );
    await page.keyboard.press("Escape");
    await click("cardLeave");
    assert.equal((await list()).length, 0);
    await click("library");
    await page.click('[data-act="doc"][data-val="控制/PWM.md"]');
    await page
      .locator(".readingBody article .katex-display")
      .first()
      .evaluate((el) => {
        const range = document.createRange();
        range.selectNode(el.closest("[data-formula]"));
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
      });
    await click("noteCard");
    assert.equal(await page.inputValue("#cardDeck"), "控制");
    assert.match(await page.inputValue("#cardBack"), /\\frac\{t_\{on\}\}\{T\}/);
    assert.doesNotMatch(await page.inputValue("#cardBack"), /调光/);
    await page.fill("#cardFront", "如何计算 PWM 的占空比？");
    const answer = await page.inputValue("#cardBack");
    await page.fill(
      "#cardBack",
      "一个周期中，高电平时间占总周期的比例。\n\n" +
        answer +
        "\n\n例如，周期为 $1\\,\\text{ms}$、高电平时间为 $0.3\\,\\text{ms}$ 时，占空比为 **30%**。",
    );
    await save();
    assert.equal((await list())[0].source, "控制/PWM.md");
    for (const [front, back, deck] of [
      [
        "PID 的积分项有什么作用？",
        "在闭环稳定、执行器未饱和等条件下，积分作用有助于消除稳态误差。",
        "控制",
      ],
      ["PWM 频率和周期有什么关系？", "频率为周期的倒数，$f=1/T$。", "控制"],
      [
        "LDO 为什么发热？",
        "线性稳压器的损耗主要来自压差和负载电流的乘积。",
        "电源设计",
      ],
      [
        "Buck 电路中电感的作用是什么？",
        "储存和释放能量，减小电流纹波。",
        "电源设计",
      ],
    ])
      await rpc("review", "create", { front, back, deck });
    await click("study");
    await expectRows(5);
    assert.equal(await page.locator("#studyBack").count(), 0);
    await page.locator("#studyContent").focus();
    await page.keyboard.press("Space");
    await page.waitForSelector("#studyBack .katex-display");
    await shot("study-answer");
    await page.keyboard.press("3");
    await expectRows(4);
    assert.equal((await list())[0].count, 1);
    await click("undoGrade");
    await expectRows(5);
    await page.waitForSelector("#studyBack .katex-display");
    assert.equal((await list())[0].count, 0);
    await click("cardSource");
    await page.waitForSelector('.readerBar strong[title="控制/PWM.md"]');
    await click("study");
    await expectRows(5);
    await page.selectOption("#studyDeck", "电源设计");
    await expectRows(2);
    await page.fill("#studyQuery", "纹波");
    await expectRows(1);
    await click("editCard");
    await page.fill("#cardFront", "电感储能");
    await save();
    await expectRows(2);
    assert.equal(await page.innerText("#studyFront"), "电感储能");
    await click("deleteCard");
    await page.click("dialog footer .danger");
    await expectRows(1);
    await click("showBack");
    await click("gradeCard");
    await page.waitForSelector(".studyEmpty");
    await click("undoGrade");
    await expectRows(1);
    await page.setViewportSize({ width: 880, height: 610 });
    await page.selectOption("#language", "en");
    await expectRows(4);
    await click("showBack");
    await shot("study-small-en");
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".studyWrap,.studyGrid,.studyFoot,.studyFilters,.studyGrade,.studyToolbar,#side",
        ),
      ]
        .filter(
          (el) =>
            el.scrollWidth > el.clientWidth + 2 ||
            el.scrollHeight > el.clientHeight + 2,
        )
        .map((el) => el.className || el.id),
    );
    assert.deepEqual(overflow, []);
    await click("newCard");
    await page.fill("#cardBack", "test");
    await page.fill("#cardFront", "A".repeat(501));
    await page.click("dialog footer .primary");
    assert.match(await page.textContent("#dialog-error"), /Shorten/);
    await page.fill("#cardFront", "What is the duty cycle?");
    await page.fill("#cardDeck", "Electronics");
    await save();
    await expectRows(5);
    assert.deepEqual(errors, []);
    console.log(
      "Offline study, formula excerpts, scheduling, undo, source links, deck filters and compact UI passed.",
    );
  } catch (err) {
    await shot("study-failure").catch(() => {});
    throw err;
  }
});
