import { describe, expect, it } from 'vitest';
import { CARPARK_FLOORS_Y, carparkRamps } from '../maps/carpark';
import { environmentDimensions } from '../environments';
import { basement, basementFloor } from '../maps/basement';
import { floorHeightAt } from '../floor-profile';
import { coversWholeMap, isCovered, nearOutside } from './covered';

describe('isCovered', () => {
  it('covers the whole garage and nothing outside its bounds', () => {
    expect(isCovered('garage', [0, 1.2, 0])).toBe(true);
    const [w, , d] = environmentDimensions.garage;
    expect(isCovered('garage', [w / 2 + 1, 1.2, 0])).toBe(false);
    expect(isCovered('garage', [0, 1.2, d / 2 + 1])).toBe(false);
  });

  it('leaves open maps uncovered', () => {
    expect(isCovered('roadside', [0, 1.2, 0])).toBe(false);
    expect(isCovered('park', [0, 1.2, 0])).toBe(false);
  });

  it('covers car park L0 and L1 inside the deck footprint but not the open roof', () => {
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[0] + 1.2, 0])).toBe(true);
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[1] + 1.2, 0])).toBe(true);
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[2] + 1.2, 0])).toBe(false);
  });

  it('treats car park points outside the deck footprint as outdoor', () => {
    const [w, , d] = environmentDimensions.carpark;
    expect(isCovered('carpark', [w / 2 + 1, 1.2, 0])).toBe(false);
    expect(isCovered('carpark', [0, 1.2, d / 2 + 1])).toBe(false);
  });

  describe('car park ramp strip (no L2 slab over it)', () => {
    const { footZ, headZ, laneX, grade } = carparkRamps;
    const x = (laneX[0] + laneX[1]) / 2;
    /** A point `h` above the ramp whose foot is on deck `baseY`, a fraction `t` of the way up. */
    const onRamp = (baseY: number, t: number, h: number): [number, number, number] => {
      const z = footZ + (headZ - footZ) * t;
      return [x, baseY + (footZ - z) * grade + h, z];
    };

    it('keeps a car on the lower ramp (L0 to L1) covered by the upper ramp above it', () => {
      for (const t of [0.05, 0.5, 0.95]) {
        expect(isCovered('carpark', onRamp(CARPARK_FLOORS_Y[0], t, 0.5))).toBe(true);
        expect(isCovered('carpark', onRamp(CARPARK_FLOORS_Y[0], t, 1.2))).toBe(true);
      }
    });

    it('leaves a car on the upper ramp (L1 to L2) outdoors', () => {
      for (const t of [0.05, 0.5, 0.95]) {
        expect(isCovered('carpark', onRamp(CARPARK_FLOORS_Y[1], t, 0.5))).toBe(false);
        expect(isCovered('carpark', onRamp(CARPARK_FLOORS_Y[1], t, 1.2))).toBe(false);
      }
    });

    it('still covers L1 just off the strip beside the upper ramp', () => {
      expect(isCovered('carpark', [laneX[1] + 1, CARPARK_FLOORS_Y[1] + 1.2, 0])).toBe(true);
    });
  });
});

describe('nearOutside', () => {
  const { upLineX, downLineX, topLineZ, southLineZ, rampZ: [headZ, footZ], topY } = basement;
  const onFloor = (x: number, z: number) =>
    nearOutside('garage', [x, floorHeightAt(basementFloor, x, z), z]);

  it('is 0 on the parking floor, half way up each ramp 0.5, and 1 on the top lane', () => {
    expect(nearOutside('garage', [0, 0, 0])).toBe(0);
    for (const x of [upLineX, downLineX]) {
      expect(onFloor(x, southLineZ)).toBe(0);
      expect(onFloor(x, (headZ + footZ) / 2)).toBeCloseTo(0.5, 9);
      expect(onFloor(x, topLineZ)).toBe(1);
    }
    expect(onFloor(0, topLineZ)).toBe(1);
  });

  it('never flickers with the few millimetres a car moves on its springs', () => {
    for (const bobM of [-0.03, -0.006, 0.006, 0.03]) {
      expect(nearOutside('garage', [0, bobM, 0])).toBe(0);
      expect(nearOutside('garage', [0, topY + bobM, topLineZ])).toBe(1);
    }
  });

  it.each([['up', upLineX], ['down', downLineX]] as const)(
    'rises evenly along the %s ramp, by less than 0.05 a metre', (_name, x) => {
      const stepM = 0.25;
      let last = onFloor(x, southLineZ);
      for (let z = southLineZ - stepM; z >= topLineZ; z -= stepM) {
        const next = onFloor(x, z);
        expect(next).toBeGreaterThanOrEqual(last);
        expect(next - last).toBeLessThan(0.05 * stepM);
        last = next;
      }
      expect(last).toBe(1);
    });

  it('is 0 on every other map, at any height, and for a height that is not a number', () => {
    for (const id of ['roadside', 'alley', 'two-way', 'park', 'carpark'] as const) {
      for (const y of [0, 1.5, 3, 6]) expect(nearOutside(id, [0, y, 0])).toBe(0);
    }
    expect(nearOutside('garage', [0, NaN, 0])).toBe(0);
  });
});

describe('coversWholeMap', () => {
  it('is true only for the garage, which is covered at every corner', () => {
    expect(coversWholeMap('garage')).toBe(true);
    const [w, h, d] = environmentDimensions.garage;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      expect(isCovered('garage', [sx * (w / 2 - 0.1), h - 0.1, sz * (d / 2 - 0.1)])).toBe(true);
    }
    for (const id of ['roadside', 'alley', 'two-way', 'park', 'carpark'] as const) {
      expect(coversWholeMap(id)).toBe(false);
    }
  });
});
