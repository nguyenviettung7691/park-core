import { describe, expect, it } from 'vitest';
import type { ActorSchedule, GroundPoint, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { vehicleFootprint } from '../../vehicle/geometry';
import { ambientSchedules, ROADSIDE_CAR_MPS, scheduleForMode } from '../actor-schedules';
import { actorBoxes, createActorWorld, stepActors, type ActorBox, type LearnerState } from '../actors';
import { collidersForEnvironment, sandboxSpawn } from '../colliders';
import { environmentDimensions } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { PROP_SPECS } from '../props';
import { scenarios } from '../../lessons/scenarios';
import { mapLayouts } from './index';
import {
  colliderPolygon, footprintAt, footprintAtAxle, kinematicPathIsClear, manoeuvre, polygonGapM,
  routeIsClear, routeSamples, spawnIsClear, turningRadius, yawOf,
} from './layout-test-utils';
import { sweep as sweepActor } from './traffic-test-utils';
import { twoWayCrossings, twoWayLayout } from './twoWay';
import { everyCase } from '../sweep-test-utils';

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
  it('is registered as the two-way layout map, 88 x 8 x 52 m', () => {
    expect(environmentDimensions['two-way']).toEqual([88, 8, 52]);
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
    // The corners into the cross streets are pieces of their own (`twoWay-traffic.sweep.test.ts`).
    const curbs = twoWayLayout.solids.filter(({ id, kind }) => kind === 'curb' && !id.includes('-corner-'));
    expect(curbs.map(({ centerM }) => centerM[2]).sort((a, b) => a - b)).toEqual([-3.15, 3.15]);
    for (const { id, art, centerM, halfExtentsM, yawRad } of curbs) {
      expect(art, id).toBe('curb');
      expect(yawRad, id).toBe(0);
      expect(centerM[0], id).toBe(0);
      expect(centerM[1], id).toBeCloseTo(0.055, 9);
      expect(halfExtentsM[1] * 2, id).toBeCloseTo(0.11, 9);
      expect(halfExtentsM[2] * 2, id).toBeCloseTo(0.3, 9);
      expect(halfExtentsM[0], id).toBeGreaterThanOrEqual(29.5);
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
      // The road ends in the cross streets, with houses on their far side.
      for (const [x, , z] of colliderPolygon(solid)) {
        expect(Math.abs(z) >= 6.5 - 1e-9 || Math.abs(x) >= 40, `${solid.id} at (${x}, ${z})`).toBe(true);
      }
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
      // Within 0.1 m of the kerb face at z = 3.
      const halfWidthM = PROP_SPECS['parked-car'].halfExtentsM[0];
      expect(car.z + halfWidthM, car.id).toBeLessThanOrEqual(3);
      expect(car.z + halfWidthM, car.id).toBeGreaterThanOrEqual(2.9);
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
  // full right lock, then full left lock, ending straight with its body 0.2 m off the kerb face
  // and 0.75 m behind the middle of the gap (about half a metre off the car behind), ready to
  // pull forward.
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

describe('two-way street furniture (issue #117)', () => {
  const furniture = twoWayLayout.solids.filter(({ art }) => art !== 'building' && art !== 'fence' && art !== 'curb');
  /** Its box, `marginM` larger all round. */
  const grown = (solid: (typeof furniture)[number], marginM: number) => orientedRectangle(solid.centerM,
    solid.halfExtentsM[0] + marginM, solid.halfExtentsM[2] + marginM, solid.yawRad);

  it('puts up stalls, carts, a bus stop, trees, poles, bins and signs', () => {
    const arts = new Set(furniture.map(({ art }) => art));
    for (const art of ['stall', 'cart', 'cafe', 'shelter', 'tree-trunk', 'plants', 'pole', 'bin', 'sign', 'gate'] as const) {
      expect(arts.has(art), art).toBe(true);
    }
  });

  it('stands 0.4 m or more off whatever a car sweeps: the route, the ways into the gaps and the traffic', () => {
    const swept = [
      ...vehicles.flatMap((profile) => routeSamples(twoWayLayout.route, 0.1)
        .map(({ x, z, yawRad }) => footprintAt(profile, x, z, yawRad))),
      ...ambientSchedules['two-way'].filter(({ actor }) => actor.kind === 'car')
        .flatMap(({ actor }) => [...sweepActor(actor)].map(({ polygon }) => polygon)),
    ];
    for (const solid of furniture) {
      expect(swept.some((body) => polygonsOverlap(body, grown(solid, 0.4))), solid.id).toBe(false);
      // No parking manoeuvre goes over a kerb.
      for (const [, , z] of colliderPolygon(solid)) expect(Math.abs(z), solid.id).toBeGreaterThan(3.4);
    }
  });

  it("stands clear of every step a walker may take aside, and out of reach of lesson 8's sensors", () => {
    const { centerM, halfWidthM, halfLengthM, headingRad } = scenarios[8].drivingBounds;
    const lesson = orientedRectangle(centerM, halfWidthM, halfLengthM, headingRad);
    const walkers = [...ambientSchedules['two-way'], ...scenarios[8].actors].map(({ actor }) => actor)
      .filter(({ kind }) => kind === 'pedestrian');
    for (const solid of furniture) {
      // The sensors look 2.55 m ahead of a car inside the bounds: what is further changes no reading.
      expect(polygonGapM(colliderPolygon(solid), lesson), `${solid.id} from lesson 8`).toBeGreaterThan(2.55);
      for (const walker of walkers) {
        for (const { at: [x, z], segment } of sweepActor(walker)) {
          const yawRad = yawOf(walker.path[segment]!, walker.path[segment + 1]!);
          const [left, right] = walker.yields?.[segment]?.roomM ?? [0, 0];
          // The body and the room either side of its line, as one box.
          const half = walker.halfExtentsM[0] + (left + right) / 2, aside = (right - left) / 2;
          const reach = orientedRectangle([x + Math.cos(yawRad) * aside, 0, z - Math.sin(yawRad) * aside],
            half, walker.halfExtentsM[2], yawRad);
          if (polygonsOverlap(reach, grown(solid, 0))) expect.fail(`${walker.id} meets ${solid.id} at (${x.toFixed(2)}, ${z.toFixed(2)})`);
        }
      }
    }
  });

  it('names a review pose for each part of the drive, clear of everything', () => {
    expect(twoWayLayout.reviewPoses?.map(({ id }) => id)).toEqual(['west-shops', 'mid-block', 'parked-row', 'school-gate',
      'zebra', 'bus-stop', 'east-end', 'east-back', 'row-back', 'west-end', 'school-yard']);
    for (const { id, x, y, z, yawRad } of twoWayLayout.reviewPoses ?? []) {
      expect(y, id).toBe(0);
      for (const profile of vehicles) {
        const polygon = footprintAt(profile, x, z, yawRad);
        const hits = solidColliders().filter((box) => polygonsOverlap(polygon, colliderPolygon(box)));
        expect(hits.map((box) => box.id), id).toEqual([]);
      }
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

  it('drives one car each way on the right at 20 km/h, from one cross street to the other', () => {
    expect(cars).toHaveLength(2);
    for (const { actor } of cars) expect(actor.cruiseMps).toBe(ROADSIDE_CAR_MPS);
    const east = cars.find(({ actor }) => actor.path.at(-1)![0] > actor.path[0]![0])!.actor;
    const west = cars.find(({ actor }) => actor.path.at(-1)![0] < actor.path[0]![0])!.actor;
    expect([east.path[0], east.path.at(-1)]).toEqual([[-35.5, 23.5], [35.5, 23.5]]);
    expect([west.path[0], west.path.at(-1)]).toEqual([[35.5, -23.5], [-35.5, -23.5]]);
    // Their lines past the parked row. Between x = +/-29.5 nothing else bends.
    const onRoad = (path: readonly GroundPoint[]) => path.filter(([x]) => Math.abs(x) < 29.5);
    expect(onRoad(east.path)).toEqual([[-20.11, 1.5], [-18.9, 1.15], [-17.2, 0.65], [-14.9, 0.1],
      [-12.2, -0.4], [-9.5, -0.63], [15.4, -0.63], [17.9, -0.4], [20.4, 0.1], [22.5, 0.65], [24, 1.12],
      [25.2, 1.5]]);
    expect(onRoad(west.path)).toEqual([]);
  });

  it('keeps each car in its lane, the +X car moving out no further than z = -0.63 past the parked row', () => {
    // Out there it clears a learner anywhere in a painted gap (z >= 0.58) by 0.15 m, and no more.
    // The passing stretch: the parked row and two car lengths either side for the lane changes.
    const passing = (x: number) => x >= row.x0 - 4 * CAR_HALF_LENGTH_M && x <= row.x1 + 4 * CAR_HALF_LENGTH_M;
    for (const { actor } of cars) {
      const laneCentre = actor.id === 'car-two-way-east' ? 1.5 : -1.5;
      for (const { x, z } of routeSamples(actor.path, 0.25)) {
        if (Math.abs(x) > 29.5) continue;
        if (laneCentre > 0 && passing(x)) {
          expect(z, `${actor.id} at ${x}`).toBeGreaterThanOrEqual(-0.63);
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
    // Straight over: where the path goes on from x = xs, it is across the road.
    for (const { actor: { id, path } } of crossers) {
      expect(path[1]![0], id).toBeCloseTo(path[0]![0], 9);
      expect(Math.abs(path[1]![1]), id).toBeGreaterThan(5);
    }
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

  /** The runtime's fixed step. */
  const DT = 1 / 120;
  const carIds = new Set(cars.map(({ actor }) => actor.id));
  const besideRow = (box: ActorBox) =>
    box.centerM[0] + box.halfExtentsM[2] >= row.x0 && box.centerM[0] - box.halfExtentsM[2] <= row.x1;
  const boxPolygon = (box: ActorBox) =>
    orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad);
  const parkedAt = (profile: VehicleProfile, x: number, z: number, yawRad: number): LearnerState => ({
    footprint: vehicleFootprint({ positionM: [x, profile.centerOfMassHeightM, z],
      rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)] }, profile),
    headingRad: yawRad, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
  });
  /** A learner parked well off the map, so the actors only meet each other. */
  const away = parkedAt(profiles.sedan, 0, 100, 0);

  /** Steps the world, failing on any actor overlap or learner contact; returns each step's boxes. */
  function simulate(schedule: ActorSchedule, learner: LearnerState, seconds: number) {
    let state = createActorWorld(schedule, 'realistic');
    const frames: (readonly ActorBox[])[] = [];
    for (let i = 0; i < Math.round(seconds / DT); i += 1) {
      const result = stepActors(state, learner, DT);
      state = result.state;
      // Plain checks first (this runs tens of thousands of steps); expect only on a failure.
      if (result.contactId !== null) expect(result.contactId, `contact at ${(i * DT).toFixed(2)} s`).toBeNull();
      const boxes = actorBoxes(state);
      for (let a = 0; a < boxes.length; a += 1) {
        for (let b = a + 1; b < boxes.length; b += 1) {
          if (polygonsOverlap(boxPolygon(boxes[a]!), boxPolygon(boxes[b]!))) {
            expect.fail(`${boxes[a]!.id}/${boxes[b]!.id} overlap at ${(i * DT).toFixed(2)} s`);
          }
        }
      }
      frames.push(boxes);
    }
    return frames;
  }

  it.each(byVehicle)('never overlaps over 240 s with the %s parked at the spawn; the +X car waits off the map',
    (_id, profile: VehicleProfile) => {
      const spawn = sandboxSpawn('two-way', profile);
      const { schedule } = scheduleForMode({ kind: 'sandbox', environmentId: 'two-way' });
      const frames = simulate(schedule, parkedAt(profile, spawn.positionM[0], spawn.positionM[2], spawn.yawRad), 240);
      const seen = new Set(frames.flatMap((boxes) => boxes.map(({ id }) => id)));
      // The +X car's start (the map edge behind the learner) is never clear while the learner sits
      // there, so it stays hidden; everyone else comes and goes.
      expect([...seen].sort()).toEqual(entries.map(({ actor }) => actor.id)
        .filter((id) => id !== 'car-two-way-east').sort());
    }, 30_000);

  it('never overlaps, nor puts both cars beside the parked row at once, over 240 s with the learner away', () => {
    const { schedule } = scheduleForMode({ kind: 'sandbox', environmentId: 'two-way' });
    const frames = simulate(schedule, away, 240);
    const both = frames.findIndex((boxes) => boxes.filter((box) => carIds.has(box.id) && besideRow(box)).length > 1);
    expect(both, `both cars beside the row at ${(both * DT).toFixed(2)} s`).toBe(-1);
    expect(new Set(frames.flatMap((boxes) => boxes.map(({ id }) => id))))
      .toEqual(new Set(entries.map(({ actor }) => actor.id)));
  }, 30_000);

  it('one car gives way at the pinch: at every meeting offset the boxes never overlap and both cars reach their path ends', () => {
    const [east, west] = ['car-two-way-east', 'car-two-way-west']
      .map((id) => cars.find(({ actor }) => actor.id === id)!.actor);
    let gaveWay = false;
    for (let delayS = -7; delayS <= 9; delayS += everyCase ? 0.25 : 2) {
      const schedule: ActorSchedule = { kind: 'ambient', entries: [
        { actor: east!, startS: Math.max(0, -delayS), periodS: 1000 },
        { actor: west!, startS: Math.max(0, delayS), periodS: 1000 },
      ] };
      const frames = simulate(schedule, away, 45);
      const track = (id: string) => frames.map((boxes) => boxes.find((box) => box.id === id) ?? null);
      const [eastTrack, westTrack] = [track(east!.id), track(west!.id)];
      // Both appear, drive their whole path without turning back, and are gone well before 45 s.
      for (const [actor, boxes, sign] of [[east!, eastTrack, 1], [west!, westTrack, -1]] as const) {
        const xs = boxes.flatMap((box) => box ? [box.centerM[0]] : []);
        expect(xs.length, `${actor.id} delay ${delayS}`).toBeGreaterThan(0);
        expect(boxes.at(-1), `${actor.id} still on the street, delay ${delayS}`).toBeNull();
        const reverses = xs.findIndex((x, i) => i > 0 && sign * (x - xs[i - 1]!) < -1e-9);
        expect(reverses, `${actor.id} reverses, delay ${delayS}`).toBe(-1);
        expect(sign * (xs.at(-1)! - xs[0]!), `${actor.id} delay ${delayS}`).toBeGreaterThan(55);
      }
      // The +X car (the one beside the parked row) waits short of the narrow stretch for the other.
      const eastXs = eastTrack.flatMap((box) => box ? [box.centerM[0]] : []);
      gaveWay ||= eastXs.some((x, k) => k >= 120 && x < -18 && x === eastXs[k - 120]);
    }
    expect(gaveWay, 'the +X car gave way at least once').toBe(true);
  }, 60_000);
});
