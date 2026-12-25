import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { choose, chosen, enterLessonMenu, freeDriveStart, startFreeDrive } from '../ui-journey';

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
