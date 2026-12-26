import assert from "node:assert/strict";
import { workspaceTests } from "./workspace.mjs";

await workspaceTests(async ({ rpc, page, click, shot, errors }) => {
  await page.evaluate(() => {
    const original = window.pywebview.api;
    const rows = Array.from({ length: 212 }, (_, j) => ({
      time: new Date(Date.now() - j * 5000).toISOString(),
      status: j % 3 === 0 ? "失败" : "成功",
      profile: j % 2 === 0 ? "技术问答" : "概念梳理",
      model: j % 2 === 0 ? "demo-1" : "demo-2",
      seconds: 3.2,
      first_text: 0.2 + j * 0.01,
      attempts: 1,
      usage: {
        prompt: 100,
        completion: 35,
        total: 135,
        cached: 20,
        reasoning: 5,
      },
      kind: "提问",
      failure: j % 3 === 0 ? "429" : "",
      prompt: "private prompt",
      answer: "private reply",
      api_key: "fake",
    }));
    window.pywebview.api = new Proxy(original, {
      get(target, key) {
        if (key === "statistics")
          return async () => ({ records: rows, warning: true });
        return target[key];
      },
    });
  });
  await click("console");
  await page.waitForSelector(".metricBreakdown");
  assert.match(await page.textContent("#metricsWarning"), /部分历史/);
  assert.equal(await page.locator("#recentUsage tbody tr").count(), 100);
  const cards = await page.locator(".metricBreakdown strong").allTextContents();
  assert.deepEqual(cards.slice(2), ["4,240", "1,060"]);
  assert.equal(
    (await page.locator(".stats strong").allTextContents())[1],
    "28,620",
  );
  await shot("console-details");
  await click("nextPage");
  await click("nextPage");
  assert.equal(await page.locator("#recentUsage tbody tr").count(), 12);
  await click("statsRefresh");
  await page.waitForSelector("[data-act=statsRefresh]:enabled");
  assert.equal(await page.locator("#recentUsage tbody tr").count(), 12);
  await page.selectOption("#statusFilter", "成功");
  assert.equal(await page.locator("#recentUsage tbody tr").count(), 100);
  await click("usageCSV");
  await page.waitForSelector("#toast.show");
  const rows = await rpc("report_rows");
  assert.equal(rows.length, 141);
  assert(
    rows.every(
      (row) =>
        row.status === "成功" && row.cached === "20" && row.total === "135",
    ),
  );
  assert.doesNotMatch(JSON.stringify(rows), /private|fake/);
  assert.deepEqual(errors, []);
  console.log(
    "Detailed usage, hidden fields, paging and all filtered CSV rows passed",
  );
});
