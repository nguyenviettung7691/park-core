import { expect, test, type Page } from '@playwright/test';
import type {} from './fixtures/car-shadows';
import type { ReversingPlan } from './fixtures/reversing-camera';

/** The pages that start a drive at any place: `car-shadows` can also draw it without its shadows or its light. */
type DrivePage = 'reversing-camera' | 'car-shadows';

async function start(page: Page, plan: ReversingPlan, setUp: () => Promise<unknown>, fixture: DrivePage): Promise<void> {
  await page.goto(`/tests/browser/fixtures/${fixture}.html`);
  await page.waitForFunction((shadows) => window.openReversing !== undefined && (!shadows || window.carShadows !== undefined),
    fixture === 'car-shadows');
  // The event does not bubble, so it is caught on its way to the canvas.
  await page.evaluate(() => document.addEventListener('webglcontextlost',
    () => { document.body.dataset.contextLost = 'true'; }, true));
  await page.evaluate((p) => window.openReversing!(p), plan);
  await setUp();
}

/**
 * Starts the drive of `plan` on a page of its own, then runs `setUp` on it.
 *
 * The first drive a job opens can lose its WebGL context while software GL compiles the shaders
 * (capture-page.ts). That is the browser, not what the test looks at, so it is opened once more; a second
 * loss fails. Any spec can be a job's first, because a pull request runs only the ones its change needs.
 */
export async function openDrive(
  page: Page, plan: ReversingPlan, setUp: () => Promise<unknown>, fixture: DrivePage = 'reversing-camera',
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const failure = await start(page, plan, setUp, fixture).then(() => null, (error: unknown) => ({ error }));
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
