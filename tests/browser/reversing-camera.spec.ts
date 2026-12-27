import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { enterLessonMenu, startFreeDrive } from '../ui-journey';
import type { ReversingPlan } from './fixtures/reversing-camera';
import { waitForSimulation } from './frames';

/*
 * The reversing camera and the two pictures over the main view (#164). The first tests measure the picture
 * the app draws, on a page of their own; the last one drives the app.
 */

const SIZES = [[1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]] as const;
/** Either picture is larger alone. */
const SHOWN = [
  { overhead: true, reversing: true }, { overhead: false, reversing: true }, { overhead: true, reversing: false },
] as const;
const CARS = ['sedan', 'cuv'] as const;
/** Of a picture 390 pixels wide. At the red line that is less than 2 cm on the ground. */
const POLE_LIMIT_PX = 1.5;
const NOON = { timeOfDay: 'noon', weather: 'clear' } as const;
/** In the middle of the one-way street, along it: flat, and nothing behind the car for a long way. */
const OPEN: Omit<ReversingPlan, 'vehicleId'> = {
  environmentId: 'roadside', conditions: NOON, startAt: { x: 0, z: 0, yawRad: 0 },
};

async function open(page: Page, plan: ReversingPlan): Promise<void> {
  await page.goto('/tests/browser/fixtures/reversing-camera.html');
  await page.waitForFunction(() => window.openReversing !== undefined);
  await page.evaluate((p) => window.openReversing!(p), plan);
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

test('leaves the gear letter on the dashboard clear, in both cars', async ({ page }) => {
  test.setTimeout(120_000);
  for (const vehicleId of CARS) {
    await open(page, { ...OPEN, vehicleId });
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => {
        window.reversing!.run(0.02);
        return document.querySelector('canvas')!.width;
      })).toBe(width);
      const letter = await page.evaluate(() => window.reversing!.gearLetter());
      for (const { overhead, reversing } of SHOWN) {
        await page.evaluate((settings) => {
          window.reversing!.settings(settings);
          window.reversing!.run(0.02);
        }, { overhead, reversingCamera: reversing });
        const frame = (await page.locator(reversing ? '#reversing-frame' : '#overhead-frame').boundingBox())!;
        const what = `${vehicleId} at ${width}x${height}, ${overhead ? '360 ' : ''}${reversing ? 'camera' : ''}`;
        test.info().annotations.push({ type: 'gap', description: `${what}: ${(frame.x - letter.right).toFixed(1)} px` });
        expect(letter.bottom, what).toBeLessThan(height);
        expect(frame.x - letter.right, what).toBeGreaterThan(0);
      }
    }
  }
});

test('U switches the camera, which shows only in R, and the choice is kept', async ({ page }) => {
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
  await expect.poll(() => page.evaluate(() =>
    (JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}') as { reversingCamera?: boolean }).reversingCamera))
    .toBe(true);
  expect(errors).toEqual([]);
});
