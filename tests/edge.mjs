// One headless process in the complete suite. Each test gets its own context
// and the Python bridge still gets a fresh, disposable notes directory.
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { mkdir } from "node:fs/promises";
let shared;
async function create() {
  await mkdir(".qa", { recursive: true });
  const server = await createServer({
    root: "ui",
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    logLevel: "error",
  });
  try {
    await server.listen();
    const browser = await chromium.launch({
      channel: "msedge",
      headless: true,
      args: ["--disable-gpu", "--disable-background-networking"],
    });
    return { browser, server };
  } catch (error) {
    await server.close();
    throw error;
  }
}
async function finish({ browser, server }) {
  try {
    await browser.close();
  } finally {
    await server.close();
  }
}
export async function withBrowser(run) {
  const resources = shared || (await create());
  let context;
  try {
    context = await resources.browser.newContext();
    await run(context, resources.server.resolvedUrls.local[0]);
  } finally {
    try {
      await context?.close();
    } finally {
      if (!shared) await finish(resources);
    }
  }
}
export async function suite(run) {
  shared = await create();
  try {
    await run();
  } finally {
    const current = shared;
    shared = null;
    await finish(current);
  }
}
