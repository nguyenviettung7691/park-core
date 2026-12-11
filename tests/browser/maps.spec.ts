import { expect, test, type Page } from '@playwright/test';
import { enterLessonMenu } from '../ui-journey';
import type {} from './fixtures/phase-8';

test.use({ viewport: { width: 1280, height: 720 } });

/** Starts free drive and returns the set of environment GLB ids requested while it loads. */
async function startFreeDrive(page: Page, id: string): Promise<string[]> {
  const requested = new Set<string>();
  const onRequest = (request: { url(): string }) => {
    const match = /\/assets\/environments\/([^/?]+)\.glb/.exec(request.url());
    if (match) requested.add(match[1]!);
  };
  page.on('request', onRequest);
  const loaded = page.waitForResponse((response) =>
    response.url().includes(`/assets/environments/${id}.glb`) && response.status() === 200);
  await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
  await loaded;
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();
  page.off('request', onRequest);
  return [...requested];
}

for (const id of ['alley', 'two-way', 'park', 'carpark']) {
  test(`${id} free-drive map loads only itself, survives reload, and stays within 100 main-pass draw calls in the phase-8 render fixture`, { tag: '@smoke' }, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/');
    await enterLessonMenu(page);
    await page.locator('#free-drive-map').selectOption(id);
    expect(await startFreeDrive(page, id)).toEqual([id]);

    await page.reload();
    await enterLessonMenu(page);
    await expect(page.locator('#free-drive-map')).toHaveValue(id);
    expect(await startFreeDrive(page, id)).toEqual([id]);

    // The live app does not expose renderer info, so draw calls are measured in the phase-8 fixture.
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
