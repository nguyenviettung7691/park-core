import { describe, expect, it } from 'vitest';
import type { AttemptSummary, InputFrame, OrientedRegion, Vec3Data, VehicleProfile } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { scenarios } from '../../lessons/scenarios';
import { vi as messages } from '../../messages';
import { summaryRows } from '../../ui/attempt-summary';
import { profiles } from '../../vehicle/profiles';
import { createRampFixture, driveOverRamp } from '../../vehicle/ramp-test-world';
import { chaseArmHitM, overheadNearM } from '../../views/cameras';
import { ambientSchedules } from '../actor-schedules';
import { collidersForEnvironment, collidersForScenario, sandboxSpawn } from '../colliders';
import { environmentDimensions } from '../environments';
import { floorHeightAt } from '../floor-profile';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { bottomSurfaceY, ceilingAbove, rayOrientedBoxDistance, topSurfaceY } from '../oriented-box';
import { propCollider } from '../props';
import { DEFAULT_WORLD_ELEMENTS } from '../world-elements';
import { basement, basementDoors, basementFloor, basementLayout } from './basement';
import { mapLayouts, showsBaysInLessons } from './index';
import {
  blockingColliders, colliderPolygon, footprintAt, footprintAtAxle, leastClearance, manoeuvre, routeIsClear,
  routeSamples, spawnIsClear, turningRadius, verticalExtent, type AxlePose,
} from './layout-test-utils';

const byVehicle = Object.values(profiles).map((profile) => [profile.id, profile] as const);
const [dimX, dimY, dimZ] = environmentDimensions.garage;
const { solids, props, parkingSpots, spawn } = basementLayout;
const {
  upLineX, downLineX, topLineZ, streetLineZ, westLineX, eastLineX, northLineZ, crossLineZ, southLineZ,
} = basement;
const parkedCars = props.filter(({ kind }) => kind === 'parked-car');
const bikes = props.filter(({ kind }) => kind === 'motorbike');
const ceilings = solids.filter(({ art }) => art === 'ceiling');
const floors = solids.filter(({ kind, art }) => kind === 'ground' && art !== 'ceiling');
const floorAt = (x: number, z: number) => floorHeightAt(basementFloor, x, z);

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
const overlapsInHeight = (a: ColliderBox, b: ColliderBox) => {
  const [aLow, aHigh] = verticalExtent(a), [bLow, bHigh] = verticalExtent(b);
  return aLow < bHigh - 1e-6 && bLow < aHigh - 1e-6;
};
const polygonOf = (region: OrientedRegion) =>
  orientedRectangle(region.centerM, region.halfWidthM, region.halfLengthM, region.headingRad);
const holdsCar = (bay: OrientedRegion) => parkedCars.some((car) =>
  polygonsOverlap(polygonOf(bay), colliderPolygon(propCollider(car))));
const bayAt = (x: number, z: number) => parkingSpots.find(({ centerM }) =>
  Math.abs(centerM[0] - x) < 1e-6 && Math.abs(centerM[2] - z) < 1e-6);
/** The lesson area and its surroundings, where only the four pillars stand. */
const LESSON_AREA: Rect = [-11, 11, -16, 16];
const LESSON_PILLARS = ['garage-pillar-lb', 'garage-pillar-lf', 'garage-pillar-rb', 'garage-pillar-rf'];
/** Points `stepM` apart from `from` to `to`, both included. */
const grid = (from: number, to: number, stepM: number) =>
  Array.from({ length: Math.round((to - from) / stepM) + 1 }, (_, i) => from + i * stepM);

/** Full-lock drives on the driving lines, by name: closed loops and the way out of the start bay. */
function drives(profile: VehicleProfile): Readonly<Record<string, readonly AxlePose[]>> {
  const r = turningRadius(profile);
  const quarter = r * Math.PI / 2;
  /** Clockwise round a rectangle of driving lines, from the start of its north side. */
  const round = (west: number, east: number, north: number, south: number) =>
    manoeuvre(profile, { rear: [west + r, north], heading: [1, 0] }, [
      ['straight', east - west - 2 * r], ['right', quarter],
      ['straight', south - north - 2 * r], ['right', quarter],
      ['straight', east - west - 2 * r], ['right', quarter],
      ['straight', south - north - 2 * r], ['right', quarter],
    ]);
  const startX = spawn.x - profile.frontWeightFraction * profile.wheelbaseM;
  return {
    circuit: round(upLineX, downLineX, topLineZ, southLineZ),
    'north loop': round(westLineX, eastLineX, northLineZ, southLineZ),
    'cross loop': round(westLineX, eastLineX, crossLineZ, southLineZ),
    'start bay': manoeuvre(profile, { rear: [startX, spawn.z], heading: [1, 0] },
      [['straight', westLineX - r - startX], ['left', quarter], ['straight', 6]]),
  };
}

/** Traffic's full-lock turns out of one gateway and in at the other. */
function streetTurns(profile: VehicleProfile): Readonly<Record<string, readonly AxlePose[]>> {
  const r = turningRadius(profile);
  const quarter = r * Math.PI / 2;
  return {
    out: manoeuvre(profile, { rear: [upLineX, -27], heading: [0, -1] },
      [['straight', -27 - (streetLineZ + r)], ['right', quarter], ['straight', 10]]),
    in: manoeuvre(profile, { rear: [5.5, streetLineZ], heading: [1, 0] },
      [['straight', downLineX - r - 5.5], ['right', quarter], ['straight', 6]]),
  };
}

describe('basement layout', () => {
  it('is registered as the garage layout map, 52 x 7 x 84 m, with its own lesson bays', () => {
    expect(environmentDimensions.garage).toEqual([52, 7, 84]);
    expect(mapLayouts.garage).toBe(basementLayout);
    expect(basementLayout.id).toBe('garage');
    expect(showsBaysInLessons('garage')).toBe(false);
  });

  it('keeps every solid and prop inside the ground, under its own id, and nothing inside anything else', () => {
    const boxes = collidersForEnvironment('garage');
    expect(new Set(boxes.map(({ id }) => id)).size).toBe(boxes.length);
    for (const box of boxes) {
      expect(box.id).toMatch(/^garage-/);
      const [x0, x1, z0, z1] = bounds(box);
      expect(Math.max(-x0, x1), box.id).toBeLessThanOrEqual(dimX / 2 + 1e-9);
      expect(Math.max(-z0, z1), box.id).toBeLessThanOrEqual(dimZ / 2 + 1e-9);
      expect(verticalExtent(box)[1], box.id).toBeLessThanOrEqual(dimY + 1e-9);
    }
    const standing = boxes.filter(({ kind }) => kind !== 'ground');
    standing.forEach((a, i) => standing.slice(i + 1).forEach((b) => {
      expect(meets(bounds(a), bounds(b)) && overlapsInHeight(a, b), `${a.id} in ${b.id}`).toBe(false);
    }));
  });

  it('describes its raised floor with ascending, non-empty patches', () => {
    expect(basementFloor.length).toBeGreaterThan(0);
    for (const { x, z } of basementFloor) {
      expect(x[1]).toBeGreaterThan(x[0]);
      expect(z[1]).toBeGreaterThan(z[0]);
    }
  });

  it('raises the whole width of the ramps, the top lane, both gateways and the street', () => {
    // The outer edges too, so that nothing on the way up meets a floor of 0.
    for (const [x0, x1] of [basement.upLaneX, basement.downLaneX]) {
      for (const x of [x0, (x0 + x1) / 2, x1]) {
        for (const z of grid(-24, -0.5, 0.5)) expect(floorAt(x, z), `${x}, ${z}`).toBeCloseTo(-z / 8, 9);
        for (const z of grid(0, 20, 0.5)) expect(floorAt(x, z), `${x}, ${z}`).toBe(0);
      }
    }
    for (const x of grid(-26, 26, 0.25)) {
      for (const z of grid(-42, -26, 0.25)) expect(floorAt(x, z), `${x}, ${z}`).toBe(basement.topY);
    }
    for (const x of grid(-20.5, 20.5, 0.5)) {
      for (const z of grid(-25.5, 28, 0.5)) expect(floorAt(x, z), `${x}, ${z}`).toBe(0);
    }
  });

  it('tops every ground solid exactly at basementFloor, except the ceilings', () => {
    const covered = new Set<string>();
    for (const x of grid(-26, 26, 0.5)) {
      for (const z of grid(-42, 42, 0.5)) {
        for (const solid of floors) {
          const top = topSurfaceY(solid, x, z);
          if (top === null) continue;
          expect(Math.abs(top - floorAt(x, z)), `${solid.id} at ${x}, ${z}`).toBeLessThanOrEqual(1e-6);
          covered.add(`${x},${z}`);
        }
        // Every raised place has a solid to stand on.
        if (floorAt(x, z) > 0) expect(covered.has(`${x},${z}`), `floor at ${x}, ${z}`).toBe(true);
      }
    }
  });

  it('has one floor per place: no two drivable tops over each other above y = 0', () => {
    for (const x of grid(-25.9, 25.9, 0.35)) {
      for (const z of grid(-41.9, 41.9, 0.35)) {
        const tops = floors.map((solid) => topSurfaceY(solid, x, z))
          .filter((top): top is number => top !== null && top > 1e-6);
        expect(Math.max(0, ...tops) - Math.min(...tops, Infinity), `${x}, ${z}`).toBeLessThanOrEqual(1e-6);
      }
    }
  });

  it('climbs 3 m in 24 m, its joins level with floor and deck', () => {
    const ramps = floors.filter(({ art }) => art === 'ramp');
    expect(ramps.map(({ id }) => id)).toEqual(['garage-ramp-up', 'garage-ramp-down']);
    const [headZ, footZ] = basement.rampZ;
    expect(footZ - headZ).toBe(24);
    for (const ramp of ramps) {
      expect(Math.tan(ramp.pitchRad!)).toBeCloseTo(1 / 8, 9);
      const x = ramp.centerM[0];
      expect(topSurfaceY(ramp, x, footZ), ramp.id).toBeCloseTo(0, 6);
      expect(topSurfaceY(ramp, x, headZ + 1e-6), ramp.id).toBeCloseTo(basement.topY, 6);
      // The car park's join: the ramp runs on under the floor at its foot and stops at its head.
      expect(topSurfaceY(ramp, x, footZ + 0.39), ramp.id).toBeLessThan(0);
      expect(topSurfaceY(ramp, x, headZ - 0.01), ramp.id).toBeNull();
      expect(floors.some((deck) => deck !== ramp
        && Math.abs((topSurfaceY(deck, x, headZ) ?? 0) - basement.topY) < 1e-9), ramp.id).toBe(true);
    }
  });

  it('closes every edge: nowhere a car body fits, reachable from the spawn, is past a wall or gateway', () => {
    // Obstacles off, so nothing the menu can remove is what closes an edge. A disc as wide as the
    // body (without mirrors) fits wherever the body does, whichever way it faces.
    const halfWidthM = Math.min(...Object.values(profiles).map(({ bodySizeM }) => bodySizeM[0])) / 2;
    const bodyM = Math.min(...Object.values(profiles).map(({ bodySizeM }) => bodySizeM[1]));
    const boxes = collidersForEnvironment('garage', { ...DEFAULT_WORLD_ELEMENTS, obstacles: false })
      .filter(({ kind }) => kind === 'obstacle')
      .map((box) => ({ rect: bounds(box), extent: verticalExtent(box) }));
    const fits = (x: number, z: number) => {
      const y = floorAt(x, z);
      return boxes.every(({ rect: [x0, x1, z0, z1], extent: [low, high] }) =>
        high <= y + 0.15 || low >= y + bodyM
        || Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) >= halfWidthM);
    };
    const stepM = 0.5;
    const seen = new Set<string>();
    const reached: (readonly [number, number])[] = [];
    const queue: (readonly [number, number])[] = [[spawn.x, spawn.z]];
    const [endX, frontZ] = [25.6, 20.6];
    const outside = ([x, z]: readonly [number, number]) =>
      Math.abs(x) > endX || z < basement.endZ || z > frontZ;
    while (queue.length) {
      const [x, z] = queue.pop()!;
      const key = `${x.toFixed(1)},${z.toFixed(1)}`;
      if (seen.has(key) || !fits(x, z)) continue;
      seen.add(key);
      reached.push([x, z]);
      // Stop at the first point outside: the flood could run on for ever.
      if (outside([x, z])) break;
      for (const [nx, nz] of [[x + stepM, z], [x - stepM, z], [x, z + stepM], [x, z - stepM]] as const) {
        // Only the ramps lead from one floor to the other: nowhere is there a ledge to drive off.
        if (fits(nx, nz)) {
          expect(Math.abs(floorAt(nx, nz) - floorAt(x, z)), `ledge at ${x}, ${z}`)
            .toBeLessThanOrEqual(stepM / 8 + 1e-9);
        }
        queue.push([nx, nz]);
      }
    }
    expect(reached.filter(outside)).toEqual([]);
    // It did flood the whole circuit and both gateways.
    const near = (x: number, z: number) => reached.some(([px, pz]) => Math.hypot(px - x, pz - z) < 0.5);
    for (const [x, z] of [[upLineX, -12], [0, topLineZ], [downLineX, -12], [0, southLineZ],
      [0, northLineZ], [upLineX, -33], [downLineX, -33]] as const) {
      expect(near(x, z), `${x}, ${z}`).toBe(true);
    }
  });

  it('ends the drive at an unseen boundary across each gateway', () => {
    expect(basementLayout.boundaries!.map(({ id }) => id)).toEqual(['garage-end-out', 'garage-end-in']);
    for (const { id, centerM, halfExtentsM } of basementLayout.boundaries!) {
      expect(centerM[2] + halfExtentsM[2], id).toBeCloseTo(basement.endZ, 9);
      expect([centerM[1] - halfExtentsM[1], centerM[1] + halfExtentsM[1]], id).toEqual([3, 5]);
    }
  });

  it.each(byVehicle)('spawns the %s clear in the start bay, facing the west aisle', (_id, profile) => {
    expect(spawnIsClear(basementLayout, profile)).toBe(true);
    expect(sandboxSpawn('garage', profile)).toEqual({
      positionM: [spawn.x, profile.centerOfMassHeightM, 7.5], yawRad: -Math.PI / 2,
    });
    const [x0, x1, z0, z1] = bounds({
      centerM: bayAt(-18.1, 7.5)!.centerM, halfExtentsM: [2.6, 0, 1.35], yawRad: 0,
    });
    const startX = spawn.x - profile.frontWeightFraction * profile.wheelbaseM;
    for (const [x, , z] of footprintAtAxle(profile, { rear: [startX, spawn.z], heading: [1, 0] })) {
      expect(x >= x0 && x <= x1 && z >= z0 && z <= z1, `${x}, ${z}`).toBe(true);
    }
  });

  it.each(byVehicle)('lets the %s follow the review route, up one ramp and down the other', (_id, profile) => {
    expect(basementLayout.route[0]).toEqual([spawn.x, spawn.z]);
    expect(routeIsClear(basementLayout, profile)).toEqual({ clear: true, firstHit: null });
    for (const { x, z, y } of routeSamples(basementLayout.route, 0.5)) {
      expect(y, `${x}, ${z}`).toBeCloseTo(floorAt(x, z), 9);
    }
  });

  it.each(byVehicle.flatMap(([id, profile]) => Object.entries(drives(profile))
    .map(([name, poses]) => [id, name, profile, poses] as const)))(
    'leaves 0.4 m beside the %s at full lock: %s', (_id, _name, profile, poses) => {
      const { clearanceM, at } = leastClearance(basementLayout, profile, poses, floorAt);
      expect(clearanceM, at).toBeGreaterThanOrEqual(0.4);
    });

  it.each(byVehicle)('drives each loop back to where it began: %s', (_id, profile) => {
    for (const name of ['circuit', 'north loop', 'cross loop']) {
      const poses = drives(profile)[name]!;
      expect(poses.at(-1)!.rear[0], name).toBeCloseTo(poses[0]!.rear[0], 6);
      expect(poses.at(-1)!.rear[1], name).toBeCloseTo(poses[0]!.rear[1], 6);
    }
  });

  it.each(byVehicle)('leaves 0.4 m beside the %s where traffic turns to and from the street', (_id, profile) => {
    for (const poses of Object.values(streetTurns(profile))) {
      // Only traffic goes past the boundaries.
      const { clearanceM, at } = leastClearance(basementLayout, profile, poses, floorAt,
        ({ boundary }) => !boundary);
      expect(clearanceM, at).toBeGreaterThanOrEqual(0.4);
    }
  });

  it('leaves at least 2.2 m of headroom on every driving line and walkers\' line', () => {
    const boxes = collidersForEnvironment('garage').filter(({ boundary }) => !boundary);
    const headroomAt = (x: number, z: number) => {
      const y = floorAt(x, z);
      const above = boxes.map((box) => bottomSurfaceY(box, x, z))
        .filter((bottom): bottom is number => bottom !== null && bottom > y + 0.15);
      return Math.min(...above) - y;
    };
    // Paths overlap: each spot, to 5 cm, needs one look.
    const checked = new Set<string>();
    for (const [, profile] of byVehicle) {
      for (const [name, poses] of Object.entries({ ...drives(profile), ...streetTurns(profile) })) {
        for (const pose of poses) {
          const corners = footprintAtAxle(profile, pose).map(([x, , z]) => [x, z] as const);
          // The corners, and points along the middle from the tail to the nose.
          const [tail, nose] = [Math.min, Math.max].map((pick) => pick(...corners.map(([x, z]) =>
            (x - pose.rear[0]) * pose.heading[0] + (z - pose.rear[1]) * pose.heading[1]))) as [number, number];
          const middle = grid(tail, nose, (nose - tail) / 8).map((ahead) =>
            [pose.rear[0] + ahead * pose.heading[0], pose.rear[1] + ahead * pose.heading[1]] as const);
          for (const [x, z] of [...corners, ...middle]) {
            const spot = `${Math.round(x * 20)},${Math.round(z * 20)}`;
            if (checked.has(spot)) continue;
            checked.add(spot);
            expect(headroomAt(x, z), `${name} at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeGreaterThanOrEqual(2.2);
          }
        }
      }
    }
    const walkers = ambientSchedules.garage.map(({ actor }) => actor).filter(({ kind }) => kind === 'pedestrian');
    expect(walkers).toHaveLength(3);
    for (const { id, path } of walkers) {
      for (const { x, z } of routeSamples(path, 0.1)) {
        expect(headroomAt(x, z), `${id} at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeGreaterThanOrEqual(2.2);
      }
    }
  });

  it('shows a wall or a house whichever way one looks level out of the gateways', () => {
    const boxes = collidersForEnvironment('garage').filter(({ boundary }) => !boundary);
    // The driver's eye and the chase camera, anywhere on the top lane and in the gateways. The chase
    // camera of a car backing towards the street stands out in the street.
    const from = [
      ...[-24.5, -22.9, -21.2, 21.2, 22.9, 24.5].flatMap((x) => grid(-34, -24, 2).map((z) => [x, z] as const)),
      ...grid(-20, 20, 5).map((x) => [x, topLineZ] as const),
      ...[-24, -21, 21, 24].map((x) => [x, -39] as const),
    ];
    for (const [x, z] of from) {
      for (const y of [4.1, 5.6]) {
        for (let i = 0; i < 720; i++) {
          const angle = i * Math.PI / 360;
          const hit = boxes.some((box) => box.kind === 'obstacle' && rayOrientedBoxDistance(
            [x, y, z], [Math.cos(angle), 0, Math.sin(angle)], 100, box) !== null);
          if (!hit) expect.fail(`Open from ${x}, ${y}, ${z} towards ${i / 2} degrees`);
        }
      }
    }
  });

  it('names a review pose for each part of the drive, clear and on its floor', () => {
    expect(basementLayout.reviewPoses?.map(({ id }) => id)).toEqual(['spawn', 'west-aisle', 'lesson-area',
      'north-aisle', 'south-aisle', 'ramp-up', 'top-lane', 'gateway-out', 'gateway-in', 'ramp-down']);
    for (const { id, x, y, z, yawRad } of basementLayout.reviewPoses ?? []) {
      expect(y, id).toBeCloseTo(floorAt(x, z), 9);
      for (const [vehicle, profile] of byVehicle) {
        const polygon = footprintAt(profile, x, z, yawRad);
        const hits = collidersForEnvironment('garage').filter((box) => box.kind !== 'ground'
          && verticalExtent(box)[0] < y + 1.6 && verticalExtent(box)[1] > y + 0.15
          && polygonsOverlap(polygon, colliderPolygon(box)));
        expect(hits.map((box) => box.id), `${vehicle} at ${id}`).toEqual([]);
      }
    }
  });

  it('roofs everything a car can reach, as solid ground boxes', () => {
    expect(ceilings.length).toBeGreaterThan(0);
    const boxes = collidersForEnvironment('garage');
    for (const ceiling of ceilings) {
      expect(ceiling.kind, ceiling.id).toBe('ground');
      expect(ceiling.halfExtentsM[1] * 2, ceiling.id).toBeCloseTo(0.25, 9);
    }
    for (const [x0, x1, z0, z1, underside] of [
      [-20.5, 20.5, -25.5, 20, 3], [-25.5, -21.25, -3.5, 20, 3], [21.25, 25.5, -3.5, 20, 3],
      [-25.5, -21.25, -35.75, -4.25, 6], [21.25, 25.5, -35.75, -4.25, 6], [-20.5, 20.5, -31.75, -26, 6],
    ] as const) {
      for (const x of grid(x0, x1, 0.25)) {
        for (const z of grid(z0, z1, 0.25)) {
          expect(ceilingAbove(boxes, x, floorAt(x, z) + 0.5, z), `${x}, ${z}`).toBeCloseTo(underside, 9);
        }
      }
    }
  });

  it('keeps the chase camera under the ceiling and the overhead inset between ceiling and roof', () => {
    const boxes = collidersForEnvironment('garage');
    for (const [, profile] of byVehicle) {
      for (const [name, poses] of Object.entries(drives(profile))) {
        for (const pose of poses.filter((_, i) => i % 10 === 0)) {
          const ahead = profile.frontWeightFraction * profile.wheelbaseM;
          const [hx, hz] = pose.heading;
          const [x, z] = [pose.rear[0] + hx * ahead, pose.rear[1] + hz * ahead];
          const label = `${profile.id} ${name} at ${x.toFixed(2)}, ${z.toFixed(2)}`;
          const car: Vec3Data = [x, floorAt(x, z) + profile.centerOfMassHeightM, z];
          // The arm of cameras.ts: 5 m behind and 2.5 m over the car, cut 0.2 m short of a hit.
          const camera: Vec3Data = [x - 5 * hx, car[1] + 2.5, z - 5 * hz];
          const armM = Math.hypot(5, 2.5);
          const hit = chaseArmHitM(boxes, car, camera);
          const t = hit === null ? 1 : Math.max(0, hit - 0.2) / armM;
          const at: Vec3Data = [car[0] + (camera[0] - car[0]) * t, car[1] + 2.5 * t,
            car[2] + (camera[2] - car[2]) * t];
          const inside = boxes.filter((box) => {
            const [x0, x1, z0, z1] = bounds(box);
            const [low, high] = [bottomSurfaceY(box, at[0], at[2]), topSurfaceY(box, at[0], at[2])];
            return !box.boundary && at[0] > x0 && at[0] < x1 && at[2] > z0 && at[2] < z1
              && low !== null && high !== null && at[1] > low && at[1] < high;
          });
          expect(inside.map(({ id }) => id), label).toEqual([]);
          const over = ceilingAbove(boxes, at[0], floorAt(at[0], at[2]) + 0.5, at[2]);
          expect(at[1], label).toBeLessThan(over!);
          // The overhead camera stands 20 m over the car and cuts everything above this height.
          const cutY = car[1] + 20 - overheadNearM(boxes, car, footprintAtAxle(profile, pose)
            .map(([cx, , cz]): Vec3Data => [cx, car[1], cz]));
          expect(cutY, label).toBeLessThan(ceilingAbove(boxes, x, car[1], z)!);
          expect(cutY, label).toBeGreaterThan(floorAt(x, z) + profile.bodySizeM[1]);
        }
      }
    }
  });

  it('has 8 to 12 parked cars, each inside a bay, and leaves the start bay, its neighbours and three more free', () => {
    expect(parkedCars.length).toBeGreaterThanOrEqual(8);
    expect(parkedCars.length).toBeLessThanOrEqual(12);
    for (const [i, car] of parkedCars.entries()) {
      expect(car.id).toBe(`garage-parked-car-${i + 1}`);
      const [x0, x1, z0, z1] = bounds(propCollider(car));
      expect(parkingSpots.some((bay) => {
        const [bx0, bx1, bz0, bz1] = bounds({ centerM: bay.centerM, yawRad: bay.headingRad,
          halfExtentsM: [bay.halfWidthM, 0, bay.halfLengthM] });
        return x0 >= bx0 && x1 <= bx1 && z0 >= bz0 && z1 <= bz1;
      }), car.id).toBe(true);
    }
    const start = [4.8, 7.5, 10.2].map((z) => bayAt(-18.1, z)!);
    for (const bay of start) expect(holdsCar(bay), `bay at ${bay.centerM}`).toBe(false);
    expect(parkingSpots.filter((bay) => !start.includes(bay) && !holdsCar(bay)).length)
      .toBeGreaterThanOrEqual(3);
  });

  it('paints nine bays beside each ramp wall, five in each middle row and a row on the north wall', () => {
    const at = (test: (x: number, z: number) => boolean) =>
      parkingSpots.filter(({ centerM: [x, , z] }) => test(x, z));
    for (const side of [-1, 1]) {
      const zs = at((x) => x === side * 18.1).map(({ centerM }) => centerM[2]).sort((a, b) => a - b);
      expect(zs).toHaveLength(9);
      zs.slice(1).forEach((z, i) => expect(z - zs[i]!).toBeCloseTo(2.7, 9));
    }
    for (const [z0, z1] of [[-14.4, -9.2], [-9.2, -4], [2, 7.2], [8.8, 14]] as const) {
      const row = at((_x, z) => Math.abs(z - (z0 + z1) / 2) < 1e-9);
      expect(row.map(({ centerM }) => Math.round(centerM[0] * 10) / 10).filter((x) => Math.abs(x) < 9))
        .toEqual([-6.4, -3.2, 0, 3.2, 6.4]);
    }
    expect(at((_x, z) => z < basement.northAisleZ[0]).length).toBeGreaterThanOrEqual(8);
    // No bay lies in an aisle or over another.
    parkingSpots.forEach((bay, i) => {
      const box = { centerM: bay.centerM, halfExtentsM: [bay.halfWidthM, 0, bay.halfLengthM] as const,
        yawRad: bay.headingRad };
      for (const [x, z] of [[basement.westAisleX, [-14.4, 14]], [basement.eastAisleX, [-14.4, 14]],
        [[-20, 20], basement.northAisleZ], [[-20, 20], basement.southAisleZ],
        [[-9.4, 9.4], basement.crossAisleZ]] as const) {
        expect(meets(bounds(box), [x[0], x[1], z[0], z[1]]), `bay ${bay.centerM}`).toBe(false);
      }
      for (const other of parkingSpots.slice(i + 1)) {
        expect(meets(bounds(box), bounds({ centerM: other.centerM, yawRad: other.headingRad,
          halfExtentsM: [other.halfWidthM, 0, other.halfLengthM] })), `${bay.centerM}`).toBe(false);
      }
    });
  });

  it('keeps the four lesson pillars where they were', () => {
    for (const [name, x, z] of [['lf', -9, -8], ['lb', -9, 8], ['rf', 9, -8], ['rb', 9, 8]] as const) {
      const { centerM, halfExtentsM, kind, yawRad } = solids.find(({ id }) => id === `garage-pillar-${name}`)!;
      expect([centerM[0], centerM[2]], name).toEqual([x, z]);
      expect(halfExtentsM[0], name).toBeCloseTo(0.35, 9);
      expect(halfExtentsM[2], name).toBeCloseTo(0.35, 9);
      expect(centerM[1] - halfExtentsM[1], name).toBeCloseTo(0, 9);
      expect([kind, yawRad], name).toEqual(['obstacle', 0]);
    }
  });

  it('has nothing but those pillars within x = ±11, z = ±16 in lessons, and no parked car in a middle bay', () => {
    // In free drive some middle bays are taken.
    expect(parkedCars.some((car) => meets(bounds(propCollider(car)), LESSON_AREA))).toBe(true);
    for (const stageId of [1, 2, 6] as const) {
      const own = new Set(scenarios[stageId].obstacles.map(({ id }) => id));
      const boxes = collidersForScenario(scenarios[stageId]).filter(({ id }) => !own.has(id));
      expect(boxes.filter((box) => box.kind !== 'ground' && meets(bounds(box), LESSON_AREA))
        .map(({ id }) => id).sort(), `lesson ${stageId}`).toEqual(LESSON_PILLARS);
      // The rest of the basement keeps its cars and motorbikes.
      expect(boxes.filter(({ id }) => id.startsWith('garage-parked-car-')).length).toBeGreaterThan(0);
      expect(boxes.filter(({ id }) => id.startsWith('garage-bike-'))).toHaveLength(bikes.length);
    }
  });

  it('packs at least 20 motorbikes behind the rail, and nowhere else', () => {
    expect(bikes.length).toBeGreaterThanOrEqual(20);
    for (const [i, bike] of bikes.entries()) {
      expect(bike.id).toBe(`garage-bike-${i + 1}`);
      const [x0, x1, z0] = bounds(propCollider(bike));
      expect(x0 >= -20 && x1 <= 0 && z0 >= 20.6, bike.id).toBe(true);
    }
  });

  it('leaves a walker a way to every door', () => {
    const blocking = blockingColliders(basementLayout);
    expect(basementDoors.map(({ id }) => id)).toEqual(['bikes', 'lobby', 'stairs', 'north']);
    for (const { id, x, z, facing } of basementDoors) {
      // 0.31 m half-width walkers with a little room, from the nearest aisle to the door's face.
      const aisleZ = facing === 1 ? basement.northAisleZ[0] : basement.southAisleZ[1];
      const way: Rect = [x - 0.5, x + 0.5, Math.min(z, aisleZ), Math.max(z, aisleZ)];
      expect(blocking.filter((box) => meets(bounds(box), way)).map((box) => box.id), id).toEqual([]);
      // The door is in a wall or in the lobby's glass.
      expect(blocking.some((box) => ['wall', 'glass'].includes(
        solids.find((solid) => solid.id === box.id)?.art ?? '')
        && meets(bounds(box), [x - 0.5, x + 0.5, z - facing * 0.05 - 0.01, z - facing * 0.05 + 0.01])), id)
        .toBe(true);
    }
  });

  it('gives every solid and prop a history label other than the generic one, and old wall ids too', () => {
    const summary: AttemptSummary = {
      stageId: 1, vehicleId: 'sedan', outcome: 'fail', failureReason: 'collision', obstacleId: null,
      elapsedSimulationS: 1, closestSampledClearanceM: null, peakSpeedMps: 1, directionChanges: 0,
      curbTouches: 0, nearMisses: [], acknowledgedStepIds: [], usedAids: [], observations: [],
    };
    const labelOf = (obstacleId: string) => summaryRows({ ...summary, obstacleId })
      .find(([label]) => label === messages.historyObstacle)?.[1];
    const labels: Readonly<Record<string, string>> = {
      ceiling: messages.obstacleDeck, slab: messages.obstacleDeck, ramp: messages.obstacleRamp,
      wall: messages.obstacleBasementWall, building: messages.obstacleBuilding,
      pillar: messages.obstaclePillar, bollard: messages.obstacleBarrier, booth: messages.obstacleBooth,
      rail: messages.obstacleRail, glass: messages.obstacleLobby, cabinet: messages.obstacleCabinet,
      motorbike: messages.obstacleMotorbike, 'parked-car': messages.obstacleParkedCar,
    };
    const named = [...solids.map(({ id, art }) => [id, art] as const),
      ...props.map(({ id, kind }) => [id, kind] as const)];
    expect(new Set(named.map(([, what]) => what))).toEqual(new Set(Object.keys(labels)));
    for (const [id, what] of named) expect(labelOf(id), id).toBe(labels[what]);
    for (const id of ['garage-back-wall', 'garage-left-wall', 'garage-right-wall']) {
      expect(labelOf(id), id).toBe(messages.obstacleBasementWall);
    }
  });

  it('drops parked cars and motorbikes, and keeps fixtures, with obstacles off', () => {
    const ids = collidersForEnvironment('garage', { ...DEFAULT_WORLD_ELEMENTS, obstacles: false })
      .map(({ id }) => id);
    expect(ids).toEqual(['garage-ground', ...solids.map(({ id }) => id), 'garage-end-out', 'garage-end-in']);
  });
});

describe('basement ramps on the real layout', () => {
  const idle: InputFrame = { source: 'gamepad', steering: 0, throttle: 0, brake: 0 };
  const boxes = collidersForEnvironment('garage');
  const up = { x: upLineX, y: 0, z: 4, yawRad: 0 };
  const down = { x: downLineX, y: basement.topY, z: -28, yawRad: Math.PI };

  it.each(byVehicle)('climbs, stops, holds on the parking brake, moves off and descends: %s', (_id, profile) => {
    for (const [start, onSlope, done] of [
      [up, (z: number) => z < -10, (z: number) => z < -26],
      [down, (z: number) => z > -14, (z: number) => z > 4],
    ] as const) {
      const f = createRampFixture(boxes, profile, start);
      // Down the ramp the car creeps; up it needs the throttle.
      const drive = { ...idle, throttle: start === up ? 1 : 0 };
      const stopped = f.driveAndStop(drive, (s) => onSlope(s.telemetry.pose.positionM[2]));
      const [x, , z] = stopped.telemetry.pose.positionM;
      expect(Math.abs(f.groundY() - floorAt(x, z))).toBeLessThan(0.1);
      f.engage('D', true);
      const from = f.position();
      f.run(idle, 5);
      expect(f.distanceFrom(from)).toBeLessThan(0.02);
      const end = f.driveAndStop(drive, (s) => done(s.telemetry.pose.positionM[2]));
      expect(f.groundY()).toBeCloseTo(floorAt(end.telemetry.pose.positionM[0], end.telemetry.pose.positionM[2]), 1);
      expect(f.contactIds).toEqual([]);
      f.dispose();
    }
  }, 60_000);

  it.each(byVehicle.flatMap(([id, profile]) => [
    [id, 'up', profile, up, (z: number) => z < -27] as const,
    [id, 'down', profile, down, (z: number) => z > 5] as const,
  ]))('the %s crosses the joins smoothly at full throttle: %s', (_id, _way, profile, start, done) => {
    const r = driveOverRamp(boxes, profile,
      { start, input: { ...idle, throttle: 1 }, maxDurationS: 30, until: ({ z }) => done(z) });
    expect(r.reachedUntil).toBe(true);
    expect(r.allWheelsContactEveryStep).toBe(true);
    expect(r.contactIds).toEqual([]);
    expect(r.joins.length).toBeGreaterThanOrEqual(2);
    r.joins.forEach((join, i) => {
      expect(join.peakPitchRateRadps, `join ${i}`).toBeLessThanOrEqual(1.5 * join.peakGeometricPitchRateRadps);
    });
  }, 60_000);

  it.each(byVehicle)('stands the %s on the floor under the 3 m ceiling, not on it', (_id, profile) => {
    const f = createRampFixture(boxes, profile, { x: spawn.x, y: 0, z: spawn.z, yawRad: spawn.yawRad });
    f.run(idle, 2);
    expect(f.groundY()).toBeCloseTo(0, 1);
    expect(f.contactIds).toEqual([]);
    f.dispose();
  });
});
