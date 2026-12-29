import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { enterLessonMenu, startFreeDrive } from '../ui-journey';
import type { ReversingPlan } from './fixtures/reversing-camera';
import { waitForSimulation } from './frames';

/*
 * The reversing camera and the two pictures over the main view (#164), and the screen in the dashboard that shows
 * them from the driver's seat (#201). The first tests measure the picture the app draws, on a page of their own;
 * the last one drives the app.
 */

const SIZES = [[1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]] as const;
/** Either picture is larger alone. Without them the screen in the dashboard is looked at, from the driver's seat. */
const SHOWN = [
  { overhead: true, reversing: true }, { overhead: false, reversing: true }, { overhead: true, reversing: false },
  { overhead: false, reversing: false },
] as const;
const CARS = ['sedan', 'cuv'] as const;
/** Of a picture 390 pixels wide. At the red line that is less than 2 cm on the ground. */
const POLE_LIMIT_PX = 1.5;
const NOON = { timeOfDay: 'noon', weather: 'clear' } as const;
/** In the middle of the one-way street, along it: flat, and nothing behind the car for a long way. */
const OPEN: Omit<ReversingPlan, 'vehicleId'> = {
  environmentId: 'roadside', conditions: NOON, startAt: { x: 0, z: 0, yawRad: 0 },
};

/** Seen from outside, where the pictures are over the main view, unless the plan says otherwise. */
async function open(page: Page, plan: ReversingPlan): Promise<void> {
  await page.goto('/tests/browser/fixtures/reversing-camera.html');
  await page.waitForFunction(() => window.openReversing !== undefined);
  await page.evaluate((p) => window.openReversing!(p), { ...plan, settings: { cameraMode: 'chase' as const, ...plan.settings } });
  await page.evaluate(() => window.reversing!.run(0.2));
  expect(await page.evaluate(() => window.reversing!.stopped())).toBeNull();
}

/** The picture itself, inside its border. */
const pictureBox = (page: Page) => page.locator('#reversing-frame').evaluate((node: HTMLElement) => ({
  x: node.offsetLeft + node.clientLeft, y: node.offsetTop + node.clientTop,
  width: node.clientWidth, height: node.clientHeight,
}));

/**
 * Where a real camera would show a point behind the car, worked out here from its data sheet and nothing of the
 * app's: 0.8 m above the ground, just behind the drawn bumper, tilted 45 degrees down, 125 degrees wide, with a
 * lens that puts what is `a` off its axis tan(0.65 a) / 0.65 from the middle. The picture is a mirror image.
 */
function workedOut(car: typeof CARS[number], rightM: number, behindM: number, upM: number): { x: number; y: number } {
  // How far the camera sits in front of the car's rear end, from which every distance is measured.
  const insetM = { sedan: 0.12, cuv: 0.164 }[car];
  const alongM = behindM + insetM, downM = 0.8 - upM;
  const depth = (alongM + downM) * Math.SQRT1_2, below = (downM - alongM) * Math.SQRT1_2;
  const off = Math.hypot(rightM, below);
  const bent = Math.tan(0.65 * Math.atan2(off, depth)) / 0.65;
  const halfWidth = Math.tan(0.65 * 62.5 * Math.PI / 180) / 0.65;
  return {
    x: 0.5 + (bent * rightM / off) / halfWidth / 2,
    y: 0.5 + (bent * below / off) / (halfWidth * 0.75) / 2,
  };
}

for (const car of CARS) {
  test(`shows a pole behind the ${car} where a real camera would`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await open(page, { ...OPEN, vehicleId: car });
    const picture = await pictureBox(page);
    const found: { rightM: number; behindM: number; offPx: number[] }[] = [];
    for (const [rightM, behindM] of [
      [0, 0.3], [0, 0.5], [-0.8, 0.5], [0.8, 0.5], [0, 1.5], [-0.8, 1.5], [0.8, 1.5], [0, 3], [-0.8, 3], [0.8, 3], [1.5, 5],
    ] as const) {
      const heightM = 0.6;
      await page.evaluate((at) => {
        window.reversing!.pole(...at);
        window.reversing!.run(0.05);
      }, [rightM, behindM, heightM] as const);
      const pole = await page.evaluate((box) => window.reversing!.findPole(box), picture);
      expect(pole.pixels, `pole at ${behindM} m`).toBeGreaterThan(0);
      const foot = workedOut(car, rightM, behindM, 0);
      found.push({
        rightM, behindM,
        offPx: [pole.x - picture.x - foot.x * picture.width, pole.bottom - picture.y - foot.y * picture.height],
      });
    }
    test.info().annotations.push({ type: 'poles', description: JSON.stringify({ picture, found }) });
    for (const { rightM, behindM, offPx } of found) {
      const where = `pole ${rightM} m to the right, ${behindM} m behind`;
      expect(Math.abs(offPx[0]!), where).toBeLessThan(POLE_LIMIT_PX);
      expect(Math.abs(offPx[1]!), where).toBeLessThan(POLE_LIMIT_PX);
    }
  });
}
for (const [name, plan, darkest] of [
  ['at night in a storm', {
    environmentId: 'two-way', conditions: { timeOfDay: 'night', weather: 'storm' },
    startAt: { x: -1.6, z: 0.5, yawRad: -Math.PI / 2 },
  }, 12],
  ['in the basement at night', {
    environmentId: 'garage', conditions: { timeOfDay: 'night', weather: 'clear' },
    startAt: { x: 0.5, z: -1.5, yawRad: Math.PI },
  }, 60],
  ['in fog', {
    environmentId: 'roadside', conditions: { timeOfDay: 'noon', weather: 'fog' }, startAt: OPEN.startAt,
  }, 60],
] as const) {
  test(`shows the ground and a pole behind the car ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await open(page, {
      ...plan, vehicleId: 'sedan', switches: [{ type: 'toggle-headlights' }, { type: 'toggle-wipers' }],
    });
    const picture = await pictureBox(page);
    // Between the red and the yellow line, clear of both.
    const ground = {
      x: picture.x + picture.width * 0.4, y: picture.y + picture.height * 0.4,
      width: picture.width * 0.2, height: picture.height * 0.12,
    };
    const brightness = await page.evaluate((box) => window.reversing!.brightness(box), ground);
    test.info().annotations.push({ type: 'ground', description: brightness.toFixed(1) });
    expect(brightness).toBeGreaterThan(darkest);
    await page.evaluate(() => {
      window.reversing!.pole(0, 1.5, 0.6);
      window.reversing!.run(0.1);
    });
    const pole = await page.evaluate((box) => window.reversing!.findPole(box), picture);
    const foot = workedOut('sedan', 0, 1.5, 0);
    expect(Math.abs(pole.bottom - picture.y - foot.y * picture.height)).toBeLessThan(POLE_LIMIT_PX);
  });
}

for (const [width, height] of SIZES) {
  test(`covers nothing else at ${width}x${height}, in any lesson step with its longest texts`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/tests/browser/fixtures/hud-layout.html');
    await page.waitForFunction(() => window.hudLayout !== undefined);
    await page.evaluate(() => document.fonts.ready);
    for (const on of SHOWN) {
      const { screens, covered, pictures } = await page.evaluate((shown) => window.hudLayout!.check(shown), on);
      expect(screens).toBeGreaterThan(1000);
      expect(covered).toEqual([]);
      for (const box of Object.values(pictures)) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.bottom).toBeLessThanOrEqual(height);
      }
      if (on.overhead && on.reversing) expect(pictures.reversing!.right).toBeLessThan(pictures.overhead!.x);
    }
  });
}

/** At the smallest window the app is made for, from the default seat. */
async function openInside(page: Page, plan: ReversingPlan): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, { ...plan, settings: { cameraMode: 'driver', ...plan.settings } });
}

/** The page pixels that hold the screen in the dashboard. */
async function screenBox(page: Page) {
  const corners = await page.evaluate(() => window.reversing!.onScreen([[0, 0], [1, 0], [0, 1], [1, 1]]));
  const [left, right] = [Math.min(...corners.map(({ x }) => x)), Math.max(...corners.map(({ x }) => x))];
  const [top, bottom] = [Math.min(...corners.map(({ y }) => y)), Math.max(...corners.map(({ y }) => y))];
  return { x: Math.floor(left), y: Math.floor(top), width: Math.ceil(right - left), height: Math.ceil(bottom - top) };
}

/** Where a painted plate on the ground shows on that screen, and where it should. */
async function plate(page: Page, rightM: number, backM: number, spot: { x: number; y: number }) {
  return page.evaluate(([at, want]) => {
    const drive = window.reversing!;
    drive.blocks([{ ...at, widthM: 0.3, heightM: 0.02 }]);
    drive.run(0.1);
    const wanted = drive.onScreen([[want.x, want.y]])[0]!;
    // Only near there: the app has a violet of its own on the screen.
    const near = { x: Math.round(wanted.x) - 16, y: Math.round(wanted.y) - 16, width: 32, height: 32 };
    return { shown: drive.painted([near])[0]!, wanted };
  }, [{ rightM, backM }, spot] as const);
}

for (const car of CARS) {
  test(`shows the picture with its lines on the screen in the dashboard of the ${car} (#201)`, async ({ page }) => {
    await openInside(page, { ...OPEN, vehicleId: car });
    await expect(page.locator('#reversing-frame')).toBeHidden();
    await expect(page.locator('#overhead-frame')).toBeHidden();
    // As far behind the middle of the car as the pole tests put its rear end.
    const rearM = { sedan: 2.485, cuv: 2.404 }[car];
    const behind = await plate(page, -0.5, rearM + 1, workedOut(car, -0.5, 1, 0.02));
    test.info().annotations.push({ type: 'plate behind', description: JSON.stringify(behind) });
    // The middle of a plate as it is seen lies a little nearer than the middle of the plate.
    expect(Math.abs(behind.shown.x - behind.wanted.x)).toBeLessThan(2);
    expect(Math.abs(behind.shown.y - behind.wanted.y)).toBeLessThan(3);
    // Each line in its colour, across the middle of the car and from a window of this size.
    const [red, yellow, green] = await page.evaluate((spots) => {
      const drive = window.reversing!;
      return drive.colors(drive.onScreen(spots));
    }, [0.5, 1.5, 3].map((behindM) => { const { x, y } = workedOut(car, 0, behindM, 0); return [x, y] as const; }));
    test.info().annotations.push({ type: 'lines', description: JSON.stringify({ red, yellow, green }) });
    expect(red![0] - Math.max(red![1], red![2])).toBeGreaterThan(80);
    expect(Math.min(yellow![0], yellow![1]) - yellow![2]).toBeGreaterThan(80);
    expect(green![1] - Math.max(green![0], green![2])).toBeGreaterThan(50);
  });
}

test('shows the 360° picture on that screen outside R, says when no camera is on, and goes dark with the engine (#201)', async ({ page }) => {
  await openInside(page, { ...OPEN, vehicleId: 'sedan', startGear: 'D' });
  // The square part of the screen shows 5 m to every side.
  const beside = await plate(page, -1.6, -3, { x: (128 + (-1.6 + 5) / 10 * 384) / 512, y: (-3 + 5) / 10 });
  test.info().annotations.push({ type: 'plate beside', description: JSON.stringify(beside) });
  expect(Math.abs(beside.shown.x - beside.wanted.x)).toBeLessThan(2);
  expect(Math.abs(beside.shown.y - beside.wanted.y)).toBeLessThan(2);

  const box = await screenBox(page);
  const inner = { x: box.x + 16, y: box.y + 16, width: box.width - 32, height: box.height - 32 };
  const looks = async () => page.evaluate((within) => {
    const drive = window.reversing!;
    // The words, in the lower half.
    const spots = Array.from({ length: 80 }, (_, i) => [0.3 + 0.4 * i / 79, 0.67] as const);
    return {
      average: drive.brightness(within),
      brightest: Math.max(...drive.colors(drive.onScreen(spots)).map((color) => Math.min(...color))),
    };
  }, inner);
  const picture = await looks();
  await page.evaluate(() => { window.reversing!.settings({ overhead: false }); window.reversing!.run(0.05); });
  const none = await looks();
  await page.evaluate(() => { window.reversing!.act({ type: 'toggle-ignition' }); window.reversing!.run(0.05); });
  const off = await looks();
  test.info().annotations.push({ type: 'screen', description: JSON.stringify({ picture, none, off }) });
  expect(picture.average).toBeGreaterThan(80);
  expect(none.average).toBeLessThan(40);
  expect(none.brightest).toBeGreaterThan(90);
  expect(off.average).toBeLessThan(26);
  expect(off.brightest).toBeLessThan(26);
});

test('does not dazzle on that screen at night, and still shows the ground (#201)', async ({ page }) => {
  await openInside(page, {
    environmentId: 'two-way', conditions: { timeOfDay: 'night', weather: 'clear' }, vehicleId: 'cuv', startGear: 'D',
    startAt: { x: -1.6, z: 0.5, yawRad: -Math.PI / 2 }, switches: [{ type: 'toggle-headlights' }],
  });
  const { brightest, besideTheCar } = await page.evaluate(() => {
    const drive = window.reversing!;
    // All over the 360° picture: the headlights light the ground at its upper edge.
    const all = Array.from({ length: 400 }, (_, i) => [0.27 + 0.71 * (i % 20) / 19, 0.02 + 0.96 * Math.floor(i / 20) / 19] as const);
    const [beside, ...rest] = drive.colors(drive.onScreen([[(128 + (-2.2 + 5) / 10 * 384) / 512, 0.5], ...all]));
    return { brightest: Math.max(...rest.flat()), besideTheCar: Math.max(...beside!) };
  });
  test.info().annotations.push({ type: 'night', description: JSON.stringify({ brightest, besideTheCar }) });
  // Against 255 for white, which it reaches at noon.
  expect(brightest).toBeLessThan(215);
  expect(besideTheCar).toBeGreaterThan(30);
});

test('U switches the camera, which shows only in R, over the view from outside, and the choice is kept', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await enterLessonMenu(page);
  await startFreeDrive(page);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null)).toBe(true);
  const chip = page.locator('[data-quick-setting="reversing-camera"]');
  const frame = page.locator('#reversing-frame');
  const gear = page.locator('[data-telemetry="gear"]');
  const shift = async (moves: readonly (readonly [string, string])[]) => {
    for (const [key, label] of moves) {
      await page.keyboard.press(key);
      await expect(gear).toHaveText(label);
    }
  };
  const toR = [['ArrowRight', 'P…'], ['ArrowDown', 'R…'], ['ArrowLeft', 'R']] as const;
  const toP = [['ArrowRight', 'R…'], ['ArrowUp', 'P…'], ['ArrowLeft', 'P']] as const;
  await expect(chip).toHaveAttribute('data-active', 'false');
  await page.keyboard.press('c');
  await page.keyboard.down('s');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  // Off for someone who never chose it.
  await shift(toR);
  await waitForSimulation(page, 0.1);
  await expect(frame).toBeHidden();
  await page.keyboard.press('u');
  await expect(chip).toHaveAttribute('data-active', 'true');
  await expect(frame).toBeVisible();
  await expect(frame).toContainText(vi.aidReversingCamera);
  await shift(toP);
  await expect(frame).toBeHidden();
  await shift(toR);
  await expect(frame).toBeVisible();
  // In the car the screen in the dashboard shows it.
  await page.keyboard.press('c');
  await expect(frame).toBeHidden();
  await expect(chip).toHaveAttribute('data-active', 'true');
  await expect.poll(() => page.evaluate(() =>
    (JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}') as { reversingCamera?: boolean }).reversingCamera))
    .toBe(true);
  expect(errors).toEqual([]);
});
