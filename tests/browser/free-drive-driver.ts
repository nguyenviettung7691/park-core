import type { Page } from '@playwright/test';
import { rearAxleCenter } from '../../src/vehicle/geometry';
import { profiles } from '../../src/vehicle/profiles';
import {
  calibrateThroughUi, ensureGamepadReady, installObservationAndPad, releasePad, useLightGraphics,
  type ObservationSnapshot, type PollInput,
} from './lesson-driver';
import { enterLessonMenu } from '../ui-journey';
import { WALL_MS_PER_SIMULATED_S } from './frames';

type GroundPoint = readonly [x: number, z: number];

const SPEED_MPS = 3;
const LOOKAHEAD_M = 3;
const SPACING_M = 0.1;
/** Both cars can turn in about 4.1 m. */
const CORNER_RADIUS_M = 4.8;
const STEERING_DEAD_ZONE = 0.02;
const SHIFT_TO_DRIVE = ['ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft'];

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
function driveLine(corners: readonly GroundPoint[]): GroundPoint[] {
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
    const cutM = CORNER_RADIUS_M * Math.tan(turnRad / 2);
    // The arc's centre lies on the corner's bisector.
    const alongM = cutM / (1 + back[0] * on[0] + back[1] * on[1]);
    const centre: GroundPoint = [corner[0] + (back[0] + on[0]) * alongM, corner[1] + (back[1] + on[1]) * alongM];
    const start: GroundPoint = [corner[0] + back[0] * cutM, corner[1] + back[1] * cutM];
    straightTo(start);
    const side = Math.sign(-back[0] * on[1] + back[1] * on[0]);
    const steps = Math.ceil(turnRad * CORNER_RADIUS_M / SPACING_M);
    for (let step = 1; step <= steps; step++) {
      const angle = side * turnRad * step / steps;
      const [dx, dz] = [start[0] - centre[0], start[1] - centre[1]];
      line.push([centre[0] + dx * Math.cos(angle) - dz * Math.sin(angle),
        centre[1] + dx * Math.sin(angle) + dz * Math.cos(angle)]);
    }
  });
  return line;
}

export interface FreeDriveEnd {
  /** What the app paused for, or null when the drive ended at the line's end or at `until`. */
  readonly paused: string | null;
  readonly positionM: readonly number[];
}

/**
 * Drives the sedan forward from its free-drive start along `corners`, in the app, with the pad and the
 * arrow keys. Ends when the app pauses (any contact does), `until` holds or the line runs out; fails
 * after `seconds` of simulated drive time.
 */
export async function driveFreely(
  page: Page, corners: readonly GroundPoint[], seconds: number,
  until: (snapshot: ObservationSnapshot) => boolean = () => false,
): Promise<FreeDriveEnd> {
  const profile = profiles.sedan;
  const line = driveLine(corners);
  const deadline = Date.now() + seconds * WALL_MS_PER_SIMULATED_S;
  const poll = async (input: PollInput) => {
    if (Date.now() > deadline) throw new Error('the free drive stalled');
    return page.evaluate((value) => window.parkObs.poll(value), input);
  };
  const held = { steering: 0, throttle: 0, brake: 1 };
  const untilHeld = async (what: string, met: (snapshot: ObservationSnapshot) => boolean) => {
    for (;;) {
      const snapshot = await poll(held);
      if (snapshot.paused) throw new Error(`paused (${snapshot.paused}) before ${what}`);
      if (met(snapshot)) return snapshot;
    }
  };
  await untilHeld('the brake', ({ telemetry }) => (telemetry?.brake ?? 0) > 0.9);
  for (const key of SHIFT_TO_DRIVE) {
    const before = JSON.stringify((await poll(held)).telemetry?.shifter);
    await page.keyboard.press(key);
    await untilHeld(`gear move ${key}`, ({ telemetry }) => JSON.stringify(telemetry?.shifter) !== before);
  }
  await page.keyboard.press('Space');
  const start = await untilHeld('the parking brake coming off', ({ telemetry }) => telemetry?.parkingBrake === false);
  const startS = start.telemetry!.simulationTimeS;

  let input: PollInput = held;
  let near = 0;
  for (;;) {
    const snapshot = await poll(input);
    const { telemetry, paused } = snapshot;
    if (!telemetry) continue;
    const { positionM } = telemetry.pose;
    const rear = rearAxleCenter(telemetry.pose, profile);
    const distanceM = (point: GroundPoint) => Math.hypot(point[0] - rear[0], point[1] - rear[2]);
    while (near < line.length - 1 && distanceM(line[near + 1]!) <= distanceM(line[near]!)) near++;
    if (paused || until(snapshot) || near === line.length - 1) {
      await releasePad(page);
      return { paused, positionM };
    }
    if (telemetry.simulationTimeS - startS > seconds) {
      throw new Error(`still driving after ${seconds} simulated seconds, at ${positionM.join(', ')}`);
    }
    // Pure pursuit, as in `driveLesson`; past the line's end it steers for the last point.
    const look = line[Math.min(line.length - 1, near + Math.round(LOOKAHEAD_M / SPACING_M))]!;
    const dx = look[0] - rear[0], dz = look[1] - rear[2];
    const lateralM = dx * Math.cos(telemetry.headingRad) - dz * Math.sin(telemetry.headingRad);
    const wheelRad = Math.atan(profile.wheelbaseM * 2 * lateralM / Math.max(dx * dx + dz * dz, 0.25));
    const wheel = Math.min(1, Math.max(-1, wheelRad * profile.steeringRatio / profile.steeringWheelLockRad));
    const speedMps = telemetry.signedSpeedMps;
    input = {
      steering: Math.sign(wheel) * (STEERING_DEAD_ZONE + (1 - STEERING_DEAD_ZONE) * Math.abs(wheel)),
      // Half throttle does not climb a 1:8 ramp from a crawl.
      throttle: Math.min(1, Math.max(0, 2 * (SPEED_MPS - speedMps))), brake: speedMps > SPEED_MPS + 0.5 ? 0.3 : 0,
    };
  }
}
