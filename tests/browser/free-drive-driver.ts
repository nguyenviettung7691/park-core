import type { Page } from '@playwright/test';
import {
  calibrateThroughUi, ensureGamepadReady, installObservationAndPad, useLightGraphics, type ObservationSnapshot,
} from './lesson-driver';
import type { FreeDriveEnd, FreeDrivePlan } from './fixtures/free-drive-loop';
import { enterLessonMenu } from '../ui-journey';
import { WALL_MS_PER_SIMULATED_S } from './frames';

type GroundPoint = readonly [x: number, z: number];

const BACKING_MPS = 1.5;
const SPACING_M = 0.1;
/** How a drive takes its line. Both cars can turn in about 4.1 m. */
export interface DrivePace { readonly speedMps: number; readonly lookaheadM: number; readonly cornerRadiusM: number }
const OPEN_ROAD: DrivePace = { speedMps: 3, lookaheadM: 3, cornerRadiusM: 4.8 };
/**
 * For lanes and gateways with a hand's breadth to spare: slower, closer to the line and nearly at full lock.
 * It looks further ahead than it drives in 0.8 s: with less, readings that far apart make it weave.
 */
export const TIGHT_LANES: DrivePace = { speedMps: 1.8, lookaheadM: 1.9, cornerRadiusM: 4.3 };
const SHIFT_TO_DRIVE = ['ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft'];
const SHIFT_TO_REVERSE = ['ArrowRight', 'ArrowDown', 'ArrowLeft'];

/** Opens the menu with a calibrated pad and light graphics: drives here test driving, not rendering. */
export async function openMenuWithPad(page: Page): Promise<void> {
  await installObservationAndPad(page);
  await page.goto('/');
  await enterLessonMenu(page);
  await calibrateThroughUi(page);
  await useLightGraphics(page);
  await page.reload();
  await ensureGamepadReady(page);
}

/** The line through `corners` with its corners rounded, as points `SPACING_M` apart. */
function driveLine(corners: readonly GroundPoint[], cornerRadiusM: number): GroundPoint[] {
  const line: GroundPoint[] = [];
  const straightTo = (to: GroundPoint) => {
    const from = line.at(-1);
    if (!from) { line.push(to); return; }
    const steps = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / SPACING_M));
    for (let i = 1; i <= steps; i++) {
      line.push([from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]);
    }
  };
  corners.forEach((corner, i) => {
    const before = corners[i - 1], after = corners[i + 1];
    if (!before || !after) { straightTo(corner); return; }
    // From `back` to `on` along a curve that leaves each leg in its own direction.
    const toward = (point: GroundPoint): GroundPoint => {
      const lengthM = Math.hypot(point[0] - corner[0], point[1] - corner[1]);
      return [(point[0] - corner[0]) / lengthM, (point[1] - corner[1]) / lengthM];
    };
    const back = toward(before), on = toward(after);
    const turnRad = Math.PI - Math.acos(back[0] * on[0] + back[1] * on[1]);
    const cutM = cornerRadiusM * Math.tan(turnRad / 2);
    // The arc's centre lies on the corner's bisector.
    const alongM = cutM / (1 + back[0] * on[0] + back[1] * on[1]);
    const centre: GroundPoint = [corner[0] + (back[0] + on[0]) * alongM, corner[1] + (back[1] + on[1]) * alongM];
    const start: GroundPoint = [corner[0] + back[0] * cutM, corner[1] + back[1] * cutM];
    straightTo(start);
    const side = Math.sign(-back[0] * on[1] + back[1] * on[0]);
    const steps = Math.ceil(turnRad * cornerRadiusM / SPACING_M);
    for (let step = 1; step <= steps; step++) {
      const angle = side * turnRad * step / steps;
      const [dx, dz] = [start[0] - centre[0], start[1] - centre[1]];
      line.push([centre[0] + dx * Math.cos(angle) - dz * Math.sin(angle),
        centre[1] + dx * Math.sin(angle) + dz * Math.cos(angle)]);
    }
  });
  return line;
}

/**
 * Holds the brake, shifts with the arrow keys and lets the parking brake go, then hands the pad to
 * `runFreeDrive` in the page until the drive ends. Fails after `seconds` of simulated drive time.
 */
async function drive(
  page: Page, shifts: readonly string[], plan: Pick<FreeDrivePlan, 'route' | 'speedMps' | 'lookaheadSamples'>, seconds: number,
): Promise<FreeDriveEnd> {
  const hangMs = seconds * WALL_MS_PER_SIMULATED_S;
  const deadline = Date.now() + hangMs;
  const untilHeld = async (what: string, met: (snapshot: ObservationSnapshot) => boolean) => {
    for (;;) {
      if (Date.now() > deadline) throw new Error(`the free drive stalled before ${what}`);
      const snapshot = await page.evaluate(() => window.parkObs.poll({ steering: 0, throttle: 0, brake: 1 }));
      if (snapshot.paused) throw new Error(`paused (${snapshot.paused}) before ${what}`);
      if (met(snapshot)) return snapshot;
    }
  };
  let shifter = JSON.stringify((await untilHeld('the brake',
    ({ telemetry }) => (telemetry?.brake ?? 0) > 0.9)).telemetry!.shifter);
  for (const key of shifts) {
    await page.keyboard.press(key);
    shifter = JSON.stringify((await untilHeld(`gear move ${key}`,
      ({ telemetry }) => !!telemetry && JSON.stringify(telemetry.shifter) !== shifter)).telemetry!.shifter);
  }
  await page.keyboard.press('Space');
  await untilHeld('the parking brake coming off', ({ telemetry }) => telemetry?.parkingBrake === false);
  return page.evaluate(async ([module, value]) => {
    const loop = await import(/* @vite-ignore */ module) as typeof import('./fixtures/free-drive-loop');
    return loop.runFreeDrive(value);
  }, ['/tests/browser/fixtures/free-drive-loop.ts', {
    ...plan, limitS: seconds, hangMs,
  }] as const);
}

/**
 * Drives the sedan forward from its free-drive start along `corners`, in the app, with the pad and the
 * arrow keys. Ends when the app pauses (any contact does) or the line runs out; fails after `seconds` of
 * simulated drive time.
 */
export function driveFreely(
  page: Page, corners: readonly GroundPoint[], seconds: number, { speedMps, lookaheadM, cornerRadiusM } = OPEN_ROAD,
): Promise<FreeDriveEnd> {
  return drive(page, SHIFT_TO_DRIVE, {
    route: driveLine(corners, cornerRadiusM).map(([x, z]) => [x, 0, z] as const),
    speedMps, lookaheadSamples: Math.round(lookaheadM / SPACING_M),
  }, seconds);
}

/** Backs the sedan straight up from its free-drive start until the app pauses, as `driveFreely` does. */
export function backUpFreely(page: Page, seconds: number): Promise<FreeDriveEnd> {
  return drive(page, SHIFT_TO_REVERSE, { route: null, speedMps: BACKING_MPS, lookaheadSamples: 0 }, seconds);
}
