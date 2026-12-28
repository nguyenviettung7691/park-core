import { expect, test, type Page } from '@playwright/test';
import type { Conditions } from '../../src/world/weather/conditions';
import type {} from './fixtures/car-shadows';
import type { ReversingPlan } from './fixtures/reversing-camera';

/*
 * The soft dark patch on the ground under every car (#173), measured in the app's own drive: every picture is
 * drawn with the patches and without them, and compared.
 */

const NOON: Conditions = { timeOfDay: 'noon', weather: 'clear' };
/** Parked cars, but no traffic: whatever changes between two pictures is not a car passing by. */
const STILL = { cars: false, pedestrians: false, obstacles: true };
type Place = Pick<ReversingPlan, 'environmentId' | 'startAt'>;
/** Turned a little across the painted lines of a free bay, between two parked cars. */
const BAY: Place = { environmentId: 'roadside', startAt: { x: 2.5, z: 2.6, yawRad: 0.3 } };
const ZEBRA: Place = { environmentId: 'two-way', startAt: { x: 17, z: 0, yawRad: -Math.PI / 2 } };
const RAMP: Place = { environmentId: 'garage', startAt: { x: 22.9, y: 1.5, z: -12, yawRad: Math.PI } };
const RAMP_FOOT: Place = { environmentId: 'garage', startAt: { x: 22.9, y: 0.15, z: -1.2, yawRad: Math.PI } };

async function start(page: Page, place: Place, conditions: Conditions): Promise<void> {
  await page.goto('/tests/browser/fixtures/car-shadows.html');
  await page.waitForFunction(() => window.carShadows !== undefined && window.openReversing !== undefined);
  // The event does not bubble, so it is caught on its way to the canvas.
  await page.evaluate(() => document.addEventListener('webglcontextlost',
    () => { document.body.dataset.contextLost = 'true'; }, true));
  // The path estimate lies on the ground too.
  await page.evaluate((plan) => window.openReversing!(plan), {
    ...place, conditions, vehicleId: 'sedan', worldElements: STILL, settings: { trajectory: true },
  } satisfies ReversingPlan);
  await page.evaluate(() => {
    const drive = window.reversing!;
    drive.run(0.4);
    drive.settings({ cameraMode: 'chase' });
    drive.run(0.2);
  });
}

/**
 * The first drive a job opens can lose its WebGL context while software GL compiles the shaders
 * (capture-page.ts). That is the browser, not the shadows, so it is opened once more; a second loss fails.
 */
async function open(page: Page, place: Place, conditions = NOON): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const failure = await start(page, place, conditions).then(() => null, (error: unknown) => ({ error }));
    const { lost, stopped } = await page.evaluate(() => ({
      lost: document.body.dataset.contextLost === 'true', stopped: window.reversing?.stopped() ?? null,
    }));
    if (lost && attempt === 0) {
      test.info().annotations.push({ type: 'webgl-context-lost', description: place.environmentId });
      continue;
    }
    if (failure) throw failure.error;
    expect(stopped).toBeNull();
    return;
  }
}

for (const { name, place, conditions, views, sloping } of [
  { name: 'across painted lines', place: BAY, conditions: NOON,
    views: ['driver-camera', 'mirror-left-camera', 'reversing-camera', 'overhead-ground-camera', 'chase-camera'] },
  { name: 'on a zebra crossing', place: ZEBRA, conditions: NOON,
    views: ['mirror-rear-camera', 'mirror-right-camera', 'reversing-camera', 'overhead-ground-camera', 'chase-camera'] },
  { name: 'on a ramp', place: RAMP, conditions: NOON, sloping: true,
    views: ['reversing-camera', 'overhead-ground-camera', 'chase-camera'] },
  { name: 'at the foot of a ramp', place: RAMP_FOOT, conditions: NOON, sloping: true,
    views: ['reversing-camera', 'overhead-ground-camera', 'chase-camera'] },
  { name: 'on a wet road', place: BAY, conditions: { timeOfDay: 'noon', weather: 'storm' } as const,
    views: ['driver-camera', 'mirror-left-camera', 'reversing-camera', 'overhead-ground-camera', 'chase-camera'] },
]) {
  test(`the shadow under a car shows ${name} in every view, and never flickers`, async ({ page }) => {
    test.setTimeout(4 * 60_000);
    await open(page, place, conditions);
    const [nudged, drawnOn, onTheFloor] = await page.evaluate(({ cameras, floor }) => {
      const { measureShade } = window.carShadows!;
      return [
        measureShade(cameras, { between: 'nudges' }), measureShade(cameras, { between: 'frames' }),
        floor ? measureShade(cameras, { between: 'nudges', raiseM: -0.035 }) : [],
      ] as const;
    }, { cameras: views, floor: sloping ?? false });
    test.info().annotations.push({ type: 'car-shadows', description: JSON.stringify({ views, nudged, drawnOn, onTheFloor }) });
    views.forEach((camera, i) => {
      expect.soft(nudged[i]!.shaded, `${camera} shows it`).toBeGreaterThan(200);
      // An edge can cross a pixel there and back.
      expect.soft(nudged[i]!.flickering, `${camera}, nudged`).toBeLessThanOrEqual(2);
      expect.soft(drawnOn[i]!.flickering, `${camera}, standing still`).toBeLessThanOrEqual(2);
    });
    // Lying on the floor itself, 3.5 cm lower, it does flicker: the measurement works. Not checked on level
    // ground, where software GL draws two surfaces at one height without a fight.
    for (const { flickering } of onTheFloor) expect.soft(flickering).toBeGreaterThan(100);
  });
}

test('the shadows under all cars take one draw call in each view', async ({ page }) => {
  await open(page, BAY);
  const [with_, without] = await page.evaluate(() =>
    [window.carShadows!.countDrawCalls(true), window.carShadows!.countDrawCalls(false)] as const);
  for (const camera of ['chase-camera', 'mirror-rear-camera', 'mirror-left-camera', 'mirror-right-camera',
    'reversing-camera', 'overhead-ground-camera']) expect(with_[camera]! - without[camera]!, camera).toBe(1);
});

test('the shadow under a car is fainter at night, in fog and in rain', async ({ page }) => {
  test.setTimeout(4 * 60_000);
  const share = async (conditions: Conditions) => {
    await open(page, BAY, conditions);
    return page.evaluate(() => window.carShadows!.measureShade(['reversing-camera'], { between: 'nudges' })[0]!.share);
  };
  const day = await share(NOON);
  expect(day).toBeGreaterThan(0.01);
  for (const conditions of [
    { timeOfDay: 'night', weather: 'clear' }, { timeOfDay: 'noon', weather: 'fog' },
    { timeOfDay: 'noon', weather: 'heavy-rain' },
  ] as const) {
    const fainter = await share(conditions);
    expect(fainter, JSON.stringify(conditions)).toBeGreaterThan(0);
    expect(fainter, JSON.stringify(conditions)).toBeLessThan(day * 0.85);
  }
});

// Last in the file: a second page has no third try, so these must not be the job's first. The two moments fail
// differently: before the pointer lock the drive does not start, after it the drive only says it has stopped.
for (const when of ['while the drive starts', 'once the drive runs'] as const) {
  test(`a WebGL context lost ${when} is opened once more`, async ({ page }) => {
    test.setTimeout(4 * 60_000);
    // The first page loses its context, as a GPU process reset does.
    await page.addInitScript((starting) => {
      if (sessionStorage.getItem('lost-once')) return;
      sessionStorage.setItem('lost-once', '1');
      const lose = (canvas: HTMLCanvasElement) => new Promise<void>((lost) => {
        canvas.addEventListener('webglcontextlost', () => lost(), { once: true });
        canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
      });
      // By then the fixture has its openReversing, and the development server its stand-in lock.
      addEventListener('DOMContentLoaded', () => {
        if (starting) {
          const lock = Element.prototype.requestPointerLock;
          Element.prototype.requestPointerLock = async function (this: HTMLCanvasElement) {
            await lose(this);
            return lock.call(this);
          };
          return;
        }
        const open = window.openReversing!;
        window.openReversing = async (plan) => {
          await open(plan);
          await lose(document.querySelector('canvas')!);
        };
      });
    }, when === 'while the drive starts');
    await open(page, BAY);
    expect(test.info().annotations.map((note) => note.type)).toContain('webgl-context-lost');
  });
}
