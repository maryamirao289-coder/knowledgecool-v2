// Isolated list rendering benchmark and interaction checks. No application files.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";
const server = await createServer({
  root: "ui",
  server: { host: "127.0.0.1", port: 0 },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1260, height: 830 },
  });
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(35000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const files = Array.from({ length: 5000 }, (_, i) => ({
      key: "控制/笔记" + String(i).padStart(4, "0") + ".md",
      mtime: 1700000000 - i,
      tags: ["调试", "嵌入式"],
      excerpt: "定时器的 PWM 输出与时钟分频设置有关。",
    }));
    window.pywebview = {
      api: {
        config: () => ({
          theme: "浅色",
          api_profiles: { demo: { model: "sample" } },
          selected_api_profile: "demo",
          custom_prompts: {},
          mode_model_bindings: {},
          output_dir: "测试文档",
        }),
        pins: () => [],
        wallpaper: () => "",
        read: (key) => "# " + key + "\n\nPWM 测试",
        documents: (q) => ({
          files: q
            ? files.filter((f) => (f.key + f.excerpt).includes(q))
            : files.map((f) => ({ ...f, excerpt: "" })),
          folders: ["控制"],
        }),
      },
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#draft");
  const results = await page.evaluate(async () => {
    const sizes = [];
    const measure = async (action) => {
      const start = performance.now();
      action();
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      );
      const root = document.querySelector("#documents");
      sizes.push([
        root.clientHeight,
        root.scrollHeight,
        root.getBoundingClientRect().height,
        root.parentElement.scrollHeight,
      ]);
      return Math.round(performance.now() - start);
    };
    const open = await measure(() =>
      document.querySelector("[data-act=library]").click(),
    );
    const entries = () => document.querySelectorAll(".entry");
    const switchNote = await measure(() =>
      entries()[4].querySelector("button").click(),
    );
    const search = document.querySelector("#search");
    search.value = "PWM";
    search.dispatchEvent(new Event("input"));
    const refresh = await measure(() =>
      document.querySelector("[data-act=refresh]").click(),
    );
    return { open, switchNote, refresh, rendered: entries().length, sizes };
  });
  console.log("5000 notes (ms)", results);
  if (!process.argv.includes("--measure")) {
    assert(results.rendered < 100);
    assert(
      results.sizes.every(([h, docH]) => h > 0 && h < 830 && docH > 300000),
    );
    await page.waitForTimeout(255);
    await page.waitForSelector(".snippet mark");
    await page.locator(".entry input").first().check();
    await page
      .locator("#documents")
      .evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.waitForSelector('[data-act=doc][data-val="控制/笔记4999.md"]');
    await page.click('[data-act=doc][data-val="控制/笔记4999.md"]');
    await page.waitForSelector('.readerBar [title="控制/笔记4999.md"]');
    assert.match(await page.innerText("#bulk"), /已选 1/);
    await page.locator("#documents").evaluate((el) => (el.scrollTop = 0));
    await page.waitForSelector(".entry input:checked");
    await page.click("[data-act=all]");
    await page.click("[data-act=all]");
    assert.match(await page.innerText("#bulk"), /5000/);
    await page.fill("#search", "笔记0001");
    await page.waitForFunction(
      () => document.querySelectorAll(".entry").length === 1,
    );
    assert.equal(
      await page.locator(".entry strong mark").innerText(),
      "笔记0001",
    );
    await page.fill("#search", "");
    await page.waitForSelector('[data-act=doc][data-val="控制/笔记0002.md"]');
    await page.locator('[data-act=doc][data-val="控制/笔记0002.md"]').focus();
    for (let j = 0; j < 45; j++) await page.keyboard.press("ArrowDown");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.val),
      "控制/笔记0047.md",
    );
    await page.keyboard.press("Enter");
    await page.waitForSelector('.readerBar [title="控制/笔记0047.md"]');
    assert.deepEqual(errors, []);
  }
} finally {
  await browser?.close();
  await server.close();
}
