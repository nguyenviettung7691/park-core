import { describe, expect, it } from 'vitest';
import type { FailureReason, VehicleTelemetry } from '../contracts';
import type { ColliderBox, PhysicsSnapshot, WheelEdgeContact } from '../runtime-types';
import { profiles } from '../vehicle/profiles';
import { failurePlace } from './failure-place';
import { scenarios } from './scenarios';

const profile = profiles.sedan;
const scenario = scenarios[1];
const FRONT_M = 0.45 * 2.7 + 0.9;
const REAR_M = 0.55 * 2.7 + 1;

const NO_EDGE: WheelEdgeContact = { colliderId: null, kind: null, state: 'none' };

/** The car on level ground; its wheels at `wheels`, front left first. */
function snapshot(
  xM: number, zM: number, yawRad = 0, edges: readonly WheelEdgeContact[] = [NO_EDGE, NO_EDGE, NO_EDGE, NO_EDGE],
): PhysicsSnapshot {
  const rotation = [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)] as const;
  const wheel = (x: number, z: number) => ({ positionM: [xM + x, 0.3, zM + z] as const, rotation });
  return {
    telemetry: { pose: { positionM: [xM, profile.centerOfMassHeightM, zM], rotation }, headingRad: yawRad } as unknown as VehicleTelemetry,
    wheelPoses: [wheel(-0.78, -1.2), wheel(0.78, -1.2), wheel(-0.78, 1.5), wheel(0.78, 1.5)],
    wheelEdges: edges as unknown as PhysicsSnapshot['wheelEdges'],
  };
}

const box = (
  id: string, x: number, z: number, halfX: number, halfZ: number, extra: Partial<ColliderBox> = {},
): ColliderBox => ({ id, kind: 'obstacle', centerM: [x, 0.8, z], halfExtentsM: [halfX, 0.8, halfZ], yawRad: 0, ...extra });

const at = (reason: FailureReason, obstacleId: string | null, car: PhysicsSnapshot, boxes: readonly ColliderBox[] = []) =>
  failurePlace({ reason, obstacleId }, scenario, profile, car, boxes);

const near = ([x, z]: readonly [number, number], [toX, toZ]: readonly [number, number]) => {
  expect(x).toBeCloseTo(toX, 2);
  expect(z).toBeCloseTo(toZ, 2);
};

describe('where on the map an attempt failed (#205)', () => {
  it('is where the car touched a pillar at one corner', () => {
    const pillar = box('pillar', 1.1, -FRONT_M - 0.2, 0.2, 0.2);
    near(at('collision', 'pillar', snapshot(0, 0), [box('other', 0, -3, 1, 0.2), pillar]), [0.9, -FRONT_M]);
  });

  it('is the middle of the bumper when the whole rear stands against a wall', () => {
    near(at('collision', 'wall', snapshot(3, 0), [box('wall', 0, REAR_M + 0.1, 20, 0.1)]), [3, REAR_M]);
  });

  it('is on a mirror when only the mirror touched', () => {
    const [x, z] = at('collision', 'post', snapshot(0, 0), [box('post', -1.14, -1.45, 0.05, 0.05)]);
    expect(x).toBeLessThan(-1);
    expect(x).toBeGreaterThan(-1.13);
    expect(z).toBeCloseTo(-1.45, 1);
  });

  it('turns with the car', () => {
    // Facing -x, so the rear is to the east.
    near(at('collision', 'wall', snapshot(0, 0, Math.PI / 2), [box('wall', REAR_M + 0.1, 0, 0.1, 20)]), [REAR_M, 0]);
  });

  it('is the middle of the car when it struck the ground, or what it struck is not known', () => {
    near(at('collision', 'ground', snapshot(1, 2), [box('ground', 0, 0, 50, 50, { kind: 'ground' })]), [1, 2]);
    near(at('collision', 'gone', snapshot(1, 2)), [1, 2]);
  });

  it.each([['curb-contact', 'curb', 'climbing'], ['wheel-stop-mounted', 'wheel-stop', 'over']] as const)(
    'is the wheel that climbed: %s', (reason, kind, state) => {
      const edges = [NO_EDGE, { colliderId: 'edge', kind, state: 'touching' }, NO_EDGE, { colliderId: 'edge', kind, state }] as const;
      near(at(reason, 'edge', snapshot(4, 0, 0, edges), [box('edge', 5, 0, 0.1, 9, { kind })]), [4.78, 1.5]);
    });

  it('is where the body touched the kerb when no wheel climbed it', () => {
    near(at('curb-contact', 'kerb', snapshot(0, 0), [box('kerb', 0, -FRONT_M - 0.1, 20, 0.1, { kind: 'curb' })]), [0, -FRONT_M]);
  });

  it('is the corner furthest outside the driving area', () => {
    const { centerM, halfWidthM } = scenario.drivingBounds;
    const east = centerM[0] + halfWidthM;
    // Turned a little to the right, so the front right corner leads.
    const [x, z] = at('out-of-bounds', null, snapshot(east - 1.2, 0, -0.2));
    expect(x).toBeGreaterThan(east);
    expect(z).toBeLessThan(-1.5);
  });

  it.each(['tipped', 'speed-envelope', 'missed-observation'] as const)(
    'is the middle of the car when nothing was touched: %s', (reason) => {
      near(at(reason, null, snapshot(1.5, -2)), [1.5, -2]);
    });
});
