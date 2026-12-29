import { expect, test, type Page } from '@playwright/test';
import type { Mesh, Scene } from 'three';
import { CONTACT_STOP_KEYS } from '../../src/contact-stop';
import { vi } from '../../src/messages';
import { basement, basementLayout } from '../../src/world/maps/basement';
import { choose, chosen, enterLessonMenu, startFreeDrive } from '../ui-journey';
import type {} from './fixtures/phase-8';
import { openCapture } from './capture-page';
import { renderStats, untilSimulated, waitForFrames, waitForSimulation } from './frames';
import { backUpFreely, driveFreely, openMenuWithPad, TIGHT_LANES, type DrivePace } from './free-drive-driver';
import { ensureGamepadReady, installObservationAndPad, PAUSE_BUTTON, tapPad, useLightGraphics } from './lesson-driver';

test.use({ viewport: { width: 1280, height: 720 } });

/** Starts free drive and returns the set of environment GLB ids requested while it loads. */
async function driveOn(page: Page, id: string): Promise<string[]> {
  const requested = new Set<string>();
  const onRequest = (request: { url(): string }) => {
    const match = /\/assets\/environments\/([^/?]+)\.glb/.exec(request.url());
    if (match) requested.add(match[1]!);
  };
  page.on('request', onRequest);
  const loaded = page.waitForResponse((response) =>
    response.url().includes(`/assets/environments/${id}.glb`) && response.status() === 200);
  await startFreeDrive(page);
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
    await choose(page, 'free-drive-map', id);
    expect(await driveOn(page, id)).toEqual([id]);

    await page.reload();
    await enterLessonMenu(page);
    await expect(chosen(page, 'free-drive-map')).toHaveValue(id);
    expect(await driveOn(page, id)).toEqual([id]);

    await expectWithinDrawBudget(page, id);
    expect(errors).toEqual([]);
  });
}

test('the one-way street loads under its name and stays within 100 main-pass draw calls at the spawn and looking down it from the south end', { tag: '@smoke' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('#free-drive-map').getByRole('radio', { name: 'Đường 1 chiều', exact: true }).check();
  await expect(chosen(page, 'free-drive-map')).toHaveValue('roadside');
  expect(await driveOn(page, 'roadside')).toEqual(['roadside']);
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
  await choose(page, 'free-drive-map', 'park');
  await page.locator('#free-drive-map').getByRole('radio', { name: 'Hầm gửi xe B1', exact: true }).check();
  await expect(chosen(page, 'free-drive-map')).toHaveValue('garage');
  expect(await driveOn(page, 'garage')).toEqual(['garage']);
  // Without traffic; phase-8-assets.spec.ts gates the same places at their busiest.
  await expectWithinDrawBudget(page, 'garage');
  await expectWithinDrawBudget(page, 'garage', 'south-aisle');
  await expectWithinDrawBudget(page, 'garage', 'top-lane');
  expect(errors).toEqual([]);
});

/** Picks a map with nothing moving in it, which makes a drive there repeatable. */
async function pickQuietMap(page: Page, id: string) {
  await choose(page, 'free-drive-map', id);
  for (const id of ['world-cars', 'world-pedestrians']) {
    await page.locator(`label[for="${id}"]`).click();
    await expect(page.locator(`#${id}`)).not.toBeChecked();
  }
}

/** After a contact: `take` accepts the offer to put the car back nearby, and the same drive goes on there (#203). */
async function putBackNearby(page: Page, take: () => Promise<void>) {
  const telemetry = async () =>
    (await page.evaluate(() => window.parkObs.poll({ steering: 0, throttle: 0, brake: 0 }))).telemetry;
  await expect(page.getByRole('button', { name: 'Đặt lại gần đây', exact: true })).toBeFocused();
  const hit = (await telemetry())!;
  const { simulationS } = await renderStats(page);
  await take();
  await expect(page.locator('.pause-dock')).toHaveCount(0);
  await expect.poll(async () => (await telemetry())?.gear).toBe('P');
  const stood = (await telemetry())!;
  expect(stood.parkingBrake).toBe(true);
  expect(stood.totalSpeedMps).toBeLessThan(0.05);
  const [x, , z] = stood.pose.positionM;
  // The last reading before the contact can be a little back, so less than the 5 m of the way itself.
  const backM = Math.hypot(x - hit.pose.positionM[0], z - hit.pose.positionM[2]);
  expect(backM).toBeGreaterThan(3);
  // Both would begin again in a new drive.
  expect(stood.simulationTimeS).toBeGreaterThan(hit.simulationTimeS);
  expect((await renderStats(page)).simulationS).toBeGreaterThanOrEqual(simulationS);
  return { x, z };
}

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
  await driveOn(page, 'garage');
  const blocked = await driveFreely(page, line, 30);
  expect(blocked.paused).toBe('contact');
  await expect(page.locator('#status-message')).toHaveText(vi.contactStop);
  // Nose against the parked car's side of the bay, not some wall or pillar.
  expect(blocked.positionM[0]).toBeGreaterThan(parked.x - 4.5);
  expect(blocked.positionM[0]).toBeLessThan(parked.x - 2);
  // One press of the pad's pause button puts the car back on the way it came; the next one pauses as always.
  const back = await putBackNearby(page, () => tapPad(page, [PAUSE_BUTTON]));
  expect(back.x).toBeLessThan(blocked.positionM[0]!);
  await tapPad(page, [PAUSE_BUTTON]);
  await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  await page.locator('label[for="world-obstacles"]').click();
  await expect(obstacles).not.toBeChecked();
  // Observations count from 0 in each drive, and the pad's listener wants them rising: a fresh page.
  await page.reload();
  await ensureGamepadReady(page);
  await expect(obstacles).not.toBeChecked();
  await driveOn(page, 'garage');
  const free = await driveFreely(page, line, 30);
  expect(free.paused).toBeNull();
  expect(free.positionM[0]).toBeGreaterThan(parked.x + 2);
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

/**
 * The underside, in metres over the lane, of what each mode's own node draws across the car park's way in:
 * the raised arm for free drive, the lowered one for lessons. Null while the scene does not draw it.
 */
function barriersM(page: Page): Promise<{ freeDrive: number | null; lesson: number | null }> {
  return page.evaluate(() => {
    const scenes = (window as unknown as { drawnScenes: Scene[] }).drawnScenes;
    const scene = scenes.findLast((each) => each.getObjectByName('WallsAndCurbs'))!;
    const undersideM = (name: string) => {
      const drawn: Mesh[] = [];
      scene.traverseVisible((node) => { // skips all that is under a hidden node
        if (node.name === name) node.traverseVisible((child) => { if ((child as Mesh).isMesh) drawn.push(child as Mesh); });
      });
      let lowestM: number | null = null;
      for (const mesh of drawn) for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
        const { x, y, z } = mesh.localToWorld(mesh.getVertexPosition(i, mesh.position.clone()));
        // The gateway inside the street front, between the paint on the floor and the deck above.
        if (x > 8 && x < 11.5 && y > 0.3 && y < 2.6 && z > 21.3 && z < 22) lowestM = Math.min(lowestM ?? y, y);
      }
      return lowestM;
    };
    return { freeDrive: undersideM('FreeDriveOnly'), lesson: undersideM('LessonOnly') };
  });
}

test('the car park\'s barrier is up in free drive, down in lesson 7 after it, and up again in the next free drive', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('park-core.progress.v1',
      JSON.stringify({ version: 2, completedStages: [1, 2, 3, 4, 5, 6], lastVehicle: 'sedan' }));
    // Three.js reports every scene it makes to this, its developer tools' hook.
    const tools = new EventTarget(), drawnScenes: unknown[] = [];
    tools.addEventListener('observe', (event) => {
      const { detail } = event as CustomEvent<{ isScene?: boolean }>;
      if (detail.isScene) drawnScenes.push(detail);
    });
    Object.assign(window, { __THREE_DEVTOOLS__: tools, drawnScenes });
  });
  await page.goto('/');
  await enterLessonMenu(page);
  await choose(page, 'free-drive-map', 'carpark');
  // Every drive in the same page, as a learner goes from one to the next.
  const freeDrive = async () => {
    await startFreeDrive(page);
    await expect(page.locator('#simulation')).toBeFocused();
    await waitForFrames(page, 2);
  };
  const backToMenu = async () => {
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: vi.closePreview, exact: true }).click();
    await expect(page.locator('#start-stage')).toBeVisible();
  };
  await freeDrive();
  const expectRaised = async (when: string) => {
    const { freeDrive: raisedM, lesson: loweredM } = await barriersM(page);
    expect(raisedM, `${when}: the raised arm`).toBeGreaterThan(2.2);
    expect(raisedM, `${when}: the raised arm`).toBeLessThan(2.6);
    expect(loweredM, `${when}: the lowered arm`).toBeNull();
  };
  await expectRaised('free drive');
  await backToMenu();

  await page.locator('[data-stage-id="7"]').click();
  await page.getByRole('button', { name: vi.startStage, exact: true }).click();
  await page.getByRole('button', { name: vi.startDriving, exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  await waitForFrames(page, 2);
  const { freeDrive: raisedM, lesson: loweredM } = await barriersM(page);
  expect(loweredM, 'lesson 7 after a free drive: the lowered arm').toBeGreaterThan(0.3);
  expect(loweredM, 'lesson 7 after a free drive: the lowered arm').toBeLessThan(1);
  expect(raisedM, 'lesson 7 after a free drive: the raised arm').toBeNull();
  await backToMenu();

  await freeDrive();
  await expectRaised('a free drive after lesson 7');
  expect(errors).toEqual([]);
});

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
