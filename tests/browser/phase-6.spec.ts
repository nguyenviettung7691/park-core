import { expect, test, type Page } from '@playwright/test';
import type { AppObservation } from '../../src/app-observation';
import type { VehicleTelemetry } from '../../src/contracts';
import { enterLessonMenu, startFreeDrive } from '../ui-journey';
import { untilSimulated, WALL_MS_PER_SIMULATED_S } from './frames';
import { useLightGraphics } from './lesson-driver';

declare global {
  interface Window {
    phase6Telemetry: VehicleTelemetry | null;
  }
}

async function openStageOne(page: Page) {
  await page.getByRole('button', { name: 'Bắt đầu bài học', exact: true }).click();
  await expect(page.getByRole('heading', { name: /giai đoạn 1/i })).toBeVisible();
  await expect(page.locator('#simulation')).toHaveCount(0);
}

async function startStageOne(page: Page) {
  await page.goto('/');
  await enterLessonMenu(page);
  await useLightGraphics(page);
  await page.reload();
  await enterLessonMenu(page);
  await openStageOne(page);
  await page.getByRole('button', { name: 'Bắt đầu lái', exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    document.pointerLockElement === document.querySelector('#simulation'))).toBe(true);
}

type GateMoves = readonly (readonly [key: string, label: string])[];
// Each arrow is one gate move; the HUD shows the row with '…' while the stick is in the channel.
const PARK_TO_DRIVE: GateMoves = [
  ['ArrowRight', 'P…'], ['ArrowDown', 'R…'], ['ArrowDown', 'N…'], ['ArrowDown', 'D…'], ['ArrowLeft', 'D'],
];
const DRIVE_TO_PARK: GateMoves = [
  ['ArrowRight', 'D…'], ['ArrowUp', 'N…'], ['ArrowUp', 'R…'], ['ArrowUp', 'P…'], ['ArrowLeft', 'P'],
];

/** Moves the stick through the gate while the brake is held, checking the gear label after every move. */
async function shiftThroughGate(page: Page, moves: GateMoves) {
  for (const [key, label] of moves) {
    await page.keyboard.press(key);
    await expect(page.locator('[data-telemetry="gear"]')).toHaveText(label);
  }
}

async function shiftToDrive(page: Page) {
  await page.keyboard.down('s');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  await shiftThroughGate(page, PARK_TO_DRIVE);
  await expect.poll(() => page.evaluate(() => window.phase6Telemetry?.gear)).toBe('D');
  await page.keyboard.up('s');
  await page.keyboard.press('Space');
}

/**
 * Steers right until the car has turned by `headingRad`. The page itself lets go of the key: a slow runner
 * answers so late that the car would turn past the parked car it is to touch, and leave the driving area.
 */
async function turnRight(page: Page, headingRad: number) {
  await page.evaluate((limitRad) => {
    const letGo = (raw: Event) => {
      const event = (raw as CustomEvent<AppObservation>).detail;
      if (event.kind !== 'telemetry' || Math.abs(event.telemetry.headingRad) < limitRad) return;
      window.removeEventListener('park-core:observation', letGo);
      document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'd' }));
    };
    window.addEventListener('park-core:observation', letGo);
  }, headingRad);
  await page.keyboard.down('d');
  await untilSimulated(page, 10, () => page.evaluate((limitRad) => window.phase6Telemetry !== null &&
    Math.abs(window.phase6Telemetry.headingRad) >= limitRad, headingRad), 'the car turned out of its way');
  await page.keyboard.up('d');
}

async function secureVehicle(page: Page) {
  await page.keyboard.down('s');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  await untilSimulated(page, 10, () => page.evaluate(() => window.phase6Telemetry !== null &&
    Math.abs(window.phase6Telemetry.signedSpeedMps) < 0.05), 'the car standing still');
  await shiftThroughGate(page, DRIVE_TO_PARK);
  await expect.poll(() => page.evaluate(() => window.phase6Telemetry?.gear)).toBe('P');
  await page.keyboard.up('s');
  await page.keyboard.press('Space');
  // The lesson's last step also asks for the engine off before the two seconds start.
  await page.keyboard.press('i');
}

test('lesson outcomes, persistence, progression and free drive pass browser acceptance', async ({ page }) => {
  // A hang guard, not a speed check: the waits below are bound by simulated time.
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.phase6Telemetry = null;
    window.addEventListener('park-core:observation', (raw) => {
      const event = (raw as CustomEvent<AppObservation>).detail;
      if (event.kind === 'session' || event.kind === 'closed') window.phase6Telemetry = null;
      else if (event.kind === 'telemetry') window.phase6Telemetry = event.telemetry;
    });
  });

  await startStageOne(page);
  await expect(page.getByRole('button', { name: /ghi nhận thành công/i })).toHaveCount(0);
  await shiftToDrive(page);
  await turnRight(page, 0.25);
  await untilSimulated(page, 30, () =>
    page.getByRole('heading', { name: 'Lượt lái chưa đạt', exact: true }).isVisible(), 'the contact that ends the lesson');
  await expect(page.locator('#screen-layer')).toContainText('Va chạm');
  await page.getByRole('button', { name: 'Thử lại bài học', exact: true }).click();
  await expect(page.getByRole('heading', { name: /giai đoạn 1/i })).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();

  await openStageOne(page);
  // Exercise the fixed-step cap on the successful drive without changing physics or lesson rules.
  await page.evaluate(() => {
    const requestFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      const requestedAt = performance.now();
      const wait: FrameRequestCallback = (now) => {
        if (now - requestedAt >= 100) callback(now);
        else requestFrame(wait);
      };
      return requestFrame(wait);
    };
  });
  await page.getByRole('button', { name: 'Bắt đầu lái', exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  await expect.poll(() => page.evaluate(() =>
    document.pointerLockElement === document.querySelector('#simulation'))).toBe(true);
  await shiftToDrive(page);
  // Watched in the page, at every frame: the car must brake at once.
  await page.waitForFunction(() => window.phase6Telemetry !== null &&
    window.phase6Telemetry.pose.positionM[2] <= -4.9, undefined, { timeout: 20 * WALL_MS_PER_SIMULATED_S });
  await secureVehicle(page);

  await untilSimulated(page, 10, () =>
    page.getByRole('heading', { name: 'Hoàn thành bài học', exact: true }).isVisible(), 'the lesson completed');
  await page.getByText('Xem chi tiết lượt lái', { exact: true }).click();
  await expect(page.getByText('Tốc độ cao nhất', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Về hành trình', exact: true }).click();
  await expect(page.locator('[data-stage-id="2"]')).not.toHaveAttribute('data-locked', 'true');
  await page.locator('[data-stage-id="2"]').click();
  await page.getByRole('button', { name: 'Bắt đầu bài học', exact: true }).click();
  await expect(page.getByRole('heading', { name: /giai đoạn 2/i })).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();

  await page.reload();
  await expect(page.locator('[data-stage-id="2"]')).not.toHaveAttribute('data-locked', 'true');
  const progressBeforeReset = await page.evaluate(() => JSON.stringify(
    Object.keys(localStorage).sort().map((key) => [key, localStorage.getItem(key)]),
  ));
  await page.getByRole('button', { name: 'Lịch sử lượt lái', exact: true }).click();
  const attempts = page.locator('[data-attempt-id]');
  await expect(attempts).toHaveCount(2);
  await expect(attempts.nth(0)).toHaveAttribute('data-outcome', 'success');
  await expect(attempts.nth(0).locator('[data-outcome-badge]')).toHaveText('Đạt');
  await expect(attempts.nth(1)).toHaveAttribute('data-outcome', 'fail');
  await expect(attempts.nth(1).locator('[data-outcome-badge]')).toHaveText('Chưa đạt');
  await attempts.nth(0).click();
  await page.getByText('Xem chi tiết lượt lái', { exact: true }).click();
  await expect(page.getByText('Tốc độ cao nhất', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại lịch sử', exact: true }).click();
  await page.getByRole('button', { name: 'Đặt lại lịch sử', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận xóa lịch sử', exact: true }).click();
  await expect(page.locator('#screen-layer')).toContainText('Chưa có lượt lái hoàn thành.');
  expect(await page.evaluate(() => JSON.stringify(
    Object.keys(localStorage).sort().map((key) => [key, localStorage.getItem(key)]),
  ))).toBe(progressBeforeReset);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id ?? '')).toBe('');
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();

  await startFreeDrive(page);
  await expect(page.locator('#simulation')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id ?? '')).toBe('');
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  await page.getByRole('button', { name: 'Lịch sử lượt lái', exact: true }).click();
  await expect(page.locator('#screen-layer')).toContainText('Chưa có lượt lái hoàn thành.');
  expect(errors).toEqual([]);
});
