import { createServer } from "node:http";
import { workspaceTests } from "./workspace.mjs";
import assert from "node:assert/strict";
await workspaceTests(async ({ page, rpc, errors, click, shot }) => {
  const seen = [];
  const srv = createServer((req, res) => {
    seen.push([req.method, req.url, req.headers.authorization]);
    res.writeHead(200, { "Content-Type": "application/json" });
    const data = [
      "astra-vision",
      "demo",
      "demo",
      "engineering/compact",
      "engineering/flash",
      "<img src=x onerror=alert(1)>",
      ...Array.from({ length: 116 }, (_, i) => "test-" + i),
    ];
    res.end(JSON.stringify({ data: data.map((id) => ({ id })) }));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    await rpc("test_endpoint", srv.address().port);
    await page.reload();
    await page.waitForSelector("#draft");
    await click("settings");
    const address = await page.inputValue("#base");
    await click("catalog");
    assert.match(await page.innerText(".catalogURL"), /\/v1\/models/);
    assert.equal(seen.length, 0);
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#modelName"), true);
    await page.fill("#secret", "synthetic-test");
    await click("catalog");
    assert.doesNotMatch(
      await page.innerText("#modelCatalog"),
      /synthetic-test/,
    );
    assert.equal(
      await page.evaluate(() => window.prepareExit(true)),
      "editing",
    );
    await click("readModels");
    await page.waitForSelector("#filterModels");
    assert.equal(await page.locator("#modelMatches img").count(), 0);
    assert.equal(await page.locator("#modelMatches [data-idx]").count(), 100);
    await click("modelNext");
    assert.equal(await page.locator("#modelMatches [data-idx]").count(), 21);
    await page.fill("#filterModels", "engineering");
    await shot("model-list");
    assert.equal(await page.locator("#modelMatches [data-idx]").count(), 2);
    await page.fill("#filterModels", "engineering flash");
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#modelName"), "engineering/flash");
    assert.equal((await rpc("config")).api_profiles["模拟接口"].model, "demo");
    await page.click("dialog footer .primary");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    const cfg = await rpc("config");
    assert.equal(cfg.api_profiles["模拟接口"].model, "engineering/flash");
    assert.equal(cfg.api_profiles["模拟接口"].has_key, true);
    assert.doesNotMatch(JSON.stringify(cfg), /synthetic-test/);
    await click("settings");
    await click("catalog");
    assert.match(await page.innerText(".catalogURL"), /已保存/);
    await click("readModels");
    await page.waitForSelector("#filterModels");
    await click("catalogBack");
    await page.fill("#base", "https://another.invalid/v1");
    await click("catalog");
    assert.match(await page.innerText("#dialog-error"), /重新填写/);
    await page.keyboard.press("Escape");
    await click("staySettings");
    assert.ok(await page.isVisible("dialog"));
    await page.keyboard.press("Escape");
    await click("discardSettings");
    await click("settings");
    assert.equal(await page.inputValue("#base"), address);
    await page.evaluate(() => {
      window.cancelled = [];
      window.pywebview.api = new Proxy(window.pywebview.api, {
        get(t, k) {
          if (k === "models")
            return async (id) =>
              new Promise((r) => {
                window.requested = id;
                window.end = r;
              });
          if (k === "cancel") return async (id) => window.cancelled.push(id);
          return t[k];
        },
      });
    });
    await click("catalog");
    await click("readModels");
    await page.waitForFunction(() => !!window.requested);
    await click("catalogBack");
    assert.equal(
      await page.evaluate(() => window.cancelled[0] === window.requested),
      true,
    );
    await page.evaluate(() => window.end({ items: ["bad"], ms: 0 }));
    assert.equal(await page.inputValue("#modelName"), "engineering/flash");
    await page.keyboard.press("Escape");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    assert.deepEqual(
      seen,
      Array(2).fill(["GET", "/v1/models", "Bearer synthetic-test"]),
    );
    assert.deepEqual(await rpc("statistics"), []);
    assert.deepEqual(errors, []);
    console.log(
      "Explicit model list, secret boundaries, selection, discard, no completion and cancel passed.",
    );
  } finally {
    srv.closeAllConnections();
    await new Promise((r) => srv.close(r));
  }
});
