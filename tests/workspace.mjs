// Local end-to-end checks: Edge -> real Desktop API -> disposable notes.
import { chromium } from "playwright-core";
import { createServer } from "vite";

import { mkdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

export async function workspaceTests(run) {
  const python =
    process.env.KC_PYTHON ||
    (existsSync(".venv/Scripts/python.exe")
      ? ".venv/Scripts/python.exe"
      : "python");
  const child = spawn(python, ["tests/bridge.py"], {
    stdio: ["pipe", "pipe", "inherit"],
    windowsHide: true,
  });
  const pending = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    const { resolve, reject } = pending.shift();
    const reply = JSON.parse(line);
    if (reply.error) reject(Error(reply.error));
    else resolve(reply.result);
  });
  child.on("exit", () => {
    for (const { reject } of pending) reject(Error("Bridge exited"));
  });
  function rpc(name, ...args) {
    return new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      child.stdin.write(JSON.stringify([name, args]) + "\n");
    });
  }
  const server = await createServer({
    root: "ui",
    server: { host: "127.0.0.1", port: 5199 },
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({
      channel: "msedge",
      headless: true,
      args: ["--disable-gpu", "--disable-background-networking"],
    });
    await mkdir(".qa", { recursive: true });
    const page = await browser.newPage({
      viewport: { width: 1400, height: 886 },
    });
    page.setDefaultTimeout(13000);
    page.setDefaultNavigationTimeout(35000);
    const errors = [];
    page.on("pageerror", (err) => {
      errors.push(err.message);
      console.log("pageerror", err.message);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "log")
        console.log("console", msg.text().slice(0, 160));
    });
    await page.exposeFunction("bridge", rpc);
    await page.addInitScript(() => {
      window.pywebview = {
        api: new Proxy(
          {},
          {
            get:
              (_, method) =>
              (...args) =>
                window.bridge(method, ...args),
          },
        ),
      };
    });
    await page.goto(server.resolvedUrls.local[0]);
    const click = (action) =>
      page.locator(`[data-act="${action}"]`).first().click();
    const shot = async (name) => {
      await page.waitForTimeout(220);
      await page.screenshot({
        timeout: 22000,
        path: ".qa/" + name + ".png",
        style: "#toast{visibility:hidden}",
      });
    };
    await page.waitForSelector("#draft");
    await run({ rpc, page, errors, click, shot });
  } finally {
    child.stdin.end();
    await browser?.close();
    await server.close();
  }
}
