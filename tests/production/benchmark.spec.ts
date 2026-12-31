import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { standInEnv } from '../../tools/quiet-browser';
import { installStandInLock } from '../../tools/stand-in-lock';

test.use({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });

async function fillCiMetadata(page: Page, browserVersion: string, refresh = '60') {
  const values: Record<string, string> = {
    cpu: 'CI runner CPU (explicit test metadata)',
    gpu: 'CI runner GPU (explicit test metadata)',
    ram: 'CI runner RAM (explicit test metadata)',
    os: 'CI runner OS (explicit test metadata)',
    driver: 'CI runner driver (explicit test metadata)',
    browser: browserVersion,
    refresh,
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

const CASE_IDS = [
  'basement-noon-clear', 'two-way-morning-cloudy', 'alley-afternoon-heavy-rain', 'park-daybreak-fog',
  'car-park-sunset-light-rain', 'one-way-night-storm',
];
const resultOf = (page: Page, index: number, status: 'complete' | 'invalid') =>
  page.locator(`[data-case-id="${CASE_IDS[index]}"][data-status="${status}"]`);

/**
 * The one click of a run, with the clock stopped. Needs `page.clock.install()`. With a running clock the 15 s of a
 * case can be over before the test looks: in software GL the first frames take up to 13 s.
 */
async function startRun(page: Page) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await page.locator('#benchmark-start').click();
}

/** Up to the warm-up of case `index`, over the rest between two cases while the next one loads. */
async function reachCase(page: Page, index: number) {
  await jumpUntil(page, 400, `${index + 1}/6 · Đang khởi động`);
  await expect(page.locator('#benchmark-canvas')).toBeVisible();
}

/** The page keeps its real 5 s warm-up and 10 s of measurement; the test jumps over them. */
async function finishCase(page: Page, index: number) {
  await jumpUntil(page, 5_500, `${index + 1}/6 · Đang đo`);
  await jumpUntil(page, 10_500, index === CASE_IDS.length - 1 ? 'Đã đo xong cả 6 tình huống' : `${index + 2}/6`);
  await expect(resultOf(page, index, 'complete')).toHaveCount(1);
}

async function saveReport(page: Page) {
  const download = page.waitForEvent('download');
  await page.locator('#benchmark-export').click();
  const file = await download;
  return { name: file.suggestedFilename(), report: JSON.parse(readFileSync(await file.path(), 'utf8')) };
}

/** What F11 does. GitHub's browser has a real window, with tabs; the headless shell has none. */
async function goFullScreen(page: Page) {
  const browser = await page.context().newCDPSession(page);
  const { windowId } = await browser.send('Browser.getWindowForTarget');
  await browser.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } });
}

/** Frames as a screen of `hertz` gives them. What the page would measure of a busy computer can be any number, or none. */
async function standInScreen(page: Page, hertz: number) {
  await page.addInitScript((hz) => {
    let frame = 0;
    window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(++frame * 1000 / hz), 0);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  }, hertz);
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
  await expect(page.locator('#benchmark-export')).toBeHidden();
  expect(errors).toEqual([]);
});

test('one press fills in what the browser tells, and what was entered before (#219)', async ({ page }) => {
  if (standInEnv().PARK_CORE_STAND_IN_LOCK) await page.addInitScript(installStandInLock);
  await standInScreen(page, 75);
  // The run gets no car and no map: drawing them can keep the page of a slow computer busy for longer than a check waits.
  await page.route('**/*.glb', (route) => route.abort());
  await page.goto('/benchmark.html');
  await page.getByRole('button', { name: 'Tự điền' }).press('Enter');
  const status = page.locator('#benchmark-autofill-status');
  await expect(status).toContainText('Đã điền');
  await expect(page.locator('#meta-browser')).toHaveValue(/ \d+/);
  await expect(page.locator('#meta-refresh')).toHaveValue('75');
  await expect(page.locator('#meta-cpu')).toHaveValue('');
  await expect(page.locator('#meta-cpu')).toBeFocused();
  // Every box, whatever this browser tells.
  for (const key of ['cpu', 'gpu', 'ram', 'os', 'driver']) await page.locator(`#meta-${key}`).fill(`CI ${key}`);
  await page.locator('#meta-confirm-zoom').check();
  await page.locator('#benchmark-start').click();
  await expect(page.getByRole('alert')).toContainText('Không thể tải tài nguyên');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('park-core.computer.v1'))).toContain('CI driver');

  await page.reload();
  await page.locator('#benchmark-autofill').click();
  await expect(status).toContainText('Đã điền đủ 7 ô.');
  await expect(page.locator('#meta-driver')).toHaveValue('CI driver');
  await expect(page.locator('#meta-driver-source')).toHaveAttribute('data-source', 'remembered');
});

test('a stopped run goes on from the case it stopped in, on a screen above 60 Hz (#227)', async ({ page, browserName }) => {
  test.setTimeout(3 * 60_000);
  // The resize would confine the developer's cursor (#136). The built app has no stand-in of its own.
  if (standInEnv().PARK_CORE_STAND_IN_LOCK) await page.addInitScript(installStandInLock);
  await page.clock.install();
  await page.goto('/benchmark.html');
  await fillCiMetadata(page, browserName, '50');
  await page.locator('#benchmark-start').click();
  await expect(page.getByRole('alert')).toContainText('50 Hz nên không đo');
  await page.locator('#meta-refresh').fill('144');

  // A resize while the first case warms up.
  const start = page.locator('#benchmark-start');
  await startRun(page);
  await reachCase(page, 0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(resultOf(page, 0, 'invalid')).toBeVisible();
  await expect(page.locator('#benchmark-canvas')).toHaveCount(0);
  await expect(start).toHaveText('Đo lại tình huống 1/6 và đo tiếp');
  await page.setViewportSize({ width: 2560, height: 1440 });

  // Escape between two cases, where nothing is measured yet.
  await start.click();
  await reachCase(page, 0);
  await finishCase(page, 0);
  await page.keyboard.press('Escape');
  await expect(resultOf(page, 0, 'complete')).toBeVisible();
  await expect(start).toHaveText('Đo tiếp từ tình huống 2/6');
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();

  const { name, report } = await saveReport(page);
  expect(name).toMatch(/^park-core-benchmark-v7-144hz-/);
  expect(report).toMatchObject({
    workloadVersion: 7, refresh: { hz: 144, kind: 'above-60-hz' },
    suite: { status: 'incomplete', completeCases: 1 }, invalidAttempts: [{ caseId: CASE_IDS[0] }],
  });
  expect(report.cases[0].screenFrames).toMatchObject({ refreshHz: 144 });
});

test('a browser that refuses the pointer costs one click more, and nothing loaded (#227)', async ({ page, browserName }) => {
  test.setTimeout(90000);
  if (standInEnv().PARK_CORE_STAND_IN_LOCK) await page.addInitScript(installStandInLock);
  await page.addInitScript(() => {
    // As Chrome does for a second after Escape.
    const request = Element.prototype.requestPointerLock;
    let refusals = 2;
    Element.prototype.requestPointerLock = function requestPointerLock(options) {
      if (refusals === 0) return request.call(this, options);
      refusals--;
      return Promise.reject(new DOMException('Refused by the test', 'NotAllowedError'));
    };
  });
  const maps: string[] = [];
  page.on('request', (request) => { if (/environments\/.+\.glb/.test(request.url())) maps.push(request.url()); });
  await page.clock.install();
  await page.goto('/benchmark.html');
  await fillCiMetadata(page, browserName);
  await startRun(page);
  const lock = page.getByRole('button', { name: 'Khóa con trỏ và đo tiếp' });
  for (let refusal = 0; refusal < 2; refusal++) {
    await expect(lock).toBeFocused({ timeout: 60000 });
    await expect(page.getByRole('alert')).toContainText('chưa cho khóa con trỏ');
    await lock.click();
  }
  await reachCase(page, 0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(maps).toHaveLength(1);
});

// GitHub runs this in a real Chromium window with the real pointer lock: so it also proves that one click is enough there.
test('one click runs a case on each of the six maps, the last in a storm at night (#227)', async ({ page, browserName }) => {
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
  await page.evaluate(() => {
    const clicks = Object.assign(window, { clicks: 0 });
    document.addEventListener('click', () => { clicks.clicks++; }, true);
  });
  await startRun(page);
  for (const index of CASE_IDS.keys()) {
    await reachCase(page, index);
    await finishCase(page, index);
  }
  expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(1);
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
  await expect(page.locator('#benchmark-start')).toHaveText('Đã hoàn tất 6 tình huống');
  await expect(page.locator('#benchmark-export')).toBeFocused();
  const { name, report } = await saveReport(page);
  expect(name).toMatch(/^park-core-benchmark-v7-2/);
  expect(report).toMatchObject({ workloadVersion: 7, refresh: { hz: 60, kind: 'at-60-hz' }, invalidAttempts: [] });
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
    await startRun(page);
    await reachCase(page, 0);
    await finishCase(page, 0);
    await page.keyboard.press('Escape');
    const { report } = await saveReport(page);
    expect(report.cases[0].drawingBuffer).toEqual({ width: 1920, height: 1200 });
    expect(report.display).toMatchObject({ fullScreen: true, screen: { width: 1400, height: 875 }, devicePixelRatio: 1.5 });
  });
});
