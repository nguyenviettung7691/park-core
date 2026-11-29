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
const mirrors: MirrorCentres = { rear: [0, 1.4, -0.4], left: [-0.9, 1.1, -0.6], right: [0.9, 1.1, -0.6] };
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

describe('look target dwell', () => {
  it('completes after 0.3 s dwell, not 0.25 s', () => {
    expect(DWELL_S).toBe(0.3);
    expect(lastCompletedS(run(() => rearPose, 36), 'mirror-rear')).not.toBeNull();
    expect(lastCompletedS(run(() => rearPose, 30), 'mirror-rear')).toBeNull();
  });
  it('a 120 deg/s sweep completes nothing', () => {
    const steps = Math.round((270 / 120) / DT);
    const s = run((i) => {
      const t = i * DT;
      const f = t / (steps * DT);
      const pitch = (f < 0.5 ? f * 2 : (1 - f) * 2) * 12 * D;
      return { yawRad: (110 - 120 * t) * D, pitchRad: pitch };
    }, steps);
    for (const t of ['mirror-rear', 'mirror-left', 'mirror-right', 'shoulder-left', 'shoulder-right', 'rear-window'] as const) {
      expect(lastCompletedS(s, t)).toBeNull();
    }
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
