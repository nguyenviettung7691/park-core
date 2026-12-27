import { describe, expect, it } from 'vitest';
import { bentAngle, bentHalfSize, bentRadius, bentSpot, flatHalfSize, type Lens } from './lens';

const lens: Lens = { widthDeg: 125, straightness: 0.65, aspect: 4 / 3 };
const RAD = Math.PI / 180;

describe('wide lens', () => {
  it('turns an angle into a distance from the middle and back', () => {
    for (const straightness of [0.3, 0.5, 0.65, 1]) {
      for (const deg of [0, 1, 20, 45, 62.5, 75]) {
        expect(bentAngle(straightness, bentRadius(straightness, deg * RAD))).toBeCloseTo(deg * RAD, 12);
      }
    }
  });

  it('shows its whole width from edge to edge, and what is straight ahead in the middle', () => {
    const edge = lens.widthDeg / 2 * RAD;
    expect(bentSpot(lens, [0, 0, -3])).toEqual([0.5, 0.5]);
    expect(bentSpot(lens, [Math.sin(edge), 0, -Math.cos(edge)])![0]).toBeCloseTo(1, 12);
    expect(bentSpot(lens, [-Math.sin(edge), 0, -Math.cos(edge)])![0]).toBeCloseTo(0, 12);
    expect(bentSpot(lens, [0, 1, -3])![1]).toBeLessThan(0.5);
  });

  it('is the ordinary flat picture when nothing bends', () => {
    const plain: Lens = { widthDeg: 90, straightness: 1, aspect: 2 };
    expect(flatHalfSize(plain)[0]).toBeCloseTo(1, 12);
    expect(flatHalfSize(plain)[1]).toBeCloseTo(0.5, 12);
    const [x, y] = bentSpot(plain, [0.5, 0.25, -1])!;
    expect(x).toBeCloseTo(0.75, 12);
    expect(y).toBeCloseTo(0.25, 12);
  });

  it('keeps the flat picture large enough for every corner of the bent one', () => {
    const [bentX, bentY] = bentHalfSize(lens);
    const [flatX, flatY] = flatHalfSize(lens);
    for (let i = 0; i <= 20; i++) {
      for (const [x, y] of [[bentX * i / 20, bentY], [bentX, bentY * i / 20]] as const) {
        const radius = Math.hypot(x, y);
        const flat = Math.tan(bentAngle(lens.straightness, radius)) / radius;
        expect(x * flat).toBeLessThanOrEqual(flatX + 1e-12);
        expect(y * flat).toBeLessThanOrEqual(flatY + 1e-12);
      }
    }
  });

  it('has no place for what is behind it, and refuses a lens too wide to draw flat', () => {
    expect(bentSpot({ ...lens, straightness: 1 }, [1, 0, 0.1])).toBeNull();
    expect(() => flatHalfSize({ ...lens, widthDeg: 170 })).toThrow(RangeError);
  });
});
