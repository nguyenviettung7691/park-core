import { expect, test } from '@playwright/test';
import { vi } from '../../src/messages';
import { enterLessonMenu } from '../ui-journey';
import { waitForAnimationFrames } from './frames';

test.use({ viewport: { width: 1280, height: 720 } });

test('B, H and I drive the seatbelt, hazard and ignition lamps on the telemetry panel', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await enterLessonMenu(page);
  await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  const panel = page.locator('#telemetry');
  await expect(panel).toBeVisible();

  const lamp = (name: string) => page.locator(`[data-lamp="${name}"]`);
  const hint = page.locator('#weather-hint');
  // The six lamps share the top row with the speed; the gate and gear label sit in the lower row,
  // and the panel is narrower than the 26rem corner it used to fill.
  await expect(page.locator('.telemetry-main [data-lamp]')).toHaveCount(6);
  await expect(page.locator('.telemetry-sub .gear-rack')).toHaveCount(1);
  await expect(page.locator('.telemetry-sub [data-telemetry="gear"]')).toHaveCount(1);
  expect((await panel.boundingBox())!.width).toBeLessThan(400);
  // A session starts with the engine on and the belt off.
  await expect(panel).toHaveAttribute('data-ignition', 'on');
  await expect(lamp('seatbelt')).toHaveAttribute('data-on', 'true');
  await expect(lamp('hazard')).toHaveAttribute('data-on', 'false');

  await page.keyboard.press('b');
  await expect(lamp('seatbelt')).toHaveAttribute('data-on', 'false');

  await page.keyboard.press('h');
  await expect(lamp('hazard')).toHaveAttribute('data-on', 'true');
  await expect(lamp('left')).toHaveAttribute('data-on', 'true');
  await expect(lamp('right')).toHaveAttribute('data-on', 'true');

  // The engine-off hint sits above the panel, so the panel itself must not move or resize.
  const before = await panel.boundingBox();
  await page.keyboard.press('i');
  await expect(panel).toHaveAttribute('data-ignition', 'off');
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('Động cơ tắt: nhấn I để khởi động');
  await expect(page.locator('[data-telemetry="speed"]')).toBeHidden();
  await expect(page.locator('.gear-rack')).toBeHidden();
  // Hazard still flashes with the engine off; the rest of the cluster is dark.
  await expect(lamp('hazard')).toHaveAttribute('data-on', 'true');
  await expect(lamp('seatbelt')).toHaveAttribute('data-on', 'false');
  expect(await panel.boundingBox()).toEqual(before);

  await page.keyboard.press('i');
  await expect(panel).toHaveAttribute('data-ignition', 'on');
  await expect(hint).toBeHidden();
  await expect(page.locator('[data-telemetry="speed"]')).toBeVisible();
  await expect(page.locator('.gear-rack')).toBeVisible();
  await page.keyboard.press('h');
  await expect(lamp('hazard')).toHaveAttribute('data-on', 'false');
  expect(errors).toEqual([]);
});

test('an Xbox pad toggles the seatbelt, hazard and ignition with R3 + D-pad and the hint names the chord', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const pad = {
      id: 'Xbox Wireless Controller (Series X) (STANDARD GAMEPAD)', index: 0, connected: true,
      mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })),
      vibrationActuator: null, hapticActuators: [],
    };
    (window as unknown as { testPad: typeof pad }).testPad = pad;
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  const setButton = (index: number, value: number) => page.evaluate(({ index, value }) => {
    (window as unknown as { testPad: { buttons: unknown[] } }).testPad.buttons[index] =
      { value, pressed: value > 0.5, touched: value > 0 };
  }, { index, value });
  const frames = (count: number) => waitForAnimationFrames(page, count);

  await page.goto('/');
  await enterLessonMenu(page);
  await page.getByLabel('Nguồn điều khiển', { exact: true }).selectOption('gamepad');
  await page.getByLabel('Thiết bị', { exact: true }).selectOption('0');
  await page.locator('[data-controller-profile="xbox-series-x"]').click();
  const instruction = page.locator('[data-calibration-step]');
  const hold = async (apply: () => Promise<unknown>, rest: () => Promise<unknown>) => {
    const step = await instruction.getAttribute('data-calibration-step');
    await frames(3);
    await apply();
    await expect(instruction).toHaveAttribute('data-tone', 'waiting');
    await rest();
    await expect(instruction).not.toHaveAttribute('data-calibration-step', step ?? '');
  };
  const axis = (value: number) => page.evaluate((v) => {
    (window as unknown as { testPad: { axes: number[] } }).testPad.axes[0] = v;
  }, value);
  for (const value of [-1, 1]) await hold(() => axis(value), () => axis(0));
  for (const index of [7, 6]) await hold(() => setButton(index, 1), () => setButton(index, 0));
  const skip = page.locator('[data-look-skip]');
  for (let step = 0; step < 13; step++) await skip.click();
  await page.getByRole('button', { name: 'Lưu hiệu chuẩn', exact: true }).click();
  // The three switch buttons stay unbound, so the R3 chord serves them.
  const saved = await page.evaluate(() =>
    (JSON.parse(localStorage.getItem('park-core.calibration.v1') ?? 'null')?.entries ?? []) as Record<string, unknown>[]);
  expect(saved[0]).not.toHaveProperty('seatbeltButton');
  await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
  const panel = page.locator('#telemetry');
  await expect(panel).toBeVisible();

  const lamp = (name: string) => page.locator(`[data-lamp="${name}"]`);
  const gear = page.locator('[data-telemetry="gear"]');
  const chord = async (direction: number) => {
    await setButton(11, 1);
    await frames(3);
    await setButton(direction, 1);
    await frames(3);
    await setButton(direction, 0);
    await setButton(11, 0);
    await frames(3);
  };
  await expect(lamp('seatbelt')).toHaveAttribute('data-on', 'true');
  await chord(14);
  await expect(lamp('seatbelt')).toHaveAttribute('data-on', 'false');
  await chord(12);
  await expect(lamp('hazard')).toHaveAttribute('data-on', 'true');
  await chord(15);
  await expect(panel).toHaveAttribute('data-ignition', 'off');
  await expect(page.locator('#weather-hint')).toHaveText('Động cơ tắt: nhấn R3 + D-pad Phải để khởi động');
  await chord(15);
  await expect(panel).toHaveAttribute('data-ignition', 'on');
  // The D-pad stayed a chord while R3 was held: no gear was shifted out of P.
  await expect(gear).toHaveText('P');
  expect(errors).toEqual([]);
});
