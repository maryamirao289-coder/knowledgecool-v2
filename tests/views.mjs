import assert from "node:assert/strict";
import { workspaceTests } from "./workspace.mjs";

await workspaceTests(async ({ rpc, page, click, shot, errors }) => {
  const ready = () => page.waitForSelector("#map[data-layout=ready]");
  const selectNode = async (text) => {
    await page.fill("#mapSearch", text);
    await page.locator("#mapResults button").first().click();
    await page.waitForSelector(".nodeDetails");
  };
  const save = async (name) => {
    await click("mapViews");
    await page.fill("#viewName", name);
    await page.click("dialog footer .primary");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
  };
  try {
    await rpc("seed");
    await page.evaluate(() => {
      window.graphArcs = [];
      const a = CanvasRenderingContext2D.prototype.arc;
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.id === "map") window.graphArcs = [];
        return clear.apply(this, args);
      };
      CanvasRenderingContext2D.prototype.arc = function (...args) {
        if (this.canvas.id === "map") window.graphArcs.push(args.slice(0, 3));
        return a.apply(this, args);
      };
    });
    await click("graph");
    await ready();
    const colorBy = async (which) => {
      await click("layers");
      await page.selectOption("#colorNotes", which);
      await click("layers");
    };
    const image = () =>
      page.locator("#map").evaluate(async (c) => {
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        );
        return c.toDataURL();
      });
    const before = await image();
    const initialArcs = await page.evaluate(() => window.graphArcs);
    assert.ok(initialArcs.length > 12);
    await colorBy("folder");
    await page.waitForSelector(".groupLegend");
    assert.equal(await page.locator(".groupLegend button").count(), 4);
    const control = page
      .locator(".groupLegend button")
      .filter({ hasText: "控制" });
    assert.match(await control.innerText(), /5/);
    await shot("graph-folders");
    const colored = await image();
    assert.notEqual(before === colored, true);
    await control.click();
    await page.waitForSelector('.groupLegend [aria-pressed="true"]');
    assert.notEqual(colored === (await image()), true);
    await control.click();
    await page.waitForSelector('.groupLegend [aria-pressed="true"]', {
      state: "hidden",
    });
    await page.evaluate(() => {
      const base = window.pywebview.api;
      window.pywebview.api = new Proxy(base, {
        get(t, k) {
          if (k !== "export_map") return t[k];
          return async (data) => {
            const img = new Image();
            img.src = data;
            await img.decode();
            const rect = document.querySelector("#map").getBoundingClientRect();
            window.legendHeight =
              (img.naturalHeight * rect.width) / img.naturalWidth - rect.height;
            return null;
          };
        },
      });
    });
    await click("mapExport");
    await page.waitForFunction(() => window.legendHeight > 18);
    await colorBy("favorite");
    await page.waitForSelector(".groupLegend");
    assert.match(await page.textContent(".groupLegend"), /未收藏/);
    await colorBy("");
    await page.waitForSelector(".mapLegend");
    await page.waitForTimeout(100);
    assert.deepEqual(
      await page.evaluate(() => window.graphArcs),
      initialArcs,
      "changing colors must not move any nodes",
    );
    assert.ok(
      before === (await image()),
      "original pixel appearance should be restored",
    );
    await colorBy("tag");
    await selectNode("PWM");
    await click("askNode");
    await page.waitForSelector("#sourceText");
    assert.match(await page.inputValue("#sourceText"), /高电平时间/);
    assert.equal((await rpc("statistics")).length, 0);
    await page.keyboard.press("Escape");
    await click("focusNode");
    await page.selectOption("#depth", "2");
    await click("layers");
    await page.uncheck('[data-layer="term"]');
    await click("layers");
    await click("zoomIn");
    await page.waitForTimeout(120);
    const zoom = await page.textContent(".zoomPercent");
    await save("电机控制 · 局部");
    const first = await rpc("graph_views", "open", "电机控制 · 局部");
    assert.equal(first.depth, 2);
    assert.equal(first.coloring, "tag");
    assert.equal(first.focus, "控制/PWM.md");
    assert(!first.layers.includes("term"));
    await click("global");
    await selectNode("PWM");
    await click("findPath");
    await page.fill("#targetSearch", "PID.md");
    await page.check("#explicitLinks");
    await page.click("dialog .primary");
    await page.waitForSelector(".routeDetails");
    await save("从 PWM 到 PID");
    await rpc("save_note", "", "新节点", "控制", "# 新节点\n[[PWM]]", "");
    await page.reload();
    await click("graph");
    await ready();
    await click("mapViews");
    await page.waitForSelector(".viewEntry:nth-child(2)");
    await shot("graph-views");
    await page.locator("[data-act=loadView]").last().click();
    await page.waitForSelector("#depth");
    assert.equal(await page.inputValue("#depth"), "2");
    await page.waitForFunction(
      (value) => document.querySelector(".zoomPercent").textContent === value,
      zoom,
    );
    assert.equal(await page.isChecked('[data-layer="term"]'), false);
    await save("加一篇");
    const updated = await rpc("graph_views", "open", "加一篇");
    assert(updated.layout.positions.some(([id]) => id === "控制/新节点.md"));
    const unchanged = new Map(
      first.layout.positions.map(([id, ...coords]) => [id, coords]),
    );
    for (const [id, ...coords] of updated.layout.positions)
      if (unchanged.has(id)) assert.deepEqual(coords, unchanged.get(id));
    await click("mapViews");
    await page
      .locator(".viewEntry")
      .filter({ hasText: "从 PWM 到 PID" })
      .locator("[data-act=loadView]")
      .click();
    await page.waitForSelector(".routeDetails");
    assert.equal(await page.locator(".routeStep").count(), 3);
    await click("clearPath");
    await click("mapViews");
    await page
      .locator(".viewEntry")
      .filter({ hasText: "加一篇" })
      .locator("[data-act=replace]")
      .click();
    await page.click("dialog [data-act=commitView]");
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    const replaced = await rpc("graph_views", "open", "加一篇");
    assert.equal(replaced.focus, "");
    await click("mapViews");
    await page
      .locator(".viewEntry")
      .filter({ hasText: "加一篇" })
      .locator("[data-act=remove]")
      .click();
    await page.click("[data-act=cancelView]");
    assert.equal((await rpc("graph_views", "list")).length, 3);
    await page
      .locator(".viewEntry")
      .filter({ hasText: "加一篇" })
      .locator("[data-act=remove]")
      .click();
    await page.click("dialog [data-act=commitView]");
    await page.waitForFunction(
      () => document.querySelectorAll(".viewEntry").length === 2,
    );
    await page.keyboard.press("Escape");
    await rpc("external", "控制/闭环控制.md", "# 无引用");
    await page.reload();
    await click("graph");
    await ready();
    await click("mapViews");
    await page
      .locator(".viewEntry")
      .filter({ hasText: "从 PWM 到 PID" })
      .locator("[data-act=loadView]")
      .click();
    await page.waitForSelector(".routeDetails");
    assert.equal(await page.locator(".routeStep").count(), 5);
    await rpc("external", "控制/PID.md", "# 独立的节点");
    await page.reload();
    await click("graph");
    await ready();
    await click("mapViews");
    await page
      .locator(".viewEntry")
      .filter({ hasText: "从 PWM 到 PID" })
      .locator("[data-act=loadView]")
      .click();
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    assert.equal(await page.locator(".routeDetails").count(), 0);
    assert.match(await page.textContent("#toast"), /已变化/);
    await page.setViewportSize({ width: 880, height: 610 });
    await shot("graph-small-new");
    assert.equal(await page.inputValue("#colorNotes"), "tag");
    const legend = await page.locator(".legendWrap").boundingBox(),
      controls = await page.locator(".mapZoom").boundingBox();
    assert.ok(legend.x + legend.width <= controls.x);
    assert.ok(
      await page.evaluate(
        () =>
          document.querySelector(".mapToolbar").scrollWidth <=
          document.querySelector(".mapToolbar").clientWidth + 1,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      "Graph views persist placements, merge new notes, restore paths and handle broken paths",
    );
  } catch (err) {
    console.error(err.message, await page.textContent("#toast"));
    await shot("views-error").catch(() => {});
    throw err;
  }
});
