import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { expect, test, type Page } from '@playwright/test';
import { SHOTS, type Shot } from '../../tools/guide/shots.mjs';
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

/** Marker diameter in pixels of the saved picture. */
const MARKER_PX = 32;

interface Box { x: number; y: number; width: number; height: number }

/** The box of the first element `selector` matches. A picture without it is never saved. */
async function boxOf(page: Page, shot: Shot, selector: string): Promise<Box> {
  const element = page.locator(selector).first();
  const box = await element.isVisible() ? await element.boundingBox() : null;
  if (!box) throw new Error(`Picture "${shot.id}": no visible element matches "${selector}"`);
  return box;
}

/** Draws circle n at the top-left corner of marker n's element, wholly inside `frame`. */
async function drawMarkers(page: Page, shot: Shot, frame: Box): Promise<void> {
  const boxes: Box[] = [];
  for (const selector of shot.markers ?? []) boxes.push(await boxOf(page, shot, selector));
  // A crop wider than the saved picture is shrunk, so its markers are drawn larger.
  const scale = Math.max(1, frame.width / shot.width);
  await page.evaluate(({ boxes, frame, size, scale }) => {
    const clamp = (value: number, low: number, length: number) =>
      Math.min(Math.max(value, low + 2 * scale), low + length - size - 2 * scale);
    boxes.forEach((box, index) => {
      const marker = document.createElement('div');
      marker.textContent = String(index + 1);
      // Mostly outside the corner, so the circle stays clear of the element's own text.
      Object.assign(marker.style, {
        position: 'fixed', zIndex: '2147483647', boxSizing: 'border-box',
        left: `${clamp(box.x - size * 0.7, frame.x, frame.width)}px`,
        top: `${clamp(box.y - size * 0.7, frame.y, frame.height)}px`,
        width: `${size}px`, height: `${size}px`, borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: '#7c3aed', color: '#fff', border: `${2 * scale}px solid #fff`,
        boxShadow: `0 ${scale}px ${4 * scale}px rgb(0 0 0 / 60%)`,
        font: `700 ${size * 0.55}px/1 sans-serif`,
      });
      document.body.append(marker);
    });
  }, { boxes, frame, size: MARKER_PX * scale, scale });
}

for (const shot of SHOTS.filter((candidate) => wanted?.includes(candidate.id) ?? true)) {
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
    await state(page, shot.args ?? {});
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.decode()));
    });
    const frame = shot.crop ? await boxOf(page, shot, shot.crop) : { x: 0, y: 0, ...page.viewportSize()! };
    await drawMarkers(page, shot, frame);
    mkdirSync(out, { recursive: true });
    const png = await page.screenshot({
      path: join(out, `${shot.id}.png`), clip: frame, animations: 'disabled', caret: 'hide',
    });
    expect(png.byteLength).toBeGreaterThan(0);
  });
}
