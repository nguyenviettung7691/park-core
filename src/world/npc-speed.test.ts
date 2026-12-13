import { describe, expect, it } from 'vitest';
import type { GroundPoint } from '../contracts';
import {
  cornerSpeedLimit,
  pathBends,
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

  it('takes an S-shaped lane change as two tangent arcs over its whole run', () => {
    // Left 1 m over 2 m along: a 26.6 degree vertex each way, 2.24 m apart.
    const points: GroundPoint[] = [[0, 0], [0, -20], [-1, -22], [-1, -40]];
    const cum = cumulative(points);
    const [bend] = pathBends(points, cum);
    expect(pathBends(points, cum)).toHaveLength(1);
    expect(bend.startM).toBe(20);
    expect(bend.endM).toBeCloseTo(20 + Math.hypot(1, 2), 12);
    expect(bend.lateralM).toBeCloseTo(1, 12);
    expect(bend.netTurnRad).toBeCloseTo(0, 12);
    // Run = 2 m along + the 2.24 m vertex gap; R = (run^2 + h^2) / 4h.
    const run = 2 + Math.hypot(1, 2);
    expect(bend.radiusM).toBeCloseTo((run * run + 1) / 4, 9);
    // Far milder than the single 26.6 degree vertex it starts with: R = 1.12 / tan(13.3 deg) = 4.7.
    const vBend = Math.sqrt(CORNER_LATERAL_MPS2 * bend.radiusM);
    expect(cornerSpeedLimit(points, cum, 20.5, CRUISE)).toBeCloseTo(Math.min(CRUISE, vBend), 9);
    expect(cornerSpeedLimit(points, cum, 22.5, CRUISE)).toBe(CRUISE);
  });

  it('merges same-way vertices into one arc', () => {
    // 90 degrees in three 30 degree vertices 2 m apart, between long straights.
    const t = Math.PI / 6;
    const points: GroundPoint[] = [[0, 0], [0, -20]];
    let [x, z, yaw] = [0, -20, 0];
    for (let k = 1; k <= 2; k += 1) {
      yaw += t;
      x -= 2 * Math.sin(yaw); z -= 2 * Math.cos(yaw);
      points.push([x, z]);
    }
    points.push([x - 20, z]);
    const cum = cumulative(points);
    const bends = pathBends(points, cum);
    expect(bends).toHaveLength(1);
    expect(bends[0].netTurnRad).toBeCloseTo(Math.PI / 2, 9);
    // Run = 4 m span + 2 m mean gap: R = 3 / tan(45 deg) = 3 (true arc ~3.8 m).
    expect(bends[0].radiusM).toBeCloseTo(3, 9);
    // The limit holds from the first vertex to the last, then lifts.
    const vArc = Math.sqrt(CORNER_LATERAL_MPS2 * 3);
    expect(cornerSpeedLimit(points, cum, 20, CRUISE)).toBeCloseTo(vArc, 9);
    expect(cornerSpeedLimit(points, cum, 23, CRUISE)).toBeCloseTo(vArc, 9);
    expect(cornerSpeedLimit(points, cum, 24.5, CRUISE)).toBe(CRUISE);
  });
});
