import { expect, test } from '@playwright/test';
import { vi } from '../../src/messages';
import { closeSettings, enterLessonMenu, openSettings } from '../ui-journey';
import { open, waitForPointerLock } from './drive-keys';
import { waitForFrames } from './frames';

// A hang guard, not a speed check: on CI's software GL, drives in the basement took 44 to 63 s,
// depending on the runner. The waits inside the tests are bound by simulated time.
test.describe.configure({ timeout: 120_000 });

test('shows all graphics settings and persists manual choices across reload', async ({ page }) => {
  const benchmarkModuleRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/src/benchmark/page.ts')) benchmarkModuleRequests.push(request.url());
  });
  await page.goto('/');
  await enterLessonMenu(page);
  expect(benchmarkModuleRequests).toHaveLength(0);
  await openSettings(page, 'view');

  const graphics = page.locator('#graphics-controls');
  await expect(graphics).toBeVisible();
  for (const id of [
    'graphics-preset',
    'resolution-scale',
    'frame-rate-cap',
    'anti-aliasing',
    'mirror-quality',
    'overhead-quality',
  ]) {
    await expect(graphics.locator(`#${id}`)).toBeVisible();
    await expect(graphics.locator(`#${id}`)).toBeEnabled();
  }
  await expect(graphics.locator('details')).toHaveCount(0);
  await expect(page.locator('#graphics-preset')).toHaveValue('high');
  await expect(page.locator('#resolution-scale')).toHaveValue('1');
  await expect(page.locator('#frame-rate-cap')).toHaveValue('display');
  await expect(page.locator('#anti-aliasing')).toBeChecked();
  await expect(page.locator('#mirror-quality')).toHaveValue('high');
  await expect(page.locator('#overhead-quality')).toHaveValue('high');

  const benchmarkRoot = page.locator('#graphics-benchmark-root');
  await expect(benchmarkRoot).toBeHidden();
  await page.locator('#graphics-benchmark-toggle').click();
  await expect(benchmarkRoot).toBeVisible();
  await expect(benchmarkRoot.locator('#benchmark-start')).toBeVisible();
  await expect.poll(() => benchmarkModuleRequests.length).toBeGreaterThan(0);
  await expect(benchmarkRoot.locator('#benchmark-status')).toBeHidden();
  await page.locator('#graphics-benchmark-toggle').click();
  await expect(benchmarkRoot).toBeHidden();

  await page.locator('#resolution-scale').selectOption('0.75');
  await expect(page.locator('#graphics-preset')).toHaveValue('custom');
  await closeSettings(page);
  await page.reload();
  await enterLessonMenu(page);
  await openSettings(page, 'view');
  await expect(page.locator('#resolution-scale')).toHaveValue('0.75');
  await expect(page.locator('#graphics-preset')).toHaveValue('custom');
});

test('measures selected graphics on a non-reference setup and keeps tuning manual', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await enterLessonMenu(page);
  await openSettings(page, 'view');
  await page.locator('#resolution-scale').selectOption('0.5');
  await page.locator('#graphics-benchmark-toggle').click();

  const benchmarkRoot = page.locator('#graphics-benchmark-root');
  await benchmarkRoot.locator('#benchmark-start').click();
  await expect(page.locator('#resolution-scale')).toBeDisabled();
  // Between two cases the stage has no canvas yet, and covers the whole page all the same.
  expect(await benchmarkRoot.locator('#benchmark-stage').boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  const canvas = benchmarkRoot.locator('#benchmark-canvas');
  await expect(canvas).toBeVisible({ timeout: 60000 });
  // One answer of the page takes about 8 pictures, and without a graphics card a picture can take 0.7 s.
  await expect.poll(async () => canvas.evaluate((node: HTMLCanvasElement) => node.width), { timeout: 60000 })
    .toBe(640);
  await expect.poll(async () => canvas.evaluate((node: HTMLCanvasElement) => node.height), { timeout: 60000 })
    .toBe(360);

  const result = benchmarkRoot.locator('[data-case-id="basement-noon-clear"][data-status="complete"]');
  // It goes on by itself, until Escape, which leaves the settings open (#227).
  await expect(benchmarkRoot.locator('#benchmark-status')).toContainText('Tình huống 2/6', { timeout: 90000 });
  await page.keyboard.press('Escape');
  await expect(result).toBeVisible();
  await expect(benchmarkRoot.locator('#benchmark-start')).toHaveText('Đo tiếp từ tình huống 2/6');
  await expect(result).toContainText('p95');
  await expect(result).toContainText('không so sánh với mục tiêu tham khảo');
  await expect(result).not.toContainText('đạt mục tiêu tham khảo');
  await expect(canvas).toHaveCount(0);

  await benchmarkRoot.locator('#benchmark-edit-settings').click();
  await expect(result).toHaveCount(0);
  await expect(page.locator('#resolution-scale')).toBeEnabled();
  await page.locator('#resolution-scale').selectOption('0.75');
  await expect(page.locator('#graphics-preset')).toHaveValue('custom');
  await expect(page.locator('#screen-layer > main')).toHaveAttribute('data-screen', 'settings');
});

test('settings over a paused drive: small, on the left, and graphics stay read-only', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  // The learner sees what a change does: at least 65 % of the picture stays free (#232).
  const popup = (await page.getByRole('dialog').boundingBox())!;
  expect(popup.x).toBeLessThan(40);
  expect(popup.x + popup.width).toBeLessThanOrEqual(0.35 * 1366);

  for (const id of [
    'graphics-preset',
    'resolution-scale',
    'frame-rate-cap',
    'anti-aliasing',
    'mirror-quality',
    'overhead-quality',
  ]) {
    await expect(page.locator(`#${id}`)).toBeDisabled();
  }
  expect(await page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await closeSettings(page);
  await expect(resume).toBeVisible();
  await expect(page.getByRole('button', { name: vi.settingsTitle, exact: true })).toBeFocused();
});

test('quick-setting key O toggles Cam 360° and persists it; the pause panel has no chips', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  await waitForPointerLock(page);
  const hud = page.locator('#hud');
  const savedOverhead = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}').overhead as boolean | undefined);
  await expect(hud).toHaveAttribute('data-overhead', 'false');

  await page.keyboard.press('o');
  await expect(hud).toHaveAttribute('data-overhead', 'true');
  await expect.poll(savedOverhead).toBe(true);
  await page.keyboard.press('o');
  await expect(hud).toHaveAttribute('data-overhead', 'false');
  await expect.poll(savedOverhead).toBe(false);

  await page.keyboard.press('Escape');
  await expect(page.locator('.pause-dock')).toBeVisible();
  await expect(page.locator('.pause-dock [data-quick-setting]')).toHaveCount(0);
  await expect(page.locator('.pause-dock [data-car-lamp]')).toHaveCount(0);
  // On a screen this low the list of controls is folded, so that title and buttons are all in view (#235).
  const guide = page.locator('.pause-dock .controls-guide-list');
  await expect(guide).toBeHidden();
  await expect(page.locator('#pause-dock-title')).toBeInViewport({ ratio: 1 });
  for (const button of await page.locator('.pause-dock__actions button').all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole('button', { name: 'Hiện hướng dẫn điều khiển', exact: true }).click();
  await expect(guide).toBeVisible();
  // It stays open for the rest of the drive.
  await page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true }).click();
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  await expect(guide).toBeVisible();
  await page.getByRole('button', { name: 'Ẩn hướng dẫn điều khiển', exact: true }).click();
  await expect(guide).toBeHidden();
  expect(errors).toEqual([]);
});

test('each reset button changes the picture behind the open settings at once (#233)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const turned = { yawDeg: 8, pitchDeg: 5 };
  await page.addInitScript((mirror) => localStorage.setItem('park-core.settings.v1', JSON.stringify({
    version: 1, volume: 0.5, muted: false, driverFovDeg: 75, cameraMode: 'driver', overhead: false, trajectory: false,
    inputSource: 'keyboard', mirrorAdjustments: { sedan: { left: mirror, right: mirror, rear: mirror } },
  })), turned);
  await open(page);
  await waitForPointerLock(page);
  await page.mouse.move(640, 360);
  await page.mouse.move(800, 300);
  await waitForFrames(page, 5);
  await page.keyboard.press('Escape');
  await openSettings(page, 'view');
  const scene = () => page.locator('#simulation')
    .screenshot({ mask: [page.getByRole('dialog')], animations: 'disabled' });
  for (const [id, done] of [
    ['recenter-view', vi.recenterViewDone],
    ['reset-mirrors', vi.resetMirrorsDone],
    ['reset-driver-fov', vi.resetDriverFovDone],
  ] as const) {
    const button = page.locator(`#${id}`);
    const before = await scene();
    expect((await scene()).equals(before), 'a paused drive keeps its picture').toBe(true);
    await button.click();
    await expect(page.locator('#view-reset-status')).toHaveText(done);
    expect((await scene()).equals(before), id).toBe(false);
    // Nothing left to reset: off, but the focus stays where it is.
    await expect(button).toBeDisabled();
    await expect(button).toBeFocused();
  }
  await expect(page.locator('#driver-fov')).toHaveValue('60');
  expect(errors).toEqual([]);
});

test('view settings changed while paused show behind the open Settings popup (#47)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toBeVisible();
  await openSettings(page, 'view');
  const canvas = page.locator('#simulation');
  // The popup itself changes with the select; mask it so only the scene around it is compared.
  const scene = () => canvas.screenshot({ mask: [page.getByRole('dialog')], animations: 'disabled' });
  const before = await scene();
  await page.locator('#camera-mode').selectOption('chase');
  await expect.poll(async () => (await scene()).equals(before)).toBe(false);
  expect(errors).toEqual([]);
});
