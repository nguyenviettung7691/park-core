import { expect, test, type Page } from '@playwright/test';
import type { Mesh, Scene } from 'three';
import { vi } from '../../src/messages';
import { basement, basementLayout } from '../../src/world/maps/basement';
import { choose, chosen, enterLessonMenu, leaveDrive, startFreeDrive } from '../ui-journey';
import type {} from './fixtures/phase-8';
import { openCapture } from './capture-page';
import { waitForFrames } from './frames';
import { driveFreely, openMenuWithPad } from './free-drive-driver';
import { ensureGamepadReady, PAUSE_BUTTON, tapPad } from './lesson-driver';
import { driveOn, pickQuietMap, putBackNearby } from './map-drives';

test.use({ viewport: { width: 1280, height: 720 } });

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

  // The menu asks first (#234). There the pause button means "stay", and the next press would go back to the drive.
  const toMenu = page.getByRole('button', { name: 'Quay lại menu', exact: true });
  await toMenu.click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await tapPad(page, [PAUSE_BUTTON]);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(toMenu).toBeFocused();
  await leaveDrive(page, 'Quay lại menu');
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
