import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { guideUrl } from '../../src/guide-files';
import { vi } from '../../src/messages';
import { choose, closeSettings, enterLessonMenu, openSettings, startFreeDrive } from '../ui-journey';
import { startReleaseServer, type ReleaseServer } from './release-server';

// Offline use and updates (#4) on the real production build and service worker.
// Each test gets its own browser context (its own saved release) and its own server;
// "offline" means the server is stopped.
test.use({ serviceWorkers: 'allow' });
test.describe.configure({ timeout: 120_000 });

/** Paths sw.js saves, e.g. /assets/vehicles/sedan.glb. */
function savedPaths(): string[] {
  const worker = readFileSync('dist/sw.js', 'utf8');
  return [...worker.matchAll(/\{url:"([^"]+)",revision:/g)].map(([, url]) => `/${url}`);
}
const stablePaths = () => savedPaths().filter((path) => /\.(glb|woff2)$/.test(path));
const SEDAN = '/assets/vehicles/sedan.glb';

let server: ReleaseServer;
test.beforeEach(async () => { server = await startReleaseServer(); });
test.afterEach(async () => { await server.stop(); });

async function openApp(page: Page, path = '') {
  await page.goto(server.url + path);
  await enterLessonMenu(page);
}

async function waitReady(page: Page) {
  await expect(page.locator('#offline-ready')).toHaveText(vi.offlineReady, { timeout: 60_000 });
}

/** Marks the current document; a reload clears the mark. */
const markPage = (page: Page) => page.evaluate(() => {
  (window as unknown as { __sameDocument: boolean }).__sameDocument = true;
});
const sameDocument = (page: Page) => page.evaluate(() =>
  (window as unknown as { __sameDocument?: boolean }).__sameDocument === true).catch(() => false);

/** Which release served a path; through the service worker when one controls the page. */
const releaseOf = (page: Page, path: string) => page.evaluate((target) =>
  fetch(target).then((response) => response.headers.get('x-release'), () => 'failed'), path);
const statusOf = (page: Page, path: string) => page.evaluate((target) =>
  fetch(target).then((response) => response.status, () => 0), path);
const savedCount = (page: Page) => page.evaluate(async () => {
  let count = 0;
  for (const name of await caches.keys()) count += (await (await caches.open(name)).keys()).length;
  return count;
});

async function drive(page: Page, kind: 'lesson' | 'free') {
  if (kind === 'lesson') {
    await page.getByRole('button', { name: 'Bắt đầu bài học', exact: true }).click();
    await page.getByRole('button', { name: 'Bắt đầu lái', exact: true }).click();
  } else {
    await startFreeDrive(page);
  }
  await expect(page.locator('#simulation')).toBeVisible({ timeout: 60_000 });
}

async function leaveDrive(page: Page) {
  if (await page.evaluate(() => document.pointerLockElement !== null)) await page.keyboard.press('Escape');
  await page.getByRole('button', { name: vi.closePreview, exact: true }).click();
}

/** The menu looks for an update each time it opens. */
async function reopenMenu(page: Page) {
  await openSettings(page, 'view');
  await closeSettings(page);
}

/** Publishes release 2 and returns to the menu, which checks for it. */
async function offerReleaseTwo(page: Page) {
  server.publish(2);
  await reopenMenu(page);
  await expect(page.locator('#update-available')).toHaveText(vi.updateAvailable, { timeout: 60_000 });
}

async function applyUpdate(page: Page) {
  await markPage(page);
  await page.getByRole('button', { name: vi.updateNow, exact: true }).click();
  await expect.poll(() => sameDocument(page), { timeout: 30_000 }).toBe(false);
  await enterLessonMenu(page);
}

/**
 * The states of the saved releases in this browser context, sorted, as the browser itself reports
 * them: a page outside the app cannot read its service workers.
 */
async function watchReleases(page: Page) {
  const states = new Map<string, string>();
  const session = await page.context().newCDPSession(page);
  session.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
    for (const { versionId, status } of versions) {
      if (status === 'redundant') states.delete(versionId);
      else states.set(versionId, status);
    }
  });
  await session.send('ServiceWorker.enable');
  return () => [...states.values()].sort();
}

test('works offline right after the first download', async ({ page }) => {
  await openApp(page);
  await markPage(page);
  await waitReady(page);
  await server.stop();
  await drive(page, 'lesson');
  await leaveDrive(page);
  await expect(page.locator('#start-stage')).toBeVisible();
  await drive(page, 'free');
  expect(await sameDocument(page)).toBe(true);
});

test('reloads offline with every file saved', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openApp(page);
  await waitReady(page);
  await server.stop();
  await page.reload();
  await enterLessonMenu(page);
  await waitReady(page);
  const paths = stablePaths();
  expect(paths.filter((path) => path.endsWith('.glb'))).toHaveLength(8);
  for (const path of paths) expect(await statusOf(page, path), path).toBe(200);
  expect(errors).toEqual([]);
});

test('the user guide opens offline', async ({ page, context }) => {
  await openApp(page);
  await waitReady(page);
  await server.stop();
  const url = new URL(guideUrl('vi'), server.url).href;
  expect(await page.evaluate((target) => fetch(target)
    .then((response) => [response.status, response.headers.get('content-type')]), url))
    .toEqual([200, 'application/pdf']);
  // A new tab is a navigation, which a service worker may answer differently from a fetch.
  const answered = context.waitForEvent('response', (response) => response.url() === url &&
    response.request().isNavigationRequest());
  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: vi.guideVi }).click();
  const response = await answered;
  expect([response.status(), response.headers()['content-type'], response.fromServiceWorker()])
    .toEqual([200, 'application/pdf', true]);
  await (await opened).close();
});

test('opens the right page offline', async ({ page }) => {
  await openApp(page);
  await waitReady(page);
  await server.stop();
  const benchmarkHeading = page.getByRole('heading', { name: 'Park-Core — Kiểm tra hiệu năng' });
  await openApp(page, '?utm=x');
  for (const path of ['benchmark.html', 'benchmark.html?run=1']) {
    await page.goto(server.url + path);
    await expect(benchmarkHeading).toBeVisible();
  }
  await openApp(page);
  await openSettings(page, 'view');
  await page.locator('#graphics-benchmark-toggle').click();
  await expect(page.locator('#graphics-benchmark-root .bm-panel')).toBeVisible();
  await expect(page.locator('#graphics-benchmark-root')).not.toContainText('Không thể tải công cụ đo hiệu năng');
});

test('an interrupted download is never called ready and is retried', async ({ page }) => {
  server.failOn(/alley\.glb$/);
  await openApp(page);
  await expect.poll(() => server.requests.includes('/assets/environments/alley.glb'), { timeout: 30_000 })
    .toBe(true);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.getRegistration()
    .then((registration) => registration?.installing ?? registration?.waiting ?? registration?.active
      ? 'saving' : 'none')), { timeout: 30_000 }).toBe('none');
  await expect(page.locator('#offline-ready')).toHaveText('');
  await drive(page, 'lesson');
  await leaveDrive(page);
  server.failOn(null);
  await page.reload();
  await enterLessonMenu(page);
  await waitReady(page);
});

test('an update is offered in the menu and replaces the whole release', async ({ page }) => {
  await openApp(page);
  await waitReady(page);
  await offerReleaseTwo(page);
  expect(await releaseOf(page, SEDAN)).toBe('1');
  await applyUpdate(page);
  for (const path of [...stablePaths(), '/index.html']) {
    await expect.poll(() => releaseOf(page, path), { message: path }).toBe('2');
  }
  await expect.poll(() => savedCount(page)).toBe(savedPaths().length);
});

const WORKER = /^\/sw\.js$/;
const LAST_MAP = /\/alley\.glb$/;

test('the menu says that it looks for an update and that it fetches one (#198)', async ({ page }) => {
  await openApp(page);
  await waitReady(page);
  const progress = page.locator('.menu-header #update-progress');
  const history = page.getByRole('button', { name: vi.openHistory, exact: true });
  await expect(progress).toBeHidden();
  server.publish(2);
  server.hold(WORKER);
  await reopenMenu(page);
  await history.focus();
  await expect(progress).toBeVisible();
  await expect(progress).toHaveText(vi.updateChecking);
  server.hold(LAST_MAP);
  await expect(progress).toHaveText(vi.updateFetching);
  await expect(progress).toBeVisible();
  await expect(page.locator('#offline-ready')).toHaveText(vi.offlineReady);
  server.hold(null);
  await expect(page.locator('#update-available')).toHaveText(vi.updateAvailable, { timeout: 60_000 });
  await expect(progress).toBeHidden();
  await expect(history).toBeFocused();
});

test('an update that cannot be looked for or fetched leaves the menu as it was (#198)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openApp(page);
  await waitReady(page);
  const progress = page.locator('#update-progress');
  const asBefore = async () => {
    await expect(progress).toBeHidden({ timeout: 30_000 });
    await expect(page.locator('#offline-ready')).toHaveText(vi.offlineReady);
    await expect(page.locator('#update-available')).toHaveText('');
    await expect(page.locator('#update-now')).toBeHidden();
  };
  server.publish(2);

  // The download breaks off.
  server.hold(LAST_MAP);
  await reopenMenu(page);
  await expect(progress).toHaveText(vi.updateFetching);
  await expect(progress).toBeVisible();
  server.failOn(LAST_MAP);
  server.hold(null);
  await asBefore();

  // The network goes away while the app looks.
  server.hold(WORKER);
  await reopenMenu(page);
  await expect(progress).toHaveText(vi.updateChecking);
  await expect(progress).toBeVisible();
  await server.stop();
  await asBefore();

  // Offline from the start.
  await reopenMenu(page);
  await asBefore();
  expect(errors).toEqual([]);
});

test('an update keeps saved data', async ({ page }) => {
  await openApp(page);
  await waitReady(page);
  await choose(page, 'vehicle', 'cuv');
  // History opens its database at the app's own version; then seed one raw record.
  await page.getByRole('button', { name: vi.openHistory, exact: true }).click();
  await expect(page.locator('main[data-screen^="history-list"]')).toBeVisible();
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('park-core.attempt-history');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const transaction = request.result.transaction('attempts', 'readwrite');
      transaction.objectStore('attempts').put({ id: 'offline-seed', completedAt: '2026-12-21T00:00:00.000Z' });
      transaction.oncomplete = () => { request.result.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
    };
  }));
  const savedData = () => page.evaluate(async () => {
    const local = Object.keys(localStorage).filter((key) => key.startsWith('park-core.')).sort()
      .map((key) => [key, localStorage.getItem(key)]);
    const record = await new Promise<unknown>((resolve, reject) => {
      const request = indexedDB.open('park-core.attempt-history');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const get = request.result.transaction('attempts').objectStore('attempts').get('offline-seed');
        get.onsuccess = () => { request.result.close(); resolve(get.result); };
        get.onerror = () => reject(get.error);
      };
    });
    return { local, record };
  });
  await openApp(page);
  const before = await savedData();
  expect(before.record).toEqual({ id: 'offline-seed', completedAt: '2026-12-21T00:00:00.000Z' });
  expect(JSON.stringify(before.local)).toContain('cuv');
  await offerReleaseTwo(page);
  await applyUpdate(page);
  expect(await savedData()).toEqual(before);
});

test('updating one tab leaves a drive in another alone', async ({ page, context }) => {
  await openApp(page);
  await waitReady(page);
  const other = await context.newPage();
  await openApp(other);
  await drive(other, 'free');
  await markPage(other);
  await page.bringToFront();
  await offerReleaseTwo(page);
  await applyUpdate(page);
  expect(await sameDocument(other)).toBe(true);
  await expect(other.locator('#simulation')).toBeVisible();
  await other.bringToFront();
  await leaveDrive(other);
  await expect.poll(() => sameDocument(other), { timeout: 30_000 }).toBe(false);
  await enterLessonMenu(other);
  expect(await releaseOf(other, SEDAN)).toBe('2');
});

test('an ignored update takes over after all tabs close', async ({ page, context }) => {
  await openApp(page);
  await waitReady(page);
  await offerReleaseTwo(page);
  const blank = await context.newPage(); // keeps the browser context open
  const releases = await watchReleases(blank);
  await expect.poll(releases).toEqual(['activated', 'installed']);
  await page.close();
  // close() returns before the browser has let go of the page. An app opened in that gap counts as a
  // second tab: it gets release 1, and release 2 then waits until that tab closes too (#147).
  await expect.poll(releases, { timeout: 30_000 }).toEqual(['activated']);
  const again = await context.newPage();
  await openApp(again);
  expect(await releaseOf(again, SEDAN)).toBe('2');
  await expect(again.locator('#update-available')).toHaveText('');
});
