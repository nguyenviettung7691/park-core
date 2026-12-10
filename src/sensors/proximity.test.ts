import * as CANNON from 'cannon-es';
import { describe, expect, it } from 'vitest';
import type { InputFrame, SensorSnapshot, VehicleProfile } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { addColliderBoxes, createWorld } from '../world/colliders';
import { profiles } from '../vehicle/profiles';
import {
  RAMP_GRADE, createRampFixture, rampTestBoxes, type RampFixture,
} from '../vehicle/ramp-test-world';
import { createSensors, wheelStopBodies } from './proximity';

const profile = profiles.sedan;
const RISE_M = 2.8;
const RUN_M = RISE_M / RAMP_GRADE;
const boxes = rampTestBoxes({ gradeRise: RAMP_GRADE, rampLengthM: RUN_M, riseM: RISE_M });
/** Outer face of the ramp parapets (lane half-width 1.8 m + 0.2 m wall). */
const PARAPET_OUTER_X = 2.0;
const idle: InputFrame = { source: 'gamepad', steering: 0, throttle: 0, brake: 0 };
const fullThrottle: InputFrame = { ...idle, throttle: 1 };

const frontOffsetM = (p: VehicleProfile) =>
  (1 - p.frontWeightFraction) * p.wheelbaseM + p.frontOverhangM;

function sample(f: RampFixture): SensorSnapshot {
  const ignored = new Set([...wheelStopBodies(f.colliders.edges), ...f.colliders.groundBodies]);
  return createSensors(f.rig.body.world!, f.rig.body, profile, ignored).sample(0);
}

describe('sensors on multi-floor ground', () => {
  it('reads all ten clear on L0 with the ramp foot 1.0 m ahead of the bumper', () => {
    const f = createRampFixture(boxes, profile,
      { x: 0, y: 0, z: 1 + frontOffsetM(profile), yawRad: 0 });
    try {
      const { readings } = sample(f);
      expect(readings).toHaveLength(10);
      expect(readings.map((r) => r.band)).toEqual(Array(10).fill('clear'));
    } finally { f.dispose(); }
  });

  it('reads a parapet 0.4 m from the front corner sensor on L0', () => {
    const x = PARAPET_OUTER_X + 0.4 + profile.bodySizeM[0] / 2;
    const f = createRampFixture(boxes, profile, { x, y: 0, z: -3 + frontOffsetM(profile), yawRad: 0 });
    try {
      const outer = sample(f).readings.find((r) => r.id === 'front-left-outer')!;
      expect(outer.band).not.toBe('clear');
      expect(outer.distanceM).toBeCloseTo(0.4 / Math.sin(Math.PI / 3), 1);
    } finally { f.dispose(); }
  });

  it('reads a parapet 0.4 m from the front corner sensor on the pitched ramp crest', () => {
    // Lane half-width 1.8 m: centre 0.5 m left of the lane axis leaves 0.4 m to the left parapet.
    const x = -1.8 + 0.4 + profile.bodySizeM[0] / 2;
    const f = createRampFixture(boxes, profile, { x, y: 0, z: 3, yawRad: 0 });
    try {
      f.driveAndStop(fullThrottle, (s) => s.telemetry.pose.positionM[2] < -RUN_M + 6);
      const [qx, qy, qz, qw] = f.rig.body.quaternion.toArray();
      const forward = new CANNON.Quaternion(qx, qy, qz, qw).vmult(new CANNON.Vec3(0, 0, -1));
      expect(forward.y).toBeGreaterThan(0.05); // pitched up the slope
      const outer = sample(f).readings.find((r) => r.id === 'front-left-outer')!;
      expect(outer.band).not.toBe('clear');
      expect(outer.distanceM).toBeCloseTo(0.4 / Math.sin(Math.PI / 3), 1);
    } finally { f.dispose(); }
  });

  it('never reports a ground body, even when a pitched car aims its rays into the floor', () => {
    const world = createWorld();
    const slab: ColliderBox = {
      id: 'slab', kind: 'ground', centerM: [0, -0.125, 0], halfExtentsM: [20, 0.125, 20], yawRad: 0,
    };
    const colliders = addColliderBoxes(world, [slab]);
    const car = new CANNON.Body({ mass: 1200 });
    car.addShape(new CANNON.Box(new CANNON.Vec3(0.9, 0.725, 2.3)));
    car.position.set(0, profile.centerOfMassHeightM, 0);
    car.quaternion.setFromEuler(-0.25, 0, 0); // nose down: front rays dip into the slab
    world.addBody(car);

    const plain = createSensors(world, car, profile).sample(0);
    expect(plain.readings.some((r) => r.band !== 'clear')).toBe(true);
    const ignored = createSensors(world, car, profile, colliders.groundBodies).sample(0);
    expect(ignored.readings.map((r) => r.band)).toEqual(Array(10).fill('clear'));
  });
});
