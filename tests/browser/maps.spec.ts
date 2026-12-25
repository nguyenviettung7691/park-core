import { expect, test, type Page } from '@playwright/test';
import { CONTACT_STOP_KEYS } from '../../src/contact-stop';
import { vi } from '../../src/messages';
import { basement, basementLayout } from '../../src/world/maps/basement';
import { enterLessonMenu } from '../ui-journey';
import type {} from './fixtures/phase-8';
import { openCapture } from './capture-page';
import { untilSimulated, waitForSimulation } from './frames';
import { backUpFreely, driveFreely, openMenuWithPad, TIGHT_LANES, type DrivePace } from './free-drive-driver';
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

/** Picks a map with nothing moving in it, which makes a drive there repeatable. */
async function pickQuietMap(page: Page, id: string) {
  await page.locator('#free-drive-map').selectOption(id);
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
  await pickQuietMap(page, 'garage');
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
  await pickQuietMap(page, 'garage');
  // Out of the starting bay, round the pillar and through a row of bays with one parked car in it.
  const parked = basementLayout.props.find(({ kind, x, z }) => kind === 'parked-car' && x === 6.4 && z === 4.6)!;
  const { x, z } = basementLayout.spawn;
  // It ends well short of the pillar beyond, as a slow runner sees the end late.
  const line = [[x, z], [-15.5, z], [-11.4, parked.z], [10, parked.z]] as const;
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

// The unseen boundaries of the three outdoor maps, reached as a learner would: straight on at the start,
// round the lanes, down the road, and backing away from the start. The school yard ends at the same
// box as the street beside it. `end` is where the car's middle must have come to, so that no other
// boundary or an early stop passes.
const mapEnds: readonly {
  readonly id: string; readonly by: string; readonly corners?: readonly (readonly [number, number])[]; readonly pace?: DrivePace;
  readonly end: { readonly x: readonly [number, number]; readonly z: readonly [number, number] };
}[] = [
  { id: 'alley', by: 'the gateway ahead of the start', corners: [[-12.35, 16], [-12.35, 4], [-12, 0], [-12, -14]], pace: TIGHT_LANES,
    end: { x: [-13, -11], z: [-9, -5.5] } },
  { id: 'alley', by: 'the gateway at the end of the lanes',
    // Wide round both corners, where the houses stand back for it, and mid-lane between them until the bay.
    corners: [[-12.35, 16], [-12.35, 4.3], [-12.7, 2.8], [-12.7, -2.7], [-4.7, -2.05], [2.2, -2.05], [6.4, -1.15],
      [12.4, -1.15], [12.4, -24]], pace: TIGHT_LANES,
    end: { x: [11.4, 13.2], z: [-18.8, -15.5] } },
  { id: 'two-way', by: 'the far end of the road',
    // Well out round the parked cars, then back into the lane.
    corners: [[-24, 1.5], [-19, 1.5], [-14, -0.8], [18, -0.8], [23, 1], [34, 1]], end: { x: [25.5, 29], z: [0.5, 2.5] } },
  { id: 'two-way', by: 'the road behind the start, backwards', end: { x: [-29, -25.5], z: [1, 2] } },
  { id: 'park', by: 'the far end of the road', corners: [[-25, 1.25], [34, 1.25]], end: { x: [25.5, 29], z: [0.5, 2] } },
  { id: 'park', by: 'the road behind the start, backwards', end: { x: [-29, -25.5], z: [0.7, 1.8] } },
];
for (const { id, by, corners, pace, end } of mapEnds) {
  test(`leaving the ${id} by ${by} stops the drive with the map-end message`, async ({ page }) => {
    // At most 25 s of driving, bounded in simulated time below; software GL runs it several times slower.
    test.setTimeout(8 * 60_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openMenuWithPad(page);
    await pickQuietMap(page, id);
    await startFreeDrive(page, id);
    const { paused, positionM: [x, , z] } = corners ? await driveFreely(page, corners, 40, pace)
      : await backUpFreely(page, 15);
    expect(paused).toBe('contact');
    await expect(page.locator('#status-message'), `stopped at ${x}, ${z}`).toHaveText(vi.contactStopMapEnd);
    expect(vi.contactStopMapEnd).toMatch(/^Hết khu vực lái/);
    for (const [at, [from, to]] of [[x, end.x], [z, end.z]] as const) {
      expect(at).toBeGreaterThan(from);
      expect(at).toBeLessThan(to);
    }
    await expect(page.getByRole('button', { name: 'Đặt lại xe', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('driving over the park\'s grass to its edge stops the drive there', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openMenuWithPad(page);
  await pickQuietMap(page, 'park');
  await startFreeDrive(page, 'park');
  // Off the road over the lay-by, then up the open grass beside the footpath to the northern hedge: nothing
  // stands close to the way there, so late readings on a slow runner cannot swing the car into anything.
  const { paused, positionM: [x, , z] } = await driveFreely(page, [[-25, 1.25], [1.5, 1.25], [1.5, 24]], 40);
  expect(paused).toBe('contact');
  await expect(page.locator('#status-message')).toHaveText(vi.contactStop);
  // Nose against the hedge (its near side is at z = 19), past every tree beside the way.
  expect(x).toBeGreaterThan(0.5);
  expect(x).toBeLessThan(2.5);
  expect(z).toBeGreaterThan(16);
  expect(z).toBeLessThan(17.5);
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
