import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { enterLessonMenu, startFreeDrive } from '../ui-journey';
import { waitForAnimationFrames, waitForFrames } from './frames';
import { paceFrames, setPace } from './paced-frames';

/*
 * The offer of lower graphics after a slow drive (#174). The page's clock moves by a set amount per frame, so what
 * these tests see does not depend on how fast this computer draws.
 */

test.use({ viewport: { width: 1280, height: 720 } });
// Software GL draws a few frames a second, and a drive counts as slow after about 110 of them.
test.beforeEach(() => test.setTimeout(150_000));

const SCREEN_60_HZ = 1000 / 60;
/** Ten frames a second: slow in as few frames as possible. */
const SLOW = { drivingMs: 100, idleMs: SCREEN_60_HZ };
const FAST = { drivingMs: SCREEN_60_HZ, idleMs: SCREEN_60_HZ };
/** 3 s that do not count and 8 slow ones, at ten frames a second, and some more. */
const SLOW_FRAMES = 118;

const offer = (page: Page) => page.locator('[data-graphics-offer]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const savedGraphics = (page: Page) => page.evaluate(() =>
  (JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}') as { preset?: string }).preset ?? null);

/** The car can be driven: the models have loaded and no panel is open. */
const running = (page: Page) =>
  expect(page.locator('#hud')).toHaveAttribute('data-session', 'running', { timeout: 30_000 });

async function pause(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.locator('.pause-dock')).toBeVisible();
}

/** Lets the app look at the screen's own pace, which takes 21 frames, and some more. */
const lookAtTheScreen = (page: Page) => waitForAnimationFrames(page, 40);

test('a slow drive offers a lower level in the pause panel; a yes counts from the next drive', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await paceFrames(page, FAST);
  await page.goto('/');
  await enterLessonMenu(page);
  await startFreeDrive(page);
  await running(page);
  await waitForFrames(page, 5);
  await pause(page);
  await lookAtTheScreen(page);
  await expect(offer(page)).toHaveText('');
  const resume = button(page, vi.resumePreview);
  await expect(resume).toBeFocused();
  const place = (await resume.boundingBox())!;
  // The browser scrolls by whole pixels.
  const movedPx = async () => Math.abs((await resume.boundingBox())!.y - place.y);

  await resume.click();
  await running(page);
  await setPace(page, SLOW);
  await waitForFrames(page, SLOW_FRAMES);
  await expect(page.getByText(vi.graphicsOfferTitle)).toHaveCount(0);
  await pause(page);
  await expect(offer(page)).toBeInViewport({ ratio: 1 });
  await expect(offer(page).getByRole('status')).toContainText(vi.graphicsOfferTitle);
  await expect(offer(page).getByRole('status')).toContainText(`“${vi.graphicsPresetBalanced}”`);
  // The main button has the focus and is where it always is.
  await expect(resume).toBeFocused();
  expect(await movedPx()).toBeLessThanOrEqual(1);

  // Below the last of the panel's buttons.
  await button(page, vi.closePreview).focus();
  await page.keyboard.press('Tab');
  await expect(button(page, vi.graphicsOfferAccept)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, vi.graphicsOfferDecline)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(offer(page)).toContainText(`“${vi.resetPreview}”`);
  await expect(offer(page).getByRole('button')).toHaveCount(0);
  await expect(offer(page).getByRole('status')).toBeFocused();
  expect(await movedPx()).toBeLessThanOrEqual(1);
  expect(await savedGraphics(page)).toBe('balanced');

  // This drive keeps the size it was built with, also after a resize; the next one draws three quarters of it.
  const drawnWidth = () => page.locator('#simulation').evaluate((canvas: HTMLCanvasElement) => canvas.width);
  await page.setViewportSize({ width: 1200, height: 720 });
  await expect.poll(drawnWidth).toBe(1200);
  await button(page, vi.resetPreview).click();
  await expect(page.locator('.pause-dock')).toHaveCount(0);
  await running(page);
  expect(await drawnWidth()).toBe(900);
  expect(errors).toEqual([]);
});

test('an offer left open in the pause panel is in the results too, and a no is not asked again', async ({ page }) => {
  await paceFrames(page, SLOW);
  await page.goto('/');
  await enterLessonMenu(page);
  await button(page, vi.startStage).click();
  await button(page, vi.startDriving).click();
  await running(page);
  await waitForFrames(page, SLOW_FRAMES);
  await pause(page);
  await expect(offer(page)).toContainText(vi.graphicsOfferTitle);
  await button(page, vi.resumeLesson).click();
  await running(page);
  // Forwards over the wheel stop.
  await page.keyboard.down('s');
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'Space']) {
    await page.keyboard.down(key);
    await waitForFrames(page, 2);
    await page.keyboard.up(key);
    await waitForFrames(page, 2);
  }
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('D');
  await page.keyboard.up('s');
  await page.keyboard.down('w');
  await expect(page.locator('.recap-popup')).toBeVisible({ timeout: 90_000 });
  await page.keyboard.up('w');

  await expect(offer(page)).toContainText(vi.graphicsOfferTitle);
  await expect(button(page, vi.retryLesson)).toBeFocused();
  // The history has been saved and has drawn the results again.
  await expect(page.locator('.recap-popup')).toContainText(vi.historyPersistent);
  await expect(button(page, vi.retryLesson)).toBeFocused();
  for (const name of [vi.graphicsOfferAccept, vi.retryLesson, vi.closePreview]) {
    await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  }
  await button(page, vi.graphicsOfferDecline).click();
  await expect(offer(page)).toContainText(vi.graphicsOfferFinal);
  expect(await savedGraphics(page)).not.toBe('balanced');

  await page.reload();
  await enterLessonMenu(page);
  await startFreeDrive(page);
  await running(page);
  await waitForFrames(page, SLOW_FRAMES);
  await pause(page);
  await lookAtTheScreen(page);
  await expect(offer(page)).toHaveText('');
});

test('a slow screen, or a browser that saves energy, is not taken for a slow computer', async ({ page }) => {
  await paceFrames(page, { drivingMs: 100, idleMs: 100 });
  await page.goto('/');
  await enterLessonMenu(page);
  await startFreeDrive(page);
  await running(page);
  await waitForFrames(page, SLOW_FRAMES);
  await pause(page);
  await lookAtTheScreen(page);
  await expect(offer(page)).toHaveText('');
  // The same drive on a faster screen would have had it.
  await button(page, vi.resumePreview).click();
  await running(page);
  await waitForFrames(page, 2);
  await setPace(page, SLOW);
  await pause(page);
  await expect(offer(page)).toContainText(vi.graphicsOfferTitle);
});
