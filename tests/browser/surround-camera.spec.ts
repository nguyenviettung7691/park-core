import { expect, test, type Page } from '@playwright/test';
import type { Block, Box, ReversingPlan } from './fixtures/reversing-camera';

/*
 * The 360° camera (#165), measured in the picture the app draws: painted blocks stand round the car,
 * on the same page as the reversing camera's poles.
 */

const CARS = ['sedan', 'cuv'] as const;
type Car = typeof CARS[number];
/** Of the body, from its middle: the bumpers are drawn a little further in, or out. */
const BODY_M = { sedan: { side: 0.9, front: 2.33, rear: 2.485 }, cuv: { side: 0.9, front: 2.2, rear: 2.404 } } as const;
/** The picture shows this far to every side. */
const REACH_M = 5;
/** What the issue asks for. The picture is 300 pixels wide here: a pixel is 3.3 cm. */
const GROUND_LIMIT_M = 0.05;
const NOON = { timeOfDay: 'noon', weather: 'clear' } as const;

type Place = Omit<ReversingPlan, 'vehicleId'>;
/** In the middle of the one-way street, along it: flat and empty all round. */
const OPEN: Place = { environmentId: 'roadside', conditions: NOON, startAt: { x: 0, z: 0, yawRad: 0 } };
/** Half way up the 1:8 ramp of the car park, between its walls. */
const RAMP: Place = { environmentId: 'carpark', conditions: NOON, startAt: { x: -15.45, y: 1.4, z: 0, yawRad: 0 } };

async function open(page: Page, plan: ReversingPlan): Promise<Box> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/tests/browser/fixtures/reversing-camera.html');
  await page.waitForFunction(() => window.openReversing !== undefined);
  await page.evaluate((p) => window.openReversing!(p), {
    // From outside, where the picture is over the main view.
    ...plan, settings: { cameraMode: 'chase' as const, reversingCamera: false, ...plan.settings },
  });
  await page.evaluate(() => window.reversing!.run(0.5));
  expect(await page.evaluate(() => window.reversing!.stopped())).toBeNull();
  return page.locator('#overhead-frame').evaluate((node: HTMLElement) => ({
    x: node.offsetLeft + node.clientLeft, y: node.offsetTop + node.clientTop,
    width: node.clientWidth, height: node.clientHeight,
  }));
}

/** From metres right of and behind the middle of the car to page pixels, on an exact plan. */
const onPlan = (picture: Box, rightM: number, backM: number) => ({
  x: picture.x + (rightM + REACH_M) / (2 * REACH_M) * picture.width,
  y: picture.y + (backM + REACH_M) / (2 * REACH_M) * picture.height,
});

/** Spots at this distance from the car, all round it. */
function ring(car: Car, distanceM: number): { rightM: number; backM: number }[] {
  const { side, front, rear } = BODY_M[car];
  const x = side + distanceM, ahead = -front - distanceM, behind = rear + distanceM;
  return [
    ...[-x, -x / 2, 0, x / 2, x].flatMap((rightM) => [{ rightM, backM: ahead }, { rightM, backM: behind }]),
    ...[0.2, 0.4, 0.6, 0.8].flatMap((part) => [-x, x].map((rightM) => ({ rightM, backM: ahead + part * (behind - ahead) }))),
  ];
}

/** How far each mark on the ground shows from its true place, the worst first. */
async function groundErrors(page: Page, picture: Box, car: Car, heightM: number, distancesM = [0.3, 1, 1.9]) {
  // All at once: no two are nearer than 0.6 m, and a box reaches 0.25 m to each side of its own.
  const spots = distancesM.flatMap((distanceM) => ring(car, distanceM));
  const blocks: Block[] = spots.map((spot) => ({ ...spot, widthM: 0.14, heightM }));
  const around = 0.25 / (2 * REACH_M) * picture.width;
  const boxes = spots.map(({ rightM, backM }) => {
    const { x, y } = onPlan(picture, rightM, backM);
    return { x: Math.round(x - around), y: Math.round(y - around), width: Math.round(2 * around), height: Math.round(2 * around) };
  });
  const shown = await page.evaluate(([marks, where]) => {
    window.reversing!.blocks(marks);
    // Every part of the picture is drawn again by then.
    window.reversing!.run(0.2);
    return window.reversing!.painted(where);
  }, [blocks, boxes] as const);
  const found = shown.map(({ x, y }, i) => {
    const { rightM, backM } = spots[i]!, plan = onPlan(picture, rightM, backM);
    return { rightM, backM, offM: Math.hypot(x - plan.x, y - plan.y) / picture.width * 2 * REACH_M };
  });
  // A mark that does not show counts as the worst.
  return found.sort((a, b) => (Number.isNaN(b.offM) ? Infinity : b.offM) - (Number.isNaN(a.offM) ? Infinity : a.offM));
}

for (const car of CARS) {
  for (const quality of ['high', 'low'] as const) {
    test(`shows lines on the ground within 2 m of the ${car} in their true place, at ${quality} quality`, async ({ page }) => {
      const picture = await open(page, { ...OPEN, vehicleId: car, settings: { overheadQuality: quality } });
      // From the thickest paint on this road to the thickest thing that counts as ground.
      for (const heightM of [0.022, 0.045]) {
        const errors = await groundErrors(page, picture, car, heightM);
        test.info().annotations.push({ type: `ground ${heightM} m`, description: JSON.stringify(errors.slice(0, 3)) });
        expect(errors[0]!.offM, JSON.stringify(errors[0])).toBeLessThan(GROUND_LIMIT_M);
      }
    });
  }

  test(`makes a post on each side of the ${car} lean away from it, as real cameras do`, async ({ page }) => {
    const picture = await open(page, { ...OPEN, vehicleId: car });
    // Worked out here from where such cameras sit, and nothing of the app's: metres right of and behind the
    // middle of the car, and up.
    const mirror = { sedan: [0.96, -1.45, 0.88], cuv: [0.965, -1.33, 1.03] }[car] as [number, number, number];
    const cameras = {
      front: [0, { sedan: -2.37, cuv: -2.245 }[car], 0.65], rear: [0, { sedan: 2.43, cuv: 2.305 }[car], 0.8],
      left: [-mirror[0], mirror[1], mirror[2]], right: mirror,
    } as const;
    const heightM = 0.3;
    // Where each stands, and the corners of the part of the picture that is its own.
    const posts = [
      ['front', 0.2, -3.6, [-1.5, -5], [1.5, -2.7]], ['rear', -0.2, 3.6, [-1.5, 2.8], [1.5, 5]],
      ['left', -2, 0.3, [-5, -2.5], [-1.2, 2.5]], ['right', 2, 0.3, [1.2, -2.5], [5, 2.5]],
    ] as const;
    const shown = await page.evaluate(([blocks, boxes]) => {
      window.reversing!.blocks(blocks);
      window.reversing!.run(0.2);
      return window.reversing!.painted(boxes);
    }, [
      posts.map(([, rightM, backM]) => ({ rightM, backM, widthM: 0.08, heightM })),
      posts.map(([, , , from, to]) => {
        const { x, y } = onPlan(picture, from[0], from[1]), end = onPlan(picture, to[0], to[1]);
        return { x: Math.round(x), y: Math.round(y), width: Math.round(end.x - x), height: Math.round(end.y - y) };
      }),
    ] as const);
    for (const [i, [side, rightM, backM]] of posts.entries()) {
      const [x, z, up] = cameras[side], post = shown[i];
      // The ray through its top meets the ground this many times as far from the camera.
      const stretch = up / (up - heightM);
      const foot = onPlan(picture, rightM, backM);
      const top = onPlan(picture, x + (rightM - x) * stretch, z + (backM - z) * stretch);
      const along = side === 'left' || side === 'right' ? 'x' : 'y', outwards = side === 'left' || side === 'front' ? -1 : 1;
      const [near, far] = along === 'x' ? [post!.left, post!.right] : [post!.top, post!.bottom];
      const [inner, outer] = outwards > 0 ? [near, far] : [far, near];
      test.info().annotations.push({ type: `post ${side}`, description: JSON.stringify({ foot, top, post }) });
      // Its foot stays where it is and its top reaches out, give or take the width of the post and a pixel or two.
      expect(Math.abs(inner - foot[along]), `${side}, foot`).toBeLessThan(5);
      expect(Math.abs(outer - top[along]), `${side}, top`).toBeLessThan(6);
      expect((outer - foot[along]) * outwards, `${side}, leaning out`).toBeGreaterThan(0.7 * Math.abs(top[along] - foot[along]));
    }
  });
}

test('keeps the ground in its place on a ramp', async ({ page }) => {
  const picture = await open(page, { ...RAMP, vehicleId: 'sedan' });
  // As far as the walls.
  const errors = await groundErrors(page, picture, 'sedan', 0.045, [0.3]);
  test.info().annotations.push({ type: 'ramp', description: JSON.stringify(errors.slice(0, 3)) });
  expect(errors[0]!.offM, JSON.stringify(errors[0])).toBeLessThan(GROUND_LIMIT_M);
});

for (const [name, plan] of [['on level ground', OPEN], ['on a ramp', RAMP]] as const) {
  test(`lays the path estimate on the ground behind the car ${name}`, async ({ page }) => {
    const picture = await open(page, { ...plan, vehicleId: 'sedan', settings: { trajectory: false } });
    const row = onPlan(picture, 0, 3).y, bottom = onPlan(picture, 0, 4).y;
    const strip = { x: picture.x, y: Math.round(row), width: picture.width, height: Math.round(bottom - row) };
    const path = await page.evaluate((box) => window.reversing!.changed(box, { trajectory: true }), strip);
    test.info().annotations.push({ type: 'path', description: JSON.stringify({ picture, path }) });
    // In R with the wheels straight the car sweeps straight back, from mirror to mirror at the widest.
    const [left, right] = [path.left, path.right].map((x) => ((x - picture.x) / picture.width * 2 - 1) * REACH_M) as [number, number];
    expect(Math.abs(left + right) / 2).toBeLessThan(GROUND_LIMIT_M);
    expect((right - left) / 2).toBeGreaterThan(0.9);
    expect((right - left) / 2).toBeLessThan(1.15);
    expect(path.top - strip.y).toBeLessThan(5);
    expect(strip.y + strip.height - path.bottom).toBeLessThan(5);
  });
}

for (const [name, plan, darkest] of [
  ['at night in heavy rain', {
    environmentId: 'two-way', conditions: { timeOfDay: 'night', weather: 'heavy-rain' },
    startAt: { x: -1.6, z: 0.5, yawRad: -Math.PI / 2 },
  }, 12],
  ['under the low ceiling of the basement at night', {
    environmentId: 'garage', conditions: { timeOfDay: 'night', weather: 'clear' },
    startAt: { x: 0.5, z: -1.5, yawRad: Math.PI },
  }, 60],
] as const) {
  test(`shows the ground all round the car ${name}`, async ({ page }) => {
    const picture = await open(page, {
      ...plan, vehicleId: 'sedan', switches: [{ type: 'toggle-headlights' }, { type: 'toggle-wipers' }],
    });
    // Beside and behind the car, away from its own headlights.
    const spots = [[-2.2, 0], [2.2, 0], [0, 3.6]].map(([rightM, backM]) => {
      const { x, y } = onPlan(picture, rightM! - 0.5, backM! - 0.5);
      return { x: Math.round(x), y: Math.round(y), width: Math.round(picture.width / 10), height: Math.round(picture.height / 10) };
    });
    const brightness = await page.evaluate((boxes) => boxes.map((box) => window.reversing!.brightness(box)), spots);
    test.info().annotations.push({ type: 'ground', description: brightness.map((value) => value.toFixed(1)).join(', ') });
    expect(Math.min(...brightness)).toBeGreaterThan(darkest);
    const errors = await groundErrors(page, picture, 'sedan', 0.045, [0.3]);
    expect(errors[0]!.offM, JSON.stringify(errors[0])).toBeLessThan(GROUND_LIMIT_M);
  });
}
