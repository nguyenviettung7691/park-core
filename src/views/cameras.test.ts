import { describe, expect, it } from 'vitest';
import type { Vec3Data } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { RAMP_GRADE, rampTestBoxes } from '../vehicle/ramp-test-world';
import { chaseOccluders, overheadNearM } from './cameras';

const RISE_M = 2.8;
const RUN_M = RISE_M / RAMP_GRADE;
const ramp = rampTestBoxes({ gradeRise: RAMP_GRADE, rampLengthM: RUN_M, riseM: RISE_M });
/** An L1 slab (top 2.8, bottom 2.55) over the whole L0 area beside the ramp. */
const l1Slab: ColliderBox = {
  id: 'l1-slab', kind: 'ground', centerM: [30, 2.8 - 0.125, 0], halfExtentsM: [10, 0.125, 10], yawRad: 0,
};
const l0Slab: ColliderBox = {
  id: 'l0', kind: 'ground', centerM: [30, -0.125, 0], halfExtentsM: [10, 0.125, 10], yawRad: 0,
};
const multi = [l0Slab, l1Slab, ...ramp];
const ids = (boxes: readonly ColliderBox[]) => boxes.map((b) => b.id);

describe('chaseOccluders', () => {
  it('includes the slab above a car on L0', () => {
    const car: Vec3Data = [30, 0.6, 0];
    const result = ids(chaseOccluders(multi, car));
    expect(result).toContain('l1-slab');
    expect(result).not.toContain('l0');
  });

  it('excludes the ramp the car is driving on', () => {
    const car: Vec3Data = [0, 1.7, -RUN_M / 2];
    expect(ids(chaseOccluders(multi, car))).not.toContain('ramp');
  });

  it('includes a ground box off to the side only when all of it is above the car', () => {
    const car: Vec3Data = [0, 0.6, 0];
    // l1Slab does not cover (0, 0); its lowest point (2.55) is above the car.
    expect(ids(chaseOccluders(multi, car))).toContain('l1-slab');
    // The off-side L0 slab's lowest point (-0.25) is below the car.
    expect(ids(chaseOccluders(multi, car))).not.toContain('l0');
  });

  it('returns exactly the non-ground boxes on a flat map', () => {
    const flat: ColliderBox[] = [
      { id: 'ground', kind: 'ground', centerM: [0, -0.5, 0], halfExtentsM: [20, 0.5, 20], yawRad: 0 },
      { id: 'wall', kind: 'obstacle', centerM: [0, 1, -20], halfExtentsM: [20, 1, 0.05], yawRad: 0 },
      { id: 'curb', kind: 'curb', centerM: [3, 0.055, 0], halfExtentsM: [0.15, 0.055, 5], yawRad: 0 },
    ];
    expect(chaseOccluders(flat, [0, 0.52, 4])).toEqual([flat[1], flat[2]]);
  });
});

describe('overheadNearM', () => {
  it('cuts 0.4 m under the slab above a car on L0 (below any ceiling beam)', () => {
    expect(overheadNearM(multi, [30, 0.6, 0])).toBeCloseTo(20 - 1.95 + 0.4, 9);
  });

  it('is 0.1 on the open roof and on maps without an upper floor', () => {
    expect(overheadNearM(multi, [30, 3.4, 0])).toBe(0.1);
    expect(overheadNearM([l0Slab], [30, 0.6, 0])).toBe(0.1);
  });

  it('never goes below 0.1', () => {
    expect(overheadNearM(multi, [30, 0.6, 0], [], 1)).toBe(0.1);
  });

  it('cuts under the lowest ceiling over the footprint when the ramp above is parallel', () => {
    // A second ramp one storey up over the first, both climbing towards -Z.
    const lower = ramp.find((box) => box.id === 'ramp')!;
    const upper: ColliderBox = { ...lower, id: 'ramp-above',
      centerM: [lower.centerM[0], lower.centerM[1] + RISE_M, lower.centerM[2]] };
    const z = -RUN_M / 2, y = RISE_M / 2 + 0.52;
    const car: Vec3Data = [0, y, z];
    // Front corners 2.3 m up-slope (higher), rear corners 2.3 m down-slope (lower).
    const footprint: Vec3Data[] = [[-1, y + 2.3 * RAMP_GRADE, z - 2.3], [1, y + 2.3 * RAMP_GRADE, z - 2.3],
      [1, y - 2.3 * RAMP_GRADE, z + 2.3], [-1, y - 2.3 * RAMP_GRADE, z + 2.3]];
    const boxes = [...ramp, upper];
    const centre = overheadNearM(boxes, car);
    const near = overheadNearM(boxes, car, footprint);
    // The underside behind the car is 2.3 / 8 m lower than over its centre.
    expect(near - centre).toBeCloseTo(2.3 * RAMP_GRADE, 6);
    expect(near).toBeCloseTo(20 - (RISE_M + RISE_M / 2 - 0.25 / Math.cos(Math.atan(RAMP_GRADE)) -
      2.3 * RAMP_GRADE - y) + 0.4, 6);
  });
});
