import { expect, test } from '@playwright/test';
import { enterLessonMenu } from '../ui-journey';
import type {} from './fixtures/phase-8';

test.use({ viewport: { width: 1280, height: 720 } });

for (const id of ['alley', 'two-way', 'park']) {
  test(`${id} free-drive map is served, renders within the draw-call gate and survives reload`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const assetStatuses: number[] = [];
    page.on('response', (response) => {
      if (response.url().includes(`/assets/environments/${id}.glb`)) assetStatuses.push(response.status());
    });

    await page.goto('/');
    await enterLessonMenu(page);
    await page.locator('#free-drive-map').selectOption(id);
    await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
    await expect(page.locator('#simulation')).toBeFocused();
    await expect(page.locator('#telemetry')).toBeVisible();
    expect(assetStatuses).toEqual([200]);
    await expect(page.locator('#simulation')).toBeVisible();

    await page.reload();
    await enterLessonMenu(page);
    await expect(page.locator('#free-drive-map')).toHaveValue(id);

    await page.goto(`/tests/browser/fixtures/phase-8.html?vehicle=sedan&environment=${id}`);
    await expect.poll(() => page.evaluate(() => window.phase8Capture?.ready)).toBe(true);
    const report = await page.evaluate(() => window.phase8Capture.report());
    for (const frame of report.frames) {
      const main = frame.find((pass) => pass.name === 'main')!;
      expect(main.calls).toBeGreaterThan(0);
      expect(main.calls).toBeLessThanOrEqual(100);
    }
    expect(errors).toEqual([]);
  });
}
