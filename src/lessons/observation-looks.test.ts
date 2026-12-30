import { describe, expect, it } from 'vitest';
import type { BodyPose, ObservationTarget, Vec3Data } from '../contracts';
import type { LookPose } from '../views/look';
import { createLookController } from '../views/look';
import { angleBetween, lookPoseToward, mirrorCentres, viewDirection, type MirrorCentres } from '../views/look-targets';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import { collidersForEnvironment } from '../world/colliders';
import { mapLayouts, sightBlockers } from '../world/maps/index';
import { roundMirrorsInView } from '../world/round-mirror-sight';
import {
  DWELL_S,
  LOOK_SPEED_WINDOW_STEPS,
  MAX_LOOK_SPEED_RAD_S,
  createLookTargets,
  LOOK_TARGETS,
  lastCompletedS,
  stepLookTargets,
  targetsOn,
  type LookTargetState,
} from './observation-looks';

const DT = 1 / 120;
const D = Math.PI / 180;
const eye: Vec3Data = [0, 1.2, 0];
const mirrors: MirrorCentres = { rear: [0, 1.285, -0.4], left: [-0.9, 1.048, -0.6], right: [0.9, 1.106, -0.6] };
const rearPose = lookPoseToward(eye, mirrors.rear);

function run(
  pose: (i: number) => LookPose, steps: number, cockpitView = true,
  f: { readonly eye: Vec3Data; readonly mirrors: MirrorCentres } = { eye, mirrors },
): LookTargetState {
  let s = createLookTargets(f.mirrors);
  for (let i = 0; i < steps; i++) {
    s = stepLookTargets(s, { lookPose: pose(i), eyeLocal: f.eye, cockpitView }, (i + 1) * DT, DT);
  }
  return s;
}

describe('targetsOn thresholds', () => {
  it('mirror cone is 18 degrees', () => {
    const on = (off: number) =>
      targetsOn({ yawRad: rearPose.yawRad, pitchRad: rearPose.pitchRad + off * D }, eye, mirrors);
    expect(on(17.5).has('mirror-rear')).toBe(true);
    expect(on(18.5).has('mirror-rear')).toBe(false);
  });
  it('shoulder and rear window yaw thresholds', () => {
    const at = (deg: number) => targetsOn({ yawRad: deg * D, pitchRad: 0 }, eye, mirrors);
    expect(at(89).has('shoulder-left')).toBe(false);
    expect(at(90.5).has('shoulder-left')).toBe(true);
    expect(at(-134).has('rear-window')).toBe(false);
    expect(at(-136).has('rear-window')).toBe(true);
    const both = at(-140);
    expect(both.has('shoulder-right')).toBe(true);
    expect(both.has('rear-window')).toBe(true);
  });
});

describe('looking into a round mirror of the map (#202)', () => {
  /** Where a learner waits before a corner: at the head of the ramp in the car park, before the gateway's lane in the basement. */
  const waiting = [
    { id: 'carpark', at: [-15.4, 2.8, -13.6], yawRad: 0, mirror: 2 },
    { id: 'garage', at: [14.5, 3, -29], yawRad: -Math.PI / 2, mirror: 3 },
  ] as const;
  const places = waiting.flatMap((place) => Object.values(profiles).map((profile) => ({ ...place, profile, name: `${profile.id} in the ${place.id}` })));

  it.each(places)('is no check of the mirrors of the $name, but a look into those is', ({ id, at, yawRad, mirror, profile }) => {
    const contract = deriveVehicleAssetContract(profile), seat = contract.driverEyeLocalM, centres = mirrorCentres(contract.mirrors);
    const pose: BodyPose = {
      positionM: [at[0], at[1] + profile.centerOfMassHeightM, at[2]], rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)],
    };
    const { roundMirrors } = mapLayouts[id], walls = sightBlockers(id, collidersForEnvironment(id));
    const inView = roundMirrorsInView(roundMirrors!, walls, pose, seat);
    expect(inView).toHaveLength(1);
    const looks = (toward: Vec3Data) => {
      const lookPose = lookPoseToward(seat, toward);
      let state = createLookTargets(centres);
      for (let i = 0; i < 240; i++) {
        state = stepLookTargets(state, { lookPose, eyeLocal: seat, cockpitView: true, roundMirrors: () => inView }, (i + 1) * DT, DT);
      }
      return LOOK_TARGETS.filter((target) => lastCompletedS(state, target) !== null);
    };
    // Right where it hangs, seen from the car.
    const [x, y, z] = inView[0]!, far = Math.hypot(x - seat[0], y - seat[1], z - seat[2]);
    const hangs = roundMirrors![mirror]!.at, eyeY = pose.positionM[1] + seat[1];
    expect(y - seat[1]).toBeCloseTo(hangs[1] - eyeY, 6);
    expect(far).toBeLessThan(12);
    expect(looks(inView[0]!)).toEqual([]);
    expect(looks(centres.rear)).toEqual(['mirror-rear']);
    expect(looks(centres.left)).toEqual(['mirror-left']);
  });

  it('leaves the rest of the way round the mirror of the car as it was, also when a round one is near', () => {
    const at = (deg: number): Vec3Data => {
      const [dx, dy, dz] = viewDirection({ yawRad: rearPose.yawRad + deg * D, pitchRad: rearPose.pitchRad });
      return [eye[0] + 8 * dx, eye[1] + 8 * dy, eye[2] + 8 * dz];
    };
    const on = (deg: number, round: number) => targetsOn(
      { yawRad: rearPose.yawRad + deg * D, pitchRad: rearPose.pitchRad }, eye, mirrors, () => [at(round)]).has('mirror-rear');
    expect([-15, 0, 8, 11, 14, 17].map((deg) => on(deg, 14))).toEqual([true, true, true, false, false, false]);
    // Between the two: the nearer one.
    expect([2, 3, 4, 5].map((deg) => on(deg, 7))).toEqual([true, true, false, false]);
    // This one hangs behind the mirror of the car.
    expect([2, 4, 6].map((deg) => on(deg, 4))).toEqual([true, true, true]);
  });
});

describe('targetsOn mirror handedness', () => {
  it('left and right mirrors are on at their own pose only', () => {
    const left = targetsOn(lookPoseToward(eye, mirrors.left), eye, mirrors);
    const right = targetsOn(lookPoseToward(eye, mirrors.right), eye, mirrors);
    expect(left.has('mirror-left')).toBe(true);
    expect(left.has('mirror-right')).toBe(false);
    expect(right.has('mirror-right')).toBe(true);
    expect(right.has('mirror-left')).toBe(false);
  });
});

describe('look target dwell', () => {
  it('completes after 0.3 s dwell, not 0.25 s', () => {
    expect(DWELL_S).toBe(0.3);
    expect(lastCompletedS(run(() => rearPose, 36), 'mirror-rear')).not.toBeNull();
    expect(lastCompletedS(run(() => rearPose, 30), 'mirror-rear')).toBeNull();
  });
  it('a 35-step (0.292 s) hold stays incomplete', () => {
    expect(lastCompletedS(run(() => rearPose, 35), 'mirror-rear')).toBeNull();
  });
  it('a fast jump inside the cone resets dwell', () => {
    const down: LookPose = { yawRad: rearPose.yawRad, pitchRad: rearPose.pitchRad - 6 * D };
    const up: LookPose = { yawRad: rearPose.yawRad, pitchRad: rearPose.pitchRad + 6 * D };
    // 12 deg within one step reads as 120 deg/s over the 0.1 s speed window; both poses are in the cone
    const pose = (i: number): LookPose => (i < 20 ? down : up);
    expect(lastCompletedS(run(pose, 60), 'mirror-rear')).toBeNull();
    expect(lastCompletedS(run(() => down, 60), 'mirror-rear')).not.toBeNull();
  });
  it('a small one-step jump (one render frame of mouse motion) does not reset dwell', () => {
    const jumped: LookPose = { yawRad: rearPose.yawRad + 2 * D, pitchRad: rearPose.pitchRad };
    // 2 deg in one step is 240 deg/s step to step but 20 deg/s over the 0.1 s window
    const pose = (i: number): LookPose => (i < 20 ? rearPose : jumped);
    const s = run(pose, 40);
    expect(s.dwellS['mirror-rear']).toBeCloseTo(40 * DT, 9);
    expect(lastCompletedS(s, 'mirror-rear')).toBeCloseTo(40 * DT, 9);
  });
  it('chase view completes nothing', () => {
    expect(lastCompletedS(run(() => rearPose, 60, false), 'mirror-rear')).toBeNull();
  });
  it('holding refreshes lastCompletedS', () => {
    const a = lastCompletedS(run(() => rearPose, 40), 'mirror-rear')!;
    const b = lastCompletedS(run(() => rearPose, 80), 'mirror-rear')!;
    expect(b).toBeGreaterThan(a);
    expect(b).toBeCloseTo(80 * DT, 9);
  });
  it('is deterministic', () => {
    const pose = (i: number): LookPose => ({ yawRad: Math.sin(i / 50) * 2, pitchRad: 0.1 });
    expect(run(pose, 600)).toEqual(run(pose, 600));
  });
});

/** look.ts MOUSE_RAD_PER_PX: one pixel of mouse movement turns the free pose by 0.002 rad. */
const RAD_PER_PX = 0.002;
const MIRROR_IDS = [['mirror-rear', 'rear'], ['mirror-left', 'left'], ['mirror-right', 'right']] as const;

interface Fixture {
  readonly name: string;
  readonly eye: Vec3Data;
  readonly mirrors: MirrorCentres;
}

const vehicles: readonly Fixture[] = (Object.keys(profiles) as (keyof typeof profiles)[]).map((id) => ({
  name: id,
  eye: profiles[id].driverEyeLocalM,
  mirrors: mirrorCentres(deriveVehicleAssetContract(profiles[id]).mirrors),
}));

/**
 * Drives the real look controller with mouse movement along `path` (pose at time t), as the
 * preview does: each render frame's whole delta lands on the frame's first fixed step.
 * Returns the look-target state and the first completion time per target.
 */
function mouseRun(
  f: Fixture, path: (t: number) => LookPose, durationS: number, stepsPerFrame: number,
): { state: LookTargetState; first: Map<string, number> } {
  const look = createLookController();
  let state = createLookTargets(f.mirrors);
  const first = new Map<string, number>();
  const steps = Math.round(durationS / DT);
  let applied: LookPose = { yawRad: 0, pitchRad: 0 };
  for (let i = 0; i < steps; i++) {
    let mouseDx = 0;
    let mouseDy = 0;
    if (i % stepsPerFrame === 0) {
      // movement up to the end of this render frame, rounded to whole pixels like a real mouse
      const want = path(Math.min(durationS, (i + stepsPerFrame) * DT));
      mouseDx = Math.round(-(want.yawRad - applied.yawRad) / RAD_PER_PX);
      mouseDy = Math.round(-(want.pitchRad - applied.pitchRad) / RAD_PER_PX);
      applied = { yawRad: applied.yawRad - mouseDx * RAD_PER_PX, pitchRad: applied.pitchRad - mouseDy * RAD_PER_PX };
    }
    look.step({ mouseDx, mouseDy, stickX: 0, stickY: 0, glance: null, recenter: false }, DT);
    state = stepLookTargets(state, { lookPose: look.pose(), eyeLocal: f.eye, cockpitView: true }, (i + 1) * DT, DT);
    for (const t of LOOK_TARGETS) {
      if (!first.has(t) && lastCompletedS(state, t) !== null) first.set(t, (i + 1) * DT);
    }
  }
  return { state, first };
}

describe('look speed window', () => {
  it('measures over 12 fixed steps (0.1 s)', () => {
    expect(LOOK_SPEED_WINDOW_STEPS).toBe(12);
    expect(LOOK_SPEED_WINDOW_STEPS * DT).toBeCloseTo(0.1, 12);
    expect(MAX_LOOK_SPEED_RAD_S).toBeCloseTo(90 * D, 12);
  });
});

describe('real vehicle mirror cones', () => {
  it('each mirror is on within 18 deg of its glass centre and off beyond, for both vehicles', () => {
    for (const v of vehicles) {
      for (const [target, id] of MIRROR_IDS) {
        const centre = lookPoseToward(v.eye, v.mirrors[id]);
        const at = (offDeg: number) =>
          targetsOn({ yawRad: centre.yawRad, pitchRad: centre.pitchRad + offDeg * D }, v.eye, v.mirrors);
        const label = `${v.name} ${target}`;
        expect(at(0).has(target), label).toBe(true);
        expect(at(17.5).has(target), label).toBe(true);
        expect(at(-17.5).has(target), label).toBe(true);
        expect(at(18.5).has(target), label).toBe(false);
        expect(at(-18.5).has(target), label).toBe(false);
        // at a mirror's own pose no other mirror is on
        for (const [other] of MIRROR_IDS) if (other !== target) expect(at(0).has(other), label).toBe(false);
      }
    }
  });
});

describe('mouse look and frame rate', () => {
  const MODERATE_RAD_S = 60 * D;

  it('a moderate mouse turn to each mirror then a 0.4 s hold completes it, at 120 Hz and 30 fps', () => {
    for (const v of vehicles) {
      for (const [target, id] of MIRROR_IDS) {
        const goal = lookPoseToward(v.eye, v.mirrors[id]);
        const turnS = Math.hypot(goal.yawRad, goal.pitchRad) / MODERATE_RAD_S;
        const path = (t: number): LookPose => {
          const k = Math.min(1, t / turnS);
          return { yawRad: goal.yawRad * k, pitchRad: goal.pitchRad * k };
        };
        for (const stepsPerFrame of [1, 4]) {
          const label = `${v.name} ${target} ${120 / stepsPerFrame} fps`;
          const { state } = mouseRun(v, path, turnS + 0.4, stepsPerFrame);
          expect(lastCompletedS(state, target), label).not.toBeNull();
        }
      }
    }
  });

  it('a 30 deg/s pan through the rear mirror cone completes at 30 fps as at 120 Hz', () => {
    for (const v of vehicles) {
      const centre = lookPoseToward(v.eye, v.mirrors.rear);
      const start = centre.yawRad + 30 * D;
      const durationS = 2;
      // first 0.25 s: settle at the start pose (outside the cone); then pan at 30 deg/s
      const path = (t: number): LookPose => ({
        yawRad: start - 30 * D * Math.max(0, t - 0.25),
        pitchRad: centre.pitchRad,
      });
      const fast = mouseRun(v, path, durationS, 1);
      const slow = mouseRun(v, path, durationS, 4);
      // at 30 fps the pan moves 1 deg on every 4th step: 120 deg/s step to step
      const at120 = fast.first.get('mirror-rear');
      const at30 = slow.first.get('mirror-rear');
      expect(at120, v.name).toBeDefined();
      expect(at30, v.name).toBeDefined();
      expect(Math.abs(at30! - at120!), v.name).toBeLessThanOrEqual(4 * DT + 1e-9);
    }
  });
});

/** Unit vector slerp from a to b. */
function slerp(a: Vec3Data, b: Vec3Data, k: number): Vec3Data {
  const theta = angleBetween(a, b);
  if (theta < 1e-12) return a;
  const wa = Math.sin((1 - k) * theta) / Math.sin(theta);
  const wb = Math.sin(k * theta) / Math.sin(theta);
  return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
}

/**
 * A sweep at constant angular speed from yaw +110 deg through the left, rear and right mirror
 * centres to yaw -160 deg (so through both shoulders and the rear window).
 */
function sweep(f: Fixture, speedRadS: number): { poses: LookPose[]; inConeS: Partial<Record<ObservationTarget, number>> } {
    const toward = (id: 'rear' | 'left' | 'right') => viewDirection(lookPoseToward(f.eye, f.mirrors[id]));
  const left = lookPoseToward(f.eye, f.mirrors.left);
  const right = lookPoseToward(f.eye, f.mirrors.right);
  const waypoints: Vec3Data[] = [
    viewDirection({ yawRad: 110 * D, pitchRad: left.pitchRad }),
    toward('left'),
    toward('rear'),
    toward('right'),
    viewDirection({ yawRad: -100 * D, pitchRad: right.pitchRad }),
    viewDirection({ yawRad: -160 * D, pitchRad: 0 }),
  ];
  const poses: LookPose[] = [];
  const stepRad = speedRadS * DT;
  for (let w = 0; w < waypoints.length - 1; w++) {
    const a = waypoints[w];
    const b = waypoints[w + 1];
    const n = Math.max(1, Math.ceil(angleBetween(a, b) / stepRad));
    for (let k = w === 0 ? 0 : 1; k <= n; k++) poses.push(lookPoseToward([0, 0, 0], slerp(a, b, k / n)));
  }
  const inConeS: Partial<Record<ObservationTarget, number>> = {};
  for (const p of poses) {
    const on = targetsOn(p, f.eye, f.mirrors);
    for (const [t] of MIRROR_IDS) inConeS[t] = (inConeS[t] ?? 0) + (on.has(t) ? DT : 0);
  }
  return { poses, inConeS };
}

describe('anti-spin sweep', () => {
  const fixtures: readonly Fixture[] = [{ name: 'fixture', eye, mirrors }, ...vehicles];

  it('a 95-100 deg/s sweep through every target completes nothing', () => {
    for (const f of fixtures) {
      const { poses, inConeS } = sweep(f, 99 * D);
      // precondition: the sweep spends at least 0.3 s in each mirror cone ...
      for (const [t, s] of Object.entries(inConeS)) expect(s, `${f.name} ${t}`).toBeGreaterThanOrEqual(0.3);
      // ... moves at 95-100 deg/s step to step ...
      const degPerS = (a: number, b: number) =>
        angleBetween(viewDirection(poses[a]), viewDirection(poses[b])) / ((b - a) * DT) / D;
      for (let i = 1; i < poses.length; i++) {
        expect(degPerS(i - 1, i), `${f.name} step ${i}`).toBeGreaterThanOrEqual(95);
        expect(degPerS(i - 1, i), `${f.name} step ${i}`).toBeLessThanOrEqual(100);
      }
      // ... and over the 0.1 s window it stays above the limit (corners at the mirrors cut it a little)
      for (let i = LOOK_SPEED_WINDOW_STEPS; i < poses.length; i++) {
        expect(degPerS(i - LOOK_SPEED_WINDOW_STEPS, i), `${f.name} step ${i}`).toBeGreaterThan(90);
      }
      const s = run((i) => poses[i], poses.length, true, f);
      for (const t of LOOK_TARGETS) expect(lastCompletedS(s, t), `${f.name} ${t}`).toBeNull();
    }
  });

  it('a 120 deg/s sweep through every target completes nothing', () => {
    for (const f of fixtures) {
      const { poses } = sweep(f, 120 * D);
      const s = run((i) => poses[i], poses.length, true, f);
      for (const t of LOOK_TARGETS) expect(lastCompletedS(s, t), `${f.name} ${t}`).toBeNull();
    }
  });
});
