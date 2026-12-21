import { expect, test } from '@playwright/test';
import { openCapture } from './capture-page';

test('a WebGL context lost while the capture fixture loads is reloaded once on a fresh context', async ({ page }) => {
  // The first load's capture context is lost as soon as it is created, as a GPU process reset does.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('lost-once')) return;
    sessionStorage.setItem('lost-once', '1');
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = (original as (...a: unknown[]) => RenderingContext | null).apply(this, args);
      if (this.id === 'asset-renderer' && context && 'getExtension' in context) {
        const lose = (context as WebGL2RenderingContext).getExtension('WEBGL_lose_context');
        queueMicrotask(() => lose?.loseContext());
      }
      return context;
    } as typeof original;
  });
  let retries = 0;
  const state = await openCapture(page, '/tests/browser/fixtures/phase-8.html?vehicle=sedan&environment=garage',
    { beforeRetry: () => { retries++; } });
  expect(state).toBe('ready');
  expect(retries).toBe(1);
  expect(await page.evaluate(() => Boolean(window.phase8ContextLost))).toBe(false);
  expect(test.info().annotations.map((note) => note.type)).toContain('webgl-context-lost');
});

test('a capture fixture that takes longer than the default expect timeout to settle still opens', async ({ page }) => {
  // The first fixture a CI job opens compiles its shaders cold on software GL and has needed over 5 s.
  await page.route('**/assets/vehicles/sedan.glb', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 6000));
    await route.continue();
  });
  expect(await openCapture(page, '/tests/browser/fixtures/phase-8.html?vehicle=sedan&environment=garage')).toBe('ready');
});
