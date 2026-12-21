// Renders the app icons from public/park-core-mark.svg with Playwright's Chromium.
// Manual: run `npm run icons:generate` after the mark changes and commit the PNGs.
// Pass `-- --channel chrome` to use an installed Chrome instead of the bundled browser.
import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';

const BACKGROUND = '#07050c';
// The maskable icon keeps the mark at 60% so it stays inside the 80% safe circle; the Apple
// icon has no safe zone, so the mark fills 90% of it.
const ICONS = [
  { file: 'park-core-192.png', size: 192, background: null, scale: 1 },
  { file: 'park-core-512.png', size: 512, background: null, scale: 1 },
  { file: 'park-core-maskable-512.png', size: 512, background: BACKGROUND, scale: 0.6 },
  { file: 'apple-touch-icon-180.png', size: 180, background: BACKGROUND, scale: 0.9 },
];

const channelIndex = process.argv.indexOf('--channel');
const channel = channelIndex === -1 ? undefined : process.argv[channelIndex + 1];

const svg = await readFile(new URL('../public/park-core-mark.svg', import.meta.url), 'utf8');
const source = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const browser = await chromium.launch({ channel });
try {
  const page = await browser.newPage();
  for (const { file, size, background, scale } of ICONS) {
    await page.setViewportSize({ width: size, height: size });
    const mark = size * scale;
    await page.setContent(`<body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${background ?? 'transparent'}"><img src="${source}" style="width:${mark}px;height:${mark}px"></body>`);
    await page.locator('img').evaluate((image) => image.decode());
    await writeFile(new URL(`../public/icons/${file}`, import.meta.url),
      await page.screenshot({ omitBackground: background === null }));
    console.log(`public/icons/${file}`);
  }
} finally {
  await browser.close();
}
