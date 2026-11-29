import { describe, expect, it } from 'vitest';
import type { Vec3Data } from '../contracts';
import type { LookPose } from '../views/look';
import { lookPoseToward, type MirrorCentres } from '../views/look-targets';
import {
  DWELL_S,
  createLookTargets,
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

function run(pose: (i: number) => LookPose, steps: number, cockpitView = true): LookTargetState {
  let s = createLookTargets(mirrors);
  for (let i = 0; i < steps; i++) {
    s = stepLookTargets(s, { lookPose: pose(i), eyeLocal: eye, cockpitView }, (i + 1) * DT, DT);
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
  it('a 120 deg/s sweep completes nothing even though it passes through every mirror cone', () => {
    const poses = {
      left: lookPoseToward(eye, mirrors.left),
      rear: lookPoseToward(eye, mirrors.rear),
      right: lookPoseToward(eye, mirrors.right),
    };
    const PLATEAU = 25 * D;
    // piecewise-linear pitch over yaw (descending): holds each mirror's pitch around its yaw
    const knots: [number, number][] = [
      [110 * D, poses.left.pitchRad],
      [poses.left.yawRad + PLATEAU, poses.left.pitchRad],
      [poses.left.yawRad - PLATEAU, poses.left.pitchRad],
      [poses.rear.yawRad + PLATEAU, poses.rear.pitchRad],
      [poses.rear.yawRad - PLATEAU, poses.rear.pitchRad],
      [poses.right.yawRad + PLATEAU, poses.right.pitchRad],
      [poses.right.yawRad - PLATEAU, poses.right.pitchRad],
      [-160 * D, poses.right.pitchRad],
    ];
    const pitchAt = (yaw: number): number => {
      for (let k = 0; k < knots.length - 1; k++) {
        const [y0, p0] = knots[k];
        const [y1, p1] = knots[k + 1];
        if (yaw <= y0 && yaw >= y1) return y0 === y1 ? p0 : p0 + ((p1 - p0) * (y0 - yaw)) / (y0 - y1);
      }
      return knots[knots.length - 1][1];
    };
    const steps = Math.round(270 / 120 / DT);
    const pose = (i: number): LookPose => {
      const yawRad = (110 - 120 * i * DT) * D;
      return { yawRad, pitchRad: pitchAt(yawRad) };
    };
    const inCone = { 'mirror-rear': 0, 'mirror-left': 0, 'mirror-right': 0 };
    for (let i = 0; i < steps; i++) {
      const on = targetsOn(pose(i), eye, mirrors);
      for (const t of Object.keys(inCone) as (keyof typeof inCone)[]) if (on.has(t)) inCone[t] += DT;
    }
    for (const t of Object.keys(inCone) as (keyof typeof inCone)[]) {
      expect(inCone[t]).toBeGreaterThanOrEqual(0.3 - 1e-9);
    }
    const s = run(pose, steps);
    for (const t of ['mirror-rear', 'mirror-left', 'mirror-right', 'shoulder-left', 'shoulder-right', 'rear-window'] as const) {
      expect(lastCompletedS(s, t)).toBeNull();
    }
  });
  it('a 35-step (0.292 s) hold stays incomplete', () => {
    expect(lastCompletedS(run(() => rearPose, 35), 'mirror-rear')).toBeNull();
  });
  it('a single fast step mid-hold resets dwell', () => {
    const jumped: LookPose = { yawRad: rearPose.yawRad + 2 * D, pitchRad: rearPose.pitchRad };
    // 2 deg in one step = 240 deg/s; both poses stay inside the cone
    const pose = (i: number): LookPose => (i < 20 ? rearPose : jumped);
    expect(lastCompletedS(run(pose, 40), 'mirror-rear')).toBeNull();
    expect(lastCompletedS(run(() => rearPose, 40), 'mirror-rear')).not.toBeNull();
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
