import { chromium } from "playwright-core";
import { logo } from "./ui/art.js";
import { writeFile } from "node:fs/promises";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const images = [];
  for (const [idx, n] of sizes.entries()) {
    await page.setViewportSize({ width: n, height: n });
    await page.setContent(
      "<style>body{margin:0}svg{display:block;width:100%;height:100%}</style>" +
        logo,
    );
    const bytes = await page.screenshot({ omitBackground: true });
    const p = 6 + idx * 16;
    header[p] = header[p + 1] = n % 256;
    header.writeUInt16LE(1, p + 4);
    header.writeUInt16LE(32, p + 6);
    header.writeUInt32LE(bytes.length, p + 8);
    header.writeUInt32LE(offset, p + 12);
    images.push(bytes);
    offset += bytes.length;
  }
  await writeFile(
    "assets/knowledge_base.ico",
    Buffer.concat([header, ...images]),
  );
} finally {
  await browser.close();
}
