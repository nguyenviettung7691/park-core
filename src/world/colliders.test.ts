import { describe, expect, it } from 'vitest';
import type { EnvironmentId } from '../contracts';
import { addColliderBoxes, collidersForEnvironment, createWorld } from './colliders';
import { mapLayouts } from './maps/index';
import { boxQuaternion } from './oriented-box';

describe('tilted colliders', () => {
  it('gives a pitched box the yaw-then-pitch body quaternion', () => {
    const world = createWorld();
    addColliderBoxes(world, [
      { id: 'ramp', kind: 'ground', centerM: [0, 1, 0], halfExtentsM: [2, 0.1, 10], yawRad: 0.3, pitchRad: 0.12 },
    ]);
    const q = world.bodies[0]!.quaternion;
    const expected = boxQuaternion(0.3, 0.12);
    [q.x, q.y, q.z, q.w].forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(1e-9));
  });

  it('rejects pitched curbs and wheel stops', () => {
    for (const kind of ['curb', 'wheel-stop'] as const) {
      expect(() => addColliderBoxes(createWorld(), [
        { id: `edge-${kind}`, kind, centerM: [0, 0, 0], halfExtentsM: [1, 0.1, 0.1], yawRad: 0, pitchRad: 0.1 },
      ])).toThrow(`Pitched edge collider: edge-${kind}`);
    }
  });

  it('leaves every map without ramps free of pitchRad keys', () => {
    const ids: EnvironmentId[] = ['roadside', 'alley', 'two-way', 'park'];
    for (const id of ids) {
      for (const box of collidersForEnvironment(id)) expect('pitchRad' in box).toBe(false);
    }
  });
});

describe('solids of one mode', () => {
  it.each(['lesson', 'free-drive'] as const)('collides what stands only in %s then alone', (drive) => {
    let marked = 0;
    for (const [id, { solids, boundaries = [] }] of Object.entries(mapLayouts)) {
      const ids = new Set(collidersForEnvironment(id as EnvironmentId, undefined, drive).map((box) => box.id));
      for (const solid of [...solids, ...boundaries]) {
        expect(ids.has(solid.id), solid.id).toBe(solid.only === undefined || solid.only === drive);
        if (solid.only) marked += 1;
      }
    }
    expect(marked).toBeGreaterThan(0);
  });

  it('never hands the marker on to a collider', () => {
    for (const box of collidersForEnvironment('carpark')) expect('only' in box, box.id).toBe(false);
  });
});
