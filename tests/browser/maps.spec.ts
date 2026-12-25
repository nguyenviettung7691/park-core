import { expect, test, type Page } from '@playwright/test';
import { CONTACT_STOP_KEYS } from '../../src/contact-stop';
import { vi } from '../../src/messages';
import { basement, basementLayout } from '../../src/world/maps/basement';
import { enterLessonMenu } from '../ui-journey';
import type {} from './fixtures/phase-8';
import { openCapture } from './capture-page';
import { untilSimulated, waitForSimulation } from './frames';
import { driveFreely, openMenuWithPad } from './free-drive-driver';
import { ensureGamepadReady, useLightGraphics } from './lesson-driver';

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

test('the basement loads under its name and stays within 100 main-pass draw calls at the spawn, in the south aisle and on the top lane', { tag: '@smoke' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await enterLessonMenu(page);
  // From another map, so that the pick itself is what loads the basement.
  await page.locator('#free-drive-map').selectOption('park');
  await page.locator('#free-drive-map').selectOption({ label: 'Hầm gửi xe B1' });
  await expect(page.locator('#free-drive-map')).toHaveValue('garage');
  expect(await startFreeDrive(page, 'garage')).toEqual(['garage']);
  // Without traffic; phase-8-assets.spec.ts gates the same places at their busiest.
  await expectWithinDrawBudget(page, 'garage');
  await expectWithinDrawBudget(page, 'garage', 'south-aisle');
  await expectWithinDrawBudget(page, 'garage', 'top-lane');
  expect(errors).toEqual([]);
});

/** Picks the basement with nothing moving in it, which makes a drive there repeatable. */
async function pickQuietBasement(page: Page) {
  await page.locator('#free-drive-map').selectOption('garage');
  for (const id of ['world-cars', 'world-pedestrians']) {
    await page.locator(`label[for="${id}"]`).click();
    await expect(page.locator(`#${id}`)).not.toBeChecked();
  }
}

test('driving up the ramp and out of the basement stops the drive with the map-end message', async ({ page }) => {
  // About 30 s of driving, bounded in simulated time below; software GL runs it several times slower.
  test.setTimeout(8 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openMenuWithPad(page);
  await pickQuietBasement(page);
  await startFreeDrive(page, 'garage');
  const { westLineX, southLineZ, upLineX, topY, endZ } = basement;
  const { x, z } = basementLayout.spawn;
  // Out of the starting bay, back to the south aisle, up the ramp and straight on through the gateway.
  const end = await driveFreely(page,
    [[x, z], [westLineX, z], [westLineX, southLineZ], [upLineX, southLineZ], [upLineX, endZ - 5]], 60);
  expect(end.paused).toBe('contact');
  await expect(page.locator('#status-message')).toHaveText(vi.contactStopMapEnd);
  expect(vi.contactStopMapEnd).toMatch(/^Hết khu vực lái/);
  // At street level, with the nose at the boundary.
  expect(end.positionM[1]).toBeGreaterThan(topY);
  expect(end.positionM[2]).toBeLessThan(endZ + 3);
  await expect(page.getByRole('button', { name: 'Đặt lại xe', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the obstacles switch takes the basement\'s parked cars out of the way', async ({ page }) => {
  // Two drives of about 10 s, bounded in simulated time below.
  test.setTimeout(8 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openMenuWithPad(page);
  await pickQuietBasement(page);
  // Out of the starting bay, round the pillar and through a row of bays with one parked car in it.
  const parked = basementLayout.props.find(({ kind, x, z }) => kind === 'parked-car' && x === 6.4 && z === 4.6)!;
  const { x, z } = basementLayout.spawn;
  const line = [[x, z], [-15.5, z], [-11.4, parked.z], [12, parked.z]] as const;
  const obstacles = page.locator('#world-obstacles');
  await expect(obstacles).toBeEnabled();
  await expect(obstacles).toBeChecked();
  await startFreeDrive(page, 'garage');
  const blocked = await driveFreely(page, line, 30);
  expect(blocked.paused).toBe('contact');
  await expect(page.locator('#status-message')).toHaveText(vi.contactStop);
  // Nose against the parked car's side of the bay, not some wall or pillar.
  expect(blocked.positionM[0]).toBeGreaterThan(parked.x - 4.5);
  expect(blocked.positionM[0]).toBeLessThan(parked.x - 2);

  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  await page.locator('label[for="world-obstacles"]').click();
  await expect(obstacles).not.toBeChecked();
  // Observations count from 0 in each drive, and the pad's listener wants them rising: a fresh page.
  await page.reload();
  await ensureGamepadReady(page);
  await expect(obstacles).not.toBeChecked();
  await startFreeDrive(page, 'garage');
  const free = await driveFreely(page, line, 30);
  expect(free.paused).toBeNull();
  expect(free.positionM[0]).toBeGreaterThan(parked.x + 2);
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
