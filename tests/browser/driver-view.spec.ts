import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeSettings, enterLessonMenu, openSettings, startFreeDrive } from '../ui-journey';
import {
  installAudioMock, keyboardDrive, open, PARK_TO_DRIVE, shiftThroughGate, untilText, waitForPointerLock,
} from './drive-keys';
import { waitForFrames } from './frames';

async function checkFreshViewport(browser: Browser, url: string, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height } });
  try {
    const page = await context.newPage();
    await installAudioMock(page);
    await page.goto(url);
    await enterLessonMenu(page);
    await startFreeDrive(page);
    await waitForPointerLock(page);
    const canvas = page.locator('#simulation');
    await expect(canvas).toHaveAttribute('data-engine', /three\.js/i);
    await expect.poll(() => canvas.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return [Math.round(bounds.width), Math.round(bounds.height)];
    })).toEqual([width, height]);
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) =>
      element.width <= 2560 && element.height <= 1440)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await canvas.screenshot();
  } finally {
    await context.close();
  }
}

// A hang guard, not a speed check: on CI's software GL, drives in the basement took 44 to 63 s,
// depending on the runner. The waits inside the tests are bound by simulated time.
test.describe.configure({ timeout: 120_000 });

test('renders camera modes, bounded look, resized overhead, trajectory and mirror updates', async ({ browser, page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  const canvas = page.locator('#simulation');
  await expect(canvas).toHaveAttribute('data-engine', /three\.js/i);
  const driverView = await canvas.screenshot();
  await page.keyboard.down('s');
  await shiftThroughGate(page, PARK_TO_DRIVE);
  await expect(page.locator('#telemetry')).toContainText('D');
  await page.keyboard.up('s');
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#camera-mode').selectOption('chase');
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  const chaseView = await canvas.screenshot();
  expect(chaseView.equals(driverView)).toBe(false);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#camera-mode').selectOption('driver');
  await page.locator('#overhead-view').check();
  await page.locator('#driver-fov').focus();
  await page.keyboard.press('End');
  await expect(page.locator('#driver-fov')).toHaveValue('80');
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  const overheadView = await canvas.screenshot();
  expect(overheadView.equals(driverView)).toBe(false);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#trajectory-view').check();
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  const trajectoryView = await canvas.screenshot();
  expect(trajectoryView.equals(overheadView)).toBe(false);

  await page.mouse.move(0, 360);
  await page.mouse.move(1279, 360);
  const lookedView = await canvas.screenshot();
  expect(lookedView.equals(trajectoryView)).toBe(false);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#recenter-view').click();
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  const centeredView = await canvas.screenshot();
  expect(centeredView.equals(lookedView)).toBe(false);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#overhead-view').uncheck();
  await page.locator('#trajectory-view').uncheck();
  await closeSettings(page);
  if (browser.browserType().name() === 'chromium') {
    await page.setViewportSize({ width: 1024, height: 600 });
    await expect.poll(() => canvas.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return [Math.round(bounds.width), Math.round(bounds.height)];
    })).toEqual([1024, 600]);
  } else {
    await checkFreshViewport(browser, page.url(), 1024, 600);
  }
  const beforeDrive = await canvas.screenshot();
  await resume.click();
  await waitForPointerLock(page);
  // Already in D from the start of this test; only the parking brake is released here.
  await keyboardDrive(page, { fromPark: false });
  await page.keyboard.down('w');
  await untilText(page, '#telemetry', /[1-9]\d* km\/h/, 10, 'the car moving');
  await page.keyboard.up('w');
  expect((await canvas.screenshot()).equals(beforeDrive)).toBe(false);
  expect(errors).toEqual([]);
});

test('adjusts, saves and resets a side mirror from the cockpit', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  const canvas = page.locator('#simulation');
  const status = page.locator('#status-message');
  const savedLeft = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}').mirrorAdjustments?.sedan?.left);
  await waitForFrames(page, 5);
  const original = await canvas.screenshot();

  await page.keyboard.press('m');
  await expect(status).toContainText('gương trái');
  await page.keyboard.down('ArrowLeft');
  // No observable signal: the mirror moves 8°/s of wall-clock time while the key is held (not per
  // frame or per simulated second), and the assertion below needs more than 4°.
  await page.waitForTimeout(1000);
  await page.keyboard.up('ArrowLeft');
  for (let i = 0; i < 3; i++) await page.keyboard.press('m');
  await expect(status).toContainText('Đã lưu vị trí gương');
  await expect.poll(async () => (await savedLeft())?.yawDeg ?? 0).toBeLessThan(-4);
  expect((await savedLeft()).pitchDeg).toBe(0);
  await waitForFrames(page, 5);
  // Only the left mirror's pixels change; the driver view itself has not moved.
  expect((await canvas.screenshot()).equals(original)).toBe(false);
  await expect(page.locator('#telemetry')).toContainText('0 km/h');

  await openSettings(page, 'view');
  await page.locator('#reset-mirrors').click();
  await closeSettings(page);
  // Resuming re-acquires pointer lock, which can turn the view, so the reset is checked
  // through the saved state; unit tests cover the reset reaching the renderer.
  await expect.poll(async () => (await savedLeft())?.yawDeg).toBe(0);
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await resume.click();
  await waitForPointerLock(page);

  await page.keyboard.down('s');
  await shiftThroughGate(page, PARK_TO_DRIVE);
  await page.keyboard.press('Space');
  await page.keyboard.up('s');
  await page.keyboard.press('m');
  await expect(status).toContainText('Chỉ chỉnh gương khi xe đã dừng và ở số P hoặc đã kéo phanh tay');
  expect(errors).toEqual([]);
});

interface Crop { x: number; y: number; width: number; height: number }

/** Mean absolute per-channel difference (0-255) between two PNG captures, optionally cropped. */
async function meanPixelDiff(page: Page, a: Buffer, b: Buffer, crop?: Crop): Promise<number> {
  return page.evaluate(async ({ a, b, crop }) => {
    async function pixels(base64: string) {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const area = crop ?? { x: 0, y: 0, width: image.width, height: image.height };
      return context.getImageData(area.x, area.y, area.width, area.height).data;
    }
    const [first, second] = [await pixels(a), await pixels(b)];
    let total = 0;
    for (let i = 0; i < first.length; i += 4) {
      total += Math.abs(first[i]! - second[i]!) + Math.abs(first[i + 1]! - second[i + 1]!) +
        Math.abs(first[i + 2]! - second[i + 2]!);
    }
    return total / (first.length / 4 * 3);
  }, { a: a.toString('base64'), b: b.toString('base64'), crop });
}

/** Feeds the app's own pointer-locked mousemove handler. Headless Chromium echoes each synthetic move back. */
async function lookByMouse(page: Page, movementX: number, movementY = 0) {
  await page.evaluate(([movementX, movementY]) => {
    document.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY }));
  }, [movementX, movementY]);
}

/**
 * Re-acquiring pointer lock after a pause can turn the view, so pin the look at its yaw and pitch
 * limits first and then travel back the exact distance (0.002 rad per pixel; 110 degrees = 960 px,
 * 45 degrees = 392.7 px) to land on the neutral pose.
 */
async function centerLook(page: Page) {
  await lookByMouse(page, -5000, 5000);
  await waitForFrames(page, 5);
  await lookByMouse(page, 960, -392.7);
  await waitForFrames(page, 5);
}

test('moves the driver seat in P, locks it while rolling in D, and restores it on reset', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  const canvas = page.locator('#simulation');
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  const savedSeat = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}').seatPositions?.sedan);
  await centerLook(page);
  const original = await canvas.screenshot();

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await expect(page.locator('#seat-height')).toBeEnabled();
  await expect(page.locator('#seat-fore-aft')).toBeEnabled();
  await expect(page.locator('#seat-adjust-hint')).toBeHidden();
  await page.locator('#seat-height').fill('4');
  await expect.poll(savedSeat).toEqual({ foreAftCm: 0, heightCm: 4 });
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  await centerLook(page);
  const raised = await canvas.screenshot();
  expect(await meanPixelDiff(page, original, raised)).toBeGreaterThan(1);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#reset-seat').click();
  await expect.poll(savedSeat).toEqual({ foreAftCm: 0, heightCm: 0 });
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  await centerLook(page);
  const back = await canvas.screenshot();
  expect(await meanPixelDiff(page, original, back)).toBeLessThan(0.5);

  // Rolling in D: the seat is not adjustable, like the mirrors.
  await keyboardDrive(page);
  await untilText(page, '#telemetry', '3 km/h', 10, 'the car reaching 3 km/h');
  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await expect(page.locator('#seat-height')).toBeDisabled();
  await expect(page.locator('#seat-fore-aft')).toBeDisabled();
  await expect(page.locator('#reset-seat')).toBeDisabled();
  await expect(page.locator('#seat-adjust-hint')).toBeVisible();
  expect(await savedSeat()).toEqual({ foreAftCm: 0, heightCm: 0 });
  expect(errors).toEqual([]);
});

test('shoulder check by mouse moves the head and releases it on return', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  const canvas = page.locator('#simulation');
  await centerLook(page);
  const neutral = await canvas.screenshot();
  const leftMirror = { x: 40, y: 390, width: 260, height: 140 };

  // 0.002 rad per pixel: 960 px is the 110 degree left limit; the extra travel clamps there.
  await lookByMouse(page, -1100);
  await waitForFrames(page, 10);
  const shoulder = await canvas.screenshot();
  expect(await meanPixelDiff(page, neutral, shoulder)).toBeGreaterThan(5);
  // The mirror has left the frame at the limit, so its crop shows the cabin side instead.
  expect(await meanPixelDiff(page, neutral, shoulder, leftMirror)).toBeGreaterThan(5);

  // Coming back 960 px releases both the rotation and the head lean.
  await lookByMouse(page, 960);
  await waitForFrames(page, 10);
  expect(await meanPixelDiff(page, neutral, await canvas.screenshot())).toBeLessThan(0.5);
  expect(errors).toEqual([]);
});
