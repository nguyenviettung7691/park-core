import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { choose, chosen, enterLessonMenu, freeDriveStart, showInHeader, startFreeDrive } from '../ui-journey';
import { waitForAnimationFrames } from './frames';
import { swipe } from './touch';

// The main menu's tiles, pictures and turning car (#133).

const car = (page: Page) => page.locator('[data-car-preview]');

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}

async function openMenu(page: Page) {
  await page.goto('/');
  await enterLessonMenu(page);
}

test('the chosen car turns in the menu and leaves its graphics to the drive', async ({ page }) => {
  const errors = collectErrors(page);
  await openMenu(page);
  await car(page).scrollIntoViewIfNeeded();
  await expect(car(page)).toHaveAttribute('data-live', '');
  await choose(page, 'vehicle', 'cuv');
  await expect(car(page).locator('.car-still')).toHaveAttribute('src', /car-cuv/);
  await expect(page.getByRole('img', { name: `${vi.cuv}. ${vi.turnCarHint}` })).toBeVisible();
  await expect(car(page)).toHaveAttribute('data-live', '');
  await expect(car(page).locator('canvas')).toHaveCount(1);
  await startFreeDrive(page);
  await expect(page.locator('#simulation')).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('without 3D graphics the menu shows the still picture and stays usable', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply: (target, receiver, args) =>
        String(args[0]).startsWith('webgl') ? null : Reflect.apply(target, receiver, args),
    });
  });
  await openMenu(page);
  await car(page).scrollIntoViewIfNeeded();
  await choose(page, 'vehicle', 'cuv');
  const still = car(page).locator('.car-still');
  await expect(still).toBeVisible();
  await expect.poll(() => still.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(car(page).locator('canvas')).toHaveCount(0);
  await expect(car(page)).not.toHaveAttribute('data-live');
  // It does not look as if it could be turned either (#231).
  await still.hover();
  expect(await still.evaluate((image) => getComputedStyle(image).cursor)).toBe('auto');
  await expect(car(page).locator('[tabindex]')).toHaveCount(0);
  await expect(freeDriveStart(page)).toBeEnabled();
  expect(errors).toEqual([]);
});

test.describe('turning the car by hand (#231)', () => {
  // The car is below the edge of this window until the page is scrolled.
  test.use({ viewport: { width: 1280, height: 700 }, hasTouch: true });

  const view = (page: Page) => car(page).locator('canvas');
  const drawings = (page: Page) => page.evaluate(() => (window as unknown as { drawings: number }).drawings);

  async function openCar(page: Page, reducedMotion: 'reduce' | 'no-preference') {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(() => {
      const counter = window as unknown as { drawings: number };
      counter.drawings = 0;
      const { clear } = WebGL2RenderingContext.prototype;
      WebGL2RenderingContext.prototype.clear = function (mask) { counter.drawings++; clear.call(this, mask); };
    });
    await openMenu(page);
    await car(page).scrollIntoViewIfNeeded();
    await expect(car(page)).toHaveAttribute('data-live', '');
    const box = (await car(page).boundingBox())!;
    return { box, middle: { x: box.x + box.width / 2, y: box.y + box.height / 2 } };
  }

  /** How many drawings a stretch of frames brings. */
  async function drawnIn(page: Page, frames: number) {
    const before = await drawings(page);
    await waitForAnimationFrames(page, frames);
    return await drawings(page) - before;
  }

  test('it follows the mouse out of the picture and back, and is drawn only when it moves', async ({ page }) => {
    const { box, middle } = await openCar(page, 'reduce');
    expect(await view(page).evaluate((canvas) => getComputedStyle(canvas).cursor)).toBe('grab');
    await page.mouse.move(middle.x, middle.y);
    expect(await drawnIn(page, 20)).toBe(0);
    // Pictures are taken only between the drags: in a browser with a window, taking one ends the drag.
    const before = await view(page).screenshot();
    await page.mouse.down();
    await page.mouse.move(box.x - 60, middle.y - 15, { steps: 5 });
    await waitForAnimationFrames(page, 2);
    expect(await drawnIn(page, 20)).toBe(0);
    const held = await drawings(page);
    await page.mouse.move(box.x - 100, middle.y - 15);
    await waitForAnimationFrames(page, 2);
    expect(await drawings(page), 'a move outside the picture').toBeGreaterThan(held);
    await page.mouse.move(middle.x, middle.y, { steps: 5 });
    await waitForAnimationFrames(page, 2);
    await page.mouse.up();
    // Where the pointer was before, the car stands as before.
    expect((await view(page).screenshot()).equals(before)).toBe(true);
    await page.mouse.down();
    await page.mouse.move(box.x - 60, middle.y - 15, { steps: 5 });
    await page.mouse.up();
    await waitForAnimationFrames(page, 2);
    expect((await view(page).screenshot()).equals(before)).toBe(false);
    // Let go outside the picture, the car no longer follows.
    const letGo = await drawings(page);
    await page.mouse.move(middle.x, middle.y, { steps: 5 });
    await waitForAnimationFrames(page, 20);
    expect(await drawings(page)).toBe(letGo);
  });

  test('it stands after a drag, goes on turning later, and stops out of view', async ({ page }) => {
    const { middle } = await openCar(page, 'no-preference');
    expect(await drawnIn(page, 10)).toBeGreaterThan(5);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();
    await page.mouse.move(middle.x + 80, middle.y, { steps: 3 });
    await page.mouse.up();
    await waitForAnimationFrames(page, 2);
    expect(await drawnIn(page, 10)).toBe(0);
    await expect.poll(() => drawnIn(page, 5), { timeout: 15_000 }).toBeGreaterThan(0);
    await page.locator('#screen-layer').evaluate((layer) => { layer.scrollTop = 0; });
    await expect(car(page)).not.toBeInViewport();
    await waitForAnimationFrames(page, 3);
    expect(await drawnIn(page, 20)).toBe(0);
  });

  test('a finger sideways turns it, and up or down scrolls the page', async ({ page }) => {
    const { middle } = await openCar(page, 'reduce');
    const top = () => page.locator('#screen-layer').evaluate((layer) => layer.scrollTop);
    const before = await top();
    const drawn = await drawings(page);
    await swipe(page, middle, { x: 150, y: 0 });
    expect(await drawings(page)).toBeGreaterThan(drawn);
    expect(await top()).toBe(before);
    await swipe(page, middle, { x: 0, y: -150 });
    await expect.poll(top).toBeGreaterThan(before + 80);
  });

  test('the arrow keys turn it, and Tab goes on to the choice of car', async ({ page }) => {
    await openCar(page, 'reduce');
    const top = await page.locator('#screen-layer').evaluate((layer) => layer.scrollTop);
    await view(page).focus();
    for (const key of ['ArrowRight', 'ArrowDown']) {
      const before = await view(page).screenshot();
      await page.keyboard.press(key);
      await waitForAnimationFrames(page, 2);
      expect((await view(page).screenshot()).equals(before), key).toBe(false);
    }
    expect(await page.locator('#screen-layer').evaluate((layer) => layer.scrollTop)).toBe(top);
    await page.keyboard.press('Tab');
    await expect(chosen(page, 'vehicle')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(view(page)).toBeFocused();
  });
});

test('arrow keys walk through the maps with focus and place kept', async ({ page }) => {
  await openMenu(page);
  await chosen(page, 'free-drive-map').focus();
  await page.locator('.map-large').scrollIntoViewIfNeeded();
  const seen = [await chosen(page, 'free-drive-map').inputValue()];
  const count = await page.locator('#free-drive-map input').count();
  const top = await page.locator('.free-drive-panel').evaluate((panel) => panel.getBoundingClientRect().top);
  for (let step = 1; step < count; step++) {
    await page.keyboard.press('ArrowRight');
    await expect(chosen(page, 'free-drive-map')).not.toHaveValue(seen.at(-1)!);
    await expect(chosen(page, 'free-drive-map')).toBeFocused();
    const id = await chosen(page, 'free-drive-map').inputValue();
    seen.push(id);
    await expect(page.locator('.map-large img')).toHaveAttribute('src', new RegExp(`map-${id}`));
  }
  expect(new Set(seen).size).toBe(count);
  expect(Math.abs(await page.locator('.free-drive-panel')
    .evaluate((panel) => panel.getBoundingClientRect().top) - top)).toBeLessThan(2);
});

for (const [width, height] of [[1024, 576], [1440, 900]] as const) {
  test(`the menu fits a ${width} × ${height} window`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openMenu(page);
    // The page opens at its top: the header and the chosen lesson are in view.
    await expect(page.locator('.menu-header')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#start-stage')).toBeInViewport({ ratio: 1 });
    const problems = await page.evaluate(() => {
      const layer = document.querySelector('#screen-layer')!;
      const found: string[] = [];
      if (layer.scrollWidth > layer.clientWidth) found.push('the menu scrolls sideways');
      const text = '.menu-bar-item, .menu-bar-guide, .stage-card strong, .stage-card span, .choice-face, .choice-label, ' +
        '.setting-label, .meta-chip, .vehicle-chip, .map-large figcaption, #start-free-drive, legend, h2, h3';
      for (const element of layer.querySelectorAll<HTMLElement>(text)) {
        if (element.closest('.stage-card-art')) continue;
        const { width: shown } = element.getBoundingClientRect();
        // One-pixel legends are for screen readers.
        if (shown > 1 && element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0) {
          found.push(`clipped: ${element.className || element.tagName} "${element.textContent}"`);
        }
      }
      return found;
    });
    expect(problems).toEqual([]);
    await expect(page.getByRole('link', { name: vi.guideVi })).toBeVisible();
  });
}

/** Every state of the header, each beside "ready offline" as on a computer that has the app saved. */
const HEADER_STATES = {
  'nothing going on': { ready: true },
  looking: { ready: true, checking: true },
  fetching: { ready: true, fetching: true },
  'ready to update': { ready: true, updateReady: true },
} as const;

test('the header keeps its height and its place for every state of an update (#198)', async ({ page }) => {
  await openMenu(page);
  const boxOf = (selector: string) => page.locator(selector).boundingBox();
  for (const [width, height] of [[1024, 768], [1280, 720], [1920, 1080], [2560, 1440]] as const) {
    await page.setViewportSize({ width, height });
    await page.locator('.menu-status').evaluate((status) => { status.style.display = 'none'; });
    const bare = await boxOf('.menu-header');
    await page.locator('.menu-status').evaluate((status) => { status.style.display = ''; });
    await showInHeader(page, HEADER_STATES['nothing going on'], true);
    const still = ['#offline-ready', '#app-version', '#install-app'];
    const places = await Promise.all(still.map(boxOf));
    for (const [name, status] of Object.entries(HEADER_STATES)) {
      const where = `${name} at ${width} × ${height}`;
      await showInHeader(page, status, true);
      expect(await boxOf('.menu-header'), where).toEqual(bare);
      expect(await Promise.all(still.map(boxOf)), where).toEqual(places);
      const problems = await page.locator('.menu-header').evaluate((header) => {
        const found: string[] = [];
        const inside = header.getBoundingClientRect();
        for (const element of header.querySelectorAll<HTMLElement>('.menu-status :is(p, button, span):not(.sr-only)')) {
          const box = element.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          const what = `${element.id || element.className || element.tagName} "${element.textContent}"`;
          if (box.left < inside.left || box.right > inside.right) found.push(`outside: ${what}`);
          const style = getComputedStyle(element);
          if (parseFloat(style.fontSize) > 13) found.push(`larger than 13 px: ${what}`);
          const lines = new Set<number>();
          for (const node of element.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE) continue;
            const text = document.createRange();
            text.selectNodeContents(node);
            for (const line of text.getClientRects()) lines.add(Math.round(line.top));
          }
          if (lines.size > 1) found.push(`in ${lines.size} lines: ${what}`);
        }
        return found;
      });
      expect(problems, where).toEqual([]);
    }
  }
  expect((await boxOf('#update-now'))!.height).toBeGreaterThanOrEqual(36);
});

test('a waiting update is reached by keyboard, and its arrival leaves the focus alone (#198)', async ({ page }) => {
  await openMenu(page);
  const history = page.getByRole('button', { name: vi.openHistory, exact: true });
  await history.focus();
  for (const status of Object.values(HEADER_STATES)) {
    await showInHeader(page, status);
    await expect(history).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#update-now')).toBeFocused();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`the bar ${reducedMotion === 'reduce' ? 'stands still for a learner who asks for less motion' : 'moves'} (#198)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await openMenu(page);
    await showInHeader(page, HEADER_STATES.looking);
    await expect(page.locator('#update-progress')).toBeVisible();
    const running = await page.locator('.update-bar').evaluate((bar) =>
      bar.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length);
    expect(running).toBe(reducedMotion === 'reduce' ? 0 : 1);
  });
}
