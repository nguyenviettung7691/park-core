import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { SHOTS, type Shot } from '../../tools/guide/shots.mjs';
import { around, markerBox, requireInside, withMargin, type Box } from './frame';
import { STATES } from './states';

/*
 * Takes the user guide's pictures (#3): GUIDE_SHOTS (comma-separated ids, default all) as raw
 * PNGs in GUIDE_OUT. The guide build resizes and encodes them.
 */

const out = process.env.GUIDE_OUT;
if (!out) throw new Error('GUIDE_OUT is not set: the folder the pictures are written to');

const wanted = process.env.GUIDE_SHOTS?.split(',');
const unknown = wanted?.filter((id) => !SHOTS.some((shot) => shot.id === id)) ?? [];
if (unknown.length > 0) throw new Error(`GUIDE_SHOTS names unknown pictures: ${unknown.join(', ')}`);

test.use({
  // The history shows local times.
  timezoneId: 'Asia/Ho_Chi_Minh',
  // A picture taken while a panel slides or fades in differs a little every time.
  contextOptions: { reducedMotion: 'reduce' },
});

/** CSS pixels kept around a crop, so that its text and borders do not touch the edge. */
const CROP_MARGIN = 8;

/** Marker diameter in pixels of the saved picture. */
const MARKER_PX = 32;

/** The boxes of the visible elements `selector` matches. A picture without any is never saved. */
async function boxesOf(page: Page, shot: Shot, selector: string): Promise<Box[]> {
  const boxes: Box[] = [];
  for (const element of await page.locator(selector).all()) {
    const box = await element.isVisible() ? await element.boundingBox() : null;
    if (box) boxes.push(box);
  }
  if (boxes.length === 0) throw new Error(`Picture "${shot.id}": no visible element matches "${selector}"`);
  return boxes;
}

/** The part of the window to keep: around everything `crop` matches, or all of it. */
async function frameOf(page: Page, shot: Shot): Promise<Box> {
  const window = { x: 0, y: 0, ...page.viewportSize()! };
  if (!shot.crop) return window;
  await boxesOf(page, shot, shot.crop);
  const margin = shot.margin ?? CROP_MARGIN;
  await page.locator(shot.crop).first().evaluate((element, top) => {
    // Without it the scrolling stops with the element at the very top, and no margin above it.
    (element as HTMLElement).style.scrollMarginTop = `${top}px`;
    element.scrollIntoView({ block: 'start' });
  }, margin);
  const kept = withMargin(around(await boxesOf(page, shot, shot.crop)), margin);
  requireInside(`Picture "${shot.id}": "${shot.crop}" with its margin`, kept, window);
  return kept;
}

/** The frame once the page stands still: a late layout would shift the picture inside it. */
async function settledFrame(page: Page, shot: Shot): Promise<Box> {
  let frame = await frameOf(page, shot);
  await expect.poll(async () => {
    const before = frame;
    // Draws the page, even while its clock is stopped.
    await page.screenshot();
    frame = await frameOf(page, shot);
    return isDeepStrictEqual(before, frame);
  }).toBe(true);
  return frame;
}

/** Draws circle n at marker n's element, wholly inside `frame`. */
async function drawMarkers(page: Page, shot: Shot, frame: Box): Promise<void> {
  // CSS pixels per pixel of the saved picture.
  const scale = frame.width / Math.min(shot.width, frame.width * (shot.zoom ?? 1));
  const size = MARKER_PX * scale;
  const boxes: Box[] = [];
  for (const marker of shot.markers ?? []) {
    const { selector, place } = typeof marker === 'string' ? { selector: marker, place: 'corner' as const } : marker;
    const [box] = await boxesOf(page, shot, selector);
    requireInside(`Picture "${shot.id}": marker "${selector}"`, box!, frame);
    boxes.push(markerBox(box!, place, size));
  }
  await page.evaluate(({ boxes, frame, size, scale }) => {
    const clamp = (value: number, low: number, length: number) =>
      Math.min(Math.max(value, low + 2 * scale), low + length - size - 2 * scale);
    boxes.forEach((box, index) => {
      const marker = document.createElement('div');
      marker.textContent = String(index + 1);
      Object.assign(marker.style, {
        position: 'fixed', zIndex: '2147483647', boxSizing: 'border-box',
        left: `${clamp(box.x, frame.x, frame.width)}px`,
        top: `${clamp(box.y, frame.y, frame.height)}px`,
        width: `${size}px`, height: `${size}px`, borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: '#7c3aed', color: '#fff', border: `${2 * scale}px solid #fff`,
        boxShadow: `0 ${scale}px ${4 * scale}px rgb(0 0 0 / 60%)`,
        font: `700 ${size * 0.55}px/1 sans-serif`,
      });
      document.body.append(marker);
    });
  }, { boxes, frame, size, scale });
}

for (const shot of SHOTS.filter((candidate) => wanted?.includes(candidate.id) ?? true)) {
  test.describe(() => {
    const [width, height] = shot.window;
    test.use({ viewport: { width, height }, deviceScaleFactor: shot.zoom ?? 1 });
    test(shot.id, async ({ page }) => {
      // Rain and traffic repeat: the same seeded numbers on every run (mulberry32).
      await page.addInitScript(() => {
        let seed = 3;
        Math.random = () => {
          seed = (seed + 0x6D2B79F5) | 0;
          let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
          value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
          return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
        };
      });
      const state = STATES[shot.state];
      if (!state) throw new Error(`Picture "${shot.id}": unknown state "${shot.state}"`);
      await state(page, shot.args ?? {}).catch((error: unknown) => {
        throw new Error(`Picture "${shot.id}": ${error instanceof Error ? error.message : error}`, { cause: error });
      });
      // Off the controls, so that none is pictured with its hover style.
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((image) => image.decode()));
      });
      const frame = await settledFrame(page, shot);
      await drawMarkers(page, shot, frame);
      mkdirSync(out, { recursive: true });
      const png = await page.screenshot({
        path: join(out, `${shot.id}.png`), clip: frame, animations: 'disabled', caret: 'hide',
      });
      expect(png.byteLength).toBeGreaterThan(0);
    });
  });
}
