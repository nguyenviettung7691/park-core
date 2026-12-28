import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { choose, chosen, enterLessonMenu, freeDriveStart, showInHeader, startFreeDrive } from '../ui-journey';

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
  await expect(freeDriveStart(page)).toBeEnabled();
  expect(errors).toEqual([]);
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
