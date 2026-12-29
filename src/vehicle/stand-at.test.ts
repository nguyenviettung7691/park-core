import { describe, expect, it } from 'vitest';
import type { BodyPose, EnvironmentId, InputAction, InputFrame, VehicleProfile } from '../contracts';
import { addColliderBoxes, collidersForEnvironment, createWorld, sandboxSpawn } from '../world/colliders';
import { mapLayouts } from '../world/maps';
import { routeSamples } from '../world/maps/layout-test-utils';
import { boxQuaternion } from '../world/oriented-box';
import { rotate } from './geometry';
import { profiles } from './profiles';
import { createVehicleRig } from './rig';

const H = 1 / 120;
const idle: InputFrame = { source: 'keyboard', steering: 0, throttle: 0, brake: 0 };

function carOn(id: EnvironmentId, profile: VehicleProfile) {
  const world = createWorld();
  const colliders = addColliderBoxes(world, collidersForEnvironment(id));
  const rig = createVehicleRig(world, profile, colliders.idForBody, colliders.edges);
  rig.settle(sandboxSpawn(id, profile));
  const contacts: (string | null)[] = [];
  rig.onContact((contact) => contacts.push(contact));
  let timeS = 0;
  return {
    rig, contacts,
    run(seconds: number, input: InputFrame = idle, actions: readonly InputAction[] = []) {
      for (let i = 0; i < Math.round(seconds / H); i += 1) {
        rig.applyInput(input, i === 0 ? actions : [], H);
        world.step(H);
        timeS += H;
      }
      return rig.snapshot(timeS);
    },
  };
}

/** Places along the map's route: a few on the level, and both ends and the middle of every ramp. */
function placesOn(id: EnvironmentId, profile: VehicleProfile): readonly (BodyPose & { readonly label: string })[] {
  const samples = routeSamples(mapLayouts[id].route, 1);
  const slopes = samples.map((at, i) => {
    const next = samples[i + 1];
    const alongM = next === undefined ? 0 : Math.hypot(next.x - at.x, next.z - at.z);
    return alongM > 0 ? (next!.y - at.y) / alongM : 0;
  });
  const every = Math.ceil(samples.length / 6);
  return samples.flatMap(({ x, y, z, yawRad }, i) => {
    const slope = slopes[i]!;
    // Off the foot and the head of a ramp by half a car, where the floor bends under it.
    const onSlope = slope !== 0 && [-3, 3].every((off) => slopes[i + off] === slope);
    const atEnd = onSlope && [-4, 4].some((off) => slopes[i + off] !== slope);
    const level = slope === 0 && [-3, 3].every((off) => (slopes[i + off] ?? 0) === 0);
    if (!(level && i % every === 0) && !atEnd && !(onSlope && i % 5 === 0)) return [];
    return [{
      label: `${id} (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`,
      positionM: [x, y + profile.centerOfMassHeightM, z] as const,
      rotation: boxQuaternion(yawRad, Math.atan(slope)),
    }];
  });
}

const degreesApart = (a: BodyPose, b: BodyPose, axis: readonly [number, number, number]) => {
  const one = rotate(a.rotation, axis), other = rotate(b.rotation, axis);
  return Math.acos(Math.min(1, one.reduce((sum, v, i) => sum + v * other[i]!, 0))) * 180 / Math.PI;
};

describe.each(Object.values(profiles))('the $id put back at a place', (profile) => {
  it.each(Object.keys(mapLayouts) as EnvironmentId[])('stands still there on its wheels: %s', (id) => {
    const car = carOn(id, profile);
    const places = placesOn(id, profile);
    expect(places.length).toBeGreaterThanOrEqual(5);
    if (id === 'carpark' || id === 'garage') {
      expect(new Set(places.map(({ positionM: [, y] }) => Math.round(y))).size, 'heights').toBeGreaterThanOrEqual(id === 'carpark' ? 5 : 3);
    }
    for (const { label, ...place } of places) {
      car.rig.standAt(place);
      const there = car.rig.snapshot(0).telemetry;
      expect(there.gear, label).toBe('P');
      expect(there.parkingBrake, label).toBe(true);
      const stoodS = 3;
      const after = car.run(stoodS).telemetry;
      expect(car.contacts, label).toEqual([]);
      expect(car.rig.supports(), label).toEqual([true, true, true, true]);
      expect(after.totalSpeedMps, label).toBeLessThan(0.005);
      const offM = (a: BodyPose, b: BodyPose) => Math.hypot(...a.positionM.map((m, i) => m - b.positionM[i]!));
      expect(offM(after.pose, there.pose), label).toBeLessThan(0.01);
      expect(offM(after.pose, place), label).toBeLessThan(0.06);
      expect(degreesApart(after.pose, place, [0, 1, 0]), label).toBeLessThan(1);
      expect(degreesApart(after.pose, place, [0, 0, -1]), label).toBeLessThan(1);
    }
  });
});

describe('putting the car back', () => {
  const profile = profiles.sedan;

  it('leaves its switches and its engine as they are, but not the gear, the brake and the wheels', () => {
    const car = carOn('park', profile);
    const before = car.rig.snapshot(0).telemetry.pose;
    car.run(1, { ...idle, brake: 1 }, [
      { type: 'toggle-parking-brake' }, { type: 'request-gear', gear: 'D' }, { type: 'toggle-headlights' },
      { type: 'toggle-wipers' }, { type: 'set-indicator', indicator: 'left' }, { type: 'toggle-hazard' },
      { type: 'toggle-seatbelt' },
    ]);
    const driving = car.run(1.5, { ...idle, throttle: 1, steering: 1 }).telemetry;
    expect(driving).toMatchObject({ gear: 'D', parkingBrake: false });
    expect(driving.signedSpeedMps).toBeGreaterThan(1);
    expect(driving.steeringWheelRad).not.toBe(0);
    car.run(H, idle, [{ type: 'toggle-ignition' }]);
    car.rig.standAt(before);
    expect(car.rig.snapshot(0).telemetry).toMatchObject({
      gear: 'P', parkingBrake: true, steeringWheelRad: 0, throttle: 0, brake: 0,
      headlights: true, wipers: true, indicator: 'left', hazard: true, seatbelt: true, ignition: false,
    });
    expect(car.rig.snapshot(0).telemetry.totalSpeedMps).toBe(0);
  });

  it('refuses a place in a wall, and still works for the next one', () => {
    const car = carOn('garage', profile);
    const spawn = car.rig.snapshot(0).telemetry.pose;
    const wall = collidersForEnvironment('garage').find(({ id }) => id === 'garage-wall-outer-west')!;
    expect(() => car.rig.standAt({ ...spawn, positionM: [wall.centerM[0], spawn.positionM[1], wall.centerM[2]] }))
      .toThrow('settle-contact');
    car.rig.standAt(spawn);
    expect(car.run(1).telemetry.totalSpeedMps).toBeLessThan(0.005);
    expect(car.contacts).toEqual([]);
  });

  it('hears of a contact after that as before', () => {
    const car = carOn('garage', profile);
    const spawn = car.rig.snapshot(0).telemetry.pose;
    car.rig.standAt(spawn);
    car.run(1, { ...idle, brake: 1 }, [{ type: 'toggle-parking-brake' }, { type: 'request-gear', gear: 'R' }]);
    car.run(8, { ...idle, throttle: 1 });
    expect(car.contacts.length).toBeGreaterThan(0);
  });
});
