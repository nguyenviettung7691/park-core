import { expect, test, type Page } from '@playwright/test';
import {
  driveLesson, LOOK_BACK_BUTTON, STAGE_DRIVE_DEADLINE_S, LOOK_LEFT_BUTTON, LOOK_RIGHT_BUTTON, observe, OBSERVATION_LOOKS, OBSERVATION_RELEASE_S,
  type ObservationSnapshot,
} from './lesson-driver';

const snapshot: ObservationSnapshot = {
  session: { generation: 1, stageId: 4, vehicleId: 'cuv' },
  telemetry: {
    simulationTimeS: 4.2, vehicleId: 'cuv',
    pose: { positionM: [0.1, 0.5, -3.25], rotation: [0, 0, 0, 1] },
    headingRad: 0.123, signedSpeedMps: -0.4, totalSpeedMps: 0.4, angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'R', parkingBrake: false, headlights: false, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'right', brake: 0,
  },
  lesson: { stageId: 4, stepIndex: 2, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] },
  outcome: null, paused: null, closed: false, actorsActive: 0, telemetryAgeMs: 5, sinceStartMs: 4000, telemetryCount: 10, ignored: 0,
};

// Test double: the first poll answers, every later poll never settles (frozen browser).
function frozenPage(): Page {
  let calls = 0;
  return {
    evaluate: () => (++calls === 1 ? Promise.resolve(snapshot) : new Promise(() => undefined)),
    keyboard: { press: () => Promise.resolve() },
  } as unknown as Page;
}

test('a never-resolving observation poll fails promptly with last known pose and step', async () => {
  const started = Date.now();
  const error = await driveLesson(frozenPage(), 4, 'cuv', undefined, 200).then(
    () => null, (caught: unknown) => caught as Error);
  expect(Date.now() - started).toBeLessThan(3000);
  expect(error?.message).toContain('observation poll unresponsive');
  expect(error?.message).toMatch(/stage=4 vehicle=cuv .*step=reverse-into-space/);
  expect(error?.message).toContain('pos=0.10,0.50,-3.25');
  expect(error?.message).toContain('heading=0.123');
});

// CI regression: the sedan stopped 0.16 m past the stage 6 aim point because it arrived at ~0.75 m/s.
// Stage 4 must keep the baseline drive control (no new braking) at the same distance and speed.
for (const stageId of [4, 6] as const) {
  test(`stage ${stageId} ${stageId === 6 ? 'slows' : 'keeps baseline speed'} within 0.3 m of the route end at 0.75 m/s`, async () => {
    const targetZ = stageId === 6 ? -7 : 0;
    const at = (bodyZ: number, speed: number): ObservationSnapshot => ({
      ...snapshot,
      session: { generation: 1, stageId, vehicleId: 'sedan' },
      telemetry: {
        ...snapshot.telemetry!, vehicleId: 'sedan', gear: 'R', parkingBrake: false, indicator: 'off',
        pose: { positionM: [stageId === 6 ? 5.4 : 2.9, 0.52, bodyZ], rotation: stageId === 6 ? [0, 1, 0, 0] : [0, 0, 0, 1] },
        headingRad: stageId === 6 ? Math.PI : 0, signedSpeedMps: -speed, totalSpeedMps: speed,
      },
      lesson: { stageId, stepIndex: stageId === 6 ? 2 : 3, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] },
    });
    // Stage 6 reverses toward -z, stage 4 toward +z; the last frame is 0.3 m of body travel short of the target.
    const far = stageId === 6 ? targetZ + 10 : targetZ - 7;
    const near = stageId === 6 ? targetZ + 0.3 : targetZ - 0.3;
    const frames = [at(far, 0), at(far + (stageId === 6 ? -6 : 6), 0.75), at(near, 0.75)];
    const sent: { brake: number; throttle: number }[] = [];
    let calls = 0;
    const page = {
      evaluate: (_fn: unknown, input: { brake: number; throttle: number }) => {
        sent.push(input);
        return calls < frames.length ? Promise.resolve(frames[calls++]) : new Promise(() => undefined);
      },
      keyboard: { press: () => Promise.resolve() },
    } as unknown as Page;
    await driveLesson(page, stageId, 'sedan', undefined, 100, { skipObservation: true }).catch(() => undefined);
    expect(sent[2].brake).toBe(0);
    expect(sent[3].throttle).toBe(0);
    if (stageId === 6) expect(sent[3].brake).toBeGreaterThan(0);
    else expect(sent[3].brake).toBe(0);
  });
}

test('the drive phase waits on the brake while scripted actors are active', async () => {
  const at = (bodyZ: number, speed: number, actorsActive: number): ObservationSnapshot => ({
    ...snapshot,
    session: { generation: 1, stageId: 4, vehicleId: 'sedan' },
    telemetry: {
      ...snapshot.telemetry!, vehicleId: 'sedan', gear: 'R', parkingBrake: false, indicator: 'off',
      pose: { positionM: [2.9, 0.52, bodyZ], rotation: [0, 0, 0, 1] },
      headingRad: 0, signedSpeedMps: -speed, totalSpeedMps: speed,
    },
    lesson: { stageId: 4, stepIndex: 3, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] },
    actorsActive,
  });
  const frames = [at(-7, 0, 0), at(-6, 0.3, 1), at(-6, 0, 0)];
  const sent: { steering: number; throttle: number; brake: number }[] = [];
  let calls = 0;
  const page = {
    evaluate: (_fn: unknown, input: { steering: number; throttle: number; brake: number }) => {
      sent.push(input);
      return calls < frames.length ? Promise.resolve(frames[calls++]) : new Promise(() => undefined);
    },
    keyboard: { press: () => Promise.resolve() },
  } as unknown as Page;
  await driveLesson(page, 4, 'sedan', undefined, 100, { skipObservation: true }).catch(() => undefined);
  expect(sent[2]).toEqual({ steering: 0, throttle: 0, brake: 1 });
  expect(sent[3].throttle).toBeGreaterThan(0);
  expect(sent[3].brake).toBe(0);
});

type SentInput = { steering: number; throttle: number; brake: number; buttons?: Record<number, number> };

// Test double driven by a script: each poll advances simulation time by 0.1 s.
function scriptedPage(frame: (simS: number, call: number) => ObservationSnapshot | null) {
  const sent: SentInput[] = [];
  let calls = 0;
  const page = {
    evaluate: (_fn: unknown, input?: SentInput) => {
      if (!input) return Promise.resolve(undefined); // releasePad
      sent.push(input);
      const next = frame(Number((calls * 0.1).toFixed(1)), calls++);
      return next ? Promise.resolve(next) : new Promise(() => undefined);
    },
    keyboard: { press: () => Promise.resolve() },
  } as unknown as Page;
  return { page, sent };
}

const stage4At = (simS: number, speed: number, actorsActive = 0): ObservationSnapshot => ({
  ...snapshot,
  session: { generation: 1, stageId: 4, vehicleId: 'sedan' },
  telemetry: {
    ...snapshot.telemetry!, simulationTimeS: simS, vehicleId: 'sedan', gear: 'R', parkingBrake: false, indicator: 'off',
    pose: { positionM: [2.9, 0.52, -7], rotation: [0, 0, 0, 1] },
    headingRad: 0, signedSpeedMps: -speed, totalSpeedMps: speed,
  },
  lesson: { stageId: 4, stepIndex: 3, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] },
  actorsActive,
});

/** The held look button per poll, with run lengths in polls (0.1 s each). */
function heldRuns(sent: readonly SentInput[]): { held: number | null; polls: number }[] {
  const runs: { held: number | null; polls: number }[] = [];
  for (const input of sent) {
    if (!input.buttons) continue;
    const pressed = Object.entries(input.buttons).filter(([, value]) => value > 0).map(([index]) => Number(index));
    expect(pressed.length).toBeLessThanOrEqual(1);
    const held = pressed[0] ?? null;
    if (runs.at(-1)?.held === held) runs.at(-1)!.polls++;
    else runs.push({ held, polls: 1 });
  }
  return runs;
}

test('observe holds look-back, look-left then look-right on the brake for simulation seconds', async () => {
  const { page, sent } = scriptedPage((simS) => stage4At(simS, 0));
  await observe(page);
  expect(sent.every((input) => input.throttle === 0 && input.brake === 1 && input.steering === 0)).toBe(true);
  // Each run lasts its hold plus the poll that first sees the hold elapsed.
  expect(heldRuns(sent)).toEqual([
    { held: LOOK_BACK_BUTTON, polls: 11 }, { held: null, polls: 4 },
    { held: LOOK_LEFT_BUTTON, polls: 17 }, { held: null, polls: 4 },
    { held: LOOK_RIGHT_BUTTON, polls: 27 }, { held: null, polls: 5 },
  ]);
  expect(OBSERVATION_LOOKS.reduce((sum, look) => sum + look.holdS + OBSERVATION_RELEASE_S, 0)).toBeLessThan(6.5);
});

test('observe stops with the look buttons released once the attempt has an outcome', async () => {
  const failed = { ...stage4At(0, 0), outcome: { outcome: 'fail' } as ObservationSnapshot['outcome'] };
  const { page, sent } = scriptedPage((simS, call) => (call < 5 ? stage4At(simS, 0) : failed));
  await observe(page);
  expect(sent.at(-1)?.buttons).toEqual({ [LOOK_LEFT_BUTTON]: 0, [LOOK_RIGHT_BUTTON]: 0, [LOOK_BACK_BUTTON]: 0 });
  expect(heldRuns(sent)[0]).toEqual({ held: LOOK_BACK_BUTTON, polls: 6 });
});

test('the driver observes before the first reverse and moves off straight after', async () => {
  const { page, sent } = scriptedPage((simS, call) => (call < 200 ? stage4At(simS, 0) : null));
  await driveLesson(page, 4, 'sedan', undefined, 100).catch(() => undefined);
  const firstThrottle = sent.findIndex((input) => input.throttle > 0);
  const looking = sent.map((input) => Object.values(input.buttons ?? {}).some((value) => value > 0));
  const lastLook = looking.lastIndexOf(true);
  expect(heldRuns(sent.slice(0, firstThrottle)).map((run) => run.held))
    .toEqual([LOOK_BACK_BUTTON, null, LOOK_LEFT_BUTTON, null, LOOK_RIGHT_BUTTON, null]);
  expect(lastLook).toBeLessThan(firstThrottle);
  // Only the final release (its polls plus the one that sees it elapse), the reset poll and one
  // braking poll that reads the new state separate the last look from moving off.
  expect(firstThrottle - lastLook).toBe(OBSERVATION_RELEASE_S * 10 + 4);
});

for (const [waitS, observes] of [[1.5, true], [0.5, false]] as const) {
  test(`a ${waitS} s stop for actors ${observes ? 'is' : 'is not'} followed by another observation`, async () => {
    // Observation ends at poll ~68; then the car reverses, stops for an actor, and the actor leaves.
    const waitPolls = waitS * 10;
    const { page, sent } = scriptedPage((simS, call) => {
      if (call < 75) return stage4At(simS, 0);
      if (call < 80) return stage4At(simS, 0.6);
      if (call < 80 + waitPolls) return stage4At(simS, 0, 1);
      return call < 260 ? stage4At(simS, 0) : null;
    });
    await driveLesson(page, 4, 'sedan', undefined, 100).catch(() => undefined);
    const looks = heldRuns(sent).filter((run) => run.held !== null).map((run) => run.held);
    const once = [LOOK_BACK_BUTTON, LOOK_LEFT_BUTTON, LOOK_RIGHT_BUTTON];
    expect(looks).toEqual(observes ? [...once, ...once] : once);
    const resumed = sent.findIndex((input, index) => index >= 80 + waitPolls && input.throttle > 0);
    expect(resumed).toBeGreaterThan(-1);
  });
}

test('the drive deadline counts simulated seconds, not wall time', async () => {
  // Each poll is a whole simulated second; the attempt never ends.
  const { page } = scriptedPage((_simS, call) => stage4At(call, 0));
  const error = await driveLesson(page, 4, 'sedan', undefined, 100, { skipObservation: true }).then(
    () => null, (caught: unknown) => caught as Error);
  expect(error?.message).toMatch(new RegExp(`^${STAGE_DRIVE_DEADLINE_S}s drive deadline exceeded: .*simT=1[01]\\d`));
});

test('a simulation that stops advancing fails as stalled', async () => {
  const { page } = scriptedPage(() => stage4At(4, 0));
  const error = await driveLesson(page, 4, 'sedan', undefined, 100, { skipObservation: true, stallMs: 200 }).then(
    () => null, (caught: unknown) => caught as Error);
  expect(error?.message).toMatch(/^simulation stalled for 0.2s: .*simT=4\.0/);
});

test('skipObservation drives without looking and returns the failed attempt', async () => {
  const failed = {
    ...stage4At(0, 0.3),
    outcome: { stageId: 4, vehicleId: 'sedan', outcome: 'fail', failureReason: 'missed-observation' } as ObservationSnapshot['outcome'],
  };
  const script = (simS: number, call: number) => (call < 10 ? stage4At(simS, 0) : failed);
  const skipped = scriptedPage(script);
  const result = await driveLesson(skipped.page, 4, 'sedan', undefined, 100, { skipObservation: true });
  expect(result.summary).toMatchObject({ outcome: 'fail', failureReason: 'missed-observation' });
  expect(skipped.sent.some((input) => input.buttons)).toBe(false);
  expect(skipped.sent.some((input) => input.throttle > 0)).toBe(true);

  const strict = scriptedPage(script);
  await expect(driveLesson(strict.page, 4, 'sedan', undefined, 100)).rejects.toThrow(/lesson failed \(missed-observation/);
});
