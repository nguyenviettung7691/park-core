import { describe, expect, it } from 'vitest';
import { CARPARK_FLOORS_Y, carparkRamps } from '../maps/carpark';
import { environmentDimensions } from '../environments';
import { coversWholeMap, isCovered } from './covered';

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
