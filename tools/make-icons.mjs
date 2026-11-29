/* Renders PNG icons from icons/icon.svg (needs playwright) */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const svg = readFileSync('icons/icon.svg', 'utf8'), browser = await chromium.launch(), page = await browser.newPage();
for (const [name, size, scale] of [['apple-touch-icon', 180, 1.14], ['icon-192', 192, 1.14], ['icon-512', 512, 1.14], ['icon-maskable-512', 512, 1]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;overflow:hidden;background:#0c0d0f"><div style="width:${size}px;height:${size}px;transform:scale(${scale})">${svg}</div>`);
  await page.screenshot({ path: `icons/${name}.png` });
}
await browser.close();
