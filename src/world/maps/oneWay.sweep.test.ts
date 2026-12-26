import { describe, expect, it } from 'vitest';
import type {
  ActorDefinition, ActorSchedule, AttemptSummary, GroundPoint, OrientedRegion, StageId, VehicleProfile,
} from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { scenarios } from '../../lessons/scenarios';
import { vi as messages } from '../../messages';
import { summaryRows } from '../../ui/attempt-summary';
import { profiles } from '../../vehicle/profiles';
import { ambientSchedules, ROADSIDE_CAR_MPS, scheduleForMode } from '../actor-schedules';
import {
  CAR_WHEEL_HALF_LENGTH_M, CAR_WHEEL_HALF_WIDTH_M, DETOUR_MAX_YAW_RAD, DT, boxPolygon, lessonWorld,
  parked, poseLearner,
} from '../actor-schedules-test-utils';
import {
  actorBoxes, createActorWorld, MAX_AMBIENT_ACTIVE, stepActors, type ActorBox, type LearnerState,
} from '../actors';
import { collidersForEnvironment, collidersForScenario, sandboxSpawn } from '../colliders';
import { environmentDimensions } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { PROP_SPECS, propCollider } from '../props';
import { DEFAULT_WORLD_ELEMENTS } from '../world-elements';
import { mapLayouts, showsBaysInLessons } from './index';
import type { LayoutSolid } from './layout';
import {
  blockingColliders, colliderPolygon, footprintAtAxle, kinematicPathIsClear, manoeuvre, routeIsClear,
  routeSamples, spawnIsClear, turningRadius, type AxlePose,
} from './layout-test-utils';
import { oneWayLayout, oneWayStreet } from './oneWay';
import { casesNow, everyCase } from '../sweep-test-utils';

const byVehicle = Object.values(profiles).map((profile) => [profile.id, profile] as const);
const [dimX, , dimZ] = environmentDimensions.roadside;
const { solids, props, parkingSpots } = oneWayLayout;
const parkedCars = props.filter(({ kind }) => kind === 'parked-car');
const bikes = props.filter(({ kind }) => kind === 'motorbike');
const curbs = solids.filter(({ kind }) => kind === 'curb');
const furniture = solids.filter(({ art }) => ['pole', 'tree-trunk', 'bin', 'sign', 'stall', 'cafe'].includes(art));

type Rect = readonly [x0: number, x1: number, z0: number, z1: number];
/** Plan bounds of a box (every box on this map stands square to the axes). */
function bounds(box: Pick<ColliderBox, 'centerM' | 'halfExtentsM' | 'yawRad'>): Rect {
  const corners = orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad);
  const xs = corners.map(([x]) => x), zs = corners.map(([, , z]) => z);
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
}
/** Overlap by more than a touch. */
const meets = (a: Rect, b: Rect) => a[0] < b[1] - 1e-6 && b[0] < a[1] - 1e-6
  && a[2] < b[3] - 1e-6 && b[2] < a[3] - 1e-6;
const inLessonZ = (box: Parameters<typeof bounds>[0]) => {
  const [, , z0, z1] = bounds(box);
  return z1 > oneWayStreet.lessonZ[0] && z0 < oneWayStreet.lessonZ[1];
};
const polygonOf = (region: OrientedRegion) =>
  orientedRectangle(region.centerM, region.halfWidthM, region.halfLengthM, region.headingRad);
const isFree = (bay: OrientedRegion) => !parkedCars.some((car) =>
  polygonsOverlap(polygonOf(bay), colliderPolygon(propCollider(car))));
/** Rear-axle poses, 5 cm apart, of a drive round the loop and back to z = 20 at full-lock turns. */
function loopPoses(profile: VehicleProfile): readonly AxlePose[] {
  const { rightLaneX, exitStreetZ, returnStreetZ, backLaneX } = oneWayStreet;
  const middle = ([a, b]: readonly [number, number]) => (a + b) / 2;
  const [exitZ, returnZ, backX] = [exitStreetZ, returnStreetZ, backLaneX].map(middle) as
    [number, number, number];
  const radius = turningRadius(profile);
  const quarter = radius * Math.PI / 2;
  return manoeuvre(profile, { rear: [rightLaneX, 20], heading: [0, -1] }, [
    ['straight', 20 - exitZ - radius], ['right', quarter],
    ['straight', backX - rightLaneX - 2 * radius], ['right', quarter],
    ['straight', returnZ - exitZ - 2 * radius], ['right', quarter],
    ['straight', backX - rightLaneX - 2 * radius], ['right', quarter],
    ['straight', returnZ - radius - 20],
  ]);
}
const id = (solidId: string): LayoutSolid => solids.find((solid) => solid.id === solidId)!;

describe('one-way street layout', () => {
  it('is registered as the roadside layout map, 76 x 8 x 120 m, with its own lesson bays', () => {
    expect(environmentDimensions.roadside).toEqual([76, 8, 120]);
    expect(mapLayouts.roadside).toBe(oneWayLayout);
    expect(oneWayLayout.id).toBe('roadside');
    expect(showsBaysInLessons('roadside')).toBe(false);
  });

  it('keeps every solid and prop inside the ground, under its own id', () => {
    const boxes = collidersForEnvironment('roadside');
    expect(new Set(boxes.map((box) => box.id)).size).toBe(boxes.length);
    for (const box of boxes) {
      expect(box.id).toMatch(/^roadside-/);
      if (box.kind === 'ground') continue;
      const [x0, x1, z0, z1] = bounds(box);
      expect(Math.max(-x0, x1), box.id).toBeLessThanOrEqual(dimX / 2 - 0.5);
      expect(Math.max(-z0, z1), box.id).toBeLessThanOrEqual(dimZ / 2 - 0.5);
    }
  });

  it('stands nothing inside anything else', () => {
    // The unseen end boundaries may cross what stands at the map's ends, such as a parked car.
    const boxes = collidersForEnvironment('roadside').filter(({ kind, boundary }) =>
      kind !== 'ground' && !boundary);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
      expect(meets(bounds(a), bounds(b)), `${a.id} in ${b.id}`).toBe(false);
    }));
  });

  it('keeps one unbroken right kerb through the lesson area with its face at x = 4.05', () => {
    for (const [curbId, side] of [['roadside-curb-right', 1], ['roadside-curb-left', -1]] as const) {
      const { centerM, halfExtentsM, yawRad, kind } = id(curbId);
      expect(kind).toBe('curb');
      expect(yawRad).toBe(0);
      expect(side * centerM[0] - halfExtentsM[0], curbId).toBeCloseTo(oneWayStreet.kerbX, 9);
      expect(centerM[2] - halfExtentsM[2], curbId).toBeLessThanOrEqual(oneWayStreet.lessonZ[0]);
      expect(centerM[2] + halfExtentsM[2], curbId).toBeGreaterThanOrEqual(oneWayStreet.lessonZ[1]);
    }
    for (const { id: curbId, halfExtentsM } of curbs) {
      expect(2 * Math.min(halfExtentsM[0], halfExtentsM[2]), curbId).toBeCloseTo(0.3, 9);
      expect(2 * halfExtentsM[1], curbId).toBeCloseTo(0.11, 9);
    }
  });

  it('breaks the kerbs only across the two side-street mouths', () => {
    const { kerbX, exitStreetZ, returnStreetZ } = oneWayStreet;
    const inMouth = (z: number) => [exitStreetZ, returnStreetZ].some(([z0, z1]) => z > z0 && z < z1);
    for (const x of [-kerbX - 0.15, kerbX + 0.15]) {
      for (let z = -59.25; z < 59.5; z += 0.5) {
        const kerbed = curbs.some((curb) => meets(bounds(curb), [x - 0.01, x + 0.01, z - 0.01, z + 0.01]));
        expect(kerbed, `kerb at ${x}, ${z}`).toBe(x < 0 || !inMouth(z));
      }
    }
  });

  it('fronts the main street with 3.6-5 m shops, 4.5-7.5 m tall', () => {
    const fronts = solids.filter((solid) => solid.art === 'building'
      && [-8, 8].some((x) => bounds(solid).slice(0, 2).some((edge) => Math.abs(edge - x) < 1e-9)));
    expect(fronts.length).toBeGreaterThan(40);
    for (const shop of fronts) {
      const [, , z0, z1] = bounds(shop);
      expect(z1 - z0, shop.id).toBeGreaterThanOrEqual(3.6 - 1e-9);
      expect(z1 - z0, shop.id).toBeLessThanOrEqual(5 + 1e-9);
    }
    for (const house of solids.filter(({ art }) => art === 'building')) {
      expect(2 * house.halfExtentsM[1], house.id).toBeGreaterThanOrEqual(4.5);
      expect(2 * house.halfExtentsM[1], house.id).toBeLessThanOrEqual(7.5);
      expect(house.centerM[1], house.id).toBeCloseTo(house.halfExtentsM[1], 9);
    }
  });

  it('ends the drive at an unseen 2 m boundary across the street at each end', () => {
    expect(oneWayLayout.boundaries).toEqual([
      { id: 'roadside-end-north', centerM: [0, 1, -50.25], halfExtentsM: [8, 1, 0.25] },
      { id: 'roadside-end-south', centerM: [0, 1, 50.25], halfExtentsM: [8, 1, 0.25] },
    ]);
  });

  it.each(byVehicle)('spawns the %s clear in the right-hand lane, facing -Z', (_id, profile) => {
    expect(oneWayLayout.spawn).toEqual({ x: 0.3, z: 20, yawRad: 0 });
    expect(spawnIsClear(oneWayLayout, profile)).toBe(true);
    expect(sandboxSpawn('roadside', profile))
      .toEqual({ positionM: [0.3, profile.centerOfMassHeightM, 20], yawRad: 0 });
  });

  it.each(byVehicle)('lets the %s follow the review route round the block', (_id, profile) => {
    expect(oneWayLayout.route[0]).toEqual([oneWayLayout.spawn.x, oneWayLayout.spawn.z]);
    expect(oneWayLayout.route.at(-1)).toEqual(oneWayLayout.route[0]);
    expect(routeIsClear(oneWayLayout, profile)).toEqual({ clear: true, firstHit: null });
  });

  it.each(byVehicle)('drives the whole loop at full-lock turning circles: %s', (_id, profile: VehicleProfile) => {
    const poses = loopPoses(profile);
    const start = poses[0]!;
    expect(kinematicPathIsClear(oneWayLayout, profile, poses)).toEqual({ clear: true, firstHit: null });
    // The whole body, so every tyre too, stays between the kerbs.
    for (const pose of poses) {
      const footprint = footprintAtAxle(profile, pose);
      for (const curb of curbs) {
        expect(polygonsOverlap(footprint, colliderPolygon(curb)), `${curb.id} at ${pose.rear}`).toBe(false);
      }
    }
    const end = poses.at(-1)!;
    expect(end.rear[0]).toBeCloseTo(start.rear[0], 6);
    expect(end.rear[1]).toBeCloseTo(start.rear[1], 6);
    expect(end.heading[1]).toBeCloseTo(-1, 9);
  });

  it('closes every edge: nowhere a car body fits, reachable from the spawn, is off the ground', () => {
    // Obstacles off, so nothing the menu can remove is what closes an edge. A disc as wide as the
    // body (without mirrors) fits wherever the body does, whichever way it faces.
    const halfWidthM = Math.min(...Object.values(profiles).map(({ bodySizeM }) => bodySizeM[0])) / 2;
    const boxes = collidersForEnvironment('roadside', { ...DEFAULT_WORLD_ELEMENTS, obstacles: false })
      .filter(({ kind }) => kind === 'obstacle').map(bounds);
    const fits = (x: number, z: number) => boxes.every(([x0, x1, z0, z1]) =>
      Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) >= halfWidthM);
    const stepM = 0.5;
    const seen = new Set<string>();
    const reached: (readonly [number, number])[] = [];
    const queue: (readonly [number, number])[] = [[oneWayLayout.spawn.x, oneWayLayout.spawn.z]];
    while (queue.length) {
      const [x, z] = queue.pop()!;
      const key = `${x.toFixed(1)},${z.toFixed(1)}`;
      if (seen.has(key) || !fits(x, z)) continue;
      seen.add(key);
      reached.push([x, z]);
      // Stop at the first point outside: the flood would never end.
      if (Math.abs(x) > dimX / 2 || Math.abs(z) > dimZ / 2) break;
      queue.push([x + stepM, z], [x - stepM, z], [x, z + stepM], [x, z - stepM]);
    }
    expect(reached.filter(([x, z]) => Math.abs(x) > dimX / 2 || Math.abs(z) > dimZ / 2)).toEqual([]);
    const [z0, z1] = oneWayStreet.playZ;
    expect(reached.every(([, z]) => z > z0 && z < z1)).toBe(true);
    // It did flood the loop, not just the main street.
    expect(reached.some(([x, z]) => x > oneWayStreet.backLaneX[0] && Math.abs(z) < 1)).toBe(true);
  });

  it('paints 6.4 x 2.3 m bays against the right kerb, clear of the mouths and the zebra', () => {
    const { bayX, zebraZ, zebraHalfWidthM, exitStreetZ, returnStreetZ, lessonZ } = oneWayStreet;
    for (const bay of parkingSpots) {
      expect(bay.halfLengthM * 2).toBeCloseTo(6.4, 9);
      expect(bay.headingRad).toBe(0);
      expect(bay.centerM[0] - bay.halfWidthM).toBeCloseTo(bayX[0], 9);
      expect(bay.centerM[0] + bay.halfWidthM).toBeCloseTo(bayX[1], 9);
      const [z0, z1] = [bay.centerM[2] - bay.halfLengthM, bay.centerM[2] + bay.halfLengthM];
      const gapTo = ([from, to]: readonly [number, number]) => Math.max(from - z1, z0 - to);
      expect(gapTo(exitStreetZ), `bay ${bay.centerM[2]}`).toBeGreaterThanOrEqual(6 - 1e-9);
      expect(gapTo(returnStreetZ), `bay ${bay.centerM[2]}`).toBeGreaterThanOrEqual(6 - 1e-9);
      expect(gapTo([zebraZ - zebraHalfWidthM, zebraZ + zebraHalfWidthM]), `bay ${bay.centerM[2]}`)
        .toBeGreaterThanOrEqual(5 - 1e-9);
    }
    const inLesson = parkingSpots.filter(({ centerM, halfLengthM }) =>
      centerM[2] + halfLengthM > lessonZ[0] && centerM[2] - halfLengthM < lessonZ[1]);
    expect(inLesson.map(({ centerM }) => centerM[2]).sort((a, b) => a - b)).toEqual([-9, 0, 9]);
  });

  it('leaves at least two bays free and every parked car inside a bay', () => {
    expect(parkedCars.length).toBeGreaterThanOrEqual(6);
    expect(parkedCars.length).toBeLessThanOrEqual(8);
    for (const car of parkedCars) {
      const [x0, x1, z0, z1] = bounds(propCollider(car));
      expect(parkingSpots.some(({ centerM: [x, , z], halfWidthM, halfLengthM }) =>
        x0 >= x - halfWidthM && x1 <= x + halfWidthM && z0 >= z - halfLengthM && z1 <= z + halfLengthM),
      car.id).toBe(true);
    }
    // Free where the learner can drive, not past the end boundaries.
    const [playFrom, playTo] = oneWayStreet.playZ;
    const free = parkingSpots.filter(isFree).filter(({ centerM: [, , z], halfLengthM }) =>
      z - halfLengthM >= playFrom && z + halfLengthM <= playTo);
    expect(free.length).toBeGreaterThanOrEqual(2);
  });

  it.each(byVehicle.flatMap(([vehicle, profile]) => parkingSpots.filter(isFree)
    .map((bay) => [vehicle, bay.centerM[2], profile, bay] as const)))(
    'lets the %s reverse into the free bay at z = %d from the right-hand lane in one move',
    (_id, _z, profile, bay) => {
      const endX = bay.centerM[0];
      const startX = oneWayStreet.rightLaneX;
      const radius = turningRadius(profile);
      const theta = Math.acos(1 - (endX - startX) / (2 * radius));
      const endRearZ = bay.centerM[2]
        + (profile.wheelbaseM + profile.frontOverhangM - profile.rearOverhangM) / 2;
      const poses = manoeuvre(profile,
        { rear: [startX, endRearZ - 2 * radius * Math.sin(theta)], heading: [0, -1] },
        [['right', -radius * theta], ['left', -radius * theta]]);
      expect(kinematicPathIsClear(oneWayLayout, profile, poses)).toEqual({ clear: true, firstHit: null });
      expect(poses.at(-1)!.rear[0]).toBeCloseTo(endX, 6);
      expect(poses.at(-1)!.heading[1]).toBeCloseTo(-1, 6);
    });

  it('has no free-drive prop in the lesson area during lessons', () => {
    const here = props.filter((prop) => inLessonZ(propCollider(prop)));
    expect(here.some(({ kind }) => kind === 'parked-car')).toBe(true);
    for (const stageId of [4, 9] as const) {
      const scenario = scenarios[stageId];
      const own = new Set(scenario.obstacles.map((box) => box.id));
      const boxes = collidersForScenario(scenario);
      const propIds = new Set(props.map((prop) => prop.id));
      expect(boxes.filter((box) => propIds.has(box.id) && inLessonZ(box)), `lesson ${stageId}`).toEqual([]);
      // On the road between the kerbs stand the lesson's own obstacles and nothing else.
      const road: Rect = [-oneWayStreet.kerbX, oneWayStreet.kerbX, ...oneWayStreet.lessonZ];
      expect(boxes.filter((box) => box.kind !== 'ground' && meets(bounds(box), road)).map((box) => box.id))
        .toEqual([...own]);
      // Props elsewhere on the street stay.
      expect(boxes.some((box) => propIds.has(box.id))).toBe(true);
    }
  });

  it('keeps the right pavement clear nearer than x = 7.2 through the lesson area', () => {
    const pavement: Rect = [oneWayStreet.kerbX + 0.3, 7.2, ...oneWayStreet.lessonZ];
    expect(blockingColliders(oneWayLayout).filter((box) => meets(bounds(box), pavement))
      .map((box) => box.id)).toEqual([]);
  });

  it('stands kerbside furniture by the kerb and the rest at the shop fronts', () => {
    const main = furniture.filter(({ centerM }) => Math.abs(centerM[0]) < 8 && centerM[2] < 59);
    for (const solid of main) {
      const [x0, x1] = bounds(solid);
      const [near, far] = [Math.min(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(x0), Math.abs(x1))];
      const [from, to] = solid.art === 'stall' || solid.art === 'cafe' ? [7.2, 8] : [4.4, 4.95];
      expect(near, solid.id).toBeGreaterThanOrEqual(from - 1e-9);
      expect(far, solid.id).toBeLessThanOrEqual(to + 1e-9);
    }
    expect(new Set(main.map(({ art }) => art)))
      .toEqual(new Set(['pole', 'tree-trunk', 'bin', 'sign', 'stall', 'cafe']));
    expect(bikes.length).toBeGreaterThanOrEqual(8);
    expect(bikes.length).toBeLessThanOrEqual(14);
    for (const bike of bikes) {
      const [x0, x1] = bounds(propCollider(bike));
      expect(Math.min(Math.abs(x0), Math.abs(x1)), bike.id).toBeGreaterThanOrEqual(7.2);
      expect(Math.max(Math.abs(x0), Math.abs(x1)), bike.id).toBeLessThanOrEqual(8);
    }
    expect(PROP_SPECS.motorbike.solid).toBe(true);
  });

  it('keeps the walking lines clear: both pavements, the zebra and round the block', () => {
    const { zebraZ } = oneWayStreet;
    const lines: Readonly<Record<string, Rect>> = {
      // A 0.31 m half-width walker plus 0.5 m for stepping away from the kerb.
      right: [5.6 - 0.31, 5.6 + 0.81, -47, 47],
      left: [-5.6 - 0.81, -5.6 + 0.31, -47, 47],
      zebra: [-5.6, 7.5 + 0.31, zebraZ - 0.81, zebraZ + 0.81],
      blockNorth: [5.6, 23.7, -34.7, -33],
      blockEast: [22, 23.7, -34.7, 35.7],
      blockSouth: [5.6, 23.7, 34, 35.7],
    };
    for (const [name, line] of Object.entries(lines)) {
      expect(blockingColliders(oneWayLayout).filter((box) => meets(bounds(box), line))
        .map((box) => box.id), name).toEqual([]);
    }
  });

  it('gives every solid and prop the history label of what it is', () => {
    const summary: AttemptSummary = {
      stageId: 4, vehicleId: 'sedan', outcome: 'fail', failureReason: 'collision', obstacleId: null,
      elapsedSimulationS: 1, closestSampledClearanceM: null, peakSpeedMps: 1, directionChanges: 0,
      curbTouches: 0, nearMisses: [], acknowledgedStepIds: [], usedAids: [], observations: [],
    };
    const labels: Readonly<Record<string, string>> = {
      curb: messages.obstacleRoadsideCurb, building: messages.obstacleBuilding,
      wall: messages.obstacleSchoolFence, pole: messages.obstaclePole,
      'tree-trunk': messages.obstacleTree, bin: messages.obstacleBin, sign: messages.obstacleSign,
      stall: messages.obstacleStall, cafe: messages.obstacleCafe,
      motorbike: messages.obstacleMotorbike, 'parked-car': messages.obstacleParkedCar,
    };
    const named = [...solids.map((solid) => [solid.id, solid.art] as const),
      ...props.map((prop) => [prop.id, prop.kind] as const)];
    expect(new Set(named.map(([, what]) => what))).toEqual(new Set(Object.keys(labels)));
    for (const [obstacleId, what] of named) {
      const row = summaryRows({ ...summary, obstacleId }).find(([label]) => label === messages.historyObstacle);
      expect(row?.[1], obstacleId).toBe(labels[what]);
    }
  });

  it('drops parked cars and motorbikes, and keeps furniture, with obstacles off', () => {
    const ids = collidersForEnvironment('roadside', { ...DEFAULT_WORLD_ELEMENTS, obstacles: false })
      .map((box) => box.id);
    expect(ids).toEqual(['roadside-ground', ...solids.map((solid) => solid.id),
      'roadside-end-north', 'roadside-end-south']);
    expect(furniture.length).toBeGreaterThan(20);
  });
});

describe('one-way street traffic', () => {
  const entries = ambientSchedules.roadside;
  const actorOf = (actorId: string) => entries.find(({ actor }) => actor.id === actorId)!.actor;
  const cars = entries.filter(({ actor }) => actor.kind === 'car').map(({ actor }) => actor);
  const [leftCar, rightCar, loopCar] = ['left', 'right', 'loop'].map((name) => actorOf(`car-roadside-${name}`)) as
    [ActorDefinition, ActorDefinition, ActorDefinition];
  const { leftLaneX, rightLaneX, zebraZ, passZ } = oneWayStreet;
  const sedan = profiles.sedan;
  const away = poseLearner(sedan, 0, 300);
  /** Everything a car or walker could hit; traffic drives through the unseen end boundaries. */
  const standing = blockingColliders(oneWayLayout).filter(({ boundary }) => !boundary)
    .map((box) => [box.id, colliderPolygon(box)] as const);
  const kerbs = curbs.map((box) => [box.id, colliderPolygon(box)] as const);
  const hit = (polygon: ReturnType<typeof boxPolygon>, others: typeof standing) =>
    others.find(([, other]) => polygonsOverlap(polygon, other))?.[0] ?? null;
  const expectClear = (actor: ActorDefinition, x: number, z: number, yawRad: number) => {
    const at = `${actor.id} at (${x.toFixed(2)}, ${z.toFixed(2)})`;
    const [halfX, , halfZ] = actor.halfExtentsM;
    const body = hit(orientedRectangle([x, 0, z], halfX, halfZ, yawRad), standing);
    if (body !== null) expect.fail(`${at} hits ${body}`);
    if (actor.kind !== 'car') return;
    const wheels = hit(orientedRectangle([x, 0, z], CAR_WHEEL_HALF_WIDTH_M, CAR_WHEEL_HALF_LENGTH_M, yawRad), kerbs);
    if (wheels !== null) expect.fail(`${at} mounts ${wheels}`);
  };

  /** The one-way directions of the streets at a point: two where the loop turns from one to the next. */
  function directionsAt(x: number, z: number): readonly GroundPoint[] {
    const { kerbX, backLaneX, exitStreetZ, returnStreetZ } = oneWayStreet;
    const directions: GroundPoint[] = [];
    if (x < kerbX) directions.push([0, -1]);
    else if (z < exitStreetZ[1]) directions.push([1, 0]);
    else if (z > returnStreetZ[0]) directions.push([-1, 0]);
    if (x > backLaneX[0]) directions.push([0, 1]);
    return directions;
  }

  /**
   * Steps the world, failing on any overlap, contact or move against the one-way direction. The
   * learner sees the actors as they stood a step ago; null ends the run.
   */
  function simulate(schedule: ActorSchedule,
    learnerAt: (timeS: number, seen: readonly ActorBox[]) => LearnerState | null, seconds: number,
    label: string, once = false, speedScale = 1) {
    let state = createActorWorld(schedule, 'realistic', { speedScaleAt: () => speedScale });
    const finishedAtS = new Map<string, number[]>(schedule.entries.map(({ actor }) => [actor.id, []]));
    let before: readonly ActorBox[] = [];
    let peak = 0;
    let latestStartS = 0;
    for (let i = 1; i <= Math.round(seconds / DT); i += 1) {
      const atS = i * DT;
      const previous = state.cursors;
      const learner = learnerAt(atS, before);
      if (learner === null) break;
      const result = stepActors(state, learner, DT);
      state = result.state;
      if (result.contactId !== null) {
        expect.fail(`${label}: ${result.contactId} touches the learner at ${atS.toFixed(2)} s`);
      }
      const boxes = actorBoxes(state);
      peak = Math.max(peak, boxes.length);
      boxes.forEach((a, k) => {
        for (const b of boxes.slice(k + 1)) {
          if (Math.hypot(a.centerM[0] - b.centerM[0], a.centerM[2] - b.centerM[2]) < 6
            && polygonsOverlap(boxPolygon(a), boxPolygon(b))) {
            expect.fail(`${label}: ${a.id} and ${b.id} overlap at ${atS.toFixed(2)} s`);
          }
        }
        if (!a.id.startsWith('car-')) return;
        const from = before.find((box) => box.id === a.id);
        if (from === undefined) return;
        const [dx, dz] = [a.centerM[0] - from.centerM[0], a.centerM[2] - from.centerM[2]];
        for (const [x, z] of directionsAt(from.centerM[0], from.centerM[2])) {
          if (dx * x + dz * z < -1e-9) {
            expect.fail(`${label}: ${a.id} moves against the traffic at ${atS.toFixed(2)} s`);
          }
        }
      });
      before = boxes;
      schedule.entries.forEach((entry, k) => {
        if (!('periodS' in entry) || state.cursors[k]!.activeSinceS !== atS) return;
        latestStartS = Math.max(latestStartS, (atS - entry.startS) % entry.periodS);
      });
      // Cars vanish only at the end of their route.
      schedule.entries.forEach(({ actor }, k) => {
        if (!state.cursors[k]!.finished || previous[k]!.finished) return;
        const last = actor.path.at(-1)!;
        const path = state.cursors[k]!.detour ?? state.paths[k]!;
        const end = path.points.at(-1)!;
        if (end[0] === last[0] && end[1] === last[1] && state.cursors[k]!.distanceM === path.lengthM) {
          finishedAtS.get(actor.id)!.push(atS);
        } else if (actor.kind === 'car') expect.fail(`${label}: ${actor.id} vanishes at ${atS.toFixed(2)} s`);
      });
      if (once && state.cursors.every(({ finished }) => finished)) break;
    }
    return { finishedAtS, peak, latestStartS };
  }

  it('drives a car down each lane and one round the block, with four walkers', () => {
    expect(entries.map(({ actor }) => actor.id)).toEqual([
      'car-roadside-left', 'car-roadside-right', 'car-roadside-loop',
      'ped-roadside-left', 'ped-roadside-right', 'ped-roadside-zebra', 'ped-roadside-block',
    ]);
    expect(leftCar.path).toEqual([[leftLaneX, 59.5], [leftLaneX, -59.5]]);
    expect(rightCar.path).toEqual([[rightLaneX, 59.5], [rightLaneX, -59.5]]);
    expect(loopCar.path[0]).toEqual([rightLaneX, 59.5]);
    expect(loopCar.path.at(-1)).toEqual([leftLaneX, -59.5]);
    expect(entries.find(({ actor }) => actor === loopCar)!.periodS).toBeGreaterThanOrEqual(90);
    for (const { cruiseMps } of cars) expect(cruiseMps).toBe(ROADSIDE_CAR_MPS);
  });

  it('passes only from z = 34 to -20, well before the loop car has to give way', () => {
    for (const { id: carId, path, detour } of cars) {
      if (detour.kind !== 'pass') expect.fail(`${carId} does not pass`);
      expect(detour.betweenM.map((m) => 59.5 - m), carId).toEqual([...passZ]);
      // Into the other lane; left of travel (towards -X) is positive.
      expect(path[0]![0] - detour.lateralM, carId).toBeCloseTo(path[0]![0] === rightLaneX ? leftLaneX : rightLaneX, 9);
    }
    expect(loopCar.giveWayM![0]).toBeGreaterThanOrEqual(59.5 - passZ[1] + 3);
  });

  it('sweeps every actor along its path without touching a solid, a parked car or a kerb it should not cross', () => {
    for (const { actor } of entries) {
      for (const { x, z, yawRad } of routeSamples(actor.path, 0.1)) expectClear(actor, x, z, yawRad);
    }
  });

  it('keeps cars changing lane clear of everything, wherever between z = 34 and -20 they do it', () => {
    for (const actor of cars) {
      for (const x of [leftLaneX, rightLaneX]) {
        for (let z = passZ[0]; z >= passZ[1]; z -= 0.1) {
          for (const yawRad of [-DETOUR_MAX_YAW_RAD, DETOUR_MAX_YAW_RAD]) expectClear(actor, x, z, yawRad);
        }
      }
    }
  });

  const street = scheduleForMode({ kind: 'sandbox', environmentId: 'roadside' }).schedule;
  const places: readonly (readonly [string, LearnerState])[] = [
    ['away', away],
    ['at the spawn', poseLearner(sedan, 0.3, 20)],
    ['across both lanes', poseLearner(sedan, -1.15, 0)],
    ['in the exit street', poseLearner(sedan, 14, -37.5, -Math.PI / 2)],
    ['in the back lane', poseLearner(sedan, 26.5, 0, Math.PI)],
    ['at the spawn facing the traffic', poseLearner(sedan, 0.3, 20, Math.PI)],
  ];
  /** When the learner across both lanes, whom no car can pass, drives off. */
  const LEAVES_S = 300;
  /** Half speed, as slow as rain, fog and storms make the traffic or slower: the first two places again. */
  const runs = [
    ...places.map(([place, learner]) => [place, 1, learner] as const),
    ...places.slice(0, 2).map(([place, learner]) => [place, 0.5, learner] as const),
  ];
  // Pull requests have the learner at the spawn in `actor-schedules.ambient.sweep.test.ts`.
  it.each(casesNow(runs, ([place, scale]) => scale === 1 && ['away', 'across both lanes'].includes(place)))('never overlaps, touches or drives against the traffic with the learner %s, at %sx speed',
    (place, speedScale, learner) => {
      // 480 s is still two of the 240 s the learner at the spawn is checked over.
      const seconds = place.startsWith('in the') ? 240 : speedScale < 1 ? 480 : 600;
      const leaves = place === 'across both lanes';
      const { finishedAtS, peak, latestStartS } = simulate(street,
        (timeS) => (leaves && timeS >= LEAVES_S ? away : learner), seconds, place, false, speedScale);
      expect(peak).toBeLessThanOrEqual(MAX_AMBIENT_ACTIVE);
      if (place === 'away') {
        // Two checks hold only at full speed: no start waits for a place under the cap, as no more than
        // five actors are ever due together, and every actor finishes three times. At half speed cars
        // stay longer, so a start does wait; and that run is 480 s, not 600 s, too short for the walker
        // round the block, due every 180 s, to finish a third time.
        if (speedScale === 1) {
          expect(latestStartS).toBeLessThan(2 * DT);
          for (const [actorId, times] of finishedAtS) expect(times.length, actorId).toBeGreaterThanOrEqual(3);
        }
      }
      if (leaves) {
        for (const { id: carId } of cars) {
          const times = finishedAtS.get(carId)!;
          expect(times.filter((atS) => atS < LEAVES_S), `${carId} held`).toEqual([]);
          expect(times.length, `${carId} drives on once the learner leaves`).toBeGreaterThanOrEqual(2);
        }
      }
      if (place === 'at the spawn' || speedScale < 1) {
        // Every car gets to its end within each 240 s, however long the learner stays.
        for (const { id: carId } of cars) {
          const times = [0, ...finishedAtS.get(carId)!, seconds];
          for (let i = 1; i < times.length; i += 1) {
            expect(times[i]! - times[i - 1]!, `${carId} after ${times[i - 1]} s`).toBeLessThanOrEqual(240);
          }
        }
      }
    }, 30_000);

  /** Runs the cars once from the given starts; every one must drive out by the end. */
  function expectAllOut(starts: readonly (readonly [ActorDefinition, number])[],
    learnerAt: (timeS: number) => LearnerState, seconds: number, label: string) {
    const schedule: ActorSchedule = {
      kind: 'ambient', entries: starts.map(([actor, startS]) => ({ actor, startS, periodS: 1000 })),
    };
    const { finishedAtS } = simulate(schedule, learnerAt, seconds, label, true);
    for (const [actorId, times] of finishedAtS) expect(times.length, `${label}: ${actorId} drives out`).toBe(1);
    return finishedAtS;
  }

  /** The loop car from 12 m before its give-way line in the return street. */
  const RUN_UP_M = 12;
  const rejoiningCar = ((): ActorDefinition => {
    const [lineM, settledM] = loopCar.giveWayM!;
    let travelled = 0;
    const first = loopCar.path.findIndex((point, i) => {
      if (i > 0) travelled += Math.hypot(point[0] - loopCar.path[i - 1]![0], point[1] - loopCar.path[i - 1]![1]);
      return Math.abs(travelled - lineM) < 1e-9;
    });
    const [lineX, lineZ] = loopCar.path[first]!;
    return {
      ...loopCar, path: [[lineX + RUN_UP_M, lineZ], ...loopCar.path.slice(first)],
      detour: { kind: 'wait' }, giveWayM: [RUN_UP_M, RUN_UP_M + settledM - lineM],
    };
  })();

  it.each([['left', leftCar], ['right', rightCar]] as const)(
    'gives way at the rejoin to the %s car: no overlap and both drive out at every offset from -8 to 8 s',
    (_name, main) => {
      // Offset 0: the main-street car would draw level with the return street as the loop car gets
      // to its line.
      const mainS = (59.5 - 38.5) / ROADSIDE_CAR_MPS;
      const loopS = RUN_UP_M / ROADSIDE_CAR_MPS;
      const freeS = expectAllOut([[rejoiningCar, 0]], () => away, 60, 'alone').get(rejoiningCar.id)![0]!;
      let gaveWay = false;
      // In steps of 0.1 s where the cars can meet, 0.5 s further out.
      for (let k = -80; k <= 80; k += !everyCase ? 20 : Math.abs(k) < 50 || k === -50 ? 1 : 5) {
        const startS = 10 + loopS - mainS + k / 10;
        const finished = expectAllOut([[main, startS], [rejoiningCar, 10]], () => away, 90, `offset ${k / 10} s`);
        gaveWay ||= finished.get(rejoiningCar.id)![0]! - 10 > freeS + 1;
        // The main-street car never has to slow for it.
        expect(finished.get(main.id)![0]! - startS, `offset ${k / 10} s: ${main.id}`)
          .toBeCloseTo(119 / ROADSIDE_CAR_MPS, 1);
      }
      expect(gaveWay, 'the loop car gave way at least once').toBe(true);
    }, 30_000);

  it('rejoins safely beside a learner stopped near the return street, whom the main-street cars pass', () => {
    // The loop car has itself passed the learner at the spawn; the others arrive as it rejoins.
    for (const [x, z] of [[rightLaneX, 20], [leftLaneX, 20], [rightLaneX, 26], [leftLaneX, 26]] as const) {
      const learner = poseLearner(sedan, x, z);
      for (const startS of casesNow([40, 43, 46, 49], (atS) => atS === 43)) {
        expectAllOut([[leftCar, startS], [rightCar, startS + 1.5], [loopCar, 0]],
          (timeS) => (timeS < 75 ? learner : away), 200, `learner at (${x}, ${z}), cars from ${startS} s`);
      }
    }
  }, 30_000);

  /**
   * A learner driving round the loop from `fromM` along `loopPoses`, from rest at departS: 4 m/s,
   * 3 m/s through the turns, stopping for whatever stands in its way and for `stops` (distance and
   * dwell). With its nose at x = 7.2 in the return street it stops until it sees no car coming,
   * and pulls out from rest half a second later. Null once it is back at z = 20.
   */
  function driver(profile: VehicleProfile, departS: number, fromM = 0,
    stops: readonly (readonly [atM: number, forS: number])[] = []) {
    const poses = loopPoses(profile);
    const stepM = 0.05;
    const poseAt = (m: number) => poses[Math.min(poses.length - 1, Math.round(m / stepM))]!;
    const kerbM = stepM * poses.findIndex(({ rear, heading }) => heading[0] < -0.999
      && rear[0] - profile.wheelbaseM - profile.frontOverhangM <= 7.2);
    const halts = [...stops.map(([atM, forS]) => ({ atM, forS })), { atM: kerbM, forS: 0 }]
      .filter(({ atM }) => atM >= fromM).sort((a, b) => a.atM - b.atM);
    let travelledM = fromM, speedMps = 0, waitedS = 0;
    let clearAtS: number | null = null;
    const learnerAt = (timeS: number, seen: readonly ActorBox[]): LearnerState | null => {
      if (timeS >= departS) {
        const turning = [0, 1, 2, 3].some((m) => {
          const [hx, hz] = poseAt(travelledM + m).heading;
          return Math.abs(hx * hz) > 1e-6;
        });
        let targetMps = turning ? 3 : 4;
        const stopIn = (m: number) => { targetMps = Math.min(targetMps, Math.sqrt(6 * Math.max(0, m))); };
        const halt = halts[0];
        if (halt !== undefined) {
          stopIn(halt.atM - travelledM);
          if (halt.atM - travelledM < 0.1) {
            targetMps = 0;
            waitedS += DT;
            if (halt.atM === kerbM && clearAtS === null && !seen.some(({ id: actorId, centerM: [x, , z] }) =>
              actorId.startsWith('car-') && x < 7 && z > 28)) clearAtS = timeS;
            if (halt.atM === kerbM ? clearAtS !== null && timeS >= clearAtS + 0.5 : waitedS >= halt.forS) {
              halts.shift();
              waitedS = 0;
            }
          }
        }
        for (let m = 0.5; m < 2 + speedMps * speedMps / 6; m += 0.5) {
          const ahead = footprintAtAxle(profile, poseAt(travelledM + m));
          if (seen.some((box) => polygonsOverlap(ahead, boxPolygon(box)))) { stopIn(m - 1); break; }
        }
        speedMps = speedMps > targetMps ? Math.max(targetMps, speedMps - 4 * DT) : Math.min(targetMps, speedMps + 1.2 * DT);
        travelledM += speedMps * DT;
      }
      if (travelledM >= (poses.length - 1) * stepM) return null;
      const pose = poseAt(travelledM);
      return {
        footprint: footprintAtAxle(profile, pose), headingRad: Math.atan2(-pose.heading[0], -pose.heading[1]),
        signedSpeedMps: speedMps, gear: 'D', parkingBrake: false, indicator: 'off',
      };
    };
    return { kerbM, learnerAt, isBack: () => travelledM >= (poses.length - 1) * stepM };
  }

  it.each(byVehicle)('no car touches the %s pulling out of the return street once it sees no car coming',
    (_id, profile) => {
      const carsOnly: ActorSchedule = {
        kind: 'ambient', entries: entries.filter(({ actor }) => actor.kind === 'car'),
      };
      const { kerbM } = driver(profile, 0);
      // Looks over a whole 30 s round of the main street's cars, the loop car's start among them.
      for (let lookS = 0; lookS < 30; lookS += everyCase ? 0.5 : 10) {
        const learner = driver(profile, lookS, kerbM);
        simulate(carsOnly, learner.learnerAt, 90, `looks at ${lookS} s`);
        expect(learner.isBack(), `looks at ${lookS} s: gets out`).toBe(true);
      }
    }, 30_000);

  it.each(casesNow(byVehicle, ([id]) => id === 'cuv'))('no car touches the %s driving round the whole loop with stops', (_id, profile) => {
    // Stops on the main street, in the exit street, in the back lane and in the return street.
    const stops = [[12, 6], [68, 3], [110, 8], [175, 4]] as const;
    for (const departS of casesNow([10, 35, 60], (atS) => atS === 35)) {
      const learner = driver(profile, departS, 0, stops);
      simulate(street, learner.learnerAt, 400, `sets off at ${departS} s`);
      expect(learner.isBack(), `sets off at ${departS} s: gets round`).toBe(true);
    }
  }, 30_000);

  it('holds the cars\' starts for a learner at the kerb or in the mouth, never for one at the spawn', () => {
    const meetsArea = (learner: LearnerState) => entries.filter(({ startClearOf }) =>
      startClearOf !== undefined && polygonsOverlap(learner.footprint, polygonOf(startClearOf)))
      .map(({ actor }) => actor);
    for (const profile of Object.values(profiles)) {
      expect(meetsArea(poseLearner(profile, 10, 38.5, Math.PI / 2))).toEqual(cars);
      expect(meetsArea(poseLearner(profile, rightLaneX, 38.5))).toEqual(cars);
      expect(meetsArea(poseLearner(profile, leftLaneX, 38.5))).toEqual(cars);
      expect(meetsArea(poseLearner(profile, rightLaneX, 20))).toEqual([]);
    }
  });

  it('starts the zebra walker clear of the walker on the left pavement, and leads to a shop door', () => {
    const zebra = actorOf('ped-roadside-zebra');
    const pavement = actorOf('ped-roadside-left');
    expect(zebra.path.map(([, z]) => z)).toEqual([zebraZ, zebraZ]);
    expect(zebra.path[0]![0] - zebra.halfExtentsM[0]).toBeGreaterThan(pavement.path[0]![0] + pavement.halfExtentsM[0]);
    expect(zebra.path.at(-1)![0]).toBe(7.5);
  });

  it.each(([4, 9] as const).flatMap((stageId) => byVehicle.map(([vehicleId, profile]) =>
    [stageId, vehicleId, profile] as const)))('lets the lesson %d car pass the %s at its spawn',
    (stageId: StageId, _vehicle, profile) => {
      const index = scenarios[stageId].actors.findIndex(({ actor }) => actor.kind === 'car');
      const { id: carId, path } = scenarios[stageId].actors[index]!.actor;
      const learner = parked(profile, stageId);
      let state = lessonWorld(stageId);
      for (let i = 0; i < 20 / DT && !state.cursors[index]!.finished; i += 1) {
        const result = stepActors(state, learner, DT);
        expect(result.contactId, carId).toBeNull();
        state = result.state;
      }
      const cursor = state.cursors[index]!;
      expect(cursor.finished, carId).toBe(true);
      expect(cursor.distanceM, `${carId} drives past to the end`)
        .toBeCloseTo((cursor.detour ?? state.paths[index]!).lengthM, 6);
      expect(path[0]![1]).toBeGreaterThan(path.at(-1)![1]);
    });
});
