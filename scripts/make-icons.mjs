// Renders the PWA icons (the Omnacare logo on navy) with the pre-installed Playwright Chromium.
// Run: node scripts/make-icons.mjs   (only needed when the logo changes; the PNGs are committed)
// Source: src/assets/logo.png (320px, from omnacare.co.za). Swap in a higher-resolution logo when the practice has one.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';

const require = createRequire(execSync('npm root -g').toString().trim() + '/');
const { chromium } = require('playwright');
const logo = readFileSync('src/assets/logo.png').toString('base64');

// scale = share of the icon the white logo disc takes up. Maskable icons keep it inside the 80% safe zone.
const icons = [
  ['public/icons/icon-192.png', 192, 0.86],
  ['public/icons/icon-512.png', 512, 0.86],
  ['public/icons/icon-maskable-512.png', 512, 0.7],
  ['public/icons/apple-touch-icon.png', 180, 0.86],
  ['public/favicon.png', 64, 1],
];

mkdirSync('public/icons', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, scale] of icons) {
  const d = Math.round(size * scale);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${scale === 1 ? 'transparent' : '#1c2b3a'}">
    <div style="width:${d}px;height:${d}px;border-radius:50%;background:#fff;display:grid;place-items:center;overflow:hidden">
      <img src="data:image/png;base64,${logo}" style="width:${Math.round(d * 1.08)}px;height:${Math.round(d * 1.08)}px"></div></body></html>`);
  await page.screenshot({ path: file, omitBackground: scale === 1 });
  console.log('wrote', file);
}
await browser.close();
