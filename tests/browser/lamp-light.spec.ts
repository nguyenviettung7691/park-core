import { expect, test, type Page } from '@playwright/test';
import type {} from './fixtures/car-shadows';
import type { ReversingPlan } from './fixtures/reversing-camera';

/*
 * The faint light under the lamps of a map (#200), measured in the app's own drive as the car shadows are: every
 * picture is drawn with the light and without it, and compared.
 */

const VIEWS = ['chase-camera', 'mirror-rear-camera', 'reversing-camera', 'overhead-ground-camera'];
interface LampDrive extends Pick<ReversingPlan, 'environmentId' | 'startAt' | 'conditions'> {
  readonly name: string;
  readonly views: readonly string[];
}
const DRIVES: readonly LampDrive[] = [
  { name: 'under a street lamp in a storm at night', environmentId: 'roadside',
    startAt: { x: -1.45, z: 1.5, yawRad: 0 }, conditions: { timeOfDay: 'night', weather: 'storm' },
    // Not from the seat: a dark cockpit passing over a dark road measures as flicker.
    views: VIEWS },
  // The lamps outside are off, the tubes on: that part of the map's shining mesh has a shader of its own.
  { name: 'between the tubes of the car park at noon', environmentId: 'carpark',
    startAt: { x: 9.7, y: 2.8, z: 0, yawRad: 0 }, conditions: { timeOfDay: 'noon', weather: 'clear' },
    views: [...VIEWS, 'driver-camera'] },
];

async function start(page: Page, plan: Omit<ReversingPlan, 'vehicleId'>): Promise<void> {
  await page.goto('/tests/browser/fixtures/car-shadows.html');
  await page.waitForFunction(() => window.carShadows !== undefined && window.openReversing !== undefined);
  // The event does not bubble, so it is caught on its way to the canvas.
  await page.evaluate(() => document.addEventListener('webglcontextlost',
    () => { document.body.dataset.contextLost = 'true'; }, true));
  await page.evaluate((plan) => window.openReversing!(plan), { ...plan, vehicleId: 'sedan' } satisfies ReversingPlan);
  await page.evaluate(() => {
    const drive = window.reversing!;
    drive.run(0.4);
    drive.settings({ cameraMode: 'chase' });
    drive.run(0.2);
  });
}

/** Opened once more when the browser lost its WebGL context, as in car-shadows.spec.ts. */
async function open(page: Page, plan: Omit<ReversingPlan, 'vehicleId'>): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const failure = await start(page, plan).then(() => null, (error: unknown) => ({ error }));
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

for (const { name, views, ...plan } of DRIVES) {
  test(`the light ${name} shows in every view without flicker, for one draw call`, async ({ page }) => {
    test.setTimeout(4 * 60_000);
    const errors: string[] = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    // No traffic: whatever changes between two pictures is not a car passing by.
    await open(page, { ...plan, worldElements: { cars: false, pedestrians: false, obstacles: true } });
    const { light, with_, without } = await page.evaluate((views) => {
      const { measureShade, countDrawCalls } = window.carShadows!;
      return {
        light: measureShade(views, { between: 'nudges', of: 'lamp-light' }),
        with_: countDrawCalls(true, 'lamp-light'), without: countDrawCalls(false, 'lamp-light'),
      };
    }, views);
    test.info().annotations.push({ type: 'lamp-light', description: JSON.stringify({ light, with_ }) });
    views.forEach((camera, i) => {
      expect.soft(light[i]!.shaded, `${camera} shows it`).toBeGreaterThan(200);
      // A pixel that is no number would make this no number either.
      expect.soft(light[i]!.share, `${camera} has numbers in all its pixels`).toBeGreaterThan(0);
      // An edge can cross a pixel there and back.
      expect.soft(light[i]!.flickering, camera).toBeLessThanOrEqual(2);
      // The drive is in chase view when its draw calls are counted.
      if (camera !== 'driver-camera') expect.soft(with_[camera]! - without[camera]!, `draw calls in ${camera}`).toBe(1);
    });
    expect(errors).toEqual([]);
  });
}
