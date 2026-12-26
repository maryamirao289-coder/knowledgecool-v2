import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";
await workspaceTests(async ({ rpc, page, click, errors, shot }) => {
  const raw = String.raw;
  const samples = [
    raw`周期 \(T\) ：
\[
T=t_{\text{on}}+t_{\text{off}}
\]
输出端接一个低通。`,
    raw`  \[
   f=\frac{1}{T}
  \]`,
    raw`- 占空比 \(D\)：
  \[
  D=\frac{t_{on}}{T}\times 100\%
  \]`,
    raw`频率
$$
f=\frac{1}{T}
$$
功率`,
    raw`周期由 \(t_{\text{on}}\) 与 \(t_{\text{off}}\) 组成。`,
    raw`- **周期** \(T\)

  \[
  T=t_{\text{on}}+t_{\text{off}}
  \]`,
    raw`$$
\begin{aligned}
 D&=\frac{t_{on}}{T}\\
 f&=\frac1T
\end{aligned}
$$`,
    raw`  $$
  V_{avg}=D\cdot V_H
  $$`,
    raw`\[
V_{avg}=D\cdot V_H
\]。`,
    raw`设定 $t_{on}$ 为正，$D \in [0,1]$。`,
    raw`\[
P_{\text{out}}=V_{\text{out}}I_{\text{out}}=V_{\text{out}}\frac{V_{\text{out}}}{R_L}=D^2\frac{V_{\text{in}}^2}{R_L}\approx50\,\text{W}
\]`,
    raw`\[
\begin{bmatrix}
1 & 2\\[4pt]
3 & 4
\end{bmatrix}
\]`,
    raw`\(
  x^2 + y^2
\)`,
    raw`价格 $20，美金 $30，频率 $f=1/T$。`,
    raw`简写 \[f = \frac{1}{T}\] 对计算有用。`,
    raw`另有 $$t_{on}=2\,\mathrm{ms}$$ 参数。`,
    raw`代码 ` + "\x60\\[f=1/T\\]\x60",
    raw`交流 $$a=b$$，直流 $$a=c$$。`,
    raw`$$a=b$$、$$a=c$$`,
    raw`控制 $k_p$ 。价格 $20/kg，采购 $30/kg。`,
    raw`$\$5+\$10=15$`,
    raw`\[\begin{aligned} x &= 1 \\[1ex] y &=2\end{aligned}\]`,
    raw`$$
x = 2
$$。`,
  ];
  const layout = await page.evaluate(async (sources) => {
    const { render } = await import("/markdown.js");
    const node = document.createElement("article");
    node.style.cssText =
      "position:fixed;left:-5000px;top:0;width:320px;padding:12px";
    document.body.append(node);
    try {
      return sources.map((source) => {
        render(node, source);
        return [
          node.querySelectorAll(".katex").length,
          node.querySelectorAll(".katex-error").length,
          Math.max(0, node.scrollWidth - node.clientWidth),
        ];
      });
    } finally {
      node.remove();
    }
  }, samples);
  const counts = [
    2, 1, 2, 1, 2, 2, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 0, 2, 2, 1, 1, 1, 1,
  ];
  assert.deepEqual(
    layout,
    counts.map((count) => [count, 0, 0]),
  );
  const math =
    String.raw`# PWM 的周期与频率

高电平时间为 \(t_{\text{on}}\)，低电平时间为 \(t_{\text{off}}\)。

\[
T=t_{\text{on}}+t_{\text{off}}
\]

## 频率 $f$

$$f=\frac{1}{T}$$

## 占空比

独立公式和行内公式可混排。$D=30\%$，例如 $T=1\text{ ms}$。

\[
D=\frac{t_{\text{on}}}{T}\times 100\%
\]

样品 $10 和夹具 $30。

` +
    "\x60\x60\x60c\nint duty = 30;\n\x60\x60\x60\n\n" +
    "$" +
    "\\".repeat(400) +
    "abc";
  const name = await rpc("save_note", "", "PWM 公式", "", math, "");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text) => {
          window.lastCopied = text;
          return Promise.resolve();
        },
      },
    });
  });
  await click("library");
  await page.waitForSelector(".readingBody [data-formula]");
  const article = page.locator(".readingBody article");
  assert.equal(await article.locator(".katex").count(), 8);
  assert.equal(await article.locator(".katex-error").count(), 0);
  assert.equal(await article.locator(".mathCopy").count(), 3);
  assert.match(await article.innerText(), /\$10 和夹具 \$30/);
  assert.match(await page.innerText(".outline"), /频率 \$f\$/);
  await shot("note-formulas");
  await article.locator(".mathCopy").nth(1).click();
  assert.equal(
    await page.evaluate(() => window.lastCopied),
    "$$\nf=\\frac{1}{T}\n$$",
  );
  const copied = await article.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const clipboardData = new DataTransfer();
    node.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
    return clipboardData.getData("text/plain");
  });
  assert.equal(copied.split("t_{\\text{off}}").length, 3);
  assert.match(copied, /周期与频率/);
  assert.match(copied, /int duty/);
  assert.match(copied, /\$\$\nf=\\frac\{1\}\{T\}\n\$\$/);
  assert.doesNotMatch(copied, /复制|Copy/);
  await click("askNote");
  await page.waitForSelector("#sourceText");
  assert.equal(await page.inputValue("#sourceText"), copied);
  await page.keyboard.press("Escape");
  await article
    .locator(".katex-html")
    .first()
    .evaluate((el) => {
      const selection = window.getSelection();
      selection.removeAllRanges();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.addRange(range);
    });
  await click("askNote");
  assert.equal(await page.inputValue("#sourceText"), "$t_{\\text{on}}$");
  await page.keyboard.press("Escape");
  assert.equal((await rpc("read", name)).trim(), math.trim());
  const extra = await rpc(
    "save_note",
    "",
    "目录测试",
    "",
    [
      "# 电机控制",
      ...Array.from(
        { length: 20 },
        (_, j) =>
          "## " + (j + 1) + " PWM 驱动器\n\n调节占空比，复核端口的输出频率。",
      ),
      "## 故障处理",
      "## 附录",
    ].join("\n\n"),
    "",
  );
  await click("refresh");
  await page.click('[data-act=doc][data-val="' + extra + '"]');
  await page.waitForSelector('[data-act="jump"][data-val="22"]', {
    state: "attached",
  });
  for (const width of [1400, 1130, 860]) {
    await page.setViewportSize({ width, height: width === 860 ? 610 : 820 });
    await page.waitForTimeout(100);
    if (await page.isHidden(".outline")) await click("toc");
    for (const j of [6, 15, 22, 21, 17, 4, 1, 0, 12]) {
      await page.click('[data-act="jump"][data-val="' + j + '"]');
      await page.waitForFunction((j) => {
        const h = document.querySelectorAll(".readingBody article :is(h1,h2)")[
          j
        ];
        const scroll = document.querySelector(".readingBody > .grow");
        const outline = document.querySelector(".outline");
        const btn = document.querySelector(".outline [aria-current]");
        return (
          btn?.dataset.val === String(j) &&
          !outline.hidden &&
          Math.abs(
            h.getBoundingClientRect().top -
              scroll.getBoundingClientRect().top -
              22,
          ) < 6 &&
          scroll.getBoundingClientRect().right <=
            outline.getBoundingClientRect().left + 1
        );
      }, j);
    }
    if (width === 860) await shot("reader-outline-small");
    await click("toc");
    await page.waitForSelector(".outline", { state: "hidden" });
    await click("toc");
    await page.waitForSelector(".outline [aria-current]");
  }
  assert.deepEqual(errors, []);
  console.log(
    "Mixed delimiters, currency, partial KaTeX selection, TeX clipboard and citation extraction passed",
  );
});
