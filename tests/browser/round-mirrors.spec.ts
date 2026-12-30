import { expect, test, type Page } from '@playwright/test';
import { Matrix4, Vector3 } from 'three';
import type { EnvironmentId, Vec3Data } from '../../src/contracts';
import { spotShowing } from '../../src/test/round-mirror-spot';
import { mapLayouts } from '../../src/world/maps/index';
import type { Conditions } from '../../src/world/weather/conditions';
import type { ReversingPlan } from './fixtures/reversing-camera';

/*
 * The round mirrors of the maps in the app's own drive (#202): a painted block stands round the corner, out of the
 * driver's sight, and must show in the glass where the law of reflection puts it.
 */

const SIZE = { width: 1920, height: 1080 };
interface Place {
  readonly name: string;
  readonly environmentId: EnvironmentId;
  readonly startAt: NonNullable<ReversingPlan['startAt']>;
  readonly conditions: Conditions;
  /** Which of the map's mirrors, and how far the mouse moves to look at it. */
  readonly mirror: number;
  readonly mouse: readonly [x: number, y: number];
  /** Where the blocks stand, all behind a wall. */
  readonly blocks: readonly Vec3Data[];
}
const PLACES: readonly Place[] = [
  {
    name: 'at the head of the ramp in the car park at noon', environmentId: 'carpark', mirror: 2, mouse: [-60, -20],
    startAt: { x: -15.4, y: 2.8, z: -13.6, yawRad: 0 }, conditions: { timeOfDay: 'noon', weather: 'clear' },
    blocks: [[-5, 2.8, -19.6], [-8, 2.8, -18.6], [0, 2.8, -20]],
  },
  {
    name: 'by the gateway of the basement at night', environmentId: 'garage', mirror: 3, mouse: [0, -20],
    startAt: { x: 14.5, y: 3, z: -29, yawRad: -Math.PI / 2 }, conditions: { timeOfDay: 'night', weather: 'clear' },
    blocks: [[22.4, 3, -36.5], [22.4, 3, -39]],
  },
];
/** A block is this wide and high. */
const BLOCK_M = 1.2;

async function start(page: Page, { environmentId, startAt, conditions, mouse }: Place): Promise<void> {
  await page.goto('/tests/browser/fixtures/reversing-camera.html');
  await page.waitForFunction(() => window.openReversing !== undefined);
  // The event does not bubble, so it is caught on its way to the canvas.
  await page.evaluate(() => document.addEventListener('webglcontextlost',
    () => { document.body.dataset.contextLost = 'true'; }, true));
  await page.evaluate((plan) => window.openReversing!(plan), {
    environmentId, startAt, conditions, vehicleId: 'sedan', startGear: 'P',
    settings: { cameraMode: 'driver', overhead: false, reversingCamera: false },
  } satisfies ReversingPlan);
  await page.evaluate(([x, y]) => {
    window.reversing!.run(0.05);
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: x, movementY: y }));
    window.reversing!.run(1);
  }, mouse);
}

/** Opened once more if the browser drops the first 3D page of a job while software GL compiles its shaders (car-shadows.spec.ts). */
async function open(page: Page, place: Place): Promise<void> {
  await page.setViewportSize(SIZE);
  for (let attempt = 0; ; attempt++) {
    const failure = await start(page, place).then(() => null, (error: unknown) => ({ error }));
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

/** The driver's eye, and where the window shows a place of the world. */
async function driver(page: Page): Promise<{ eye: Vec3Data; toWindow(place: Vector3): { x: number; y: number } }> {
  const { projection, world } = await page.evaluate(() => {
    const camera = window.reversing!.cameras().get('driver-camera')!;
    return { projection: camera.projectionMatrix.toArray(), world: camera.matrixWorld.toArray() };
  });
  const toClip = new Matrix4().fromArray(projection).multiply(new Matrix4().fromArray(world).invert());
  return {
    eye: [world[12]!, world[13]!, world[14]!],
    toWindow(place) {
      const { x, y } = place.clone().applyMatrix4(toClip);
      return { x: (x + 1) / 2 * SIZE.width, y: (1 - y) / 2 * SIZE.height };
    },
  };
}

for (const place of PLACES) {
  test(`shows what is round the corner where a real mirror would, ${place.name}`, async ({ page }) => {
    test.setTimeout(3 * 60_000);
    await open(page, place);
    const mirror = mapLayouts[place.environmentId].roundMirrors![place.mirror]!;
    const { eye, toWindow } = await driver(page);
    const [mx, my, mz] = mirror.at;
    /** A spot of the live glass, which hangs 3 cm before the painted one: 1 across or up is its edge. */
    const onGlass = (across: number, up: number) => {
      const length = Math.hypot(...mirror.look), [nx, nz] = [mirror.look[0] / length, mirror.look[1] / length];
      return toWindow(new Vector3(mx + nx * 0.03, my, mz + nz * 0.03)
        .add(new Vector3(nz * across, up, -nx * across).multiplyScalar(mirror.glassM)));
    };
    const middle = onGlass(0, 0), around = Math.abs(onGlass(0, 1).y - middle.y) + 12;
    const box = { x: Math.round(middle.x - around), y: Math.round(middle.y - around), width: Math.round(2 * around), height: Math.round(2 * around) };

    const found: { block: Vec3Data; off: number[]; size: number[]; expected: number[] }[] = [];
    for (const block of place.blocks) {
      const { startAt } = place, cos = Math.cos(startAt.yawRad), sin = Math.sin(startAt.yawRad);
      const { shown, direct } = await page.evaluate(({ at, view, window: size }) => {
        const drive = window.reversing!, { positionM: [x, , z] } = drive.telemetry().pose;
        const [dx, dz] = [at.x - x, at.z - z];
        drive.blocks([{ rightM: dx * at.cos - dz * at.sin, backM: dx * at.sin + dz * at.cos, widthM: at.size, heightM: at.size }]);
        // The next picture is due after a tenth of a second.
        drive.run(0.3);
        const [inGlass, inAll] = drive.painted([view, { x: 0, y: 0, ...size }]);
        return { shown: inGlass!, direct: inAll! };
      }, { at: { x: block[0], z: block[2], cos, sin, size: BLOCK_M }, view: box, window: SIZE });
      // The mirror alone shows it: all the paint in the window is in the glass.
      expect([direct.left, direct.right, direct.top, direct.bottom]).toEqual([shown.left, shown.right, shown.top, shown.bottom]);

      const corners = [-0.5, 0.5].flatMap((right) => [-0.5, 0.5].flatMap((back) => [0, 1].map((up) => {
        const [r, b] = [right * BLOCK_M, back * BLOCK_M];
        return toWindow(spotShowing(mirror, eye, [block[0] + r * cos + b * sin, block[1] + up * BLOCK_M, block[2] - r * sin + b * cos])!);
      })));
      const xs = corners.map(({ x }) => x), ys = corners.map(({ y }) => y);
      const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      found.push({
        block,
        off: [(shown.left + shown.right - left - right) / 2, (shown.top + shown.bottom - top - bottom) / 2],
        size: [shown.right - shown.left, shown.bottom - shown.top], expected: [right - left, bottom - top],
      });
    }

    // The picture covers the glass to its edge, and nothing beside it: with it and without it, sixteen spots round.
    const ring = (share: number) => Array.from({ length: 16 }, (_, i) =>
      onGlass(share * Math.cos(i * Math.PI / 8), share * Math.sin(i * Math.PI / 8)));
    const spots = [...ring(0.94), ...ring(1.08)];
    const [live, painted] = await page.evaluate((at) => {
      const drive = window.reversing!, shown = drive.colors(at);
      drive.scene().getObjectByName('round-mirrors')!.layers.disableAll();
      return [shown, drive.colors(at)];
    }, spots);
    const changed = spots.map((_, i) => Math.max(...live![i]!.map((value, c) => Math.abs(value - painted![i]![c]!))));
    test.info().annotations.push({ type: 'round mirror', description: JSON.stringify({ middle, around, found, changed: changed.map(Math.round) }) });

    for (const { block, off, size, expected } of found) {
      const where = `block at ${block[0]}, ${block[2]}`;
      expect(Math.hypot(...off), where).toBeLessThan(2);
      // As wide and as high as it should be: not stretched either way.
      size.forEach((value, axis) => expect(Math.abs(value - expected[axis]!), `${where}, size`).toBeLessThan(3));
    }
    expect(changed.slice(0, 16).filter((value) => value > 5).length).toBeGreaterThanOrEqual(12);
    expect(Math.max(...changed.slice(16))).toBeLessThan(3);
  });
}
