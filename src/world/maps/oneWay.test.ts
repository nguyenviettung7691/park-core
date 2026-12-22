import { describe, expect, it } from 'vitest';
import type { AttemptSummary, OrientedRegion, VehicleProfile } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { scenarios } from '../../lessons/scenarios';
import { vi as messages } from '../../messages';
import { summaryRows } from '../../ui/attempt-summary';
import { profiles } from '../../vehicle/profiles';
import { collidersForEnvironment, collidersForScenario, sandboxSpawn } from '../colliders';
import { environmentDimensions } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { PROP_SPECS, propCollider } from '../props';
import { DEFAULT_WORLD_ELEMENTS } from '../world-elements';
import { mapLayouts, showsBaysInLessons } from './index';
import type { LayoutSolid } from './layout';
import {
  blockingColliders, colliderPolygon, footprintAtAxle, kinematicPathIsClear, manoeuvre, routeIsClear,
  spawnIsClear, turningRadius, type AxlePose,
} from './layout-test-utils';
import { oneWayLayout, oneWayStreet } from './oneWay';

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
    const { rightLaneX, exitStreetZ, returnStreetZ, backLaneX } = oneWayStreet;
    const middle = ([a, b]: readonly [number, number]) => (a + b) / 2;
    const [exitZ, returnZ, backX] = [exitStreetZ, returnStreetZ, backLaneX].map(middle) as
      [number, number, number];
    const radius = turningRadius(profile);
    const quarter = radius * Math.PI / 2;
    const start: AxlePose = { rear: [rightLaneX, 20], heading: [0, -1] };
    const poses = manoeuvre(profile, start, [
      ['straight', 20 - exitZ - radius], ['right', quarter],
      ['straight', backX - rightLaneX - 2 * radius], ['right', quarter],
      ['straight', returnZ - exitZ - 2 * radius], ['right', quarter],
      ['straight', backX - rightLaneX - 2 * radius], ['right', quarter],
      ['straight', returnZ - radius - 20],
    ]);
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
