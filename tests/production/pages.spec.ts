import { expect, test } from '@playwright/test';
import { enterLessonMenu } from '../ui-journey';

const glbPaths = [
  '/assets/vehicles/sedan.glb',
  '/assets/vehicles/cuv.glb',
  '/assets/environments/roadside.glb',
  '/assets/environments/garage.glb',
  '/assets/environments/alley.glb',
  '/assets/environments/two-way.glb',
  '/assets/environments/park.glb',
  '/assets/environments/carpark.glb',
];

test('built app serves the shared menu logo and favicon', async ({ page, request }) => {
  await page.goto('/');
  await enterLessonMenu(page);

  const logo = page.locator('.brand-mark');
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute('src', '/park-core-mark.svg');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/park-core-mark.svg');

  const response = await request.get('/park-core-mark.svg');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/image\/svg\+xml/i);
});

test('built app serves assets and enters Stage 1', async ({ page, request, baseURL }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const builtAssets: { url: string; status: number; type: string }[] = [];
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === new URL(baseURL!).origin && /^\/assets\/.+\.(js|css)$/.test(url.pathname)) {
      builtAssets.push({
        url: url.pathname,
        status: response.status(),
        type: response.headers()['content-type'] ?? '',
      });
    }
  });

  await page.goto('/');
  await enterLessonMenu(page);
  await expect(page.getByRole('heading', { name: 'Park-Core', exact: true })).toBeVisible();
  const scripts = builtAssets.filter((asset) => asset.url.endsWith('.js'));
  const styles = builtAssets.filter((asset) => asset.url.endsWith('.css'));
  expect(scripts.length).toBeGreaterThan(0);
  expect(styles.length).toBeGreaterThan(0);
  for (const asset of scripts) {
    expect(asset.status).toBe(200);
    expect(asset.type).toMatch(/javascript/i);
  }
  for (const asset of styles) {
    expect(asset.status).toBe(200);
    expect(asset.type).toMatch(/text\/css/i);
  }

  const cname = await request.get('/CNAME');
  expect(cname.status()).toBe(200);
  expect((await cname.text()).trim()).toBe('park-core.nguyenviettung.id.vn');

  for (const path of glbPaths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const bytes = await response.body();
    expect(bytes.length, path).toBeGreaterThanOrEqual(12);
    expect(bytes.readUInt32LE(0), path).toBe(0x46546c67);
  }

  await expect(page.locator('[data-stage-id="1"]')).toBeEnabled();
  await page.getByRole('button', { name: 'Bắt đầu bài học', exact: true }).click();
  await page.getByRole('button', { name: 'Bắt đầu lái', exact: true }).click();
  await expect(page.locator('#simulation')).toBeVisible();
  await expect(page.locator('#telemetry')).toBeVisible();
  expect(errors).toEqual([]);
});

test('production build emits no app observation events', async ({ page, request }) => {
  test.setTimeout(60000);
  await page.addInitScript(() => {
    (window as unknown as { __observed: number }).__observed = 0;
    window.addEventListener('park-core:observation', () => {
      (window as unknown as { __observed: number }).__observed++;
    });
  });
  const scripts: string[] = [];
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (/^\/assets\/.+\.js$/.test(path)) scripts.push(path);
  });
  await page.goto('/');
  await enterLessonMenu(page);
  await page.getByRole('button', { name: 'Bắt đầu bài học', exact: true }).click();
  await page.getByRole('button', { name: 'Bắt đầu lái', exact: true }).click();
  await expect(page.locator('#simulation')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __observed: number }).__observed)).toBe(0);
  expect(scripts.length).toBeGreaterThan(0);
  for (const path of scripts) {
    expect(await (await request.get(path)).text(), path).not.toContain('park-core:observation');
  }
});

test('malformed built GLB shows the asset-load alert instead of a simulation', async ({ page }) => {
  test.setTimeout(60000);
  await page.route('**/assets/vehicles/sedan.glb', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><title>spa fallback</title>',
  }));
  await page.goto('/');
  await enterLessonMenu(page);
  await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Không thể tải mẫu xe');
  await expect(page.locator('#simulation')).toHaveCount(0);
});
