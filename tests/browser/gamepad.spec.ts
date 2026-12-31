import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { choose, enterLessonMenu, freeDriveStart, startFreeDrive } from '../ui-journey';
import { waitForPointerLock } from './drive-keys';
import { waitForAnimationFrames } from './frames';

interface TestPad {
  id: string; index: number; connected: boolean; mapping: string; timestamp: number;
  axes: number[]; buttons: { value: number; pressed: boolean; touched: boolean }[];
  vibrationActuator: null;
  hapticActuators: never[];
}
declare global {
  interface Window { testPad: TestPad }
}

async function setButton(page: Page, index: number, value: number) {
  await page.evaluate(({ index, value }) => {
    window.testPad.buttons[index] = { value, pressed: value > 0.5, touched: value > 0 };
  }, { index, value });
}

// A hang guard, not a speed check: on CI's software GL, drives in the basement took 44 to 63 s,
// depending on the runner. The waits inside the tests are bound by simulated time.
test.describe.configure({ timeout: 120_000 });

test('explicit calibration, physical brake and gamepad gear, disconnect and same-ID reconnect', { tag: '@smoke' }, async ({ page }) => {
  await page.addInitScript(() => {
    window.testPad = {
      id: 'Injected calibration wheel', index: 0, connected: true, mapping: 'standard', timestamp: 0,
      axes: [0], buttons: Array.from({ length: 16 }, () => ({ value: 0, pressed: false, touched: false })),
      vibrationActuator: null, hapticActuators: [],
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.testPad] });
  });
  await page.goto('/');
  await enterLessonMenu(page);
  await choose(page, 'input-source', 'gamepad');
  await choose(page, 'input-device', '0');
  await expect(freeDriveStart(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Hiệu chuẩn thiết bị', exact: true }).click();
  const capture = page.locator('[data-calibration-capture]');
  for (const value of [-1, 0, 1]) {
    await page.evaluate((value) => { window.testPad.axes[0] = value; }, value);
    await capture.click();
  }
  for (const index of [7, 6]) {
    await setButton(page, index, 0);
    await capture.click();
    await setButton(page, index, 1);
    await capture.click();
  }
  // Manual setup runs as the gamepad kind: no R/D steps, so the optional steps and the look stick follow.
  for (const index of [6, 7]) await setButton(page, index, 0);
  await page.evaluate(() => { window.testPad.axes[0] = 0; });
  const skip = page.locator('[data-look-skip]');
  for (let step = 0; step < 20; step++) await skip.click();
  await expect(page.locator('[data-calibration-step]')).toHaveText(vi.lookSetupComplete);
  await page.getByRole('button', { name: 'Lưu hiệu chuẩn', exact: true }).click();
  await startFreeDrive(page);
  await expect(page.locator('#telemetry')).toBeVisible();
  await setButton(page, 6, 1);
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  const gear = page.locator('[data-telemetry="gear"]');
  await expect(gear).toHaveText('P');
  // P to D through the gate with the D-pad while braking: right, down ×3, left.
  for (const index of [15, 13, 13, 13, 14]) {
    await setButton(page, index, 1);
    await waitForAnimationFrames(page, 3);
    await setButton(page, index, 0);
    await waitForAnimationFrames(page, 3);
  }
  await expect(gear).toHaveText('D');
  await setButton(page, 6, 0);
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 0);
  await page.evaluate(() => { window.testPad.connected = false; });
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await expect(resume).toBeDisabled();
  await expect(page.locator('#status-message')).toContainText('ngắt kết nối');
  await page.evaluate(() => {
    window.testPad.connected = true;
    const event = new Event('gamepadconnected');
    Object.defineProperty(event, 'gamepad', { value: window.testPad });
    window.dispatchEvent(event);
  });
  await expect(resume).toBeDisabled();
  await choose(page, 'input-source', 'keyboard');
  await expect(resume).toBeEnabled();
  await resume.click();
  await waitForPointerLock(page);
  await expect(page.locator('#telemetry')).toHaveAccessibleName(/Bàn phím/);
});

test('Xbox pad signals, pauses and adjusts a mirror without the keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.testPad = {
      id: 'Xbox Wireless Controller (Series X) (STANDARD GAMEPAD)', index: 0, connected: true,
      mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })),
      vibrationActuator: null, hapticActuators: [],
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.testPad] });
  });
  await page.goto('/');
  await enterLessonMenu(page);
  await choose(page, 'input-source', 'gamepad');
  await choose(page, 'input-device', '0');
  await page.locator('[data-controller-profile="xbox-series-x"]').click();
  // Each required movement check needs the control seen at rest first, registers the hold (the
  // instruction turns to "release"), then advances once the control is back at rest.
  const instruction = page.locator('[data-calibration-step]');
  const hold = async (apply: () => Promise<unknown>, rest: () => Promise<unknown>) => {
    const step = await instruction.getAttribute('data-calibration-step');
    await waitForAnimationFrames(page, 3);
    await apply();
    await expect(instruction).toHaveAttribute('data-tone', 'waiting');
    await rest();
    await expect(instruction).not.toHaveAttribute('data-calibration-step', step ?? '');
  };
  const axis = (value: number) => page.evaluate((v) => { window.testPad.axes[0] = v; }, value);
  for (const value of [-1, 1]) await hold(() => axis(value), () => axis(0));
  for (const index of [7, 6]) await hold(() => setButton(page, index, 1), () => setButton(page, index, 0));
  const skip = page.locator('[data-look-skip]');
  for (let step = 0; step < 19; step++) await skip.click();
  await expect(page.locator('[data-calibration-step]')).toHaveText(vi.lookSetupComplete);
  await page.getByRole('button', { name: 'Lưu hiệu chuẩn', exact: true }).click();
  // Skipping keeps the Xbox profile's defaults: L3 (10) stays the headlights button, wipers stay unbound.
  const savedEntries = await page.evaluate(() =>
    (JSON.parse(localStorage.getItem('park-core.calibration.v1') ?? 'null')?.entries ?? []) as Record<string, unknown>[]);
  expect(savedEntries).toHaveLength(1);
  expect(savedEntries[0]).toMatchObject({ headlightsButton: 10 });
  expect(savedEntries[0]).not.toHaveProperty('wipersButton');
  await startFreeDrive(page);
  await expect(page.locator('#telemetry')).toBeVisible();
  const gear = page.locator('[data-telemetry="gear"]');
  await expect(gear).toHaveText('P');

  // LB (4) signals left.
  await setButton(page, 4, 1);
  await waitForAnimationFrames(page, 3);
  await setButton(page, 4, 0);
  await expect(page.locator('[data-lamp="left"]')).toHaveAttribute('data-on', 'true');

  // The car starts held (gear P, parking brake on). Menu (9) selects the left mirror.
  const press = async (index: number) => {
    await setButton(page, index, 1);
    await waitForAnimationFrames(page, 3);
    await setButton(page, index, 0);
    await waitForAnimationFrames(page, 3);
  };
  await press(9);
  await expect(page.locator('#status-message')).toHaveText(vi.mirrorAdjustLeft.replace('{mirror}', 'Menu'));
  // With LT held, D-pad right would move the stick out of P; in mirror mode it yaws the mirror.
  const savedLeft = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}').mirrorAdjustments?.sedan?.left);
  await setButton(page, 6, 1);
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  await setButton(page, 15, 1);
  await waitForAnimationFrames(page, 30);
  await setButton(page, 15, 0);
  await setButton(page, 6, 0);
  await expect(gear).toHaveText('P');
  for (let i = 0; i < 3; i++) await press(9);
  await expect(page.locator('#status-message')).toHaveText(vi.mirrorAdjustDone);
  await expect.poll(async () => Math.abs((await savedLeft())?.yawDeg ?? 0)).toBeGreaterThan(1);
  await expect(gear).toHaveText('P');

  // Menu + Y switches the reversing camera, and chooses no mirror when Menu is let go (#164).
  const reversing = page.locator('[data-quick-setting="reversing-camera"]');
  await expect(reversing.locator('kbd')).toHaveText('Menu Y');
  for (const active of ['true', 'false']) {
    await setButton(page, 9, 1);
    await waitForAnimationFrames(page, 3);
    await press(3);
    await setButton(page, 9, 0);
    await waitForAnimationFrames(page, 3);
    await expect(reversing).toHaveAttribute('data-active', active);
    await expect(page.locator('#status-message')).not.toContainText(vi.mirrorAdjustLeft.split('—')[0]!.trim());
  }

  // View (8) pauses, and a fresh press in the pause menu goes back to the drive (#116).
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await press(8);
  await expect(resume).toBeVisible();
  await expect(page.locator('#profile-match-status')).toHaveCount(0);
  await press(8);
  await waitForPointerLock(page);
  await expect(resume).toHaveCount(0);
  await expect(page.locator('#telemetry')).toBeVisible();
  expect(errors).toEqual([]);
});
