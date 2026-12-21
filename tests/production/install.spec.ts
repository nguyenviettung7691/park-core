import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { enterLessonMenu } from '../ui-journey';
import { startReleaseServer } from './release-server';

// Installation (#4 requirement 4): the web app manifest, its icons, and Chrome's own
// installability check on the production build.

const MANIFEST_ICONS = [
  { src: '/icons/park-core-192.png', sizes: '192x192', type: 'image/png' },
  { src: '/icons/park-core-512.png', sizes: '512x512', type: 'image/png' },
  { src: '/icons/park-core-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

/** Size and two pixels (corner and centre) of an image, read through a canvas. */
function inspectIcon(page: Page, src: string) {
  return page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixel = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      corner: pixel(0, 0),
      centre: pixel(Math.floor(image.naturalWidth / 2), Math.floor(image.naturalHeight / 2)),
    };
  }, src);
}

test('the manifest describes the app', async ({ page, request }) => {
  const response = await request.get('/manifest.webmanifest');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({
    id: '/',
    name: 'Park-Core',
    short_name: 'Park-Core',
    description: 'Mô phỏng luyện đỗ xe 3D',
    lang: 'vi',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#07050c',
    background_color: '#07050c',
    icons: MANIFEST_ICONS,
  });
  for (const path of ['/', '/benchmark.html']) {
    await page.goto(path);
    await expect(page.locator('link[rel="manifest"]'), path).toHaveAttribute('href', '/manifest.webmanifest');
  }
  await page.goto('/');
  await expect(page.locator('link[rel="apple-touch-icon"]'))
    .toHaveAttribute('href', '/icons/apple-touch-icon-180.png');
});

test('icons have the right sizes and shapes', async ({ page }) => {
  await page.goto('/');
  const icons = [
    { src: '/icons/park-core-192.png', size: 192, fullBleed: false },
    { src: '/icons/park-core-512.png', size: 512, fullBleed: false },
    { src: '/icons/park-core-maskable-512.png', size: 512, fullBleed: true },
    { src: '/icons/apple-touch-icon-180.png', size: 180, fullBleed: true },
  ];
  for (const { src, size, fullBleed } of icons) {
    const icon = await inspectIcon(page, src);
    expect([icon.width, icon.height], src).toEqual([size, size]);
    expect(icon.centre[3], src).toBe(255);
    if (fullBleed) expect(icon.corner, src).toEqual([7, 5, 12, 255]);
    else expect(icon.corner[3], src).toBe(0);
  }
});

test('the Apple touch icon fills its tile', async ({ page }) => {
  // Apple icons have no maskable safe zone, so the mark is drawn at 90%: 10% in from the
  // left edge, halfway down, is the mark, not the background.
  await page.goto('/');
  const pixel = await page.evaluate(async () => {
    const image = new Image();
    image.src = '/icons/apple-touch-icon-180.png';
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(18, 90, 1, 1).data];
  });
  expect(pixel).not.toEqual([7, 5, 12, 255]);
});

test('Chrome accepts the app as installable', async ({ page, context }) => {
  await page.goto('/');
  const cdp = await context.newCDPSession(page);
  // Playwright contexts are incognito, where Chrome never installs; every other reason counts.
  await expect.poll(async () => {
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    return installabilityErrors.map((error) => error.errorId).filter((id) => id !== 'in-incognito');
  }).toEqual([]);
  expect((await cdp.send('Page.getAppManifest')).errors).toEqual([]);
});

/** Chrome never offers installation in Playwright's incognito contexts, so the page gets the
 * same event the browser would send: cancelable, with prompt() and userChoice. */
const offerInstall = (page: Page) => page.evaluate(() => {
  const state = window as unknown as { __prompted?: boolean; __choice?: string };
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: async () => { state.__prompted = true; },
    userChoice: Promise.resolve({ outcome: state.__choice ?? 'dismissed' }),
  });
  window.dispatchEvent(event);
});

test('the install button follows the browser offer', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto('/');
  await enterLessonMenu(page);
  const button = page.locator('#install-app');
  await expect(button).toBeHidden();
  await offerInstall(page);
  await expect(button).toBeVisible();
  await expect(button).toHaveText('Cài đặt ứng dụng');
  await page.evaluate(() => { (window as unknown as { __choice: string }).__choice = 'dismissed'; });
  await button.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted)).toBe(true);
  await expect(button).toBeHidden();
  await offerInstall(page);
  await expect(button).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(button).toBeHidden();
  expect(errors).toEqual([]);
});

test.describe('with the service worker', () => {
  test.use({ serviceWorkers: 'allow' });

  test('the manifest and icons work offline', async ({ page }) => {
    const server = await startReleaseServer();
    try {
      await page.goto(server.url);
      await enterLessonMenu(page);
      await expect(page.locator('#offline-ready')).toHaveText(vi.offlineReady, { timeout: 60_000 });
      await server.stop();
      for (const path of [
        '/manifest.webmanifest', '/icons/park-core-192.png', '/icons/park-core-512.png',
        '/icons/park-core-maskable-512.png', '/icons/apple-touch-icon-180.png',
      ]) {
        const status = await page.evaluate((target) => fetch(target).then((r) => r.status, () => 0), path);
        expect(status, path).toBe(200);
      }
    } finally {
      await server.stop();
    }
  });
});
