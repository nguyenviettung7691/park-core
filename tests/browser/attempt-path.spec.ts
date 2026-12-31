import { expect, test } from '@playwright/test';
import { vi } from '../../src/messages';
import { enterLessonMenu } from '../ui-journey';
import { waitForFrames } from './frames';
import { useLightGraphics } from './lesson-driver';
import { paceFrames } from './paced-frames';

/*
 * The attempt seen from above after a real drive (#205): what the results show, the slider by keyboard, and the same
 * attempt in the history of a new page. The page's clock moves by a set amount per frame, so the drive takes the same
 * few frames on every computer.
 */

test.use({ viewport: { width: 1280, height: 720 } });

test('the results and the history show the drive from above, and the keyboard moves the car along it', async ({ page }) => {
  // Software GL draws a few frames a second.
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    if (!localStorage.getItem('park-core.progress.v1')) localStorage.setItem('park-core.progress.v1',
      JSON.stringify({ version: 2, completedStages: [1], lastVehicle: 'sedan' }));
  });
  await paceFrames(page, { drivingMs: 100, idleMs: 1000 / 60 });
  await page.goto('/');
  await enterLessonMenu(page);
  await useLightGraphics(page);
  await page.reload();
  await enterLessonMenu(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.locator('[data-stage-id="2"]').click();
  await button(vi.startStage).click();
  await button(vi.startDriving).click();
  await expect(page.locator('#hud')).toHaveAttribute('data-session', 'running', { timeout: 60_000 });

  // The lesson asks to reverse; forwards, the car leaves its area after a few metres.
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
  const recap = page.locator('.recap-popup');
  await expect(recap).toContainText(vi.historyPersistent, { timeout: 90_000 });
  await page.keyboard.up('w');

  const words = page.locator('.path-legend');
  await expect(words).toContainText(vi.pathOutOfBounds);
  await expect(words).toContainText(new RegExp(vi.pathForward.replace('{metres}', '[1-9][\\d.]*')));
  const slider = page.getByRole('slider', { name: vi.pathSlider, exact: true });
  const car = page.locator('.path-drawing [data-part="car"]');
  const place = () => car.getAttribute('transform');
  // The drawing with its slider and the main button are in view together, without scrolling.
  await expect(button(vi.retryLesson)).toBeFocused();
  for (const part of [page.locator('.path-drawing'), slider, words, button(vi.retryLesson)]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }

  const atEnd = await place();
  await expect(slider).toHaveAttribute('aria-valuetext', new RegExp(vi.pathAtEnd));
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuetext', new RegExp(vi.pathForwardNow));
  expect(await place()).not.toBe(atEnd);
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', new RegExp(`^0\\.0 .*${vi.pathAtStart}`));
  const atStart = await place();
  expect(atStart).not.toBe(atEnd);
  // Moving the car in the drawing neither drives nor leaves the results.
  await expect(recap).toBeVisible();
  const told = await words.innerText();

  await page.reload();
  await enterLessonMenu(page);
  await button(vi.openHistory).click();
  await page.locator('[data-attempt-id]').click();
  expect(await words.innerText()).toBe(told);
  expect(await place()).toBe(atEnd);
  await slider.focus();
  await page.keyboard.press('Home');
  expect(await place()).toBe(atStart);
  expect(errors).toEqual([]);
});
