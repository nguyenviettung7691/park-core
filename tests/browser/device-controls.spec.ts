import { expect, test } from '@playwright/test';
import { vi } from '../../src/messages';
import { enterLessonMenu } from '../ui-journey';

test.use({ viewport: { width: 1280, height: 720 } });

test('the controls guide names the keys of the selected input source (#102)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const pad = {
      id: 'Xbox Wireless Controller (Series X) (STANDARD GAMEPAD)', index: 0, connected: true,
      mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })),
      vibrationActuator: null, hapticActuators: [],
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });

  await page.goto('/');
  await enterLessonMenu(page);
  const guide = page.locator('details.full-controls');
  // A redraw rebuilds the menu with the guide collapsed, so open it again before each read.
  const openGuide = () => guide.evaluate((node) => { (node as HTMLDetailsElement).open = true; });
  await expect(guide.locator('summary')).toHaveText(vi.fullControls);
  await openGuide();
  const caps = () => guide.locator('kbd.keycap').allTextContents();

  // Keyboard: the keyboard keys, no gamepad buttons.
  expect(await caps()).toEqual(expect.arrayContaining(['B', 'H', 'I', 'Space']));
  expect(await caps()).not.toContain('R3');

  // Gamepad: the same guide now names the pad's controls, without a reload.
  await page.getByLabel('Nguồn điều khiển', { exact: true }).selectOption('gamepad');
  await page.getByLabel('Thiết bị', { exact: true }).selectOption('0');
  await openGuide();
  await expect(guide.locator('.gamepad-guide')).toBeVisible();
  await expect.poll(caps).toEqual(expect.arrayContaining(['R3', 'D-pad Trái', 'LB', 'RB']));
  expect(await caps()).not.toContain('Space');

  // Back to the keyboard.
  await page.getByLabel('Nguồn điều khiển', { exact: true }).selectOption('keyboard');
  await openGuide();
  await expect.poll(caps).toEqual(expect.arrayContaining(['B', 'Space']));
  expect(await caps()).not.toContain('R3');
  expect(errors).toEqual([]);
});

test('the lesson briefing names the first step with the keyboard keys (#102)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('#start-stage').click();
  await expect(page.locator('.objective-card')).toContainText('Thắt dây an toàn (B)');
  await expect(page.locator('.objective-card')).not.toContainText('{seatbelt}');
  expect(errors).toEqual([]);
});
