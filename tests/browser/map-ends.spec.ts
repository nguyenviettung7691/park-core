import { expect, test } from '@playwright/test';
import { CONTACT_STOP_KEYS } from '../../src/contact-stop';
import { vi } from '../../src/messages';
import { basement, basementLayout } from '../../src/world/maps/basement';
import { choose, enterLessonMenu } from '../ui-journey';
import { untilSimulated, waitForSimulation } from './frames';
import { backUpFreely, driveFreely, openMenuWithPad, TIGHT_LANES, type DrivePace } from './free-drive-driver';
import { installObservationAndPad, useLightGraphics } from './lesson-driver';
import { driveOn, pickQuietMap, putBackNearby } from './map-drives';

test.use({ viewport: { width: 1280, height: 720 } });

test('driving up the ramp and out of the basement stops the drive with the map-end message', async ({ page }) => {
  // About 30 s of driving, bounded in simulated time below; software GL runs it several times slower.
  test.setTimeout(8 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openMenuWithPad(page);
  await pickQuietMap(page, 'garage');
  await driveOn(page, 'garage');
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

// The unseen boundaries of the three outdoor maps, reached as a learner would: straight on at the start,
// round the lanes, down the road, and backing away from the start. The school yard ends at the same
// box as the street beside it. Then the car park's two gateways to the street, over the empty bays across
// from the start: the whole circuit to the way out would take minutes. `end` is where the car's middle must
// have come to, so that no other boundary or an early stop passes.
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
  { id: 'carpark', by: 'the way in', corners: [[-10.3, 4.4], [9.7, 4.4], [9.7, 30]], pace: TIGHT_LANES,
    end: { x: [9, 10.4], z: [18.5, 20] } },
  { id: 'carpark', by: 'the way out', corners: [[-10.3, 4.4], [9.7, 4.4], [9.7, 19.4], [20.3, 19.4], [20.3, 30]],
    pace: TIGHT_LANES, end: { x: [18.5, 21.5], z: [18, 20.5] } },
];
for (const { id, by, corners, pace, end } of mapEnds) {
  test(`leaving the ${id} by ${by} stops the drive with the map-end message`, async ({ page }) => {
    // At most 25 s of driving, bounded in simulated time below; software GL runs it several times slower.
    test.setTimeout(8 * 60_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openMenuWithPad(page);
    await pickQuietMap(page, id);
    await driveOn(page, id);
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
  await driveOn(page, 'park');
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
  await installObservationAndPad(page);
  await page.goto('/');
  await useLightGraphics(page);
  await page.reload();
  await enterLessonMenu(page);
  await choose(page, 'free-drive-map', 'roadside');
  // Straight ahead from the spawn the lane is clear of parked cars; no traffic makes the run repeatable.
  for (const id of ['world-cars', 'world-pedestrians']) {
    await page.locator(`label[for="${id}"]`).click();
    await expect(page.locator(`#${id}`)).not.toBeChecked();
  }
  await driveOn(page, 'roadside');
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
  // The button has the focus, so one key is enough.
  await putBackNearby(page, () => page.keyboard.press('Enter'));
  await expect(message).not.toContainText('Hết khu vực lái');
  expect(errors).toEqual([]);
});
