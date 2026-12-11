import { describe, expect, it } from 'vitest';
import type { Vec3Data } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import {
  boxQuaternion, bottomSurfaceY, ceilingAbove, groundBelow, rayOrientedBoxDistance, toBoxLocal,
  toBoxWorld, topSurfaceY, type OrientedBox,
} from './oriented-box';

const ramp: OrientedBox = {
  centerM: [0, 0, 0], halfExtentsM: [2, 0.1, 10], yawRad: 0, pitchRad: Math.atan(1 / 8),
};

describe('boxQuaternion', () => {
  it('is identity for zero yaw and pitch, and a pure yaw otherwise', () => {
    expect(boxQuaternion(0, 0)).toEqual([0, 0, 0, 1]);
    const q = boxQuaternion(0.7, 0);
    const expected = [0, Math.sin(0.35), 0, Math.cos(0.35)];
    q.forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(1e-12));
  });
});

describe('pitched box surfaces', () => {
  it('raises the local -Z end for positive pitch', () => {
    const lift = 0.1 / Math.cos(Math.atan(1 / 8));
    expect(topSurfaceY(ramp, 0, -8)).toBeGreaterThan(topSurfaceY(ramp, 0, 8)!);
    expect(Math.abs(topSurfaceY(ramp, 0, -8)! - (1 + lift))).toBeLessThan(1e-9);
    expect(Math.abs(topSurfaceY(ramp, 0, 8)! - (-1 + lift))).toBeLessThan(1e-9);
  });

  it('applies pitch before yaw', () => {
    const turned = { ...ramp, yawRad: -Math.PI / 2 };
    expect(topSurfaceY(turned, 8, 0)).toBeGreaterThan(topSurfaceY(turned, -8, 0)!);
  });

  it('returns null outside the plan projection', () => {
    expect(topSurfaceY(ramp, 3, 0)).toBeNull();
    expect(bottomSurfaceY(ramp, 0, 30)).toBeNull();
  });

  it('round-trips local and world points', () => {
    const box: OrientedBox = { ...ramp, centerM: [1, 2, 3], yawRad: 0.6 };
    const world = toBoxWorld(box, [0.5, 0.2, -4]);
    toBoxLocal(box, world).forEach((v, i) => expect(Math.abs(v - [0.5, 0.2, -4][i]!)).toBeLessThan(1e-12));
  });
});

describe('rayOrientedBoxDistance', () => {
  it('hits a pitched top surface from above', () => {
    const hit = rayOrientedBoxDistance([0, 5, 0], [0, -1, 0], 20, ramp);
    expect(Math.abs(hit! - (5 - topSurfaceY(ramp, 0, 0)!))).toBeLessThan(1e-9);
  });
  it('misses beside, reads 0 inside, and respects the max distance', () => {
    expect(rayOrientedBoxDistance([5, 5, 0], [0, -1, 0], 20, ramp)).toBeNull();
    expect(rayOrientedBoxDistance([0, 0, 0], [0, -1, 0], 20, ramp)).toBe(0);
    expect(rayOrientedBoxDistance([0, 5, 0], [0, -1, 0], 3, ramp)).toBeNull();
  });

  it('matches the old flat camera slab test for zero pitch', () => {
    function oracle(origin: Vec3Data, dir: Vec3Data, max: number, box: OrientedBox): number | null {
      const dx = origin[0] - box.centerM[0], dz = origin[2] - box.centerM[2];
      const cos = Math.cos(box.yawRad), sin = Math.sin(box.yawRad);
      const range: [number, number] = [0, max];
      const axis = (o: number, d: number, h: number): boolean => {
        if (Math.abs(d) < 1e-9) return Math.abs(o) <= h;
        const a = (-h - o) / d, b = (h - o) / d;
        range[0] = Math.max(range[0], Math.min(a, b));
        range[1] = Math.min(range[1], Math.max(a, b));
        return range[0] <= range[1];
      };
      return axis(dx * cos - dz * sin, dir[0] * cos - dir[2] * sin, box.halfExtentsM[0]) &&
        axis(origin[1] - box.centerM[1], dir[1], box.halfExtentsM[1]) &&
        axis(dx * sin + dz * cos, dir[0] * sin + dir[2] * cos, box.halfExtentsM[2])
        ? range[0] : null;
    }
    let seed = 12345;
    const rnd = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    let hits = 0;
    for (let i = 0; i < 200; i += 1) {
      const box: OrientedBox = {
        centerM: [rnd() * 6 - 3, rnd() * 2, rnd() * 6 - 3],
        halfExtentsM: [0.2 + rnd() * 2, 0.2 + rnd(), 0.2 + rnd() * 2],
        yawRad: rnd() * 6.28,
      };
      const from: Vec3Data = [rnd() * 12 - 6, rnd() * 3, rnd() * 12 - 6];
      const raw: Vec3Data = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
      const len = Math.hypot(...raw);
      const dir: Vec3Data = [raw[0] / len, raw[1] / len, raw[2] / len];
      const expected = oracle(from, dir, 15, box);
      const actual = rayOrientedBoxDistance(from, dir, 15, box);
      if (expected === null) expect(actual).toBeNull();
      else { hits += 1; expect(Math.abs(actual! - expected)).toBeLessThan(1e-9); }
    }
    expect(hits).toBeGreaterThan(5);
  });
});

describe('groundBelow and ceilingAbove', () => {
  const slab = (id: string, top: number, thickness: number): ColliderBox => ({
    id, kind: 'ground', centerM: [0, top - thickness / 2, 0],
    halfExtentsM: [5, thickness / 2, 5], yawRad: 0,
  });
  const boxes = [slab('l0', 0, 0.25), slab('l1', 2.8, 0.25)];

  it('finds the slab underfoot and the soffit overhead', () => {
    expect(groundBelow(boxes, 0, 0.5, 0)).toBeCloseTo(0, 12);
    expect(ceilingAbove(boxes, 0, 0.5, 0)).toBeCloseTo(2.55, 12);
    expect(groundBelow(boxes, 0, 3.3, 0)).toBeCloseTo(2.8, 12);
    expect(ceilingAbove(boxes, 0, 3.3, 0)).toBeNull();
  });
});
