import { expect, test, type Page } from '@playwright/test';
import type { ReversingPlan } from './fixtures/reversing-camera';

async function start(page: Page, path: string, plan: ReversingPlan, setUp: () => Promise<unknown>): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => window.openReversing !== undefined);
  // The event does not bubble, so it is caught on its way to the canvas.
  await page.evaluate(() => document.addEventListener('webglcontextlost',
    () => { document.body.dataset.contextLost = 'true'; }, true));
  await page.evaluate((p) => window.openReversing!(p), plan);
  await setUp();
}

/**
 * Starts the drive of `plan` on the fixture page at `path`, then runs `setUp` on it. Each spec writes its page out,
 * because browser-evidence.mjs reads there which modules the spec looks at.
 *
 * The first drive a job opens can lose its WebGL context while software GL compiles the shaders
 * (capture-page.ts). That is the browser, not what the test looks at, so it is opened once more; a second
 * loss fails. Any spec can be a job's first, because a pull request runs only the ones its change needs.
 */
export async function openDrive(
  page: Page, path: string, plan: ReversingPlan, setUp: () => Promise<unknown>,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const failure = await start(page, path, plan, setUp).then(() => null, (error: unknown) => ({ error }));
    const { lost, stopped } = await page.evaluate(() => ({
      lost: document.body.dataset.contextLost === 'true', stopped: window.reversing?.stopped() ?? null,
    }));
    if (lost && attempt === 0) {
      test.info().annotations.push({ type: 'webgl-context-lost', description: plan.environmentId });
      continue;
    }
    if (failure) throw failure.error;
    expect(stopped).toBeNull();
    return;
  }
}
