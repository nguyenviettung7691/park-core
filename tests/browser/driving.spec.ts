import { expect, test } from '@playwright/test';
import type { AppObservation } from '../../src/app-observation';
import type { VehicleTelemetry } from '../../src/contracts';
import { vi } from '../../src/messages';
import { enterLessonMenu, leaveDrive, startFreeDrive } from '../ui-journey';
import { installAudioMock, keyboardDrive, open, untilText, waitForPointerLock } from './drive-keys';

declare global {
  interface Window { gateTelemetry: VehicleTelemetry | null }
}

// A hang guard, not a speed check: on CI's software GL, drives in the basement took 44 to 63 s,
// depending on the runner. The waits inside the tests are bound by simulated time.
test.describe.configure({ timeout: 120_000 });

test('real keyboard drivetrain, brake, invalid shift, pause, stale key and reset', { tag: '@smoke' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  const canvas = page.locator('#simulation');
  const before = await canvas.screenshot();
  await keyboardDrive(page);
  await expect(page.locator('#telemetry')).toContainText('D');
  await untilText(page, '#telemetry', '3 km/h', 10, 'the car reaching 3 km/h');
  expect((await canvas.screenshot()).equals(before)).toBe(false);
  // Rolling with no brake: the stick may not leave D.
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#status-message')).toContainText('Chỉ gạt cần số');
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('D');
  await page.keyboard.down('s');
  await expect(page.locator('#telemetry')).toContainText('0 km/h');
  await page.keyboard.up('s');
  await page.keyboard.down('w');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(resume).toBeVisible();
  await expect(page.locator('#status-message')).toContainText('nhả hết phím');
  await page.keyboard.up('w');
  await resume.click();
  await expect(resume).toHaveCount(0);
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement)).toBe(null);

  // One click does not throw the drive away (#234): the focus is on the way back, and Escape means the same.
  const reset = page.getByRole('button', { name: 'Đặt lại xe', exact: true });
  await reset.click();
  const question = page.getByRole('alertdialog', { name: 'Đặt lại xe?', exact: true });
  await expect(question).toBeInViewport({ ratio: 1 });
  await expect(question.getByRole('button', { name: vi.stay, exact: true })).toBeFocused();
  for (let stop = 0; stop < 3; stop++) {
    await page.keyboard.press('Tab');
    await expect(question.locator(':focus')).toHaveCount(1);
  }
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(reset).toBeFocused();
  // Nor does a reload of the page: there the browser asks.
  const asked = page.waitForEvent('dialog');
  await page.evaluate(() => { setTimeout(() => location.reload()); });
  const browserQuestion = await asked;
  expect(browserQuestion.type()).toBe('beforeunload');
  await browserQuestion.dismiss();
  await expect(reset).toBeVisible();

  await leaveDrive(page, 'Đặt lại xe');
  await expect(page.locator('[data-telemetry="speed"]')).toHaveText('0 km/h');
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('P');
  await expect(page.locator('[data-telemetry="parking-brake"]')).toHaveAttribute('aria-label', 'Phanh tay: Bật');
  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  // The car has not moved again: nothing to ask.
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  await expect(canvas).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('arrow keys shift P→D and D→P→R through the gate', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.gateTelemetry = null;
    window.addEventListener('park-core:observation', (raw) => {
      const event = (raw as CustomEvent<AppObservation>).detail;
      if (event.kind === 'session' || event.kind === 'closed') window.gateTelemetry = null;
      else if (event.kind === 'telemetry') window.gateTelemetry = event.telemetry;
    });
  });
  await open(page);
  await waitForPointerLock(page);
  const stick = () => page.evaluate(() => {
    const t = window.gateTelemetry;
    return t && { gear: t.gear, row: t.shifter?.row, seated: t.shifter?.seated };
  });
  const channel = (row: number) => ({ gear: 'N', row, seated: false });
  await page.keyboard.down('s');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  await expect.poll(stick).toEqual({ gear: 'P', row: 0, seated: true });
  const presses: readonly (readonly [string, { gear: string; row: number; seated: boolean }])[] = [
    // P→D
    ['ArrowRight', channel(0)], ['ArrowDown', channel(1)], ['ArrowDown', channel(2)], ['ArrowDown', channel(3)],
    ['ArrowLeft', { gear: 'D', row: 3, seated: true }],
    // D→P
    ['ArrowRight', channel(3)], ['ArrowUp', channel(2)], ['ArrowUp', channel(1)], ['ArrowUp', channel(0)],
    ['ArrowLeft', { gear: 'P', row: 0, seated: true }],
    // P→R
    ['ArrowRight', channel(0)], ['ArrowDown', channel(1)], ['ArrowLeft', { gear: 'R', row: 1, seated: true }],
  ];
  for (const [key, expected] of presses) {
    await page.keyboard.press(key);
    await expect.poll(stick, { message: `after ${key}` }).toEqual(expected);
  }
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('R');
  await page.keyboard.up('s');
  expect(errors).toEqual([]);
});

test('real contact stops the prototype until Reset or Menu', async ({ page }) => {
  await open(page);
  await keyboardDrive(page);
  await page.keyboard.down('w');
  await untilText(page, '#status-message', 'Xe đã chạm', 20, 'the car touching the pillar');
  await page.keyboard.up('w');
  await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Đặt lại xe', exact: true })).toBeVisible();
  for (const part of await page.locator('.pause-dock__actions button, #pause-dock-title').all()) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole('button', { name: 'Đặt lại xe', exact: true }).click();
  await expect(page.locator('[data-telemetry="speed"]')).toHaveText('0 km/h');
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('P');
});

test('repeatedly opens and closes the preview without uncaught errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await page.goto('/');
  await enterLessonMenu(page);
  for (let cycle = 0; cycle < 3; cycle++) {
    await startFreeDrive(page);
    await waitForPointerLock(page);
    await expect(page.locator('#telemetry')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
    await expect(page.locator('#simulation')).toHaveCount(0);
  }
  await expect.poll(() => page.evaluate(() => window.testAudioStats.closes)).toBe(3);
  expect(errors).toEqual([]);
});
