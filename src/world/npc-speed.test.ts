import { describe, expect, it } from 'vitest';
import type { GroundPoint } from '../contracts';
import {
  cornerSpeedLimit,
  weatherSpeedScale,
  COMFORT_DECEL_MPS2,
  CORNER_LATERAL_MPS2,
  CORNER_MIN_MPS,
} from './npc-speed';

const CRUISE = 5.56;

function cumulative(points: readonly GroundPoint[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i += 1) {
    out.push(out[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  return out;
}

describe('weatherSpeedScale', () => {
  it('slows for rain, fog and storm outside covered areas', () => {
    expect(weatherSpeedScale('clear', false)).toBe(1);
    expect(weatherSpeedScale('cloudy', false)).toBe(1);
    expect(weatherSpeedScale('fog', false)).toBe(0.7);
    expect(weatherSpeedScale('light-rain', false)).toBe(0.7);
    expect(weatherSpeedScale('heavy-rain', false)).toBe(0.7);
    expect(weatherSpeedScale('storm', false)).toBe(0.5);
  });

  it('is 1 under cover whatever the weather', () => {
    expect(weatherSpeedScale('storm', true)).toBe(1);
    expect(weatherSpeedScale('fog', true)).toBe(1);
  });
});

describe('cornerSpeedLimit', () => {
  it('returns cruise everywhere on a straight', () => {
    const points: GroundPoint[] = [[0, 0], [0, -40]];
    const cum = cumulative(points);
    for (let d = 0; d <= 40; d += 0.5) expect(cornerSpeedLimit(points, cum, d, CRUISE)).toBe(CRUISE);
  });

  describe('a 90 degree corner at 20 m', () => {
    const points: GroundPoint[] = [[0, 0], [0, -20], [20, -20]];
    const cum = cumulative(points);
    // R = (20 / 2) / tan(45 deg) = 10.
    const vCorner = Math.max(CORNER_MIN_MPS, Math.sqrt(CORNER_LATERAL_MPS2 * 10));

    it('eases to the corner speed just before the vertex', () => {
      const limit = cornerSpeedLimit(points, cum, 19.9, CRUISE);
      expect(limit).toBeLessThan(CRUISE);
      expect(limit).toBeCloseTo(Math.sqrt(vCorner ** 2 + 2 * COMFORT_DECEL_MPS2 * 0.1), 9);
    });

    it('allows cruise far before the corner', () => {
      expect(cornerSpeedLimit(points, cum, 0, CRUISE)).toBe(CRUISE);
    });

    it('ramps down without rising from 10 m to 20 m', () => {
      let previous = Infinity;
      for (let d = 10; d < 20; d += 0.1) {
        const limit = cornerSpeedLimit(points, cum, d, CRUISE);
        expect(limit).toBeLessThanOrEqual(previous);
        previous = limit;
      }
    });

    it('ignores the corner once past it', () => {
      expect(cornerSpeedLimit(points, cum, 20.5, CRUISE)).toBe(CRUISE);
    });
  });

  it('ignores vertices turning less than 1 degree', () => {
    const tiny = 0.5 * Math.PI / 180;
    const points: GroundPoint[] = [[0, 0], [0, -20], [-20 * Math.sin(tiny), -20 - 20 * Math.cos(tiny)]];
    expect(cornerSpeedLimit(points, cumulative(points), 19.9, CRUISE)).toBe(CRUISE);
  });

  it('never goes below CORNER_MIN_MPS for a hairpin', () => {
    const points: GroundPoint[] = [[0, 0], [0, -20], [0.5, -0.5]];
    expect(cornerSpeedLimit(points, cumulative(points), 19.99, CRUISE))
      .toBeGreaterThanOrEqual(CORNER_MIN_MPS);
  });
});
