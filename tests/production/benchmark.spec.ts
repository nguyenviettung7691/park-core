import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { standInEnv } from '../../tools/quiet-browser';
import { installStandInLock } from '../../tools/stand-in-lock';

test.use({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });

async function fillCiMetadata(page: Page, browserVersion: string) {
  const values: Record<string, string> = {
    cpu: 'CI runner CPU (explicit test metadata)',
    gpu: 'CI runner GPU (explicit test metadata)',
    ram: 'CI runner RAM (explicit test metadata)',
    os: 'CI runner OS (explicit test metadata)',
    driver: 'CI runner driver (explicit test metadata)',
    browser: browserVersion,
    refresh: '60',
  };
  for (const [key, value] of Object.entries(values)) await page.locator(`#meta-${key}`).fill(value);
  await page.locator('#meta-confirm-zoom').check();
}

/** Lets time pass at once until the page says so. The clock stands still, so each jump draws one frame. */
async function jumpUntil(page: Page, ms: number, text: string) {
  await expect(async () => {
    await page.clock.fastForward(ms);
    await expect(page.locator('#benchmark-status')).toContainText(text, { timeout: 500 });
  }).toPass({ timeout: 60000 });
}

/**
 * Starts the next case and stops the clock as it begins to warm up. Needs `page.clock.install()`. With a running
 * clock the 15 s of a case can be over before the test looks: in software GL the first frames take up to 13 s.
 */
async function beginCase(page: Page) {
  await page.clock.resume();
  await page.locator('#benchmark-start').click();
  await expect(page.locator('#benchmark-lock')).toBeVisible({ timeout: 60000 });
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5_000));
  await page.locator('#benchmark-lock').click();
  await expect(page.locator('#benchmark-canvas')).toBeVisible();
  await jumpUntil(page, 400, 'Đang khởi động');
}

/** The page keeps its real 5 s warm-up and 10 s of measurement; the test jumps over them. */
async function finishCase(page: Page, id: string) {
  await jumpUntil(page, 5_500, 'Đang đo');
  await jumpUntil(page, 10_500, 'hoàn tất');
  await expect(page.locator(`[data-case-id="${id}"][data-status="complete"]`)).toBeVisible();
}

/** What F11 does. GitHub's browser has a real window, with tabs; the headless shell has none. */
async function goFullScreen(page: Page) {
  const browser = await page.context().newCDPSession(page);
  const { windowId } = await browser.send('Browser.getWindowForTarget');
  await browser.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } });
}

const pageShape = (page: Page) => page.evaluate(() => ({
  saysFullScreen: matchMedia('(display-mode: fullscreen)').matches,
  page: [innerWidth, innerHeight], window: [outerWidth, outerHeight], screen: [screen.width, screen.height],
}));

test('built benchmark page serves its assets and blocks start without metadata', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const built: { path: string; status: number }[] = [];
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === new URL(baseURL!).origin && /^\/assets\/.+\.(js|css)$/.test(url.pathname)) {
      built.push({ path: url.pathname, status: response.status() });
    }
  });
  await page.goto('/benchmark.html');
  await expect(page.getByRole('heading', { name: 'Park-Core — Kiểm tra hiệu năng' })).toBeVisible();
  await expect(page.locator('.bm-intro')).toContainText('6 tình huống cố định');
  await expect(page.locator('#benchmark')).not.toContainText('Firefox');
  expect(built.some((a) => a.path.endsWith('.js'))).toBe(true);
  expect(built.some((a) => a.path.endsWith('.css'))).toBe(true);
  expect(built.every((a) => a.status === 200)).toBe(true);
  await page.locator('#benchmark-start').click();
  await expect(page.getByRole('alert')).toContainText('Thiếu thông tin');
  await expect(page.locator('#benchmark-canvas')).toHaveCount(0);
  await expect(page.locator('#benchmark-export')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('one press fills in what the browser tells, and what was entered before (#219)', async ({ page }) => {
  await page.goto('/benchmark.html');
  await page.getByRole('button', { name: 'Tự điền' }).press('Enter');
  const status = page.locator('#benchmark-autofill-status');
  await expect(status).toContainText('Đã điền');
  await expect(page.locator('#meta-browser')).toHaveValue(/ \d+/);
  await expect(page.locator('#meta-refresh')).toHaveValue(/^\d+$/);
  await expect(page.locator('#meta-cpu')).toHaveValue('');
  await expect(page.locator('#meta-cpu')).toBeFocused();
  // Every box, whatever this browser tells.
  for (const key of ['cpu', 'gpu', 'ram', 'os', 'driver']) await page.locator(`#meta-${key}`).fill(`CI ${key}`);
  await page.locator('#meta-confirm-zoom').check();
  await page.locator('#benchmark-start').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('park-core.computer.v1'))).toContain('CI driver');

  await page.reload();
  await page.locator('#benchmark-autofill').click();
  await expect(status).toContainText('Đã điền đủ 7 ô.');
  await expect(page.locator('#meta-driver')).toHaveValue('CI driver');
  await expect(page.locator('#meta-driver-source')).toHaveAttribute('data-source', 'remembered');
});

test('resizing during warm-up interrupts the case instead of measuring', async ({ page, browserName }) => {
  test.setTimeout(90000);
  // The resize would confine the developer's cursor (#136). The built app has no stand-in of its own.
  if (standInEnv().PARK_CORE_STAND_IN_LOCK) await page.addInitScript(installStandInLock);
  await page.clock.install();
  await page.goto('/benchmark.html');
  await fillCiMetadata(page, browserName);
  await beginCase(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator('[data-case-id="basement-noon-clear"][data-status="invalid"]')).toBeVisible();
  await expect(page.locator('#benchmark-canvas')).toHaveCount(0);
});

test('built benchmark page runs a case on each of the six maps, the last in a storm at night', async ({ page, browserName }) => {
  // Loading and drawing six maps at 2560x1440 takes minutes on software GL.
  test.setTimeout(8 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const loaded = new Set<string>();
  page.on('request', (request) => {
    const match = /\/assets\/(environments|vehicles)\/([^/?]+)\.glb/.exec(request.url());
    if (match) loaded.add(match[2]!);
  });
  if (standInEnv().PARK_CORE_STAND_IN_LOCK) await page.addInitScript(installStandInLock);
  await page.clock.install();
  await page.goto('/benchmark.html');
  await fillCiMetadata(page, browserName);
  for (const id of [
    'basement-noon-clear', 'two-way-morning-cloudy', 'alley-afternoon-heavy-rain', 'park-daybreak-fog',
    'car-park-sunset-light-rain', 'one-way-night-storm',
  ]) {
    await beginCase(page);
    await finishCase(page, id);
  }
  await expect(page.locator('#benchmark-start')).toHaveText('Đã hoàn tất 6 tình huống');
  const download = page.waitForEvent('download');
  await page.locator('#benchmark-export').click();
  const report = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  expect(report.workloadVersion).toBe(7);
  expect(report.suite).toMatchObject({ status: 'complete', completeCases: 6, requiredCases: 6 });
  expect(report.cases[5]).toMatchObject({
    id: 'one-way-night-storm', environmentId: 'roadside', timeOfDay: 'night', weather: 'storm',
    drawingBuffer: { width: 2560, height: 1440 },
  });
  expect([...loaded].sort()).toEqual([
    'alley', 'carpark', 'cuv', 'garage', 'park', 'roadside', 'sedan', 'two-way',
  ]);
  expect(errors).toEqual([]);
});

test.describe('on a 1920x1200 laptop at 150%', () => {
  // The screen as the owner's laptop gave it: times the pixel ratio it is 2100x1313, not 1920x1200 (#144).
  test.use({ viewport: { width: 1280, height: 800 }, screen: { width: 1400, height: 875 }, deviceScaleFactor: 1.5 });

  test('built benchmark page measures the whole screen and reports its size', async ({ page, browserName }) => {
    test.setTimeout(3 * 60_000);
    if (standInEnv().PARK_CORE_STAND_IN_LOCK) await page.addInitScript(installStandInLock);
    await page.clock.install();
    await page.goto('/benchmark.html');
    await goFullScreen(page);
    await expect.poll(async () => (await pageShape(page)).saysFullScreen, {
      message: `the browser says it is full screen: ${JSON.stringify(await pageShape(page))}`,
    }).toBe(true);
    await fillCiMetadata(page, browserName);
    await beginCase(page);
    await finishCase(page, 'basement-noon-clear');
    const download = page.waitForEvent('download');
    await page.locator('#benchmark-export').click();
    const report = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
    expect(report.cases[0].drawingBuffer).toEqual({ width: 1920, height: 1200 });
    expect(report.display).toMatchObject({ fullScreen: true, screen: { width: 1400, height: 875 }, devicePixelRatio: 1.5 });
  });
});
