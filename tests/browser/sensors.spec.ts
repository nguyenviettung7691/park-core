import { expect, test, type Page } from '@playwright/test';
import { closeSettings, enterLessonMenu, openSettings, startFreeDrive } from '../ui-journey';
import { installAudioMock, keyboardDrive, open, untilText, waitForPointerLock } from './drive-keys';
import { untilSimulated } from './frames';

/**
 * Idle creep in D out of the basement's starting bay. The rear sensors read the wall behind the bay
 * from the start, so wait until they have lost it: between there and the pillar nothing is in range.
 */
async function creepOutOfBay(page: Page) {
  await untilSimulated(page, 30, async () => await page.locator('#proximity').textContent() === '2.5m+',
    'the wall behind the starting bay out of sensor range');
}

/**
 * Creeps on until the front sensors read the pillar across the aisle, which stands between two rays until
 * 0.7 m, and stops there with S held. The page itself presses S in the frame that shows the reading: at the
 * few frames a second of CI's software GL, one look from here takes about half a simulated second, and the
 * car reaches the pillar in less than two of them.
 */
async function creepToPillar(page: Page) {
  const outcome = await page.evaluate((limitS) => new Promise<string>((resolve) => {
    const stats = () => (window as unknown as {
      __parkCoreRenderStats?: () => { simulationS: number };
    }).__parkCoreRenderStats?.().simulationS;
    const startS = stats() ?? 0;
    const seen: string[] = [];
    const look = () => {
      const reading = document.querySelector('#proximity')?.textContent ?? '';
      const nowS = stats();
      if (seen.at(-1) !== reading) seen.push(reading);
      if (/\d\.\dm$/.test(reading)) {
        document.querySelector('#simulation')!.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'KeyS', key: 's', bubbles: true, cancelable: true }));
        resolve('braked');
      } else if (nowS === undefined || nowS - startS > limitS) {
        resolve(`${nowS === undefined ? 'the drive ended' : 'no reading in time'} after ${seen.join(', ')}`);
      } else requestAnimationFrame(look);
    };
    look();
  }), 30);
  expect(outcome).toBe('braked');
  await page.keyboard.down('s');
  await untilText(page, '[data-telemetry="speed"]', /^0 km\/h$/, 10, 'the car stopped at the pillar');
  const proximity = page.locator('#proximity');
  await expect(proximity).toContainText(/\d\.\dm/);
  await expect(proximity.locator('g[data-end="front"] path:not([data-band="clear"])')).toHaveCount(1);
}

/** Forgets the beeps so far (installAudioMock), to tell the ones that follow from the bay's own. */
async function forgetBeeps(page: Page) {
  await page.evaluate(() => { window.testAudioStats.gainValues.length = 0; });
}

// A hang guard, not a speed check: on CI's software GL, drives in the basement took 44 to 63 s,
// depending on the runner. The waits inside the tests are bound by simulated time.
test.describe.configure({ timeout: 120_000 });

test('unlocks audio on start, pauses silently, and requires explicit pointer-lock resume', async ({ page }) => {
  test.setTimeout(6 * 60_000); // hang guard: the creep below is simulated-time bound
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await page.goto('/');
  await enterLessonMenu(page);
  expect(await page.evaluate(() => window.testAudioStats.contexts)).toBe(0);
  await startFreeDrive(page);
  await waitForPointerLock(page);
  await expect.poll(() => page.evaluate(() => window.testAudioStats.resumes)).toBe(1);
  await keyboardDrive(page);
  await creepOutOfBay(page);
  await forgetBeeps(page);
  await creepToPillar(page);
  await expect(page.locator('#telemetry')).toContainText('0 km/h');
  await page.keyboard.press('Space');
  await expect(page.locator('[data-telemetry="parking-brake"]')).toHaveAttribute('aria-label', 'Phanh tay: Bật');
  await page.keyboard.up('s');
  await expect(page.locator('#status-message')).not.toContainText('Xe đã chạm');
  await expect.poll(() => page.evaluate(() =>
    window.testAudioStats.gainValues.some((value) => value > 0))).toBe(true);

  await page.keyboard.press('Escape');
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await expect(resume).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.testAudioStats.suspends)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() =>
    window.testAudioStats.gainValues.at(-1))).toBe(0);
  await resume.click();
  await waitForPointerLock(page);
  await expect.poll(() => page.evaluate(() => window.testAudioStats.resumes)).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  await expect(page.locator('#simulation')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('keeps the sensors silhouette and distance visible while warnings are muted', async ({ page }) => {
  test.setTimeout(6 * 60_000); // hang guard: the creep below is simulated-time bound
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toBeVisible();
  await openSettings(page, 'audio');
  await page.getByLabel('Tắt toàn bộ âm thanh', { exact: true }).check();
  await expect(page.locator('#mute-audio')).toBeChecked();
  // The wall behind the starting bay beeps until the sound is muted.
  await forgetBeeps(page);
  await closeSettings(page);
  await page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true }).click();
  await waitForPointerLock(page);
  await keyboardDrive(page);
  await creepOutOfBay(page);
  await creepToPillar(page);
  await expect(page.locator('[data-telemetry="speed"]')).toHaveText('0 km/h');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  await page.keyboard.press('Space');
  await expect(page.locator('[data-telemetry="parking-brake"]')).toHaveAttribute('aria-label', 'Phanh tay: Bật');
  await page.keyboard.up('s');
  await expect(page.locator('#hud')).toHaveAttribute('data-session', 'running');
  await expect(page.locator('#status-message')).not.toContainText('Xe đã chạm');
  const proximity = page.locator('#proximity');
  await expect(proximity).toContainText(/\d\.\dm|2\.5m\+/);
  await expect(page.locator('.sensor-guidance')).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 900 });
  for (const locator of [proximity]) {
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(1024);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(900);
  }
  expect(await page.evaluate(() =>
    window.testAudioStats.gainValues.some((value) => value > 0))).toBe(false);
  expect(errors).toEqual([]);
});

test('keeps visual proximity warnings when AudioContext is unavailable', async ({ page }) => {
  test.setTimeout(6 * 60_000); // hang guard: the creep below is simulated-time bound
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page, true);
  await page.goto('/');
  await enterLessonMenu(page);
  expect(await page.evaluate(() => window.testAudioStats.contexts)).toBe(0);
  await startFreeDrive(page);
  await waitForPointerLock(page);
  await expect(page.locator('#status-message')).toContainText('Âm thanh cảnh báo không khả dụng');
  await keyboardDrive(page);
  await creepOutOfBay(page);
  await creepToPillar(page);
  await expect(page.locator('#proximity')).toBeVisible();
  expect(errors).toEqual([]);
});
