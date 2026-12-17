import { expect, test } from '@playwright/test';
import { vi } from '../../src/messages';
import { enterLessonMenu } from '../ui-journey';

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
  await expect(hint).toHaveText(vi.engineOffHint);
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
