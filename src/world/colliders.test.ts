import { describe, expect, it } from 'vitest';
import type { EnvironmentId } from '../contracts';
import { profiles } from '../vehicle/profiles';
import {
  addColliderBoxes, collidersForEnvironment, createWorld, prototypeSpawn, sandboxSpawn,
} from './colliders';
import { boxQuaternion } from './oriented-box';

describe('the garage, which has no layout', () => {
  it('keeps its hand-authored colliders', () => {
    expect(collidersForEnvironment('garage').map((box) => box.id)).toContain('garage-back-wall');
  });

  it('spawns free drive at the prototype pose', () => {
    expect(sandboxSpawn('garage', profiles.sedan)).toEqual(prototypeSpawn(profiles.sedan));
  });
});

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

  it('leaves every existing environment free of pitchRad keys', () => {
    const ids: EnvironmentId[] = ['garage', 'roadside', 'alley', 'two-way', 'park'];
    for (const id of ids) {
      for (const box of collidersForEnvironment(id)) expect('pitchRad' in box).toBe(false);
    }
  });
});
