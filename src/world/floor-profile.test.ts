import { describe, expect, it } from 'vitest';
import type { FloorProfile } from '../contracts';
import { floorHeightAt, floorPoseAt } from './floor-profile';

/** 1 in 8 ramp from street level (y = 3) at z = -24 down to y = 0 at z = 0. */
const RAMP: FloorProfile = [
  { x: [21, 25.6], z: [-24, 0], y: [3, 0] },
  { x: [21, 25.6], z: [-42, -24], y: [3, 3] },
];
const HALF_BASE_M = 1.35;

describe('floor profile', () => {
  it('is 0 off every patch, 3 at the top, 1.5 half way', () => {
    expect(floorHeightAt(RAMP, 0, 0)).toBe(0);
    expect(floorHeightAt(RAMP, 23, -30)).toBe(3);
    expect(floorHeightAt(RAMP, 23, -12)).toBeCloseTo(1.5, 12);
  });

  it('includes the patch edges, and the first patch containing the point wins', () => {
    expect(floorHeightAt(RAMP, 21, -42)).toBe(3);
    expect(floorHeightAt(RAMP, 25.6, -24)).toBe(3);
    expect(floorHeightAt(RAMP, 25.61, -24)).toBe(0);
    const lower: FloorProfile = [{ x: [21, 25.6], z: [-24, 0], y: [1, 1] }, ...RAMP];
    expect(floorHeightAt(lower, 23, -24)).toBe(1);
  });

  it('pitches a car facing uphill by +atan(1/8) and downhill by -atan(1/8)', () => {
    const up = floorPoseAt(RAMP, 23, -12, 0, HALF_BASE_M);
    const down = floorPoseAt(RAMP, 23, -12, Math.PI, HALF_BASE_M);
    expect(up.pitchRad).toBeCloseTo(Math.atan(1 / 8), 9);
    expect(down.pitchRad).toBeCloseTo(-Math.atan(1 / 8), 9);
    expect(up.y).toBeCloseTo(1.5, 9);
    expect(down.y).toBeCloseTo(1.5, 9);
  });

  it('stays level across the slope', () => {
    const across = floorPoseAt(RAMP, 23, -12, Math.PI / 2, HALF_BASE_M);
    expect(across.pitchRad).toBeCloseTo(0, 9);
    expect(across.y).toBeCloseTo(1.5, 9);
  });

  it('halves the pitch with one axle on the slope', () => {
    const foot = floorPoseAt(RAMP, 23, 0, 0, HALF_BASE_M);
    const top = floorPoseAt(RAMP, 23, -24, 0, HALF_BASE_M);
    for (const pose of [foot, top]) expect(pose.pitchRad).toBeCloseTo(Math.atan(1 / 16), 9);
    expect(foot.y).toBeCloseTo(HALF_BASE_M / 16, 9);
    expect(top.y).toBeCloseTo(3 - HALF_BASE_M / 16, 9);
  });
});
