import { expect, test, type Page } from '@playwright/test';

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
