import { describe, expect, it } from 'vitest';
import type { GroundPoint, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { vehicleFootprint } from '../../vehicle/geometry';
import { ambientSchedules, ROADSIDE_CAR_MPS, scheduleForMode } from '../actor-schedules';
import { actorBoxes, createActorWorld, stepActors, type LearnerState } from '../actors';
import { collidersForEnvironment, sandboxSpawn } from '../colliders';
import { environmentDimensions } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { PROP_SPECS } from '../props';
import { mapLayouts } from './index';
import {
  blockingColliders, colliderPolygon, footprintAt, footprintAtAxle, kinematicPathIsClear, manoeuvre,
  routeIsClear, spawnIsClear, turningRadius, yawOf,
} from './layout-test-utils';
import { twoWayCrossings, twoWayLayout } from './twoWay';

const vehicles = Object.values(profiles);
const byVehicle = vehicles.map((profile) => [profile.id, profile] as const);
const [dimX, , dimZ] = environmentDimensions['two-way'];
const inside = (x: number, z: number, marginM = 0.5) =>
  Math.abs(x) <= dimX / 2 - marginM && Math.abs(z) <= dimZ / 2 - marginM;
const solidColliders = () => collidersForEnvironment('two-way').filter(({ kind }) => kind !== 'ground');
const parkedCars = twoWayLayout.props.filter(({ kind }) => kind === 'parked-car');
const CAR_HALF_LENGTH_M = PROP_SPECS['parked-car'].halfExtentsM[2];
/** The parked row along the z = +3 kerb, bumper to bumper. */
const row = {
  x0: Math.min(...parkedCars.map(({ x }) => x)) - CAR_HALF_LENGTH_M,
  x1: Math.max(...parkedCars.map(({ x }) => x)) + CAR_HALF_LENGTH_M,
};
const spawnFootprint = (profile: VehicleProfile) =>
  footprintAt(profile, twoWayLayout.spawn.x, twoWayLayout.spawn.z, twoWayLayout.spawn.yawRad);

describe('two-way map layout', () => {
  it('is registered as the two-way layout map, 60 x 6 x 30 m', () => {
    expect(environmentDimensions['two-way']).toEqual([60, 6, 30]);
    expect(mapLayouts['two-way']).toBe(twoWayLayout);
    expect(twoWayLayout.id).toBe('two-way');
  });

  it('keeps every solid box and prop placement inside the ground', () => {
    for (const solid of twoWayLayout.solids) {
      for (const [x, , z] of colliderPolygon(solid)) expect(inside(x, z), solid.id).toBe(true);
    }
    for (const placement of twoWayLayout.props) {
      for (const [x, , z] of colliderPolygon({ ...placement, centerM: [placement.x, 0, placement.z],
        halfExtentsM: PROP_SPECS[placement.kind].halfExtentsM, kind: 'obstacle' })) {
        expect(inside(x, z), placement.id).toBe(true);
      }
    }
  });

  it('gives every collider a unique id', () => {
    const ids = collidersForEnvironment('two-way').map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('runs a 0.3 x 0.11 m curb along the full length of each side of the 6 m road', () => {
    const curbs = twoWayLayout.solids.filter(({ kind }) => kind === 'curb');
    expect(curbs.map(({ centerM }) => centerM[2]).sort((a, b) => a - b)).toEqual([-3.15, 3.15]);
    for (const { id, art, centerM, halfExtentsM, yawRad } of curbs) {
      expect(art, id).toBe('curb');
      expect(yawRad, id).toBe(0);
      expect(centerM[0], id).toBe(0);
      expect(centerM[1], id).toBeCloseTo(0.055, 9);
      expect(halfExtentsM[1] * 2, id).toBeCloseTo(0.11, 9);
      expect(halfExtentsM[2] * 2, id).toBeCloseTo(0.3, 9);
      expect(halfExtentsM[0], id).toBeGreaterThanOrEqual(dimX / 2 - 0.5);
    }
    expect(twoWayLayout.solids.filter(({ art }) => art === 'curb').every(({ kind }) => kind === 'curb'))
      .toBe(true);
  });

  it('stands buildings and fences behind the sidewalks, which reach z = +/-6.5', () => {
    const behind = twoWayLayout.solids.filter(({ art }) => art === 'building' || art === 'fence');
    expect(behind.filter(({ art }) => art === 'building').length).toBeGreaterThanOrEqual(16);
    expect(behind.some(({ art }) => art === 'fence')).toBe(true);
    for (const solid of behind) {
      expect(solid.kind, solid.id).toBe('obstacle');
      expect(solid.centerM[1], solid.id).toBeCloseTo(solid.halfExtentsM[1], 9);
      expect(solid.halfExtentsM[1] * 2, solid.id).toBeLessThanOrEqual(6);
      for (const [, , z] of colliderPolygon(solid)) expect(Math.abs(z), solid.id).toBeGreaterThanOrEqual(6.5 - 1e-9);
    }
    for (const solid of behind.filter(({ art }) => art === 'building')) {
      expect(solid.halfExtentsM[1] * 2, solid.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('parks 4-8 motorbikes on the sidewalks and up to three cars hugging the z = +3 kerb', () => {
    const bikes = twoWayLayout.props.filter(({ kind }) => kind === 'motorbike');
    expect(bikes.length).toBeGreaterThanOrEqual(4);
    expect(bikes.length).toBeLessThanOrEqual(8);
    expect(new Set(bikes.map(({ z }) => Math.sign(z)))).toEqual(new Set([-1, 1]));
    for (const bike of bikes) {
      for (const [, , z] of colliderPolygon({ ...bike, centerM: [bike.x, 0, bike.z],
        halfExtentsM: PROP_SPECS.motorbike.halfExtentsM, kind: 'obstacle' })) {
        expect(Math.abs(z), bike.id).toBeGreaterThanOrEqual(3.3);
        expect(Math.abs(z), bike.id).toBeLessThanOrEqual(6.5);
      }
    }
    expect(parkedCars.length).toBeGreaterThanOrEqual(2);
    expect(parkedCars.length).toBeLessThanOrEqual(3);
    for (const car of parkedCars) {
      expect(Math.abs(car.yawRad), car.id).toBeCloseTo(Math.PI / 2, 9);
      // 1.8 m wide, within 0.1 m of the kerb face at z = 3.
      expect(car.z + 0.9, car.id).toBeLessThanOrEqual(3);
      expect(car.z + 0.9, car.id).toBeGreaterThanOrEqual(2.9);
    }
  });

  it('keeps the parked row, the bikes and the parking gaps off both crossings', () => {
    const { zebraX, midBlockX, zebraHalfWidthM } = twoWayCrossings;
    expect(Math.abs(zebraX - midBlockX)).toBeGreaterThan(20);
    for (const crossingX of [zebraX, midBlockX]) {
      expect(crossingX < row.x0 - 1.5 || crossingX > row.x1 + 1.5, `row ${row.x0}..${row.x1}`).toBe(true);
      for (const bike of twoWayLayout.props.filter(({ kind }) => kind === 'motorbike')) {
        expect(Math.abs(bike.x - crossingX), bike.id).toBeGreaterThanOrEqual(zebraHalfWidthM + 0.5);
      }
    }
  });

  it.each(byVehicle)('lets the %s drive the whole route clear of every wall, bike and parked car',
    (_id, profile: VehicleProfile) => {
      expect(routeIsClear(twoWayLayout, profile)).toEqual({ clear: true, firstHit: null });
    });

  it.each(byVehicle)('spawns the %s clear in the right-hand (z = +1.5) lane, facing +X',
    (_id, profile: VehicleProfile) => {
      expect(spawnIsClear(twoWayLayout, profile)).toBe(true);
      expect(twoWayLayout.spawn).toEqual({ x: -24, z: 1.5, yawRad: -Math.PI / 2 });
      expect(sandboxSpawn('two-way', profile)).toEqual({
        positionM: [-24, profile.centerOfMassHeightM, 1.5], yawRad: -Math.PI / 2,
      });
    });

  it('starts the route at the spawn heading +X and ends it back in the right-hand lane', () => {
    const route = twoWayLayout.route;
    expect(route[0]).toEqual([twoWayLayout.spawn.x, twoWayLayout.spawn.z]);
    expect(yawOf(route[0]!, route[1]!)).toBeCloseTo(-Math.PI / 2, 9);
    expect(route.at(-1)![1]).toBe(1.5);
    expect(route.at(-1)![0]).toBeGreaterThan(row.x1);
    for (const [x, z] of route) {
      expect(inside(x, z), `${x}, ${z}`).toBe(true);
      expect(z, `${x}, ${z}`).toBeGreaterThanOrEqual(-0.2);
    }
  });

  it('offers at least two parallel-parking gaps of 2.4 x 6.5 m or more along the kerb, clear of every solid', () => {
    const spots = twoWayLayout.parkingSpots;
    expect(spots.length).toBeGreaterThanOrEqual(2);
    for (const spot of spots) {
      expect(spot.halfWidthM * 2).toBeGreaterThanOrEqual(2.4);
      expect(spot.halfLengthM * 2).toBeGreaterThanOrEqual(6.5);
      expect(Math.abs(spot.headingRad)).toBeCloseTo(Math.PI / 2, 9);
      expect(spot.centerM[2] + spot.halfWidthM).toBeLessThanOrEqual(3);
      expect(spot.centerM[0]).toBeGreaterThan(row.x0);
      expect(spot.centerM[0]).toBeLessThan(row.x1);
      const polygon = orientedRectangle(spot.centerM, spot.halfWidthM, spot.halfLengthM, spot.headingRad);
      for (const [x, , z] of polygon) expect(inside(x, z)).toBe(true);
      for (const box of solidColliders()) {
        expect(polygonsOverlap(polygon, colliderPolygon(box)), `${box.id} in spot at ${spot.centerM}`)
          .toBe(false);
      }
    }
  });
});

describe('two-way parallel parking at full lock', () => {
  // The textbook one-move reverse park: stop on the centre line beside the car ahead, reverse at
  // full right lock, then full left lock, ending straight 1.1 m off the kerb and 0.75 m behind the
  // middle of the gap (about half a metre off the car behind), ready to pull forward.
  const START_Z = 0, END_Z = 1.9, END_BACK_M = 0.75;
  it.each(byVehicle.flatMap(([id, profile]) => twoWayLayout.parkingSpots.map((spot, index) =>
    [id, index + 1, profile, spot] as const)))(
    'lets the %s reverse into gap %i in one move, mirrors included',
    (_id, _gap, profile, spot) => {
      const radius = turningRadius(profile);
      const theta = Math.acos(1 - (END_Z - START_Z) / (2 * radius));
      const endRearX = spot.centerM[0] - END_BACK_M
        - (profile.wheelbaseM + profile.frontOverhangM - profile.rearOverhangM) / 2;
      const poses = manoeuvre(profile,
        { rear: [endRearX + 2 * radius * Math.sin(theta), START_Z], heading: [1, 0] },
        [['right', -radius * theta], ['left', -radius * theta]]);
      expect(kinematicPathIsClear(twoWayLayout, profile, poses)).toEqual({ clear: true, firstHit: null });
      // It ends straight, inside the painted gap.
      const end = poses.at(-1)!;
      expect(end.heading[0]).toBeCloseTo(1, 6);
      expect(end.rear[1]).toBeCloseTo(END_Z, 6);
      const gap = orientedRectangle(spot.centerM, spot.halfWidthM + 1e-6, spot.halfLengthM + 1e-6,
        spot.headingRad);
      for (const [x, , z] of footprintAtAxle(profile, end)) {
        expect(polygonsOverlap([[x, 0, z]], gap), `${x}, ${z}`).toBe(true);
      }
    });
});

describe('two-way ambient actors', () => {
  const entries = ambientSchedules['two-way'];
  const cars = entries.filter(({ actor }) => actor.kind === 'car');
  const pedestrians = entries.filter(({ actor }) => actor.kind === 'pedestrian');
  const actorPolygon = (centre: GroundPoint, half: readonly [number, number, number], yawRad: number) =>
    orientedRectangle([centre[0], 0, centre[1]], half[0], half[2], yawRad);
  const zRange = (path: readonly GroundPoint[]) =>
    [Math.min(...path.map(([, z]) => z)), Math.max(...path.map(([, z]) => z))] as const;

  it('drives one car each way on the right at 20 km/h', () => {
    expect(cars).toHaveLength(2);
    for (const { actor } of cars) expect(actor.cruiseMps).toBe(ROADSIDE_CAR_MPS);
    const east = cars.find(({ actor }) => actor.path.at(-1)![0] > actor.path[0]![0])!.actor;
    const west = cars.find(({ actor }) => actor.path.at(-1)![0] < actor.path[0]![0])!.actor;
    expect(east.path[0]![1]).toBe(1.5);
    expect(east.path.at(-1)![1]).toBe(1.5);
    expect(Math.abs(west.path[0]![1] + 1.5)).toBeLessThanOrEqual(0.3);
  });

  it('keeps each car in its lane, the +X car edging out no further than z = -0.2 past the parked row', () => {
    for (const { actor } of cars) {
      const laneCentre = actor.path[0]![1] > 0 ? 1.5 : -1.5;
      for (const [x, z] of actor.path) {
        const besideRow = x >= row.x0 - 2 * CAR_HALF_LENGTH_M && x <= row.x1 + 2 * CAR_HALF_LENGTH_M;
        if (laneCentre > 0 && besideRow) {
          expect(z, `${actor.id} at ${x}`).toBeGreaterThanOrEqual(-0.2);
          expect(z, `${actor.id} at ${x}`).toBeLessThanOrEqual(1.8);
        } else {
          expect(Math.abs(z - laneCentre), `${actor.id} at ${x}`).toBeLessThanOrEqual(0.3);
        }
      }
    }
  });

  it('crosses both lanes at the zebra and at the mid-block point, start offsets >= 7 s apart', () => {
    const crossers = pedestrians.filter(({ actor }) => {
      const [low, high] = zRange(actor.path);
      return low <= -3 && high >= 3;
    });
    expect(crossers.length).toBeGreaterThanOrEqual(2);
    const xs = crossers.map(({ actor }) => actor.path[0]![0]);
    expect(xs).toContain(twoWayCrossings.zebraX);
    expect(xs).toContain(twoWayCrossings.midBlockX);
    for (const { actor } of crossers) expect(new Set(actor.path.map(([x]) => x)).size, actor.id).toBe(1);
    for (let a = 0; a < crossers.length; a += 1) {
      for (let b = a + 1; b < crossers.length; b += 1) {
        expect(Math.abs(crossers[a]!.startS - crossers[b]!.startS)).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it('walks two pedestrians along the sidewalks, one each side', () => {
    const walkers = pedestrians.filter(({ actor }) => {
      const [low, high] = zRange(actor.path);
      return (low >= 3.3 && high <= 6.5) || (low >= -6.5 && high <= -3.3);
    });
    expect(walkers).toHaveLength(2);
    expect(new Set(walkers.map(({ actor }) => Math.sign(actor.path[0]![1])))).toEqual(new Set([-1, 1]));
    for (const { actor } of walkers) {
      expect(Math.abs(actor.path.at(-1)![0] - actor.path[0]![0]), actor.id).toBeGreaterThanOrEqual(15);
    }
  });

  it('keeps every path point on the ground and no pedestrian point inside a solid', () => {
    for (const { actor } of entries) {
      for (const [x, z] of actor.path) expect(inside(x, z), actor.id).toBe(true);
      if (actor.kind !== 'pedestrian') continue;
      for (const point of actor.path) {
        for (const box of solidColliders()) {
          expect(polygonsOverlap([[point[0], 0, point[1]]], colliderPolygon(box)), `${actor.id} ${box.id}`)
            .toBe(false);
        }
      }
    }
  });

  it('sweeps each actor box along its whole path without touching a solid or a parked car', () => {
    for (const { actor } of entries) {
      for (let i = 1; i < actor.path.length; i += 1) {
        const [from, to] = [actor.path[i - 1]!, actor.path[i]!];
        for (let t = 0; t <= 1; t += 0.01) {
          const centre: GroundPoint = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
          const polygon = actorPolygon(centre, actor.halfExtentsM, yawOf(from, to));
          for (const box of blockingColliders(twoWayLayout)) {
            expect(polygonsOverlap(polygon, colliderPolygon(box)), `${actor.id} ${box.id} at ${centre}`)
              .toBe(false);
          }
        }
      }
    }
  });

  it.each(byVehicle)('neither starts nor ends any actor inside the %s spawn footprint',
    (_id, profile: VehicleProfile) => {
      const footprint = spawnFootprint(profile);
      for (const { actor } of entries) {
        for (const [from, to, at] of [[actor.path[0]!, actor.path[1]!, actor.path[0]!],
          [actor.path.at(-2)!, actor.path.at(-1)!, actor.path.at(-1)!]] as const) {
          expect(polygonsOverlap(actorPolygon(at, actor.halfExtentsM, yawOf(from, to)), footprint), actor.id)
            .toBe(false);
        }
      }
    });

  it.each(byVehicle)(
    'never overlaps each other, nor meets both cars beside the parked row, over 240 s with the %s at the spawn',
    (_id, profile: VehicleProfile) => {
      const dt = 1 / 60;
      const spawn = sandboxSpawn('two-way', profile);
      const learner = (): LearnerState => ({
        footprint: vehicleFootprint({ positionM: spawn.positionM,
          rotation: [0, Math.sin(spawn.yawRad / 2), 0, Math.cos(spawn.yawRad / 2)] }, profile),
        headingRad: spawn.yawRad, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
      });
      const carIds = new Set(cars.map(({ actor }) => actor.id));
      const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId: 'two-way' });
      let state = createActorWorld(schedule, rules);
      const seen = new Set<string>();
      for (let i = 0; i < 240 / dt; i += 1) {
        const result = stepActors(state, learner(), dt);
        state = result.state;
        expect(result.contactId).toBeNull();
        const boxes = actorBoxes(state);
        for (const box of boxes) seen.add(box.id);
        const besideRow = boxes.filter((box) => carIds.has(box.id)
          && box.centerM[0] + box.halfExtentsM[2] >= row.x0 && box.centerM[0] - box.halfExtentsM[2] <= row.x1);
        expect(besideRow.length, `both cars beside the row at ${(i * dt).toFixed(2)} s`).toBeLessThan(2);
        for (let a = 0; a < boxes.length; a += 1) {
          for (let b = a + 1; b < boxes.length; b += 1) {
            const [first, second] = [boxes[a]!, boxes[b]!];
            expect(polygonsOverlap(
              orientedRectangle(first.centerM, first.halfExtentsM[0], first.halfExtentsM[2], first.yawRad),
              orientedRectangle(second.centerM, second.halfExtentsM[0], second.halfExtentsM[2], second.yawRad),
            ), `${first.id}/${second.id} at ${(i * dt).toFixed(2)} s`).toBe(false);
          }
        }
      }
      // Every ambient actor appears at least once.
      expect([...seen].sort()).toEqual(entries.map(({ actor }) => actor.id).sort());
    });
});
