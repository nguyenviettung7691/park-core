import { expect, test, type Page } from '@playwright/test';

export interface OpenCaptureOptions {
  /** Poll timeout for the fixture to settle (default: SETTLE_TIMEOUT_MS). */
  readonly timeout?: number;
  /** Runs before the one reload after a lost context, e.g. to reset served-bytes counters. */
  readonly beforeRetry?: () => void;
}

/**
 * A hang guard, not a speed check. The first fixture a job opens compiles its shaders cold on software GL in CI, which
 * has needed over 10 s on a slow runner (#225). A ready fixture is seen on the next poll, so the margin costs nothing.
 */
const SETTLE_TIMEOUT_MS = 30_000;

/**
 * Opens the phase-8 capture fixture and returns 'ready' or the fixture's failure text.
 *
 * Software GL in CI can lose the WebGL context while the first page compiles its shaders (a GPU
 * process reset: every later render is blank). That is the browser, not the asset under review, so
 * the page is reloaded once on a fresh context and every check runs there; a second loss fails.
 */
export async function openCapture(page: Page, path: string, options: OpenCaptureOptions = {}): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    await page.goto(path);
    let state = 'loading';
    await expect.poll(async () => {
      state = await page.evaluate(() => (window.phase8Capture?.ready
        ? 'ready' : document.querySelector('#failure')?.textContent || 'loading'));
      return state;
    }, { timeout: options.timeout ?? SETTLE_TIMEOUT_MS }).not.toBe('loading');
    const lost = await page.evaluate(() => Boolean(window.phase8ContextLost));
    if (!lost) return state;
    expect(attempt, `WebGL context lost twice loading ${path}`).toBe(0);
    test.info().annotations.push({ type: 'webgl-context-lost', description: `reloaded ${path}` });
    options.beforeRetry?.();
  }
}
