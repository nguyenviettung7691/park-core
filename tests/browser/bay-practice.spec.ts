import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { choose, enterLessonMenu, startFreeDrive } from '../ui-journey';
import type { ReversingPlan } from './fixtures/reversing-camera';
import { untilSimulated, WALL_MS_PER_SIMULATED_S } from './frames';
import { installObservationAndPad, useLightGraphics, type ObservationSnapshot } from './lesson-driver';

/* Practising in a bay in free drive (#204): that the violet bay is on the screen, and one whole practice in the app. */

const PLAN: ReversingPlan = {
  environmentId: 'carpark', vehicleId: 'sedan', conditions: { timeOfDay: 'night', weather: 'storm' }, startGear: 'P',
  // On the roof, where the main view has the most to draw. A bay is ahead on the right.
  startAt: { x: 9.7, y: 5.6, z: 0, yawRad: Math.PI }, worldElements: { cars: false, pedestrians: false, obstacles: true },
};

/** Opened once more when the browser lost its WebGL context, as in car-shadows.spec.ts. */
async function open(page: Page): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    await page.goto('/tests/browser/fixtures/reversing-camera.html');
    await page.waitForFunction(() => window.openReversing !== undefined);
    // The event does not bubble, so it is caught on its way to the canvas.
    await page.evaluate(() => document.addEventListener('webglcontextlost',
      () => { document.body.dataset.contextLost = 'true'; }, true));
    const failure = await page.evaluate(async (plan) => {
      await window.openReversing!(plan);
      window.reversing!.settings({ cameraMode: 'chase' });
      window.reversing!.run(0.4);
    }, PLAN).then(() => null, (error: unknown) => ({ error }));
    if (await page.evaluate(() => document.body.dataset.contextLost === 'true') && attempt === 0) continue;
    if (failure) throw failure.error;
    return;
  }
}

test('the marked bay is violet in the main view and in the 360° picture, for one draw call in each', async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await open(page);
  const { before, marked, after, colours, stopped } = await page.evaluate(() => {
    const drive = window.reversing!;
    const press = () => { drive.act({ type: 'acknowledge-step' }); drive.run(0.1); };
    const target = drive.scene().getObjectByName('practice-target')!;
    const { clientWidth: width, clientHeight: height } = document.querySelector('canvas')!;
    /** Where the main view shows the middle of the bay, in page pixels, or null when it is not in the picture. */
    const spot = () => {
      const { x, y, z } = target.position.clone().project(drive.cameras().get('chase-camera')!);
      return Math.abs(x) < 0.7 && Math.abs(y) < 0.7 && z < 1 ? { x: (x + 1) / 2 * width, y: (1 - y) / 2 * height } : null;
    };
    const before = drive.run(0.3);
    let at = null;
    for (let i = 0; i < 6 && !at; i++) { press(); at = spot(); }
    if (!at) throw new Error('No bay in front of the car');
    const marked = drive.run(0.3);
    const [violet] = drive.colors([at]);
    // Past the last bay, none is marked.
    for (let i = 0; i < 6 && target.visible; i++) press();
    const after = drive.run(0.3);
    const [plain] = drive.colors([at]);
    return { before, marked, after, colours: { violet: violet!, plain: plain! }, stopped: drive.stopped() };
  });
  test.info().annotations.push({ type: 'bay-practice', description: JSON.stringify({ before, marked, colours }) });
  expect(stopped).toBeNull();
  for (const camera of ['chase-camera', 'overhead-ground-camera']) {
    expect.soft(marked[camera]! - before[camera]!, camera).toBe(1);
    expect.soft(after[camera], camera).toBe(before[camera]);
  }
  // Violet has little green: the floor there loses it, against red and blue.
  const greenness = ([red, green, blue]: readonly number[]) => green! - (red! + blue!) / 2;
  expect(greenness(colours.violet)).toBeLessThan(greenness(colours.plain) - 25);
});

test('a learner marks a bay, backs into it, reads the recap once and drives on', async ({ page }) => {
  test.setTimeout(6 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installObservationAndPad(page);
  await page.goto('/');
  await enterLessonMenu(page);
  await useLightGraphics(page);
  await page.reload();
  await enterLessonMenu(page);
  await choose(page, 'free-drive-map', 'garage');
  for (const id of ['world-cars', 'world-pedestrians']) {
    if (await page.locator(`#${id}`).isChecked()) await page.locator(`label[for="${id}"]`).click();
  }
  const saved = await page.evaluate(() => localStorage.getItem('park-core.progress.v1'));
  await startFreeDrive(page);

  const look = (): Promise<ObservationSnapshot> =>
    page.evaluate(() => window.parkObs.poll({ steering: 0, throttle: 0, brake: 0 }));
  /** Reads the car until `met`, for at most this many simulated seconds. */
  const until = async (what: string, seconds: number, met: (x: number, snapshot: ObservationSnapshot) => boolean) => {
    const giveUp = Date.now() + seconds * WALL_MS_PER_SIMULATED_S;
    for (;;) {
      const snapshot = await look();
      if (snapshot.telemetry && met(snapshot.telemetry.pose.positionM[0], snapshot)) return;
      if (snapshot.paused || Date.now() > giveUp) throw new Error(`${snapshot.paused ?? 'too late'} before ${what}`);
    }
  };
  const shift = async (keys: readonly string[], gear: string) => {
    for (const key of keys) {
      const before = JSON.stringify((await look()).telemetry?.shifter);
      await page.keyboard.press(key);
      await until(`gear move ${key}`, 5, (_, { telemetry }) => JSON.stringify(telemetry!.shifter) !== before);
    }
    await until(gear, 5, (_, { telemetry }) => telemetry!.gear === gear);
  };
  /** After braking it rocks on its springs first, so one still moment is not enough. */
  const stands = async () => {
    let since: number | null = null;
    await until('the car stands', 10, (_, { telemetry }) => {
      since = telemetry!.totalSpeedMps < 0.02 ? since ?? telemetry!.simulationTimeS : null;
      return since !== null && telemetry!.simulationTimeS - since > 0.5;
    });
  };
  const card = page.locator('#lesson-strip');
  const says = (text: string, seconds = 3) =>
    untilSimulated(page, seconds, async () => (await card.textContent())!.includes(text), `"${text}" on the card`);

  await says(vi.previewBadge);
  // Straight out of the bay it starts in. The car creeps in gear with the brake let go.
  await page.keyboard.down('KeyS');
  await until('the brake', 5, (_, { telemetry }) => telemetry!.brake > 0.9);
  await shift(['ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft'], 'D');
  await page.keyboard.press('Space');
  await page.keyboard.up('KeyS');
  await until('the way out', 40, (x) => x > -13.4);
  await page.keyboard.down('KeyS');
  await stands();

  // The bay straight behind the car is offered last.
  await says('để chọn một ô trống gần đây');
  for (let number = 1; number === 1 || !(await card.textContent())!.includes(`${vi.baySideRear}, `); number++) {
    await page.keyboard.press('KeyF');
    await says(`${vi.bayTitle} · ${number} / `);
  }
  await shift(['ArrowRight', 'ArrowUp', 'ArrowUp', 'ArrowLeft'], 'R');
  await page.keyboard.up('KeyS');
  await until('the way in', 40, (x) => x < -17.8);
  await page.keyboard.down('KeyS');
  await stands();
  await says(vi.bayInside);
  await says(vi.checkItemGearP);
  await shift(['ArrowRight', 'ArrowUp', 'ArrowLeft'], 'P');
  await page.keyboard.press('Space');
  await page.keyboard.press('KeyI');

  const recap = page.locator('.recap-popup');
  const title = recap.getByRole('heading', { name: vi.bayParkedTitle });
  await untilSimulated(page, 4, () => title.isVisible(), 'the recap');
  await page.keyboard.up('KeyS');
  await expect(recap).toContainText(vi.bayParkedNote);
  await expect(recap.locator('dt')).toHaveCount(7);
  await expect(page.getByRole('button', { name: vi.bayDriveOn, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(recap).toHaveCount(0);
  await until('the drive going on', 5, (x, { telemetry }) => x < -17 && telemetry!.gear === 'P' && !telemetry!.ignition);
  await says(vi.previewBadge);
  // Free drive has no lesson: nothing is unlocked or kept.
  expect((await look()).outcome).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('park-core.progress.v1'))).toBe(saved);
  expect(errors).toEqual([]);
});
