import { describe, expect, it } from 'vitest';
import type { Vec3Data } from '../contracts';
import type { LearnerState } from './actors';
import { orientedRectangle } from './footprint';
import { gapDecision } from './pedestrian-gap';

const stretch = orientedRectangle([0, 0, -10], 0.25, 1, 0);
const ownFar = orientedRectangle([0, 0, -20], 0.25, 0.25, 0);

/** 1.8 x 4.6 learner box, heading 0 (nose -z); `noseZ` is the front edge. */
function learner(noseZ: number, speed: number, y = 0): LearnerState {
  const footprint = orientedRectangle([0, y, noseZ + 2.3], 0.9, 2.3, 0);
  return {
    footprint: footprint as readonly Vec3Data[],
    headingRad: 0,
    signedSpeedMps: speed,
    gear: 'D',
    parkingBrake: false,
    indicator: 'off',
  };
}

describe('gapDecision', () => {
  it('fast car 15 m away yields', () => {
    // centre z=5, nose z=2.7; sweeps 18 m to nose z=-15.3
    const l = { ...learner(2.7, 6) };
    expect(gapDecision(ownFar, stretch, 0, l)).toBe('yield');
  });

  it('slow far car goes', () => {
    expect(gapDecision(ownFar, stretch, 0, learner(2.7, 1))).toBe('go');
  });

  it('stopped car near but not on the stretch goes', () => {
    // stretch rear edge at z=-9; nose at -8 is 1 m away
    expect(gapDecision(ownFar, stretch, 0, learner(-8, 0))).toBe('go');
  });

  it('moving car within 2 m yields', () => {
    // nose 1.6 m from the stretch rear edge (z=-9); 0.5 m/s sweeps only 1.5 m
    expect(gapDecision(ownFar, stretch, 0, learner(-7.4, 0.5))).toBe('yield');
  });

  it('car stopped on the stretch is blocked', () => {
    expect(gapDecision(ownFar, stretch, 0, learner(-9.5, 0))).toBe('blocked');
  });

  it('walker already in the sweep of a moving car is committed', () => {
    const own = orientedRectangle([0, 0, -8], 0.25, 0.25, 0);
    expect(gapDecision(own, stretch, 0, learner(2.7, 6))).toBe('committed');
  });

  it('reversing car yields', () => {
    // centre z=0 (nose -2.3), speed -2 sweeps backwards to z=+6; stretch at z=+8
    const l: LearnerState = {
      ...learner(-2.3, -2),
    };
    const behind = orientedRectangle([0, 0, 8], 0.25, 1, 0);
    const ownAside = orientedRectangle([0, 0, 15], 0.25, 0.25, 0);
    expect(gapDecision(ownAside, behind, 0, l)).toBe('yield');
  });

  it('learner on another floor goes', () => {
    expect(gapDecision(ownFar, stretch, 0, learner(2.7, 6, 2.8))).toBe('go');
    const onTop = learner(-9.5, 6, 2.8);
    expect(gapDecision(ownFar, stretch, 0, onTop)).toBe('go');
  });
});
