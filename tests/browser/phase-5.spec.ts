import { expect, test } from '@playwright/test';
import { choose, enterLessonMenu, freeDriveStart, startFreeDrive, untilDriveShows } from '../ui-journey';
import { STAGE_IDS } from '../../src/lessons/stage-ids';

test('all vehicle and environment assets load and render through WebGL', async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/tests/browser/fixtures/phase-5.html');
  await expect(page.locator('body')).toHaveAttribute('data-complete', 'true');

  const pairs = page.locator('#asset-results [data-pair]');
  await expect(pairs).toHaveCount(4);
  await expect(page.locator('#asset-results [data-status="ready"]')).toHaveCount(4);
  await expect.poll(() => pairs.evaluateAll((items) =>
    items.every((item) => Number(item.getAttribute('data-render-calls')) > 0))).toBe(true);
  expect(await page.locator('#asset-renderer').evaluate((element: HTMLCanvasElement) =>
    element.getContext('webgl2') !== null)).toBe(true);
  expect(errors).toEqual([]);
});

test('Stage 1 loads selected assets, cancels stale loading, retries and closes repeatedly', async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (request.url().includes('/assets/')) requests.push(new URL(request.url()).pathname);
  });
  await page.addInitScript(() => {
    const fetchAsset = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await fetchAsset(input, init);
      if (String(input).includes('/assets/')) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      return response;
    };
  });
  // Only the drive's first request fails: the menu loads the same model for its turning car (#133).
  let failSedan = false;
  await page.route('**/assets/vehicles/sedan.glb', async (route) => {
    const fail = failSedan;
    failSedan = false;
    if (fail) await route.abort();
    else await route.continue();
  });
  await page.goto('/');
  await enterLessonMenu(page);

  const stageButtons = page.locator('[data-stage-id]');
  await expect(stageButtons).toHaveCount(STAGE_IDS.length);
  await expect(page.locator('[data-stage-id="1"]')).toBeEnabled();
  for (const id of STAGE_IDS.slice(1)) {
    await expect(page.locator(`[data-stage-id="${id}"]`)).toBeEnabled();
    await expect(page.locator(`[data-stage-id="${id}"]`)).toHaveAttribute('data-locked', 'true');
    await expect(page.locator(`[data-stage-id="${id}"]`)).toContainText('Đã khóa');
  }
  await page.locator('[data-stage-id="4"]').click();
  await expect(page.locator('#start-stage')).toBeDisabled();
  await page.locator('[data-stage-id="1"]').click();
  await expect(page.locator('#start-stage')).toBeEnabled();
  await expect(page.getByRole('button', { name: /ghi nhận thành công/i })).toHaveCount(0);

  await choose(page, 'vehicle', 'cuv');
  await freeDriveStart(page).click();
  await expect(page.locator('#screen-layer [role="status"]')).toContainText('Đang chuẩn bị');
  await expect.poll(() => requests).toContain('/assets/vehicles/cuv.glb');
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  await expect(page.locator('#simulation')).toHaveCount(0);
  await expect(page.locator('[data-stage-id="2"]')).toHaveAttribute('data-locked', 'true');
  await expect(page.getByRole('heading', { name: 'Park-Core', exact: true })).toBeVisible();

  await choose(page, 'vehicle', 'sedan');
  await expect(page.locator('[data-car-preview]')).toHaveAttribute('data-live', '');
  failSedan = true;
  await freeDriveStart(page).click();
  await expect(page.getByRole('alert')).toContainText('Không thể tải mẫu xe');
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await untilDriveShows(page);
  await expect(page.locator('#telemetry')).toBeVisible();
  await expect.poll(() => requests).toContain('/assets/environments/garage.glb');
  await expect.poll(() => requests).toContain('/assets/vehicles/sedan.glb');

  for (let attempt = 0; attempt < 4; attempt++) {
    await expect(page.locator('#simulation')).toHaveCount(1);
    await expect(page.locator('#telemetry')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
    await expect(page.locator('#simulation')).toHaveCount(0);
    await startFreeDrive(page);
    await expect(page.locator('#simulation')).toBeVisible();
    await expect(page.locator('#telemetry')).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  expect(errors).toEqual([]);
});
