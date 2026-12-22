import { expect, test } from '@playwright/test';
import { enterLessonMenu } from '../ui-journey';

test.use({ viewport: { width: 1280, height: 720 } });

test('night heavy rain on the roadside: L and K light the HUD headlight and wiper lamps', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('#free-drive-map').selectOption('roadside');
  await page.locator('#free-drive-time').selectOption('night');
  await page.locator('#free-drive-weather').selectOption('heavy-rain');
  await expect(page.locator('#indoor-weather-note')).toHaveCount(0);

  await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();

  const headlights = page.locator('[data-lamp="headlights"]');
  const wipers = page.locator('[data-lamp="wipers"]');
  await expect(headlights).toHaveAttribute('data-on', 'false');
  await expect(wipers).toHaveAttribute('data-on', 'false');
  // The hint sits above the stack: showing or hiding it must not move the telemetry panel.
  const hint = page.locator('#weather-hint');
  await expect(hint).toBeVisible();
  const telemetryWithHint = await page.locator('#telemetry').boundingBox();
  // The tip is as wide as the panels it sits on, not the whole corner (#116).
  const hintBox = await hint.boundingBox();
  expect(hintBox!.x).toBeCloseTo(telemetryWithHint!.x, 0);
  expect(hintBox!.width).toBeCloseTo(telemetryWithHint!.width, 0);
  await page.keyboard.press('l');
  await page.keyboard.press('k');
  await expect(headlights).toHaveAttribute('data-on', 'true');
  await expect(wipers).toHaveAttribute('data-on', 'true');
  await expect(hint).toBeHidden();
  expect(await page.locator('#telemetry').boundingBox()).toEqual(telemetryWithHint);

  // The choice is remembered for the next visit.
  await page.reload();
  await enterLessonMenu(page);
  await expect(page.locator('#free-drive-time')).toHaveValue('night');
  await expect(page.locator('#free-drive-weather')).toHaveValue('heavy-rain');
  expect(errors).toEqual([]);
});

test('alley with every world element switched off still starts a drive', { tag: '@smoke' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('#free-drive-map').selectOption('alley');
  for (const id of ['world-pedestrians', 'world-cars', 'world-obstacles']) {
    await page.locator(`label[for="${id}"]`).click();
    await expect(page.locator(`#${id}`)).not.toBeChecked();
  }
  await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();
  expect(errors).toEqual([]);
});
