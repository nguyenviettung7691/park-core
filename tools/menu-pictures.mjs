/*
 * `npm run menu:pictures`: takes the main menu's pictures of the maps and cars from the current
 * models, and records which model each one shows (#133). Run it whenever a map or car GLB changes.
 * `--channel chrome` uses installed Chrome instead of Playwright's Chromium.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { openStudio } from './guide/build.mjs';
import { SHOTS } from './guide/shots.mjs';

const MAX_BYTES = 60 * 1024;
const CARS = ['sedan', 'cuv'];
const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'public/assets/menu');
const { values: { channel } } = parseArgs({ options: { channel: { type: 'string' } } });

/** The user guide's views of the maps from above, wider than the guide prints them. */
async function takeMaps() {
  const studio = openStudio({ root, channel });
  try {
    return await studio.takePictures(SHOTS.filter(({ state }) => state === 'mapOverview')
      .map((shot) => ({ ...shot, width: shot.window[0] })));
  } finally {
    await studio.close();
  }
}

async function takeCars() {
  const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel });
    const page = await browser.newPage({ viewport: { width: 800, height: 450 }, deviceScaleFactor: 1 });
    const taken = [];
    for (const id of CARS) {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/fixtures/car-picture.html?vehicle=${id}`);
      await page.waitForFunction(() => document.querySelector('#state')?.textContent);
      const state = await page.locator('#state').textContent();
      if (state !== 'ready') throw new Error(`car-${id}: ${state}`);
      const url = await page.evaluate(() => document.querySelector('canvas').toDataURL('image/webp', 0.9));
      if (!url.startsWith('data:image/webp')) throw new Error('This browser cannot write WebP');
      taken.push([`car-${id}`, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')]);
    }
    return taken;
  } finally {
    await browser?.close();
    await server.close();
  }
}

const modelHash = (name) => {
  const [, kind, id] = /^(map|car)-(.+)$/.exec(name);
  const model = join(root, 'public/assets', kind === 'map' ? 'environments' : 'vehicles', `${id}.glb`);
  return createHash('sha256').update(readFileSync(model)).digest('hex');
};

const pictures = [
  ...(await takeMaps()).map(([name, bytes]) => ({ name, bytes, file: `${name}.jpg` })),
  ...(await takeCars()).map(([name, bytes]) => ({ name, bytes, file: `${name}.webp` })),
];
const tooLarge = pictures.filter(({ bytes }) => bytes.length > MAX_BYTES);
if (tooLarge.length > 0) {
  throw new Error(`Larger than ${MAX_BYTES} bytes: ${tooLarge.map(({ file, bytes }) => `${file} (${bytes.length})`).join(', ')}`);
}
mkdirSync(out, { recursive: true });
for (const { file, bytes } of pictures) {
  writeFileSync(join(out, file), bytes);
  console.log(`public/assets/menu/${file}: ${bytes.length} bytes`);
}
writeFileSync(new URL('./menu-pictures.json', import.meta.url),
  `${JSON.stringify(Object.fromEntries(pictures.map(({ name }) => [name, modelHash(name)])), null, 2)}\n`);
