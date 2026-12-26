import * as CANNON from 'cannon-es';
import { describe, expect, it } from 'vitest';
import type { InputFrame, SensorSnapshot, VehicleProfile } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { addColliderBoxes, createWorld } from '../world/colliders';
import { car as npcCar, waitDetour } from '../world/actor-schedules';
import { actorBoxes, createActorWorld } from '../world/actors';
import { boxQuaternion } from '../world/oriented-box';
import { profiles } from '../vehicle/profiles';
import {
  RAMP_GRADE, createRampFixture, rampTestBoxes, type RampFixture,
} from '../vehicle/ramp-test-world';
import { createSensors, sensorIgnoredBodies } from './proximity';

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

function sample(f: RampFixture, ignoreGround = true): SensorSnapshot {
  const ignored = ignoreGround ? sensorIgnoredBodies(f.colliders) : new Set<CANNON.Body>();
  return createSensors(f.rig.body.world!, f.rig.body, profile, ignored).sample(0);
}

/** Collider id behind a reading's obstacleId (a stringified Cannon body id). */
function colliderOf(f: RampFixture, obstacleId: string | null): string | null {
  const body = f.rig.body.world!.bodies.find((b) => String(b.id) === obstacleId);
  return body ? f.colliders.idForBody(body) : null;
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
      const { readings } = sample(f);
      const outer = readings.find((r) => r.id === 'front-left-outer')!;
      expect(outer.band).not.toBe('clear');
      expect(outer.distanceM).toBeCloseTo(0.4 / Math.sin(Math.PI / 3), 1);
      // The axis rays see nothing, and every other hit is a parapet, never a floor.
      for (const id of ['front-center', 'rear-center']) {
        expect(readings.find((r) => r.id === id)!.band, id).toBe('clear');
      }
      for (const r of readings.filter((x) => x.band !== 'clear')) {
        expect(colliderOf(f, r.obstacleId), r.id).toMatch(/^ramp-parapet/);
      }
    } finally { f.dispose(); }
  });

  it('would read the ramp and slabs from a nose-down car on the ramp if ground were not ignored', () => {
    const f = createRampFixture(boxes, profile, { x: 0, y: 0, z: 3, yawRad: 0 });
    try {
      f.driveAndStop(fullThrottle, (s) => s.telemetry.pose.positionM[2] < -RUN_M + 6);
      const body = f.rig.body;
      body.quaternion.mult(new CANNON.Quaternion().setFromEuler(-0.25, 0, 0), body.quaternion);
      const without = sample(f, false).readings.filter((r) => r.band !== 'clear');
      expect(without.some((r) => colliderOf(f, r.obstacleId) === 'ramp')).toBe(true);
      const withIgnore = sample(f).readings.filter((r) => r.band !== 'clear');
      for (const r of withIgnore) {
        expect(colliderOf(f, r.obstacleId), r.id).toMatch(/^ramp-parapet/);
      }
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

describe('sensors at a map-end boundary', () => {
  it.each([[true, false], [undefined, true]] as const)(
    'with boundary %s, reports a box 0.5 m ahead: %s', (boundary, reported) => {
      const world = createWorld();
      const colliders = addColliderBoxes(world, [{
        id: 'ahead', kind: 'obstacle', centerM: [0, 1, -(frontOffsetM(profile) + 0.6)],
        halfExtentsM: [5, 1, 0.1], yawRad: 0, boundary,
      }]);
      const car = new CANNON.Body({ mass: 1200 });
      car.position.set(0, profile.centerOfMassHeightM, 0);
      world.addBody(car);
      const { readings } =
        createSensors(world, car, profile, sensorIgnoredBodies(colliders)).sample(0);
      const front = readings.filter(({ id }) => id.startsWith('front'));
      expect(front).toHaveLength(5);
      expect(front.some(({ band }) => band !== 'clear')).toBe(reported);
    });
});

describe('sensors and a car on the same slope', () => {
  it('sees a car ahead on the same slope, at the distance to its near face', () => {
    const pitchRad = Math.atan(1 / 8);
    const world = createWorld();
    // Both cars face uphill (-Z) on the plane y = -z / 8; the learner's nose is 2 m behind the other.
    const learner = new CANNON.Body({ mass: 1200 });
    learner.position.set(0, profile.centerOfMassHeightM * Math.cos(pitchRad),
      profile.centerOfMassHeightM * Math.sin(pitchRad));
    learner.quaternion.set(...boxQuaternion(0, pitchRad));
    world.addBody(learner);
    const gapM = 2;
    const centreZ = -(frontOffsetM(profile) + gapM + profile.bodySizeM[2] / 2) * Math.cos(pitchRad);
    const actor = npcCar('car-ahead', [[0, centreZ], [0, centreZ - 20]], 2.78, waitDetour,
      { floor: [{ x: [-5, 5], z: [-40, 40], y: [5, -5] }] });
    const [ahead] = actorBoxes(createActorWorld(
      { kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1000 }] }, 'realistic'));
    const nose = learner.pointToWorldFrame(
      new CANNON.Vec3(0, 0.45 - profile.centerOfMassHeightM, -frontOffsetM(profile)));
    expect(nose.y).toBeLessThan(ahead.centerM[1] - ahead.halfExtentsM[1]); // a flat height test would miss it

    const { readings } = createSensors(world, learner, profile, new Set(), () => [ahead]).sample(0);
    const reading = readings.find(({ id }) => id === 'front-center')!;
    expect(reading.obstacleId).toBe('car-ahead');
    // The faces are gapM apart along the slope; the ray between them is level.
    expect(reading.distanceM).toBeCloseTo(gapM / Math.cos(pitchRad), 6);
  });
});

describe('sensors and cars on stacked decks', () => {
  it.each([[0, true], [2.8, false], [-2.8, false]] as const)(
    'with a car %s m above its deck, 1 m ahead in plan: sensed %s', (aboveM, sensed) => {
      const world = createWorld();
      const learner = new CANNON.Body({ mass: 1200 });
      learner.position.set(0, 2.8 + profile.centerOfMassHeightM, 0);
      world.addBody(learner);
      const z = -(frontOffsetM(profile) + 1 + profile.bodySizeM[2] / 2);
      const y = 2.8 + aboveM;
      const actor = npcCar('car-deck', [[0, z], [0, z - 20]], 2.78, waitDetour, { pathY: [y, y] });
      const boxes = actorBoxes(createActorWorld(
        { kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1000 }] }, 'realistic'));
      const { readings } = createSensors(world, learner, profile, new Set(), () => boxes).sample(0);
      expect(readings.some(({ obstacleId }) => obstacleId === 'car-deck')).toBe(sensed);
    });

  it.each([[0, true], [2.8, false], [-2.8, false]] as const)(
    'on a ramp with another %s m above it, senses the car: %s', (aboveM, sensed) => {
      const pitchRad = Math.atan(1 / 8);
      const world = createWorld();
      const learner = new CANNON.Body({ mass: 1200 });
      learner.position.set(0, profile.centerOfMassHeightM * Math.cos(pitchRad),
        profile.centerOfMassHeightM * Math.sin(pitchRad));
      learner.quaternion.set(...boxQuaternion(0, pitchRad));
      world.addBody(learner);
      const z = -(frontOffsetM(profile) + 1 + profile.bodySizeM[2] / 2);
      const actor = npcCar('car-ramp', [[0, z], [0, z - 20]], 2.78, waitDetour,
        { pathY: [aboveM - z / 8, aboveM - (z - 20) / 8] });
      const boxes = actorBoxes(createActorWorld(
        { kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1000 }] }, 'realistic'));
      expect(boxes[0].pitchRad).toBeCloseTo(pitchRad, 9);
      const { readings } = createSensors(world, learner, profile, new Set(), () => boxes).sample(0);
      expect(readings.some(({ obstacleId }) => obstacleId === 'car-ramp')).toBe(sensed);
    });
});
