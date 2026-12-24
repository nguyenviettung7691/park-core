import { expect, test, type Page } from '@playwright/test';
import { CONTACT_STOP_KEYS } from '../../src/contact-stop';
import { vi } from '../../src/messages';
import { enterLessonMenu } from '../ui-journey';
import type {} from './fixtures/phase-8';
import { openCapture } from './capture-page';
import { untilSimulated, waitForSimulation } from './frames';
import { useLightGraphics } from './lesson-driver';

test.use({ viewport: { width: 1280, height: 720 } });

/** Starts free drive and returns the set of environment GLB ids requested while it loads. */
async function startFreeDrive(page: Page, id: string): Promise<string[]> {
  const requested = new Set<string>();
  const onRequest = (request: { url(): string }) => {
    const match = /\/assets\/environments\/([^/?]+)\.glb/.exec(request.url());
    if (match) requested.add(match[1]!);
  };
  page.on('request', onRequest);
  const loaded = page.waitForResponse((response) =>
    response.url().includes(`/assets/environments/${id}.glb`) && response.status() === 200);
  await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
  await loaded;
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();
  page.off('request', onRequest);
  return [...requested];
}

/** Main-pass calls of the free-drive map in the phase-8 fixture (the live app exposes no renderer info). */
async function expectWithinDrawBudget(page: Page, id: string, pose?: string) {
  expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=sedan&environment=${id}` +
    (pose ? `&pose=${pose}` : ''))).toBe('ready');
  const report = await page.evaluate(() => window.phase8Capture.report());
  for (const frame of report.frames) {
    const main = frame.find((pass) => pass.name === 'main')!;
    expect(main.calls, pose).toBeGreaterThan(0);
    expect(main.calls, pose).toBeLessThanOrEqual(100);
  }
}

for (const id of ['alley', 'two-way', 'park', 'carpark']) {
  test(`${id} free-drive map loads only itself, survives reload, and stays within 100 main-pass draw calls in the phase-8 render fixture`, { tag: '@smoke' }, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/');
    await enterLessonMenu(page);
    await page.locator('#free-drive-map').selectOption(id);
    expect(await startFreeDrive(page, id)).toEqual([id]);

    await page.reload();
    await enterLessonMenu(page);
    await expect(page.locator('#free-drive-map')).toHaveValue(id);
    expect(await startFreeDrive(page, id)).toEqual([id]);

    await expectWithinDrawBudget(page, id);
    expect(errors).toEqual([]);
  });
}

test('the one-way street loads under its name and stays within 100 main-pass draw calls at the spawn and looking down it from the south end', { tag: '@smoke' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('#free-drive-map').selectOption({ label: 'Đường 1 chiều' });
  await expect(page.locator('#free-drive-map')).toHaveValue('roadside');
  expect(await startFreeDrive(page, 'roadside')).toEqual(['roadside']);
  // At the spawn, then from the south end looking down the full street.
  await expectWithinDrawBudget(page, 'roadside');
  await expectWithinDrawBudget(page, 'roadside', 'south-end');
  expect(errors).toEqual([]);
});

test('driving over the north end of the one-way street stops the drive with its own message', async ({ page }) => {
  // About 20 s of driving, bounded in simulated time below; software GL runs it several times slower.
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await useLightGraphics(page);
  await page.reload();
  await enterLessonMenu(page);
  await page.locator('#free-drive-map').selectOption('roadside');
  // Straight ahead from the spawn the lane is clear of parked cars; no traffic makes the run repeatable.
  for (const id of ['world-cars', 'world-pedestrians']) {
    await page.locator(`label[for="${id}"]`).click();
    await expect(page.locator(`#${id}`)).not.toBeChecked();
  }
  await startFreeDrive(page, 'roadside');
  await page.keyboard.down('s');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  for (const [key, label] of [['ArrowRight', 'P…'], ['ArrowDown', 'R…'], ['ArrowDown', 'N…'],
    ['ArrowDown', 'D…'], ['ArrowLeft', 'D']] as const) {
    await page.keyboard.press(key);
    await expect(page.locator('[data-telemetry="gear"]')).toHaveText(label);
  }
  await page.keyboard.press('Space');
  await page.keyboard.up('s');
  await page.keyboard.down('w');
  // No early stop: the end is 70 m from the spawn.
  await waitForSimulation(page, 2);
  const message = page.locator('#status-message');
  await expect(message).not.toContainText('Hết khu vực lái');
  // Any contact ends the drive, and simulated time with it: stop at the first, then check which it was.
  const contacts = [...CONTACT_STOP_KEYS].map((key) => vi[key]);
  await untilSimulated(page, 30, async () => {
    const text = await message.textContent() ?? '';
    return contacts.some((contact) => text.includes(contact));
  }, 'a contact message');
  await page.keyboard.up('w');
  await expect(message).toContainText(vi.contactStopMapEnd);
  expect(vi.contactStopMapEnd).toMatch(/^Hết khu vực lái/);
  await expect(page.getByRole('button', { name: 'Đặt lại xe', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
