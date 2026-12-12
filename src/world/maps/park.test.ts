import { describe, expect, it } from 'vitest';
import type { ActorSchedule, GroundPoint, OrientedRegion, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { vehicleFootprint } from '../../vehicle/geometry';
import { ambientSchedules, GARAGE_CAR_MPS, scheduleForMode } from '../actor-schedules';
import { actorBoxes, createActorWorld, stepActors, type ActorBox, type LearnerState } from '../actors';
import { collidersForEnvironment, sandboxSpawn } from '../colliders';
import { environmentDimensions } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { PROP_SPECS, type PropPlacement } from '../props';
import { mapLayouts } from './index';
import {
  blockingColliders, colliderPolygon, footprintAt, footprintAtAxle, kinematicPathIsClear, manoeuvre,
  routeIsClear, routeSamples, spawnIsClear, turningRadius, yawOf,
} from './layout-test-utils';
import { parkFootpath, parkLayout, parkRoad } from './park';

const vehicles = Object.values(profiles);
const byVehicle = vehicles.map((profile) => [profile.id, profile] as const);
const [dimX, , dimZ] = environmentDimensions.park;
const inside = (x: number, z: number, marginM = 0.5) =>
  Math.abs(x) <= dimX / 2 - marginM && Math.abs(z) <= dimZ / 2 - marginM;
const solidColliders = () => collidersForEnvironment('park').filter(({ kind }) => kind !== 'ground');
const propPolygon = (placement: PropPlacement) => colliderPolygon({ ...placement,
  centerM: [placement.x, 0, placement.z], halfExtentsM: PROP_SPECS[placement.kind].halfExtentsM, kind: 'obstacle' });
const spotPolygon = (spot: OrientedRegion, slackM = 0) =>
  orientedRectangle(spot.centerM, spot.halfWidthM + slackM, spot.halfLengthM + slackM, spot.headingRad);
const propsOf = (kind: PropPlacement['kind']) => parkLayout.props.filter((placement) => placement.kind === kind);
const trees = parkLayout.solids.filter(({ art }) => art === 'tree-trunk');
/** Trees along the road, as against those deeper in the park. */
const VERGE_Z = 8;
const spawnFootprint = (profile: VehicleProfile) =>
  footprintAt(profile, parkLayout.spawn.x, parkLayout.spawn.z, parkLayout.spawn.yawRad);

describe('park map layout', () => {
  it('is registered as the park layout map, 60 x 8 x 40 m', () => {
    expect(environmentDimensions.park).toEqual([60, 8, 40]);
    expect(mapLayouts.park).toBe(parkLayout);
    expect(parkLayout.id).toBe('park');
  });

  it('keeps every solid box and prop placement inside the ground', () => {
    for (const solid of parkLayout.solids) {
      for (const [x, , z] of colliderPolygon(solid)) expect(inside(x, z), solid.id).toBe(true);
    }
    for (const placement of parkLayout.props) {
      for (const [x, , z] of propPolygon(placement)) expect(inside(x, z), placement.id).toBe(true);
    }
  });

  it('gives every collider a unique id', () => {
    const ids = collidersForEnvironment('park').map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('runs a 5 m country road along x with no curbs and no solid on it', () => {
    expect(parkRoad).toEqual({ centreZ: 0, halfWidthM: 2.5, laneZ: 1.25 });
    expect(parkLayout.solids.every(({ kind }) => kind === 'obstacle')).toBe(true);
    for (const box of solidColliders()) {
      for (const [, , z] of colliderPolygon(box)) {
        expect(Math.abs(z - parkRoad.centreZ), box.id).toBeGreaterThanOrEqual(parkRoad.halfWidthM);
      }
    }
  });

  it('stands 0.4 x 0.4 m tree trunks at least 6 m apart along both verges, none in a lay-by', () => {
    expect(trees.length).toBeGreaterThanOrEqual(12);
    for (const tree of trees) {
      expect(tree.halfExtentsM[0] * 2, tree.id).toBeCloseTo(0.4, 9);
      expect(tree.halfExtentsM[2] * 2, tree.id).toBeCloseTo(0.4, 9);
      expect(tree.centerM[1], tree.id).toBeCloseTo(tree.halfExtentsM[1], 9);
      // Tall enough that the canopy drawn on it starts above any car (2.2 m).
      expect(tree.halfExtentsM[1] * 2, tree.id).toBeGreaterThanOrEqual(2.2);
    }
    for (const side of [-1, 1]) {
      const verge = trees.filter(({ centerM: [, , z] }) => Math.sign(z) === side && Math.abs(z) < VERGE_Z)
        .map(({ centerM: [x] }) => x).sort((a, b) => a - b);
      expect(verge.length, `side ${side}`).toBeGreaterThanOrEqual(5);
      for (let i = 1; i < verge.length; i += 1) {
        expect(verge[i]! - verge[i - 1]!, `side ${side} at ${verge[i]}`).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('closes the map edges with hedges and fences, open where the road and the footpath leave', () => {
    const edges = parkLayout.solids.filter(({ art }) => art === 'hedge' || art === 'fence');
    expect(new Set(edges.map(({ art }) => art))).toEqual(new Set(['hedge', 'fence']));
    const touching = { n: false, s: false, e: false, w: false };
    for (const solid of edges) {
      const polygon = colliderPolygon(solid);
      const xs = polygon.map(([x]) => x), zs = polygon.map(([, , z]) => z);
      const atEdge = { n: Math.max(...zs) >= dimZ / 2 - 1.5, s: Math.min(...zs) <= -dimZ / 2 + 1.5,
        e: Math.max(...xs) >= dimX / 2 - 1.5, w: Math.min(...xs) <= -dimX / 2 + 1.5 };
      expect(Object.values(atEdge).some(Boolean), solid.id).toBe(true);
      for (const key of Object.keys(touching) as (keyof typeof touching)[]) touching[key] ||= atEdge[key];
      expect(solid.halfExtentsM[1] * 2, solid.id).toBeLessThanOrEqual(1.5);
    }
    expect(touching).toEqual({ n: true, s: true, e: true, w: true });
    // The road and the footpath leave the map through gaps in them.
    for (const box of edges) {
      const polygon = colliderPolygon(box);
      expect(polygonsOverlap(polygon, orientedRectangle([0, 0, 0], 3.5, dimX / 2, Math.PI / 2)), box.id)
        .toBe(false);
      expect(polygonsOverlap(polygon,
        orientedRectangle([parkFootpath.x, 0, 0], parkFootpath.halfWidthM, dimZ / 2, 0)), box.id).toBe(false);
    }
  });

  it('places 3-6 rocks on the verge edges, never on the road strip', () => {
    const rocks = propsOf('rock');
    expect(rocks.length).toBeGreaterThanOrEqual(3);
    expect(rocks.length).toBeLessThanOrEqual(6);
    expect(new Set(rocks.map(({ z }) => Math.sign(z)))).toEqual(new Set([-1, 1]));
    for (const rock of rocks) {
      expect(Math.abs(rock.z - parkRoad.centreZ), rock.id).toBeGreaterThanOrEqual(parkRoad.halfWidthM);
      // The whole boulder is off the asphalt, within 1.5 m of its edge.
      for (const [, , z] of propPolygon(rock)) {
        expect(Math.abs(z - parkRoad.centreZ), rock.id).toBeGreaterThanOrEqual(parkRoad.halfWidthM);
        expect(Math.abs(z - parkRoad.centreZ), rock.id).toBeLessThanOrEqual(parkRoad.halfWidthM + 1.5);
      }
    }
  });

  it('scatters 8-15 each of stones, branches and litter on the verges and road edges, all visual only', () => {
    for (const kind of ['stone', 'branch', 'litter'] as const) {
      const placed = propsOf(kind);
      expect(placed.length, kind).toBeGreaterThanOrEqual(8);
      expect(placed.length, kind).toBeLessThanOrEqual(15);
      expect(new Set(placed.map(({ z }) => Math.sign(z))), kind).toEqual(new Set([-1, 1]));
      for (const item of placed) {
        expect(item.id, item.id).toMatch(new RegExp(`^park-prop-${kind}-\\d+$`));
        // Out of the wheel tracks: on the outer 0.6 m of the road or beyond it.
        expect(Math.abs(item.z - parkRoad.centreZ), item.id).toBeGreaterThanOrEqual(parkRoad.halfWidthM - 0.6);
        // Not lying inside (or under) a solid.
        for (const box of solidColliders()) {
          expect(polygonsOverlap(propPolygon(item), colliderPolygon(box)), `${item.id} ${box.id}`).toBe(false);
        }
      }
    }
    expect(collidersForEnvironment('park').filter(({ id }) => /^park-prop-(stone|branch|litter)/.test(id)))
      .toHaveLength(0);
    for (const rock of propsOf('rock')) expect(rock.id).toMatch(/^park-prop-rock-\d+$/);
    expect(collidersForEnvironment('park').filter(({ id }) => id.startsWith('park-prop-rock-')))
      .toHaveLength(propsOf('rock').length);
  });

  it.each(byVehicle)('lets the %s drive the whole road clear of every tree, rock and hedge',
    (_id, profile: VehicleProfile) => {
      expect(routeIsClear(parkLayout, profile)).toEqual({ clear: true, firstHit: null });
    });

  it.each(byVehicle)('spawns the %s clear on the right-hand (z = +1.25) half of the road at x = -25, facing +X',
    (_id, profile: VehicleProfile) => {
      expect(spawnIsClear(parkLayout, profile)).toBe(true);
      expect(parkLayout.spawn).toEqual({ x: -25, z: parkRoad.laneZ, yawRad: -Math.PI / 2 });
      expect(sandboxSpawn('park', profile)).toEqual({
        positionM: [-25, profile.centerOfMassHeightM, parkRoad.laneZ], yawRad: -Math.PI / 2,
      });
      for (const [, , z] of spawnFootprint(profile)) {
        expect(z).toBeGreaterThan(parkRoad.centreZ);
        expect(z).toBeLessThan(parkRoad.centreZ + parkRoad.halfWidthM);
      }
    });

  it('starts the route at the spawn heading +X and keeps it in the right-hand lane', () => {
    const route = parkLayout.route;
    expect(route[0]).toEqual([parkLayout.spawn.x, parkLayout.spawn.z]);
    expect(yawOf(route[0]!, route[1]!)).toBeCloseTo(-Math.PI / 2, 9);
    expect(route.at(-1)![0]).toBeGreaterThan(20);
    for (const [x, z] of route) {
      expect(inside(x, z), `${x}, ${z}`).toBe(true);
      expect(z, `${x}, ${z}`).toBe(parkRoad.laneZ);
    }
  });

  it('offers two gravel lay-bys of 6 x 12 m or more on alternating sides, opening off the road, clear of every solid', () => {
    const spots = parkLayout.parkingSpots;
    expect(spots.length).toBeGreaterThanOrEqual(2);
    expect(new Set(spots.map(({ centerM }) => Math.sign(centerM[2])))).toEqual(new Set([-1, 1]));
    for (const spot of spots) {
      expect(spot.halfWidthM * 2).toBeGreaterThanOrEqual(6);
      expect(spot.halfLengthM * 2).toBeGreaterThanOrEqual(12);
      expect(Math.abs(spot.headingRad)).toBeCloseTo(Math.PI / 2, 9);
      // Its road-side edge is the edge of the asphalt.
      expect(Math.abs(spot.centerM[2]) - spot.halfWidthM).toBeCloseTo(parkRoad.halfWidthM, 9);
      for (const [x, , z] of spotPolygon(spot)) expect(inside(x, z)).toBe(true);
      for (const box of solidColliders()) {
        expect(polygonsOverlap(spotPolygon(spot), colliderPolygon(box)), `${box.id} in lay-by at ${spot.centerM}`)
          .toBe(false);
      }
    }
    // The lay-bys do not overlap each other nor the footpath.
    const [a, b] = spots;
    expect(polygonsOverlap(spotPolygon(a!), spotPolygon(b!))).toBe(false);
    for (const spot of spots) {
      expect(Math.abs(spot.centerM[0] - parkFootpath.x)).toBeGreaterThan(spot.halfLengthM + parkFootpath.halfWidthM);
    }
  });
});

describe('park lay-bys at full lock', () => {
  // Pull in forwards from the lane beside the lay-by (traffic on the right, so each lay-by is
  // entered from the lane on its side): full lock towards the verge through 45 degrees, straight,
  // full lock back, ending straight with the car centred in the lay-by, mirrors included.
  const TURN_RAD = Math.PI / 4;
  it.each(byVehicle.flatMap(([id, profile]) => parkLayout.parkingSpots.map((spot, index) =>
    [id, index + 1, profile, spot] as const)))(
    'lets the %s pull forwards into lay-by %i from its own lane',
    (_id, _bay, profile, spot) => {
      const side = Math.sign(spot.centerM[2]);
      // Heading +X on the +Z side, -X on the -Z side; both turn right off the road.
      const heading: GroundPoint = [side, 0];
      const radius = turningRadius(profile);
      const lateral = Math.abs(spot.centerM[2]) - parkRoad.laneZ;
      const straightM = (lateral - 2 * radius * (1 - Math.cos(TURN_RAD))) / Math.sin(TURN_RAD);
      expect(straightM).toBeGreaterThan(0);
      const along = 2 * radius * Math.sin(TURN_RAD) + straightM * Math.cos(TURN_RAD);
      const bodyMid = (profile.wheelbaseM + profile.frontOverhangM - profile.rearOverhangM) / 2;
      const endRearX = spot.centerM[0] - side * bodyMid;
      const start = { rear: [endRearX - side * along, side * parkRoad.laneZ] as GroundPoint, heading };
      const poses = manoeuvre(profile, start,
        [['right', radius * TURN_RAD], ['straight', straightM], ['left', radius * TURN_RAD]]);
      expect(kinematicPathIsClear(parkLayout, profile, poses)).toEqual({ clear: true, firstHit: null });
      // It starts in its lane, on the road and clear of the lay-by's neighbours.
      for (const [, , z] of footprintAtAxle(profile, start)) {
        expect(side * z).toBeGreaterThan(0);
        expect(side * z).toBeLessThan(parkRoad.halfWidthM);
      }
      const end = poses.at(-1)!;
      expect(end.heading[0]).toBeCloseTo(side, 6);
      expect(end.rear[0]).toBeCloseTo(endRearX, 6);
      expect(end.rear[1]).toBeCloseTo(spot.centerM[2], 6);
      for (const [x, , z] of footprintAtAxle(profile, end)) {
        expect(polygonsOverlap([[x, 0, z]], spotPolygon(spot, 1e-6)), `${x}, ${z}`).toBe(true);
      }
    });
});

describe('park ambient actors', () => {
  const entries = ambientSchedules.park;
  const cars = entries.filter(({ actor }) => actor.kind === 'car');
  const pedestrians = entries.filter(({ actor }) => actor.kind === 'pedestrian');
  const actorPolygon = (centre: GroundPoint, half: readonly [number, number, number], yawRad: number) =>
    orientedRectangle([centre[0], 0, centre[1]], half[0], half[2], yawRad);

  it('drives one slow car -X on its right (z = -1.25), entering at the far map edge', () => {
    expect(cars).toHaveLength(1);
    const { actor } = cars[0]!;
    expect(actor.cruiseMps).toBe(GARAGE_CAR_MPS);
    expect(actor.path[0]).toEqual([dimX / 2 - 0.5, -parkRoad.laneZ]);
    expect(actor.path.at(-1)).toEqual([-dimX / 2 + 0.5, -parkRoad.laneZ]);
    for (const { z } of routeSamples(actor.path, 0.25)) expect(z).toBe(-parkRoad.laneZ);
  });

  it('walks 3-5 pedestrians along the footpath across the road, entering at a map edge', () => {
    expect(pedestrians.length).toBeGreaterThanOrEqual(3);
    expect(pedestrians.length).toBeLessThanOrEqual(5);
    for (const { actor } of pedestrians) {
      // One straight line, the whole box on the footpath.
      expect(new Set(actor.path.map(([x]) => x)).size, actor.id).toBe(1);
      expect(Math.abs(actor.path[0]![0] - parkFootpath.x) + actor.halfExtentsM[0], actor.id)
        .toBeLessThanOrEqual(parkFootpath.halfWidthM);
      expect(Math.abs(actor.path[0]![1]), actor.id).toBeGreaterThanOrEqual(dimZ / 2 - 1);
      expect(Math.sign(actor.path[0]![1]), actor.id).toBe(-Math.sign(actor.path.at(-1)![1]));
      expect(Math.abs(actor.path.at(-1)![1]), actor.id).toBeGreaterThanOrEqual(dimZ / 2 - 1);
    }
    // Some walk each way.
    expect(new Set(pedestrians.map(({ actor }) => Math.sign(actor.path[0]![1]))))
      .toEqual(new Set([-1, 1]));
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

  it('sweeps each actor box along its whole path without touching a solid or a rock', () => {
    for (const { actor } of entries) {
      for (let i = 1; i < actor.path.length; i += 1) {
        const [from, to] = [actor.path[i - 1]!, actor.path[i]!];
        for (let t = 0; t <= 1; t += 0.005) {
          const centre: GroundPoint = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
          const polygon = actorPolygon(centre, actor.halfExtentsM, yawOf(from, to));
          for (const box of blockingColliders(parkLayout)) {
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

  /** The runtime's fixed step. */
  const DT = 1 / 120;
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

  it.each(byVehicle)('never overlaps over 240 s with the %s parked at the spawn; both actors come and go',
    (_id, profile: VehicleProfile) => {
      const spawn = sandboxSpawn('park', profile);
      const { schedule } = scheduleForMode({ kind: 'sandbox', environmentId: 'park' });
      const frames = simulate(schedule, parkedAt(profile, spawn.positionM[0], spawn.positionM[2], spawn.yawRad), 240);
      expect(new Set(frames.flatMap((boxes) => boxes.map(({ id }) => id))))
        .toEqual(new Set(entries.map(({ actor }) => actor.id)));
    }, 30_000);

  it('never overlaps over 240 s with the learner away', () => {
    const { schedule } = scheduleForMode({ kind: 'sandbox', environmentId: 'park' });
    const frames = simulate(schedule, away, 240);
    expect(new Set(frames.flatMap((boxes) => boxes.map(({ id }) => id))))
      .toEqual(new Set(entries.map(({ actor }) => actor.id)));
  }, 30_000);

  it('lets the car and the crossing pedestrian meet at the footpath, at any timing, without touching or stalling', () => {
    const car = cars[0]!.actor, walker = pedestrians[0]!.actor;
    let closest = Infinity;
    // From the walker reaching the road well before the car to well after it.
    for (let delayS = -16; delayS <= 4; delayS += 0.5) {
      const schedule: ActorSchedule = { kind: 'ambient', entries: [
        { actor: car, startS: Math.max(0, -delayS), periodS: 1000 },
        { actor: walker, startS: Math.max(0, delayS), periodS: 1000 },
      ] };
      const frames = simulate(schedule, away, 60);
      const track = (id: string) => frames.map((boxes) => boxes.find((box) => box.id === id) ?? null);
      const [carTrack, walkerTrack] = [track(car.id), track(walker.id)];
      // Both appear and are gone well before 60 s: no permanent hold.
      for (const [actor, boxes] of [[car, carTrack], [walker, walkerTrack]] as const) {
        expect(boxes.some(Boolean), `${actor.id} delay ${delayS}`).toBe(true);
        expect(boxes.at(-1), `${actor.id} still on the map, delay ${delayS}`).toBeNull();
      }
      carTrack.forEach((box, k) => {
        const other = walkerTrack[k];
        if (box && other) {
          closest = Math.min(closest, Math.hypot(box.centerM[0] - other.centerM[0], box.centerM[2] - other.centerM[2]));
        }
      });
    }
    // The scan really brings them together at the crossing.
    expect(closest).toBeLessThan(3.5);
  }, 60_000);
});
