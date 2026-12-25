import { expect, type Page } from '@playwright/test';
import type { AppObservation } from '../../src/app-observation';
import type {
  AttemptSummary, LessonRuntime, StageId, Vec3Data, VehicleId, VehicleProfile, VehicleTelemetry,
} from '../../src/contracts';
import { headingFrame, lessonGear, rearAxlePath } from '../../src/lessons/lesson-direction';
import { scenarios } from '../../src/lessons/scenarios';
import { profiles } from '../../src/vehicle/profiles';
import { rearAxleCenter } from '../../src/vehicle/geometry';
import { wheelStops, wheelStopTouchingPose } from '../../src/test/wheel-stop-pose';
import { vi } from '../../src/messages';
import { SHIFT_STEP_S } from '../../src/vehicle/rig';
import { pathTo, shifterOf, type ShiftMove, type ShifterState } from '../../src/vehicle/shifter';

// 90 s plus 20 s for yielding to scripted actors (the driver brakes while any is active), in
// simulated drive time: on software GL the simulation runs at about half of wall time.
export const STAGE_DRIVE_DEADLINE_S = 110;
// Wall time without the simulation advancing before the drive counts as stalled.
const STALL_MS = 15_000;
const STALE_MS = 2000;
const BROWSER_OPERATION_TIMEOUT_MS = 5000;

// Races once against a timer; the timer is always cleared and a late rejection is swallowed.
export async function boundedStep<T>(work: Promise<T>, timeoutMs: number, timeoutError: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  work.catch(() => undefined);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timeoutError()), timeoutMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
const FIRST_SAMPLE_MS = 10_000;
const TARGET_SPEED_MPS = 0.7;
// Stages whose target leaves almost no room past the stop (6: wheel stop; 8: the target ends 5 cm
// short of the next car's nose): approach speed tapers with remaining route distance (m/s per m) so
// the final brake starts from a crawl and the stop does not depend on how late the brake lands.
const TAPERED_STAGES: ReadonlySet<StageId> = new Set<StageId>([6, 8]);
const TAPERED_MIN_APPROACH_MPS = 0.15;
// Stage 8's S-curve ends with its second arc, and the car only settles square to the kerb once it
// has run on a little: stopped at the route's end it sits about 3 degrees off, 2 cm from the kerb
// gap's limit. A short straight past the end settles it, and the car still stops 9 cm inside the
// target's rear edge (the car behind starts 5 cm past it).
const ROUTE_OVERRUN_M: Readonly<Partial<Record<StageId, number>>> = { 8: 0.1 };
const ROUTE_RADIUS_M = 5;
const ROUTE_SPACING_M = 0.04;
const LOOKAHEAD_SAMPLES = 30;
const STEERING_DEAD_ZONE = 0.02;
const PAD_BUTTON_COUNT = 16;
const SHIFT_KEYS: Readonly<Record<ShiftMove, string>> = {
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
};
// Each gate move needs at least this brake (rig GEAR_BRAKE is 0.2).
const SHIFT_BRAKE = 0.5;
// A move that has not shown up in telemetry by then (rejected or still in flight) is pressed again.
const SHIFT_RETRY_MS = 700;

// Look buttons bound in calibration's optional look steps (Xbox X / B / Y). 0, 6 and 7 are taken,
// and the D-pad (12-15) is reserved for shifting on a standard pad.
export const LOOK_LEFT_BUTTON = 2;
export const LOOK_RIGHT_BUTTON = 1;
export const LOOK_BACK_BUTTON = 3;
const LOOK_BUTTONS = [LOOK_LEFT_BUTTON, LOOK_RIGHT_BUTTON, LOOK_BACK_BUTTON] as const;

/**
 * Pre-reverse observation (issue #24): the rear window, then left mirror and shoulder, then the
 * rear-view and right mirrors and right shoulder (src/views/look.ts stages each mirror for 0.8 s).
 * Holds are simulation seconds, so the ~6.1 s sequence keeps the oldest look inside the 8 s
 * window even when the fixed-step clock falls behind wall time.
 */
export const OBSERVATION_LOOKS: readonly { readonly button: number; readonly holdS: number }[] = [
  { button: LOOK_BACK_BUTTON, holdS: 1.0 },
  { button: LOOK_LEFT_BUTTON, holdS: 1.6 },
  { button: LOOK_RIGHT_BUTTON, holdS: 2.6 },
];
export const OBSERVATION_RELEASE_S = 0.3;
/** At rest this long while yielding to actors and the next reverse may be due again (rule: 1.5 s). */
const ACTOR_WAIT_OBSERVE_S = 1.0;
const ACTOR_WAIT_REST_MPS = 0.1;
/**
 * The hard tier counts looks only from the last WINDOW_S (8 s) before the car starts to move, and
 * the sequence takes about 6.1 s. A car that waits longer than this at rest after the last look
 * (for an actor to pass, or on a slow runner) must look again before it moves. Measured in
 * simulation seconds, so the answer does not depend on how fast the runner draws frames.
 */
const OBSERVATION_FRESH_S = 0.5;

export interface PollInput {
  readonly steering: number;
  readonly throttle: number;
  readonly brake: number;
  /** Extra pad buttons set for this poll (index -> value); omitted buttons keep their value. */
  readonly buttons?: Readonly<Record<number, number>>;
}

interface PadState { axes: number[]; buttons: { value: number; pressed: boolean; touched: boolean }[] }

export interface ObservationSnapshot {
  readonly session: { readonly generation: number; readonly stageId: StageId | null; readonly vehicleId: VehicleId } | null;
  readonly telemetry: VehicleTelemetry | null;
  readonly lesson: LessonRuntime | null;
  readonly outcome: AttemptSummary | null;
  readonly paused: string | null;
  readonly closed: boolean;
  /** Scripted actors currently visible (0 until the first 'actors' observation). */
  readonly actorsActive: number;
  readonly telemetryAgeMs: number | null;
  readonly sinceStartMs: number;
  readonly telemetryCount: number;
  readonly ignored: number;
}

declare global {
  interface Window {
    lessonPad: PadState & { id: string; index: number; connected: boolean; mapping: string; timestamp: number };
    parkObs: {
      poll(input: PollInput): Promise<ObservationSnapshot>;
    };
  }
}

export async function installObservationAndPad(page: Page): Promise<void> {
  await page.addInitScript((buttonCount) => {
    window.lessonPad = {
      id: 'Lesson journey wheel', index: 0, connected: true, mapping: 'standard', timestamp: 0,
      axes: [0], buttons: Array.from({ length: buttonCount }, () => ({ value: 0, pressed: false, touched: false })),
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.lessonPad] });

    let session: ObservationSnapshot['session'] = null;
    let telemetry: { t: VehicleTelemetry; at: number } | null = null;
    let lesson: LessonRuntime | null = null;
    let outcome: AttemptSummary | null = null;
    let paused: string | null = null;
    let closed = false;
    let actorsActive = 0;
    let lastSeq = -1;
    let startedAt = performance.now();
    let telemetryCount = 0;
    let ignored = 0;
    let waiter: (() => void) | null = null;

    window.addEventListener('park-core:observation', (raw) => {
      const event = (raw as CustomEvent<AppObservation>).detail;
      if (!Number.isFinite(event.sequence) || event.sequence <= lastSeq) { ignored++; return; }
      lastSeq = event.sequence;
      if (event.kind === 'session') {
        session = { generation: event.generation, stageId: event.stageId, vehicleId: event.vehicleId };
        telemetry = null; lesson = null; outcome = null; paused = null; closed = false;
        actorsActive = 0;
        startedAt = performance.now();
        return;
      }
      if (event.kind === 'closed') {
        session = null; telemetry = null; lesson = null; outcome = null; paused = null; closed = true;
        actorsActive = 0;
        return;
      }
      if (!session || event.generation !== session.generation) { ignored++; return; }
      switch (event.kind) {
        case 'telemetry':
          telemetry = { t: event.telemetry, at: event.capturedAtMs };
          telemetryCount++;
          waiter?.();
          break;
        case 'lesson': lesson = event.lesson; break;
        case 'actors': actorsActive = event.active; break;
        case 'outcome': outcome = event.summary; break;
        case 'paused': paused = event.reason; break;
        case 'resumed': paused = null; telemetry = null; startedAt = performance.now(); break;
      }
    });

    window.parkObs = {
      async poll({ steering, throttle, brake, buttons }) {
        const pad = window.lessonPad;
        const set = (index: number, value: number) => {
          pad.buttons[index] = { value, pressed: value > 0.5, touched: value > 0 };
        };
        pad.axes[0] = steering;
        set(7, throttle);
        set(6, brake);
        for (const [index, value] of Object.entries(buttons ?? {})) set(Number(index), value);
        await new Promise<void>((resolve) => {
          waiter = resolve;
          setTimeout(resolve, 150);
        });
        waiter = null;
        const now = performance.now();
        return {
          session, telemetry: telemetry?.t ?? null, lesson, outcome, paused, closed, actorsActive,
          telemetryAgeMs: telemetry ? now - telemetry.at : null,
          sinceStartMs: now - startedAt, telemetryCount, ignored,
        };
      },
    };
  }, PAD_BUTTON_COUNT);
}

export async function setPad(page: Page, steering: number, throttle: number, brake: number): Promise<void> {
  await page.evaluate(({ steering, throttle, brake }) => {
    const pad = window.lessonPad;
    pad.axes[0] = steering;
    pad.buttons[7] = { value: throttle, pressed: throttle > 0.5, touched: throttle > 0 };
    pad.buttons[6] = { value: brake, pressed: brake > 0.5, touched: brake > 0 };
  }, { steering, throttle, brake });
}

async function setButton(page: Page, index: number, value: number) {
  await page.evaluate(({ index, value }) => {
    window.lessonPad.buttons[index] = { value, pressed: value > 0.5, touched: value > 0 };
  }, { index, value });
}

export async function selectGamepadDevice(page: Page): Promise<void> {
  await page.getByLabel('Nguồn điều khiển', { exact: true }).selectOption('gamepad');
  await page.getByLabel('Thiết bị', { exact: true }).selectOption('0');
}

// Guided manual calibration: one prompt at a time, each recorded with the same capture
// button (src/ui/calibration.ts MANUAL_STEPS). The pad uses the default bindings:
// steering axis 0, throttle button 7, brake button 6. It runs as the gamepad kind, so there
// are no R / D steps.
const CALIBRATION_STEPS: readonly { prompt: string; apply: (page: Page) => Promise<void> }[] = [
  { prompt: 'Quay vô lăng hết sang trái rồi ghi nhận.', apply: (page) => setAxis(page, -1) },
  { prompt: 'Đưa vô lăng về chính giữa rồi ghi nhận.', apply: (page) => setAxis(page, 0) },
  { prompt: 'Quay vô lăng hết sang phải rồi ghi nhận.', apply: (page) => setAxis(page, 1) },
  { prompt: 'Nhả hoàn toàn bàn đạp ga rồi ghi nhận.', apply: (page) => setButton(page, 7, 0) },
  { prompt: 'Nhấn hết bàn đạp ga rồi ghi nhận.', apply: (page) => setButton(page, 7, 1) },
  { prompt: 'Nhả hoàn toàn bàn đạp phanh rồi ghi nhận.', apply: (page) => setButton(page, 6, 0) },
  { prompt: 'Nhấn hết bàn đạp phanh rồi ghi nhận.', apply: (page) => setButton(page, 6, 1) },
];

async function setAxis(page: Page, value: number) {
  await page.evaluate((value) => { window.lessonPad.axes[0] = value; }, value);
}

// Optional steps after the required ones (src/ui/calibration.ts BUTTON_STEPS, then the
// manual-only stick step): bind the three glances, skip the rest.
const LOOK_CALIBRATION_STEPS: readonly { prompt: string; button: number | null }[] = [
  { prompt: vi.signalLeftStep, button: null },
  { prompt: vi.signalRightStep, button: null },
  { prompt: vi.lookLeftStep, button: LOOK_LEFT_BUTTON },
  { prompt: vi.lookRightStep, button: LOOK_RIGHT_BUTTON },
  { prompt: vi.lookBackStep, button: LOOK_BACK_BUTTON },
  { prompt: vi.recenterStep, button: null },
  { prompt: vi.pauseStep, button: null },
  { prompt: vi.mirrorStep, button: null },
  { prompt: vi.headlightsStep, button: null },
  { prompt: vi.wipersStep, button: null },
  { prompt: vi.seatbeltStep, button: null },
  { prompt: vi.hazardStep, button: null },
  { prompt: vi.ignitionStep, button: null },
  { prompt: vi.lookStickHorizontal, button: null },
];

/** Lets the calibration screen's animation-frame poll see the current pad state. */
async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

export async function calibrateThroughUi(page: Page): Promise<void> {
  await selectGamepadDevice(page);
  await page.getByRole('button', { name: 'Hiệu chuẩn thiết bị', exact: true }).click();
  await releasePad(page);
  const dialog = page.locator('.calibration');
  const progress = dialog.locator('[data-capture-progress]');
  const capture = page.getByRole('button', { name: 'Ghi nhận vị trí này', exact: true });
  for (const [index, step] of CALIBRATION_STEPS.entries()) {
    // Fail fast with the prompt that drifted instead of waiting for the journey timeout.
    await expect(dialog.getByText(step.prompt, { exact: true })).toBeVisible({ timeout: 5000 });
    await step.apply(page);
    await capture.click();
    await expect(progress).toContainText(`${index + 1} / ${CALIBRATION_STEPS.length}`, { timeout: 5000 });
  }
  await releasePad(page);
  const instruction = dialog.locator('[data-calibration-step]');
  const skip = dialog.locator('[data-look-skip]');
  for (const step of LOOK_CALIBRATION_STEPS) {
    await expect(instruction).toHaveText(step.prompt, { timeout: 5000 });
    if (step.button === null) {
      await skip.click();
    } else {
      // A look press is only taken once every button has been seen at rest.
      await nextFrames(page);
      await setButton(page, step.button, 1);
      await expect(instruction).not.toHaveText(step.prompt, { timeout: 5000 });
      await setButton(page, step.button, 0);
      await nextFrames(page);
    }
  }
  await expect(instruction).toHaveText(vi.lookSetupComplete, { timeout: 5000 });
  const save = page.getByRole('button', { name: 'Lưu hiệu chuẩn', exact: true });
  await expect(save).toBeEnabled({ timeout: 5000 });
  await save.click();
  const saved = await page.evaluate(() => localStorage.getItem('park-core.calibration.v1'));
  const record = JSON.parse(saved ?? 'null') as { entries?: Record<string, unknown>[] } | null;
  expect(record?.entries).toHaveLength(1);
  const calibrations = record?.entries ?? [];
  expect(calibrations[0]).toMatchObject({
    lookLeftButton: LOOK_LEFT_BUTTON, lookRightButton: LOOK_RIGHT_BUTTON, lookBackButton: LOOK_BACK_BUTTON,
  });
  for (const calibration of calibrations) {
    expect(calibration).not.toHaveProperty('recenterButton');
    expect(calibration).not.toHaveProperty('lookStick');
  }
}

/**
 * Saves the cheapest graphics settings (the "performance" preset) for the page's origin. Lesson
 * drives test lesson logic, not rendering, and CI's software GL draws only a few frames a second at
 * full quality: the fixed-step clock then falls far behind wall time and a drive takes minutes. At
 * the preset a frame costs about a third as much. Reload afterwards (ensureGamepadReady follows);
 * the saved record keeps its other settings, such as the input source.
 */
export async function useLightGraphics(page: Page): Promise<void> {
  await page.evaluate(() => {
    const key = 'park-core.settings.v1';
    const saved = localStorage.getItem(key);
    const settings = saved ? JSON.parse(saved) : {
      version: 1, volume: 0.5, muted: false, driverFovDeg: 60, cameraMode: 'driver',
      overhead: false, trajectory: false, inputSource: 'keyboard',
    };
    localStorage.setItem(key, JSON.stringify({
      ...settings, preset: 'performance', resolutionScale: 0.5, frameRateCap: 60,
      antialias: false, mirrorQuality: 'low', overheadQuality: 'low',
    }));
  });
}

export async function releasePad(page: Page): Promise<void> {
  await page.evaluate(() => {
    const pad = window.lessonPad;
    pad.axes[0] = 0;
    for (let index = 0; index < pad.buttons.length; index++) {
      pad.buttons[index] = { value: 0, pressed: false, touched: false };
    }
  });
}

// After a reload the saved calibration must be re-verified through the normal UI button.
export async function ensureGamepadReady(page: Page): Promise<void> {
  if (await page.locator('#input-source').inputValue() !== 'gamepad') {
    await page.getByLabel('Nguồn điều khiển', { exact: true }).selectOption('gamepad');
  }
  await page.getByRole('button', { name: 'Tìm thiết bị', exact: true }).click();
  await expect(page.locator('#input-device option[value="0"]')).toHaveCount(1, { timeout: 5000 });
  if (await page.locator('#input-device').inputValue() !== '0') {
    await page.getByLabel('Thiết bị', { exact: true }).selectOption('0', { timeout: 5000 });
  }
  const verify = page.locator('#verify-saved-calibration');
  if (await verify.count() > 0) await verify.click();
  await expect(page.locator('#start-stage')).toBeEnabled();
}

// Rear-axle route in the lesson's gear (see rearAxlePath): straight or an S-curve of radius-5 arcs to
// a target at the spawn's heading, straight - arc - straight to a target at another heading.
export function rearAxleRoute(stageId: StageId, profile: VehicleProfile): Vec3Data[] {
  const scenario = scenarios[stageId];
  const spawn = scenario.spawnByVehicle[profile.id];
  const frame = headingFrame(spawn.yawRad);
  const startRear = rearAxleCenter({ positionM: spawn.positionM, rotation: frame.rotation }, profile);
  const region = scenario.target.region;
  // A learner stops at the earlier of the target centre and the pose where the tyres touch a stop.
  const ends = [rearAxleCenter({
    positionM: [region.centerM[0], profile.centerOfMassHeightM, region.centerM[2]],
    rotation: headingFrame(region.headingRad).rotation,
  }, profile), ...wheelStops(scenario).map((stop) =>
    rearAxleCenter(wheelStopTouchingPose(scenario, stop, profile).pose, profile))];
  const fromStart = (rear: Vec3Data) => Math.hypot(rear[0] - startRear[0], rear[2] - startRear[2]);
  const targetRear = ends.reduce((best, rear) => fromStart(rear) < fromStart(best) ? rear : best);
  const gear = lessonGear(scenario);
  const route = rearAxlePath({ rearM: startRear, yawRad: spawn.yawRad },
    { rearM: targetRear, yawRad: region.headingRad },
    { radiusM: ROUTE_RADIUS_M, gear, spacingM: ROUTE_SPACING_M })
    .map(({ rearM }): Vec3Data => [rearM[0], rearM[1], rearM[2]]);
  // Straight on past the end, in the direction of travel (reversing: the car's backward axis).
  const overrunM = ROUTE_OVERRUN_M[stageId] ?? 0;
  const end = route[route.length - 1];
  const sense = gear === 'R' ? 1 : -1;
  const yaw = region.headingRad;
  for (let i = 1; i <= Math.round(overrunM / ROUTE_SPACING_M); i++) {
    route.push([end[0] + sense * Math.sin(yaw) * ROUTE_SPACING_M * i, end[1],
      end[2] + sense * Math.cos(yaw) * ROUTE_SPACING_M * i]);
  }
  return route;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Pure pursuit with the rear axle along `route`: moves `near` on to the route point nearest the axle
 * and steers for the point `lookaheadSamples` further on, or for the last one near the route's end.
 */
export function steerAlong(
  route: readonly Vec3Data[], near: number, { pose, headingRad }: VehicleTelemetry, profile: VehicleProfile,
  lookaheadSamples: number,
): { readonly near: number; readonly axis: number } {
  const rear = rearAxleCenter(pose, profile);
  const distanceM = ([x, , z]: Vec3Data) => Math.hypot(x - rear[0], z - rear[2]);
  while (near < route.length - 1 && distanceM(route[near + 1]) <= distanceM(route[near])) near++;
  const look = route[Math.min(route.length - 1, near + lookaheadSamples)];
  const dx = look[0] - rear[0], dz = look[2] - rear[2];
  const lateral = dx * Math.cos(headingRad) - dz * Math.sin(headingRad);
  const delta = Math.atan(profile.wheelbaseM * 2 * lateral / Math.max(dx * dx + dz * dz, 0.25));
  const wheel = clamp(delta * profile.steeringRatio / profile.steeringWheelLockRad, -1, 1);
  // Calibrated axis: +1 steers right; normalisation removes a 2% dead zone.
  const axis = Math.abs(wheel) < 1e-3 ? 0
    : Math.sign(wheel) * (STEERING_DEAD_ZONE + (1 - STEERING_DEAD_ZONE) * Math.abs(wheel));
  return { near, axis };
}
const fmt = (values: readonly number[]) => values.map((v) => v.toFixed(2)).join(',');

function describe(stageId: StageId, vehicleId: VehicleId, phase: string, snap: ObservationSnapshot, extra = ''): string {
  const tel = snap.telemetry;
  const step = scenarios[stageId].steps[snap.lesson?.stepIndex ?? -1]?.id ?? 'none';
  return `stage=${stageId} vehicle=${vehicleId} phase=${phase} step=${step}` +
    (tel ? ` simT=${tel.simulationTimeS.toFixed(1)} pos=${fmt(tel.pose.positionM)} heading=${tel.headingRad.toFixed(3)}` +
      ` speed=${tel.signedSpeedMps.toFixed(2)} gear=${tel.gear} PB=${tel.parkingBrake} ind=${tel.indicator}` : ' telemetry=none') +
    ` actors=${snap.actorsActive} age=${snap.telemetryAgeMs?.toFixed(0) ?? 'n/a'}ms ${extra}`;
}

type Poll = (input: PollInput) => Promise<ObservationSnapshot>;

const pollPage = (page: Page): Poll => (input) => page.evaluate((value) => window.parkObs.poll(value), input);

function lookButtons(held: number | null): Record<number, number> {
  return Object.fromEntries(LOOK_BUTTONS.map((button) => [button, button === held ? 1 : 0]));
}

/**
 * Performs the pre-reverse observation with the calibrated look buttons while holding the brake
 * (OBSERVATION_LOOKS). Each hold and release is timed in simulation seconds. Stops early, with
 * the look buttons released, once the attempt has an outcome or the session is no longer live.
 */
export async function observe(page: Page, poll: Poll = pollPage(page)): Promise<void> {
  const brake = { steering: 0, throttle: 0, brake: 1 };
  const hold = async (button: number | null, durationS: number): Promise<boolean> => {
    const input = { ...brake, buttons: lookButtons(button) };
    let fromS: number | null = null;
    let lastS: number | null = null;
    let lastAdvanceAt = Date.now();
    for (;;) {
      const snap = await poll(input);
      if (snap.outcome || snap.closed || snap.paused || !snap.session) return false;
      const nowS = snap.telemetry?.simulationTimeS ?? null;
      if (nowS !== null) {
        fromS ??= nowS;
        if (nowS - fromS >= durationS - 1e-6) return true;
        if (lastS === null || nowS > lastS) {
          lastS = nowS;
          lastAdvanceAt = Date.now();
        }
      }
      // Slow is fine (rain on CI's software GL runs well below real time); stopped is not. Same
      // rule as the drive phase: no simulation progress for STALL_MS of wall time.
      if (Date.now() - lastAdvanceAt > STALL_MS) {
        throw new Error(`simulation did not advance ${durationS}s while observing (simT=${nowS ?? 'none'})`);
      }
    }
  };
  try {
    for (const look of OBSERVATION_LOOKS) {
      if (!await hold(look.button, look.holdS)) return;
      if (!await hold(null, OBSERVATION_RELEASE_S)) return;
    }
  } finally {
    await poll({ ...brake, buttons: lookButtons(null) }).catch(() => undefined);
  }
}

export interface DriveOptions {
  /** Reverse without the observation checks; a failed attempt is then returned instead of thrown. */
  readonly skipObservation?: boolean;
  /** Wall time without the simulation advancing before the drive fails as stalled (default 15 s). */
  readonly stallMs?: number;
}

export interface DriveResult {
  readonly summary: AttemptSummary; readonly wallMs: number; readonly simulationS: number; readonly finalPositionM: Vec3Data | null;
  /** Final heading minus the target heading, wrapped to (-180, 180] degrees; null without telemetry. */
  readonly headingErrDeg: number | null;
  /** The seatbelt, hazard and ignition switches at the finish (#98); null without telemetry. */
  readonly switches: { readonly seatbelt: boolean; readonly hazard: boolean; readonly ignition: boolean } | null;
}

function headingErrorDeg(headingRad: number, targetRad: number): number {
  const diff = Math.atan2(Math.sin(headingRad - targetRad), Math.cos(headingRad - targetRad));
  return diff * 180 / Math.PI;
}

// Drives the active lesson through the normal gamepad axis/pedals and keyboard discrete keys.
export async function driveLesson(
  page: Page, stageId: StageId, vehicleId: VehicleId,
  log: (line: string) => void = () => undefined,
  operationTimeoutMs = BROWSER_OPERATION_TIMEOUT_MS,
  options: DriveOptions = {},
): Promise<DriveResult> {
  const profile = profiles[vehicleId];
  const scenario = scenarios[stageId];
  const route = rearAxleRoute(stageId, profile);
  const lastStep = scenario.steps.length - 1;
  const gear = lessonGear(scenario);
  const started = Date.now();
  let phase: 'prepare' | 'drive' | 'stop' | 'secure' = 'prepare';
  let near = 0;
  let input: PollInput = { steering: 0, throttle: 0, brake: 1 };
  let lastKeyAt = 0;
  let lastShift: { readonly at: number; readonly from: ShifterState } | null = null;
  let polledBrake = 0;
  let stoppedSinceSimS: number | null = null;
  let actorRestSinceSimS: number | null = null;
  let lastLogAt = 0;
  let firstSimS: number | null = null;
  let lastKnown = `stage=${stageId} vehicle=${vehicleId} phase=prepare telemetry=none (no observation yet)`;

  const bounded = <T>(work: Promise<T>, label: string): Promise<T> => boundedStep(work, operationTimeoutMs,
    () => new Error(`${label} unresponsive after ${operationTimeoutMs}ms (browser operation limit); last known: ${lastKnown}`));
  const pastDeadline = (simulationS: number | undefined) =>
    firstSimS !== null && simulationS !== undefined && simulationS - firstSimS > STAGE_DRIVE_DEADLINE_S;
  let lastSimS: number | null = null;
  let lastAdvanceAt = started;

  const press = async (code: string, now: number, gapMs = 700) => {
    if (now - lastKeyAt < gapMs) return;
    lastKeyAt = now;
    await bounded(page.keyboard.press(code), `keyboard ${code}`);
  };

  // One arrow toward `target` per SHIFT_STEP_S of wall time, only while the brake is held, and
  // only once telemetry shows the previous move (or it is overdue), so stale samples cannot overshoot.
  const shiftToward = async (tel: VehicleTelemetry, target: VehicleTelemetry['gear'], now: number) => {
    input = { ...input, brake: Math.max(input.brake, SHIFT_BRAKE) };
    const stick = shifterOf(tel);
    const move = pathTo(stick, target)[0];
    if (move === undefined || polledBrake < SHIFT_BRAKE) return;
    if (lastShift) {
      if (now - lastShift.at < SHIFT_STEP_S * 1000) return;
      const moved = lastShift.from.row !== stick.row || lastShift.from.seated !== stick.seated;
      if (!moved && now - lastShift.at < SHIFT_RETRY_MS) return;
    }
    lastShift = { at: now, from: stick };
    const key = SHIFT_KEYS[move];
    await bounded(page.keyboard.press(key), `keyboard ${key}`);
  };

  const poll = pollPage(page);
  // Simulation time of the last sample taken while observing; null before the first observation.
  let observedAtS: number | null = null;
  // True once the looks are fresh enough for the move-off that follows: set by an observation,
  // cleared when the car has to wait for an actor.
  let committedToMove = false;
  // Once the car has moved the reverse is recorded; only a rest of REVERSE_REST_S makes a new one,
  // which the actor-wait rule below covers.
  let hasMoved = false;
  const observeBounded = async () => {
    if (options.skipObservation) return;
    await observe(page, async (lookInput) => {
      const snap = await bounded(poll(lookInput), 'observation poll');
      lastKnown = describe(stageId, vehicleId, `${phase}/observe`, snap);
      observedAtS = snap.telemetry?.simulationTimeS ?? observedAtS;
      committedToMove = true;
      if (pastDeadline(snap.telemetry?.simulationTimeS)) {
        throw new Error(`${STAGE_DRIVE_DEADLINE_S}s drive deadline exceeded: ${lastKnown}`);
      }
      return snap;
    });
  };

  for (;;) {
    const now = Date.now();
    const snap = await bounded(poll(input), 'observation poll');
    polledBrake = input.brake;
    const where = (extra = '') => describe(stageId, vehicleId, phase, snap, extra);
    lastKnown = where();
    if (pastDeadline(snap.telemetry?.simulationTimeS)) {
      throw new Error(`${STAGE_DRIVE_DEADLINE_S}s drive deadline exceeded: ${where()}`);
    }
    if (snap.outcome) {
      if (snap.outcome.outcome === 'success' || options.skipObservation) {
        await bounded(releasePad(page), 'pad release');
        return { summary: snap.outcome, wallMs: Date.now() - started,
          simulationS: (snap.telemetry?.simulationTimeS ?? 0) - (firstSimS ?? 0),
          finalPositionM: snap.telemetry?.pose.positionM ?? null,
          headingErrDeg: snap.telemetry ? headingErrorDeg(snap.telemetry.headingRad, scenario.target.region.headingRad) : null,
          switches: snap.telemetry
            ? { seatbelt: snap.telemetry.seatbelt, hazard: snap.telemetry.hazard, ignition: snap.telemetry.ignition } : null };
      }
      throw new Error(`lesson failed (${snap.outcome.failureReason}, obstacle=${snap.outcome.obstacleId}): ${where()}`);
    }
    if (snap.closed) throw new Error(`session closed unexpectedly: ${where()}`);
    if (!snap.session) throw new Error(`no session observed: ${where()}`);
    if (snap.session.stageId !== stageId || snap.session.vehicleId !== vehicleId) {
      throw new Error(`wrong session identity ${snap.session.stageId}/${snap.session.vehicleId}: ${where()}`);
    }
    if (snap.paused) throw new Error(`session paused (${snap.paused}): ${where()}`);
    const tel = snap.telemetry;
    if (!tel || !snap.lesson) {
      if (snap.sinceStartMs > FIRST_SAMPLE_MS) throw new Error(`no telemetry/lesson within 10s: ${where()}`);
      continue;
    }
    if (snap.telemetryAgeMs !== null && snap.telemetryAgeMs > STALE_MS) {
      throw new Error(`stale telemetry ${snap.telemetryAgeMs.toFixed(0)}ms: ${where()}`);
    }
    const flat = [...tel.pose.positionM, ...tel.pose.rotation, tel.headingRad, tel.signedSpeedMps, tel.totalSpeedMps];
    if (!flat.every(Number.isFinite)) throw new Error(`non-finite telemetry: ${where()}`);
    firstSimS ??= tel.simulationTimeS;
    if (lastSimS === null || tel.simulationTimeS > lastSimS) {
      lastSimS = tel.simulationTimeS;
      lastAdvanceAt = now;
    } else if (now - lastAdvanceAt > (options.stallMs ?? STALL_MS)) {
      throw new Error(`simulation stalled for ${(options.stallMs ?? STALL_MS) / 1000}s: ${where()}`);
    }
    if (now - lastLogAt > 5000) { lastLogAt = now; log(where()); }

    const step = scenario.steps[snap.lesson.stepIndex];
    const speed = Math.abs(tel.signedSpeedMps);
    const rear = rearAxleCenter(tel.pose, profile);
    input = { steering: 0, throttle: 0, brake: 1 };

    // Lesson switches (#98): buckle up, and turn the hazard on, when the current step asks for it.
    const wantsBelt = step?.required.some((c) => c.kind === 'seatbelt' && c.buckled !== tel.seatbelt) === true;
    const wantsHazard = step?.required.some((c) => c.kind === 'hazard' && c.on !== tel.hazard) === true;
    if (phase === 'prepare' && (wantsBelt || wantsHazard)) {
      await press(wantsBelt ? 'KeyB' : 'KeyH', now);
      continue;
    }

    if (phase === 'prepare') {
      const needsAck = step?.required.some((c) => c.kind === 'acknowledgement') === true
        && !snap.lesson.acknowledgedStepIds.includes(step.id);
      if (needsAck && speed < 0.05) await press('KeyF', now, 1000);
      else if (step?.required.some((c) => c.kind === 'indicator' && c.value === 'right')
        && tel.indicator !== 'right') await press('KeyE', now);
      else if (snap.lesson.stepIndex >= lastStep - 1 && speed < 0.05) {
        if (tel.gear !== gear) await shiftToward(tel, gear, now);
        else if (tel.parkingBrake) await press('Space', now);
        else if (snap.lesson.stepIndex === lastStep) {
          await observeBounded();
          phase = 'drive';
        }
      }
      continue;
    }

    const steered = steerAlong(route, near, tel, profile, LOOKAHEAD_SAMPLES);
    near = steered.near;
    const { axis } = steered;

    if (phase === 'drive' && snap.actorsActive > 0) {
      // Yield to scripted actors: wait on the brake until every one has gone.
      input = { steering: 0, throttle: 0, brake: 1 };
      committedToMove = false;
      if (speed < ACTOR_WAIT_REST_MPS) actorRestSinceSimS ??= tel.simulationTimeS;
      else actorRestSinceSimS = null;
      continue;
    }
    if (phase === 'drive' && actorRestSinceSimS !== null) {
      // A long enough stop makes the next reverse a new one: look again before moving off.
      const restedS = tel.simulationTimeS - actorRestSinceSimS;
      actorRestSinceSimS = null;
      if (restedS >= ACTOR_WAIT_OBSERVE_S) {
        await observeBounded();
        continue;
      }
    }
    if (speed > ACTOR_WAIT_REST_MPS) hasMoved = true;
    if (phase === 'drive' && !options.skipObservation && !committedToMove && !hasMoved && speed < ACTOR_WAIT_REST_MPS
      && observedAtS !== null && tel.simulationTimeS - observedAtS > OBSERVATION_FRESH_S) {
      // Still at rest and the looks are about to age out of the window: look again, then go.
      await observeBounded();
      continue;
    }
    if (phase === 'drive') {
      if (near >= route.length - 3) phase = 'stop';
      else {
        const end = route[route.length - 1];
        const remainingM = Math.hypot(end[0] - rear[0], end[2] - rear[2]);
        if (TAPERED_STAGES.has(stageId)) {
          const approachMps = Math.min(TARGET_SPEED_MPS, Math.max(TAPERED_MIN_APPROACH_MPS, remainingM));
          input = { steering: axis, throttle: speed < approachMps ? 0.3 : 0, brake: speed > approachMps + 0.1 ? 0.5 : 0 };
          continue;
        }
        input = { steering: axis, throttle: speed < TARGET_SPEED_MPS ? 0.3 : 0, brake: speed > 0.9 ? 0.2 : 0 };
        continue;
      }
    }
    if (phase === 'stop') {
      input = { steering: axis, throttle: 0, brake: 1 };
      if (speed < 0.05) {
        stoppedSinceSimS ??= tel.simulationTimeS;
        if (tel.simulationTimeS - stoppedSinceSimS > 0.5) phase = 'secure';
      } else stoppedSinceSimS = null;
      continue;
    }
    input = { steering: 0, throttle: 0, brake: 0.5 };
    // Hazard off and engine off come before P and the brake: parking completes two seconds after those.
    if (tel.hazard) await press('KeyH', now);
    else if (tel.ignition) await press('KeyI', now);
    else if (tel.gear !== 'P') await shiftToward(tel, 'P', now);
    else if (!tel.parkingBrake) await press('Space', now);
  }
}
