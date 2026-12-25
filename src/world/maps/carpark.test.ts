import { describe, expect, it } from 'vitest';
import type { AttemptSummary, GroundPoint, InputFrame, VehicleProfile } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { profiles } from '../../vehicle/profiles';
import { vehicleFootprint } from '../../vehicle/geometry';
import { OVERHEAD_REACH_M } from '../../views/cameras';
import { RAMP_GRADE, driveOverRamp, type RampDriveOptions } from '../../vehicle/ramp-test-world';
import { ambientSchedules, car, GARAGE_CAR_MPS, scheduleForMode, turnBackDetour } from '../actor-schedules';
import { actorBoxes, createActorWorld, stepActors, type LearnerState } from '../actors';
import { collidersForEnvironment, sandboxSpawn } from '../colliders';
import { DEFAULT_WORLD_ELEMENTS } from '../world-elements';
import { environmentDimensions, PROMOTED_ENVIRONMENT_IDS } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { ceilingAbove, groundBelow, topSurfaceY } from '../oriented-box';
import { propCollider } from '../props';
import { vi as messages } from '../../messages';
import { summaryRows } from '../../ui/attempt-summary';
import { scenarios } from '../../lessons/scenarios';
import {
  CARPARK_FLOORS_Y, carparkBay, carparkBayRows, carparkBaySlots, carparkBuilding, carparkDownRamps, carparkLayout, carparkRamps,
  carparkStartBays, carparkStreet,
} from './carpark';
import { mapLayouts } from './index';
import {
  colliderPolygon, footprintAt, kinematicPathIsClear, leastClearance, manoeuvre, narrowestGap, roofClearanceM, routeIsClear,
  routeSamples, spawnIsClear, turningRadius, verticalExtent, type AxlePose,
} from './layout-test-utils';
import { firstSightOfEnds, reachablePlaces } from './sight-lines';

const vehicles = Object.values(profiles);
const [dimX, dimY, dimZ] = environmentDimensions.carpark;
const inside = (x: number, z: number, marginM = 0) =>
  Math.abs(x) <= dimX / 2 - marginM + 1e-9 && Math.abs(z) <= dimZ / 2 - marginM + 1e-9;
const colliders = () => collidersForEnvironment('carpark');
/** Non-ground colliders whose vertical extent overlaps `low..high`. */
const solidsBetween = (low: number, high: number) => colliders().filter((box) => {
  if (box.kind === 'ground') return false;
  const [bottom, top] = verticalExtent(box);
  return top > low && bottom < high;
});
const isAngled = (headingRad: number) =>
  Math.abs(Math.round(headingRad / (Math.PI / 2)) * (Math.PI / 2) - headingRad) > 1e-6;
const ramps = carparkLayout.solids.filter(({ art }) => art === 'ramp');
/** Every place a car reaches from the start, worked out once. */
let places: ReturnType<typeof reachablePlaces> | null = null;
const reached = () => (places ??= reachablePlaces(carparkLayout, 0.5));
/** The deck each ramp rises from. */
const footOf = (id: string) => CARPARK_FLOORS_Y[Number(id.at(-1)) - 1]!;
const { footZ, headZ, laneX } = carparkRamps;

describe('carpark map layout', () => {
  it('is 56 x 9 x 68 m, with every solid and prop inside it', () => {
    expect(environmentDimensions.carpark).toEqual([56, 9, 68]);
    expect(mapLayouts.carpark).toBe(carparkLayout);
    expect(carparkLayout.id).toBe('carpark');
    expect(PROMOTED_ENVIRONMENT_IDS).toContain('carpark');
    expect(CARPARK_FLOORS_Y).toEqual([0, 2.8, 5.6]);
    for (const solid of carparkLayout.solids) {
      for (const [x, , z] of colliderPolygon(solid)) expect(inside(x, z), solid.id).toBe(true);
      expect(verticalExtent(solid)[1], solid.id).toBeLessThanOrEqual(dimY + 1e-9);
    }
    for (const placement of carparkLayout.props) {
      for (const [x, , z] of colliderPolygon(propCollider(placement))) {
        expect(inside(x, z), placement.id).toBe(true);
      }
    }
  });

  it('gives every collider a unique id', () => {
    const ids = colliders().map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('builds the L1 and L2 decks and the ramps as ground, 0.25 m slabs', () => {
    const slabs = carparkLayout.solids.filter(({ art }) => art === 'slab');
    for (const slab of slabs) {
      expect(slab.kind, slab.id).toBe('ground');
      expect(slab.halfExtentsM[1] * 2, slab.id).toBeCloseTo(0.25, 9);
      expect([2.8, 5.6], slab.id).toContainEqual(Math.round((slab.centerM[1] + slab.halfExtentsM[1]) * 1e9) / 1e9);
    }
    expect(slabs.length).toBeGreaterThanOrEqual(2);
    expect(ramps.map(({ id }) => id)).toEqual([
      'carpark-ramp-1', 'carpark-ramp-2', 'carpark-ramp-down-1', 'carpark-ramp-down-2']);
    for (const ramp of ramps) expect(ramp.kind, ramp.id).toBe('ground');
  });

  it('slopes 1:8 in the east as in the west, its joins level with each deck', () => {
    expect(carparkDownRamps).toMatchObject({ footZ, headZ, grade: carparkRamps.grade });
    const others = colliders().filter((box) => box.kind === 'ground' && !box.id.startsWith('carpark-ramp-'));
    const deckTop = (x: number, z: number, near: number) => others.map((box) => topSurfaceY(box, x, z))
      .filter((y): y is number => y !== null).find((y) => Math.abs(y - near) < 0.5);
    ramps.forEach((ramp) => {
      expect(Math.tan(ramp.pitchRad ?? 0), ramp.id).toBeCloseTo(RAMP_GRADE, 9);
      const x = ramp.centerM[0];
      const below = footOf(ramp.id), above = below + 2.8;
      const foot = topSurfaceY(ramp, x, footZ)!, head = topSurfaceY(ramp, x, headZ + 1e-6)!;
      expect(Math.abs(foot - deckTop(x, footZ + 0.05, below)!), `${ramp.id} foot`).toBeLessThanOrEqual(0.01);
      expect(Math.abs(head - deckTop(x, headZ - 0.05, above)!), `${ramp.id} head`).toBeLessThanOrEqual(0.01);
      expect(foot, ramp.id).toBeCloseTo(below, 6);
      expect(head, ramp.id).toBeCloseTo(above, 6);
    });
  });

  it('keeps tyre edges on L0 and tilts only ground and obstacles', () => {
    for (const box of colliders()) {
      if (box.kind === 'curb' || box.kind === 'wheel-stop') expect(box.centerM[1], box.id).toBeLessThanOrEqual(0.2);
      if (box.pitchRad) expect(['ground', 'obstacle'], box.id).toContain(box.kind);
    }
    const pitched = carparkLayout.solids.filter(({ pitchRad }) => pitchRad);
    expect(pitched.map(({ art }) => art).sort()).toEqual([
      ...Array<string>(4).fill('parapet'), ...Array<string>(4).fill('ramp')]);
  });

  it('parks cars and motorbikes on every deck, and leaves the start and its view free', () => {
    const on = (kind: string, floor: number) =>
      carparkLayout.props.filter((prop) => prop.kind === kind && (prop.y ?? 0) === floor);
    expect(carparkLayout.props.every(({ y = 0 }) => CARPARK_FLOORS_Y.some((floor) => floor === y))).toBe(true);
    for (const floor of CARPARK_FLOORS_Y) {
      expect(on('parked-car', floor).length, `cars at ${floor}`).toBeGreaterThanOrEqual(2);
      expect(on('motorbike', floor).length, `motorbikes at ${floor}`).toBeGreaterThanOrEqual(8);
    }
    // The start bay, its neighbours, and the bays of the island straight across from them.
    const [first, , last] = carparkStartBays;
    const near = [first!, last!].map(({ centerM }) => centerM[2]);
    for (const { id, x, z } of [...on('parked-car', 0), ...on('motorbike', 0)]) {
      const across = x < 1.9 && z > Math.min(...near) - 1.2 && z < Math.max(...near) + 1.2;
      expect(across, id).toBe(false);
    }
  });

  it('drops parked cars and motorbikes, and keeps fixtures, with obstacles off', () => {
    const ids = collidersForEnvironment('carpark', { ...DEFAULT_WORLD_ELEMENTS, obstacles: false }, 'free-drive')
      .map(({ id }) => id);
    expect(ids.filter((id) => /-(bike|parked-car)-/.test(id))).toEqual([]);
    expect(ids).toEqual(expect.arrayContaining(['carpark-cabinet-l0-core', 'carpark-mirror-l0-sw', 'carpark-pillar-spine-3']));
  });

  it('keeps cabinets and mirrors 0.4 m off every driving line, and names what they are', () => {
    const summary: AttemptSummary = {
      stageId: 7, vehicleId: 'sedan', outcome: 'fail', failureReason: 'collision', obstacleId: null,
      elapsedSimulationS: 1, closestSampledClearanceM: null, peakSpeedMps: 1, directionChanges: 0,
      curbTouches: 0, nearMisses: [], acknowledgedStepIds: [], usedAids: [], observations: [],
    };
    const labelOf = (obstacleId: string) => summaryRows({ ...summary, obstacleId })
      .find(([label]) => label === messages.historyObstacle)?.[1];
    const furniture = carparkLayout.solids.filter(({ art }) => art === 'cabinet' || art === 'mirror');
    expect(furniture.filter(({ art }) => art === 'mirror')).toHaveLength(7);
    expect(furniture.filter(({ art }) => art === 'cabinet')).toHaveLength(6);
    for (const solid of furniture) {
      expect(labelOf(solid.id), solid.id).toBe(solid.art === 'mirror' ? messages.obstacleMirror : messages.obstacleCabinet);
      const floor = solid.centerM[1] - solid.halfExtentsM[1];
      const near = routeSamples(carparkLayout.route, 0.25).filter(({ y }) => Math.abs(y - floor) < 1.2);
      for (const profile of vehicles) {
        for (const { x, z, yawRad } of near) {
          const grown = { ...solid, halfExtentsM: [solid.halfExtentsM[0] + 0.4, solid.halfExtentsM[1], solid.halfExtentsM[2] + 0.4] as const };
          expect(polygonsOverlap(footprintAt(profile, x, z, yawRad), colliderPolygon(grown as unknown as ColliderBox)), solid.id).toBe(false);
        }
      }
    }
  });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'lets the %s drive the whole route, up to the roof and back, clear of every solid on its floor',
    (_id, profile: VehicleProfile) => {
      expect(routeIsClear(carparkLayout, profile)).toEqual({ clear: true, firstHit: null });
    });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'leaves the %s roof at least 0.15 m under every slab and ramp along the route',
    (_id, profile: VehicleProfile) => {
      expect(roofClearanceM(carparkLayout, profile)).toBeGreaterThanOrEqual(0.15);
    });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'spawns the %s clear in the middle start bay on L0, facing aisle A',
    (_id, profile: VehicleProfile) => {
      expect(spawnIsClear(carparkLayout, profile)).toBe(true);
      const { x, z, yawRad } = carparkLayout.spawn;
      expect(yawRad).toBe(-Math.PI / 2);
      const [, bay] = carparkStartBays;
      expect(z).toBe(bay!.centerM[2]);
      const polygon = footprintAt(profile, x, z, yawRad);
      const [back, front] = [bay!.centerM[0] - bay!.halfLengthM, bay!.centerM[0] + bay!.halfLengthM];
      const xs = polygon.map(([px]) => px), zs = polygon.map(([, , pz]) => pz);
      expect(Math.min(...xs) - back).toBeGreaterThanOrEqual(0.35 - 1e-9);
      if (profile.id === 'sedan') expect(Math.min(...xs) - back).toBeCloseTo(0.35, 6);
      expect(Math.max(...xs)).toBeLessThanOrEqual(front);
      expect(Math.max(...zs.map((pz) => Math.abs(pz - z)))).toBeLessThan(bay!.halfWidthM);
      expect(sandboxSpawn('carpark', profile)).toEqual({
        positionM: [x, profile.centerOfMassHeightM, z], yawRad: -Math.PI / 2,
      });
    });

  it('paints the three start bays clear of each other, every angled bay and every car', () => {
    expect(carparkStartBays.map(({ centerM, halfWidthM, halfLengthM }) =>
      [centerM[0] - halfLengthM, centerM[0] + halfLengthM, centerM[2], halfWidthM * 2]
        .map((value) => Math.round(value * 1e6) / 1e6))).toEqual([
      [-13.1, -8.1, 1.7, 2.7], [-13.1, -8.1, 4.4, 2.7], [-13.1, -8.1, 7.1, 2.7]]);
    // Lines are 0.1 m wide, centred on the bays' sides.
    const painted = (bay: (typeof carparkStartBays)[number]) =>
      orientedRectangle(bay.centerM, bay.halfWidthM + 0.05, bay.halfLengthM + 0.05, bay.headingRad);
    const row = carparkBayRows.find(({ id }) => id === 'w')!;
    const overlaps = (slot: number) =>
      carparkStartBays.some((bay) => polygonsOverlap(painted(bay), painted(carparkBay('w', slot, 0))));
    // Only the slots in the way went, and only on L0.
    expect(carparkBaySlots(row, 0)).toEqual(row.slots.filter((slot) => !overlaps(slot)));
    expect(carparkBaySlots(row, 0)).toEqual([2, 3, 9]);
    for (const y of [2.8, 5.6]) expect(carparkBaySlots(row, y)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    for (const other of carparkBayRows.filter(({ id }) => id !== 'w')) {
      for (const y of CARPARK_FLOORS_Y) expect(carparkBaySlots(other, y)).toHaveLength(10);
    }
    for (const prop of carparkLayout.props.filter(({ y }) => !y)) {
      for (const bay of carparkStartBays) {
        expect(polygonsOverlap(painted(bay), colliderPolygon(propCollider(prop))), prop.id).toBe(false);
      }
    }
  });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'stops the %s backing out of the way in at the unseen end, where the lowered arm was',
    (_id, profile: VehicleProfile) => {
      const start: AxlePose = { rear: [9.7, 19], heading: [0, -1] };
      const poses = manoeuvre(profile, start, [['straight', -2.5]]);
      expect(kinematicPathIsClear(carparkLayout, profile, poses).firstHit).toMatch(/^carpark-end-in with/);
    });

  it('raises the barrier and opens the east side in free drive only', () => {
    const byId = (drive: 'free-drive' | 'lesson') =>
      new Map(collidersForEnvironment('carpark', undefined, drive).map((box) => [box.id, box]));
    const free = byId('free-drive'), lesson = byId('lesson');
    const inLessons = ['carpark-barrier-arm', 'carpark-parapet-l0-east-lesson'];
    const inFreeDrive = ['carpark-end-in', 'carpark-end-out'];
    // What is parked within 6 m of lesson 7's bounds (x 7.2 to 17.6, z -7.3 to 18.9).
    const parked = carparkLayout.props.filter(({ freeDriveOnly }) => freeDriveOnly).map(({ id }) => id);
    expect(parked.length).toBeGreaterThan(0);
    for (const { id, x, y, z } of carparkLayout.props) {
      if (!y && x > 1.2 && z > -13.3) expect(parked, id).toContain(id);
      if (y) expect(parked, id).not.toContain(id);
    }
    const own = (from: typeof free, other: typeof free) => [...from.keys()].filter((id) => !other.has(id)).sort();
    expect(own(lesson, free)).toEqual(inLessons);
    expect(own(free, lesson)).toEqual([...inFreeDrive, ...parked].sort());
    for (const id of inFreeDrive) expect(free.get(id)!.boundary, id).toBe(true);
    const face = (box: ColliderBox) => box.centerM[2] - box.halfExtentsM[2];
    expect(face(free.get('carpark-end-in')!)).toBeCloseTo(face(lesson.get('carpark-barrier-arm')!), 9);
    expect(face(free.get('carpark-end-out')!)).toBeCloseTo(carparkStreet.gateZ, 9);
    // The way out: from the foot of the east strip, as wide as the lane.
    const out = colliderPolygon(free.get('carpark-end-out')!).map(([x]) => x);
    expect([Math.min(...out), Math.max(...out)].map((x) => Math.round(x * 1e6) / 1e6)).toEqual([18.25, 22.35]);
  });

  it('gives lesson 7 the same solids within 6 m of its bounds as before', () => {
    // id, centre, half extents: what stood there up to 2.55 m, the deck over it, before the ramps down.
    const before: readonly (readonly [string, readonly number[], readonly number[]])[] = [
      ['carpark-parapet-l0-east', [17.875, 0.525, 0], [0.125, 0.525, 22]],
      ['carpark-parapet-l0-south-w', [-5.25, 0.525, 21.875], [12.75, 0.525, 0.125]],
      ['carpark-parapet-l0-south-e', [14.825, 0.525, 21.875], [2.925, 0.525, 0.125]],
      ['carpark-pillar-i-se', [7.3, 2.675, 17.25], [0.2, 2.675, 0.2]],
      ['carpark-pillar-e-sw', [12.1, 2.675, 17.25], [0.2, 2.675, 0.2]],
      ['carpark-pillar-spine-2', [1.9, 2.675, -8.6603], [0.2, 2.675, 0.2]],
      ['carpark-pillar-spine-3', [1.9, 2.675, 0], [0.2, 2.675, 0.2]],
      ['carpark-pillar-spine-4', [1.9, 2.675, 8.6603], [0.2, 2.675, 0.2]],
      ['carpark-pillar-spine-5', [1.9, 2.675, 17.25], [0.2, 2.675, 0.2]],
      ['carpark-pillar-e-back-2', [17.55, 2.675, -8.6603], [0.2, 2.675, 0.2]],
      ['carpark-pillar-e-back-3', [17.55, 2.675, 0], [0.2, 2.675, 0.2]],
      ['carpark-pillar-e-back-4', [17.55, 2.675, 8.6603], [0.2, 2.675, 0.2]],
      ['carpark-pillar-e-back-5', [17.55, 2.675, 17.25], [0.2, 2.675, 0.2]],
      ['carpark-barrier', [7.025, 0.55, 21.45], [0.275, 0.55, 0.3]],
      ['carpark-barrier-arm', [9.6, 0.5, 21.65], [2.3, 0.5, 0.05]],
    ];
    const { centerM, halfWidthM, halfLengthM } = scenarios[7].drivingBounds;
    const near = collidersForEnvironment('carpark', undefined, 'lesson').filter((box) => {
      const polygon = colliderPolygon(box);
      const xs = polygon.map(([x]) => x), zs = polygon.map(([, , z]) => z);
      return box.kind !== 'ground' && verticalExtent(box)[0] < 2.55
        && Math.max(...xs) > centerM[0] - halfWidthM - 6 && Math.min(...xs) < centerM[0] + halfWidthM + 6
        && Math.max(...zs) > centerM[2] - halfLengthM - 6 && Math.min(...zs) < centerM[2] + halfLengthM + 6;
    });
    const round = (values: readonly number[]) => values.map((value) => Math.round(value * 1e4) / 1e4);
    const [east, ...rest] = before;
    for (const [id, centre, half] of rest) {
      const box = near.find((candidate) => candidate.id === id);
      expect([round(box?.centerM ?? []), round(box?.halfExtentsM ?? [])], id).toEqual([centre, half]);
    }
    // The east parapet is three pieces now, end to end: together the same face, top and thickness.
    const pieces = near.filter(({ id }) => /^carpark-parapet-l0-east/.test(id))
      .sort((a, b) => a.centerM[2] - b.centerM[2]);
    expect(pieces.map(({ id }) => id)).toEqual(
      ['carpark-parapet-l0-east', 'carpark-parapet-l0-east-lesson', 'carpark-parapet-l0-east-corner']);
    let fromZ = east![1][2]! - east![2][2]!;
    for (const { id, centerM: [x, y, z], halfExtentsM: [hx, hy, hz] } of pieces) {
      expect(z - hz, id).toBeCloseTo(fromZ, 9);
      expect([x - hx, y - hy, y + hy], id).toEqual([17.75, 0, 1.05]);
      expect(x + hx, id).toBeGreaterThanOrEqual(18);
      fromZ = z + hz;
    }
    expect(fromZ).toBeCloseTo(22, 9);
    // All else that is new stands behind those, outside the building.
    const known = new Set([...before.map(([id]) => id), ...pieces.map(({ id }) => id)]);
    for (const box of near.filter(({ id }) => !known.has(id))) {
      const polygon = colliderPolygon(box);
      expect(polygon.every(([x]) => x >= 18 - 1e-9) || polygon.every(([, , z]) => z >= 22 - 1e-9), box.id).toBe(true);
    }
  });

  it('shows ground or roofs all over the overhead inset, wherever a car can go and however it stands', () => {
    // The inset is a square round the car's middle, turned with it. Against each outer side of the drivable
    // area: how far past it the square's corners get while the car's own corners stay inside.
    const past = (profile: (typeof vehicles)[number], axis: 0 | 2, sign: 1 | -1) => Math.max(...Array.from({ length: 720 }, (_, i) => {
      const yaw = i * Math.PI / 360;
      const rotation = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)] as const;
      // Its body: the CUV's mirrors pass over the parapets.
      const body = { ...profile, mirrorWidthM: profile.bodySizeM[0] };
      const car = Math.max(...vehicleFootprint({ positionM: [0, 0, 0], rotation }, body).map((corner) => corner[axis] * sign));
      return OVERHEAD_REACH_M * (Math.abs(Math.sin(yaw)) + Math.abs(Math.cos(yaw))) - car;
    }));
    const furthest = (axis: 0 | 2, sign: 1 | -1) => Math.max(...vehicles.map((profile) => past(profile, axis, sign)));
    // The strip's parapets and the way out's east side, the west ramp's parapet, the end of the way out, the north parapet.
    const east = carparkDownRamps.laneX[1] + furthest(0, 1), west = 17.75 + furthest(0, -1);
    const south = carparkStreet.gateZ + furthest(2, 1), north = 21.75 + furthest(2, -1);
    expect(dimX / 2).toBeGreaterThanOrEqual(Math.max(east, west) + 0.1);
    expect(dimZ / 2).toBeGreaterThanOrEqual(Math.max(south, north));
    // With a little for a push against a wall, and no wider than that takes: the next whole metre.
    expect(dimX / 2).toBeLessThan(east + 0.6);
    // In the east, roofs all the way from the strip on, and over the street's end.
    const roofs = carparkLayout.solids.filter(({ id }) => id.startsWith('carpark-house-')).map((solid) => {
      const { centerM: [x, , z], halfExtentsM: [hx, , hz] } = solid;
      return { x: [x - hx, x + hx], z: [z - hz, z + hz] };
    });
    for (let x = carparkBuilding.stripX + 0.05; x < east; x += 0.25) {
      for (let z = -north; z < south; z += 0.25) {
        expect(roofs.some((roof) => x >= roof.x[0]! && x <= roof.x[1]! && z >= roof.z[0]! - 1e-9 && z <= roof.z[1]! + 1e-9), `${x}, ${z}`).toBe(true);
      }
    }
  });

  it('closes every edge on every deck: no car body gets out except into a boundary', () => {
    const places = reached();
    const allowed = ({ x, y, z }: ReturnType<typeof reached>[number]) => Math.abs(z) < 21.75 && x > -17.75 && (x < 17.75
      // The openings and the strip: landings on L1 and L2, the way out on L0, ramps between.
      || (x < 22.35 && (y < 5.6 - 1e-6 || z < headZ)));
    expect(places.filter((place) => !allowed(place))).toEqual([]);
    // It gets to every deck, both strips and right up to both ways to the street.
    for (const y of CARPARK_FLOORS_Y) expect(places.some((place) => Math.abs(place.y - y) < 1e-6), `deck ${y}`).toBe(true);
    for (const x of [9.7, 20.3]) {
      expect(places.some((place) => Math.abs(place.x - x) < 0.5 && place.y === 0 && place.z > 20), `x = ${x}`).toBe(true);
    }
    for (const x of [-15.7, 20.3]) {
      for (const y of [1.4, 4.2]) {
        expect(places.some((place) => Math.abs(place.x - x) < 0.5 && Math.abs(place.y - y) < 0.1), `${x}, ${y}`).toBe(true);
      }
    }
  });

  /**
   * Edges over which a car could drop: from every place it reaches it goes 1 m each way, until the floor
   * falls away by 0.3 m or more with nothing solid as high as a bumper up to 0.25 m past the edge.
   */
  const openEdges = (without?: string): readonly string[] => {
    const boxes = colliders().filter(({ id }) => id !== without);
    const floors = boxes.filter(({ kind }) => kind === 'ground');
    const walls = boxes.filter(({ kind }) => kind !== 'ground' && kind !== 'curb').map((box) =>
      ({ box, polygon: colliderPolygon(box), extent: verticalExtent(box) }));
    const open: string[] = [];
    for (const { x, y, z } of reached()) {
      if (y === 0) continue; // Nothing lies lower.
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        let floorY = y, edgeM = 0;
        for (let m = 0.125; m <= 1 && edgeM === 0; m += 0.125) {
          const next = groundBelow(floors, x + dx * m, floorY + 0.05, z + dz * m);
          if (next === null || next < floorY - 0.3) edgeM = m;
          else floorY = next;
        }
        if (edgeM === 0) continue;
        const toM = edgeM + 0.25;
        const way = orientedRectangle([x + dx * toM / 2, 0, z + dz * toM / 2], 0.01, toM / 2, dx === 0 ? 0 : Math.PI / 2);
        if (!walls.some(({ polygon, extent }) => extent[0] < floorY + 0.5 && extent[1] > floorY + 0.5
          && polygonsOverlap(way, polygon))) open.push(`(${x}, ${y.toFixed(2)}, ${z}) towards ${dx}, ${dz}`);
      }
    }
    return open;
  };

  it('walls off every drop: a car comes to a solid before any edge of a deck or ramp', () => {
    expect(openEdges()).toEqual([]);
  });

  it.each(['carpark-parapet-l2-opening', 'carpark-ramp-1-parapet', 'carpark-ramp-2-parapet', 'carpark-ramp-wall',
    'carpark-ramp-down-wall'])('finds the open edge where %s is taken away', (id) => {
    expect(colliders().some((box) => box.id === id), id).toBe(true);
    expect(openEdges(id).length).toBeGreaterThan(3);
  });

  it('leaves 2.2 m of headroom or more on the whole circuit', () => {
    const boxes = colliders();
    for (const { x, z, y, yawRad } of routeSamples(carparkLayout.route, 0.25)) {
      for (const [cx, , cz] of footprintAt(profiles.cuv, x, z, yawRad)) {
        const floor = Math.max(...boxes.filter(({ kind }) => kind === 'ground')
          .map((box) => topSurfaceY(box, cx, cz) ?? -Infinity).filter((top) => top < y + 0.5));
        const ceiling = ceilingAbove(boxes, cx, floor, cz);
        expect(ceiling === null ? Infinity : ceiling - floor, `(${cx}, ${cz}) on ${y}`).toBeGreaterThanOrEqual(2.2);
      }
    }
  });

  it('hides both ends of a car turning back under the building over the street, from every deck', () => {
    const { hiddenX: x } = carparkStreet;
    const actor = car('car-street', [[x, 28.5], [x + 6, 28.5], [x + 6, 25.5], [x, 25.5]], GARAGE_CAR_MPS,
      turnBackDetour);
    expect(firstSightOfEnds(carparkLayout, actor, reached())).toBeNull();
  });

  it('runs the route from the spawn up both ramps to the roof and back down to L0', () => {
    const route = carparkLayout.route;
    expect(route[0]).toEqual([carparkLayout.spawn.x, carparkLayout.spawn.z]);
    const ys = route.map((point) => point[2] ?? 0);
    expect(Math.max(...ys)).toBe(5.6);
    expect(ys.at(-1)).toBe(0);
    // Up through L1 to L2, then down through L1 to L0: the floor sequence of the flat stretches.
    const floors = ys.filter((y, i) => i === 0 || y !== ys[i - 1]);
    expect(floors).toEqual([0, 2.8, 5.6, 2.8, 0]);
    for (const y of ys) expect([0, 2.8, 5.6]).toContain(y);
    // Up in the west and down in the east.
    const slopes = route.slice(1).flatMap(([x, , y = 0], i) => {
      const rise = y - (route[i]![2] ?? 0);
      return rise === 0 ? [] : [[Math.sign(x), Math.sign(rise)]];
    });
    expect(slopes).toEqual([[-1, 1], [-1, 1], [1, -1], [1, -1]]);
  });

  it('narrows to between 3.4 and 4.6 m at its tightest point along the route', () => {
    const { widthM, at } = narrowestGap(carparkLayout);
    expect(widthM, `at ${at.join(', ')}`).toBeGreaterThanOrEqual(3.4);
    expect(widthM, `at ${at.join(', ')}`).toBeLessThanOrEqual(4.6);
  });

  it('drives every aisle one way, the way its bays are angled, on every deck', () => {
    // Aisle A (x = -8.1..-3.7) and aisle B (x = 7.5..11.9): the travel direction along z must match
    // the forward z of every bay row on the aisle. Between the aisles the south cross aisle runs
    // eastbound (A to B); outside them the north one runs east and the south one west, from ramp to
    // aisle A and from aisle B to ramp.
    const aisles = [[-8.1, -3.7], [7.5, 11.9]] as const;
    const route = carparkLayout.route;
    let checked = 0;
    for (let i = 1; i < route.length; i += 1) {
      const [from, to] = [route[i - 1]!, route[i]!];
      if ((from[2] ?? 0) !== (to[2] ?? 0)) continue;
      const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
      if (Math.hypot(dx, dz) < 2) continue;
      const deck = `deck ${from[2] ?? 0} (${from[0]}, ${from[1]}) -> (${to[0]}, ${to[1]})`;
      if (Math.abs(dx) < 1e-6) {
        const aisle = aisles.find(([x0, x1]) => from[0] > x0 && from[0] < x1);
        if (!aisle) continue;
        const rows = carparkBayRows.filter(({ edgeX }) => edgeX === aisle[0] || edgeX === aisle[1]);
        expect(rows.length, deck).toBeGreaterThan(0);
        for (const row of rows) {
          expect(Math.sign(dz), `${deck} vs row ${row.id}`).toBe(Math.sign(-Math.cos(row.headingRad)));
        }
        checked += 1;
      } else if (Math.abs(dz) < 1e-6) {
        const between = Math.min(from[0], to[0]) < aisles[1][0] && Math.max(from[0], to[0]) > aisles[0][1];
        expect(Math.sign(dx), deck).toBe(between || from[1] < 0 ? 1 : -1);
        if (between) expect(from[1], deck).toBeGreaterThan(0);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(8);
  });

  it('offers at least two angled bays per deck, each 2.4 x 5.0 m or more and clear on its deck', () => {
    for (const y of CARPARK_FLOORS_Y) {
      expect(carparkLayout.parkingSpots.filter((spot) => spot.centerM[1] === y).length, `deck ${y}`)
        .toBeGreaterThanOrEqual(2);
    }
    const angled = carparkLayout.parkingSpots.filter(({ headingRad }) => isAngled(headingRad));
    expect(angled.length * 2).toBeGreaterThanOrEqual(carparkLayout.parkingSpots.length);
    for (const spot of carparkLayout.parkingSpots) {
      expect(spot.halfWidthM * 2).toBeGreaterThanOrEqual(2.4);
      expect(spot.halfLengthM * 2).toBeGreaterThanOrEqual(5);
      const polygon = orientedRectangle(spot.centerM, spot.halfWidthM, spot.halfLengthM, spot.headingRad);
      for (const [x, , z] of polygon) expect(inside(x, z, 0.25)).toBe(true);
      const y = spot.centerM[1];
      for (const box of solidsBetween(y + 0.05, y + 2)) {
        expect(polygonsOverlap(polygon, colliderPolygon(box)), `${box.id} in spot at ${spot.centerM}`)
          .toBe(false);
      }
    }
  });

  it('names the review poses on each deck and ramp', () => {
    expect(carparkLayout.reviewPoses?.map(({ id }) => id)).toEqual(['start', 'l0', 'ramp-1', 'l1', 'ramp-2', 'l2',
      'ramp-down-2', 'ramp-down-1', 'way-in', 'way-out']);
    for (const { id, x, y, z } of carparkLayout.reviewPoses ?? []) {
      const ground = colliders().filter((box) => box.kind === 'ground')
        .map((box) => topSurfaceY(box, x, z)).filter((top): top is number => top !== null);
      expect(ground.some((top) => Math.abs(top - y) < 1e-6), id).toBe(true);
    }
  });
});

describe('carpark turns at full lock', () => {
  /**
   * Two quarter turns about one corner, by the sedan's and the CUV's own best line: the rear axle at
   * the start of the first turn, how far the first turn stops short of square (the second makes it
   * up), and the straight between them.
   */
  type Line = readonly [x: number, z: number, shortRad: number, betweenM: number];
  type Pair = readonly [name: string, floors: readonly number[], headingZ: 1 | -1, steer: 'left' | 'right',
    lines: Readonly<Record<string, Line>>];
  const pairs: readonly Pair[] = [
    ['aisle A to the west ramp', [0, 2.8], 1, 'right',
      { sedan: [-5.1, 15.04, -0.39, 2.27], cuv: [-5.7, 15.39, -0.29, 1.87] }],
    ['west ramp to aisle A', [2.8, 5.6], -1, 'right',
      { sedan: [-15.95, -15.21, 0.23, 1.87], cuv: [-16.2, -15.31, 0.21, 2.37] }],
    ['aisle A to aisle B', [5.6], 1, 'left',
      { sedan: [-6, 15.1, 0, 7.6], cuv: [-6, 15.1, 0, 7.9] }],
    ['aisle B to the east ramp', [5.6, 2.8], -1, 'right',
      { sedan: [9.2, -15.1, 0.23, 2.7], cuv: [9.45, -15.35, 0.2, 2.7] }],
    ['east ramp to aisle B', [2.8, 0], 1, 'right',
      { sedan: [20.68, 15.2, 0.16, 2.8], cuv: [20.82, 15.3, 0.16, 3.2] }],
  ];

  it('drives every turn of the new circuit at full lock, 0.25 m or more from solids, both cars', () => {
    for (const profile of vehicles) {
      const quarter = Math.PI / 2, radiusM = turningRadius(profile);
      for (const [name, floors, headingZ, steer, lines] of pairs) {
        const [x, z, shortRad, betweenM] = lines[profile.id]!;
        const poses = manoeuvre(profile, { rear: [x, z - headingZ * 2], heading: [0, headingZ] }, [['straight', 2],
          [steer, radiusM * (quarter - shortRad)], ['straight', betweenM], [steer, radiusM * (quarter + shortRad)],
          ['straight', 4]]);
        for (const floorY of floors) {
          const { clearanceM, at } = leastClearance(carparkLayout, profile, poses, () => floorY);
          expect(clearanceM, `${profile.id}, ${name}, deck ${floorY}: ${at}`).toBeGreaterThanOrEqual(0.25);
        }
      }
    }
  });

  it('leaves the start bay in one right turn, 0.5 m or more from solids, both cars', () => {
    const { x, z } = carparkLayout.spawn;
    for (const profile of vehicles) {
      const rear = [x - profile.frontWeightFraction * profile.wheelbaseM, z] as const;
      const poses = manoeuvre(profile, { rear, heading: [1, 0] }, [['straight', 1.4],
        ['right', turningRadius(profile) * Math.PI / 2], ['straight', 4]]);
      const { clearanceM, at } = leastClearance(carparkLayout, profile, poses, () => 0);
      expect(clearanceM, `${profile.id}: ${at}`).toBeGreaterThanOrEqual(0.5);
      // Inside aisle A at the end, heading south with the traffic.
      const end = poses.at(-1)!;
      expect(end.heading[1]).toBeCloseTo(1, 9);
      expect(end.rear[0]).toBeGreaterThan(-8.1);
      expect(end.rear[0]).toBeLessThan(-3.7);
    }
  });
});

describe('carpark ramps on the real layout', () => {
  // Task 1b's join check (src/vehicle/ramp.test.ts) against the map's own colliders: up and down
  // every ramp in a straight line, each join's pitch-rate peak within 1.5x the ground's geometric
  // rate, all four wheels in contact, no contact with anything.
  const idle: InputFrame = { source: 'gamepad', steering: 0, throttle: 0, brake: 0 };
  const lanes = { up: -15.45, down: 20.3 } as const;
  const south = Math.PI;
  /** Down at walking pace, stops half way, holds there on the brake for a second and moves off. */
  const stopAndGo = (): { input: RampDriveOptions['input']; heldM: () => number } => {
    let fromZ: number | null = null, heldFor = 0, heldM = 0;
    return {
      heldM: () => (heldFor >= 120 ? heldM : Infinity),
      input: ({ telemetry: { signedSpeedMps, pose: { positionM: [, , z] } } }) => {
        if (Math.abs(z) > 1.5 && fromZ === null) return { ...idle, throttle: signedSpeedMps < 2 ? 1 : 0 };
        if (heldFor >= 120) return { ...idle, throttle: 1 };
        if (fromZ === null && Math.abs(signedSpeedMps) < 0.02) fromZ = z;
        if (fromZ !== null) {
          heldFor += 1;
          heldM = Math.max(heldM, Math.abs(z - fromZ));
        }
        return { ...idle, brake: 1 };
      },
    };
  };
  const cases = (x: number, base: number): readonly [string, RampDriveOptions, (() => number)?][] => {
    const up = { start: { x, y: base, z: footZ + 3, yawRad: 0 }, until: (s: { z: number }) => s.z < headZ - 4 };
    const down = { start: { x, y: base + 2.8, z: headZ - 3, yawRad: south }, until: (s: { z: number }) => s.z > footZ + 4 };
    const [stopUp, stopDown] = [stopAndGo(), stopAndGo()];
    return [
      ['up at full throttle', { ...up, input: { ...idle, throttle: 1 }, maxDurationS: 30 }],
      ['down at full throttle', { ...down, input: { ...idle, throttle: 1 }, maxDurationS: 30 }],
      ['down at creep with the brake', { ...down, maxDurationS: 60,
        input: (snap) => ({ ...idle, brake: snap.telemetry.signedSpeedMps > 1.2 ? 0.3 : 0 }) }],
      ['up, stopping and moving off half way', { ...up, input: stopUp.input, maxDurationS: 60 }, stopUp.heldM],
      ['down, stopping and moving off half way', { ...down, input: stopDown.input, maxDurationS: 60 }, stopDown.heldM],
    ];
  };

  it.each(vehicles.flatMap((profile) => (['up', 'down'] as const).flatMap((strip) => [1, 2].flatMap((ramp) =>
    cases(lanes[strip], CARPARK_FLOORS_Y[ramp - 1]!).map(([label, options, heldM]) =>
      [`${profile.id}, ${strip} ramp ${ramp}, ${label}`, profile, options, heldM] as const)))))(
    'climbs, descends, stops, holds and moves off on all four ramps: %s',
    (_name, profile, options, heldM) => {
      const boxes: readonly ColliderBox[] = collidersForEnvironment('carpark');
      const r = driveOverRamp(boxes, profile, options);
      expect(r.reachedUntil).toBe(true);
      expect(r.allWheelsContactEveryStep).toBe(true);
      expect(r.groundContacts).toBe(0);
      expect(r.contactIds).toEqual([]);
      if (heldM) expect(heldM()).toBeLessThan(0.02);
      expect(r.joins.length).toBeGreaterThanOrEqual(2);
      r.joins.forEach((j, i) => {
        expect(j.peakGeometricPitchRateRadps, `join ${i}`).toBeGreaterThan(0);
        if (!heldM) expect(j.peakPitchRateRadps, `join ${i}`).toBeLessThanOrEqual(1.5 * j.peakGeometricPitchRateRadps);
      });
    }, 60_000);
});

describe('carpark ambient actors', () => {
  // The cars' routes are checked in carpark-traffic.test.ts.
  const entries = ambientSchedules.carpark.filter(({ actor }) => actor.kind === 'pedestrian');
  const actorPolygon = (centre: GroundPoint, half: readonly [number, number, number], yawRad: number) =>
    orientedRectangle([centre[0], 0, centre[1]], half[0], half[2], yawRad);
  const yawOf = (from: GroundPoint, to: GroundPoint) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));

  it('has one pedestrian on each deck (L0, L1 and the roof), each period >= 30 s', () => {
    expect(entries.map(({ actor }) => [actor.kind, actor.floorY])).toEqual([
      ['pedestrian', undefined], ['pedestrian', 2.8], ['pedestrian', 5.6],
    ]);
    for (const { actor, periodS } of entries) expect(periodS, actor.id).toBeGreaterThanOrEqual(30);
  });

  it('keeps every path on its deck, off the ramps, and each actor box clear of every solid there', () => {
    const [x0, x1] = [-dimX / 2, laneX[1] + 0.25];
    for (const { actor } of entries) {
      const floorY = actor.floorY ?? 0;
      const blocking = solidsBetween(floorY + 0.05, floorY + actor.halfExtentsM[1] * 2)
        .filter((box) => box.kind !== 'curb');
      for (const [x, z] of actor.path) {
        expect(inside(x, z, 0.5), actor.id).toBe(true);
        // Not in the ramp strip's opening.
        expect(x >= x0 && x <= x1 && z >= headZ && z <= footZ, `${actor.id} on a ramp`).toBe(false);
        // On a deck: a ground top at its floor height under every point.
        const tops = colliders().filter((box) => box.kind === 'ground').map((box) => topSurfaceY(box, x, z));
        expect(tops.some((top) => top !== null && Math.abs(top - floorY) < 1e-6), actor.id).toBe(true);
      }
      for (let i = 1; i < actor.path.length; i += 1) {
        const [from, to] = [actor.path[i - 1]!, actor.path[i]!];
        for (let t = 0; t <= 1; t += 0.02) {
          const centre: GroundPoint = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
          const polygon = actorPolygon(centre, actor.halfExtentsM, yawOf(from, to));
          for (const box of blocking) {
            expect(polygonsOverlap(polygon, colliderPolygon(box)), `${actor.id} ${box.id} at ${centre}`)
              .toBe(false);
          }
        }
      }
    }
  });

  it('never makes contact with a learner parked at the spawn over a full cycle', () => {
    const dt = 1 / 60;
    const profile = profiles.cuv;
    const spawn = sandboxSpawn('carpark', profile);
    const learner = (): LearnerState => ({
      footprint: vehicleFootprint({ positionM: spawn.positionM, rotation: [0, Math.sin(spawn.yawRad / 2), 0, Math.cos(spawn.yawRad / 2)] }, profile),
      headingRad: spawn.yawRad, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
    });
    const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId: 'carpark' });
    let state = createActorWorld(schedule, rules);
    let seen = 0;
    for (let i = 0; i < 120 / dt; i += 1) {
      const result = stepActors(state, learner(), dt);
      state = result.state;
      expect(result.contactId).toBeNull();
      seen = Math.max(seen, actorBoxes(state).length);
    }
    // Both cars and the walker of each deck are out together at the peak.
    expect(seen).toBe(5);
  });
});
