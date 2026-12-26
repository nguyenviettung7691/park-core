import { describe, expect, it } from 'vitest';
import type { ActorSchedule, GroundPoint, OrientedRegion, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { vehicleFootprint } from '../../vehicle/geometry';
import { scenarios } from '../../lessons/scenarios';
import { ambientSchedules, GARAGE_CAR_MPS } from '../actor-schedules';
import { actorBoxes, createActorWorld, stepActors, type ActorBox, type LearnerState } from '../actors';
import { collidersForEnvironment, sandboxSpawn } from '../colliders';
import { environmentDimensions } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { PROP_SPECS, type PropPlacement } from '../props';
import { mapLayouts } from './index';
import {
  colliderPolygon, footprintAt, footprintAtAxle, kinematicPathIsClear, manoeuvre, polygonGapM,
  routeIsClear, routeSamples, spawnIsClear, turningRadius, yawOf,
} from './layout-test-utils';
import { parkFootpath, parkLayout, parkPond, parkRoad, parkSize } from './park';
import { sweep as sweepActor } from './traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const vehicles = Object.values(profiles);
const byVehicle = vehicles.map((profile) => [profile.id, profile] as const);
const [dimX, , dimZ] = environmentDimensions.park;
const inside = (x: number, z: number, marginM = 0.5) =>
  Math.abs(x) <= dimX / 2 - marginM && Math.abs(z) <= dimZ / 2 - marginM;
/** The park inside its hedges and fences: beyond, the road and the footpath go on out of sight. */
const PARK_X = 2 * parkSize.halfX, PARK_Z = 2 * parkSize.halfZ;
const isBamboo = (id: string) => id.startsWith('park-bamboo-');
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
  it('is registered as the park layout map, 92 x 8 x 52 m', () => {
    expect(environmentDimensions.park).toEqual([92, 8, 52]);
    expect(mapLayouts.park).toBe(parkLayout);
    expect(parkLayout.id).toBe('park');
  });

  it('keeps every solid box and prop placement inside the ground', () => {
    for (const solid of parkLayout.solids) {
      // Bamboo closes the hidden ends right up to the edge of the ground.
      const marginM = isBamboo(solid.id) ? 0 : 0.5;
      for (const [x, , z] of colliderPolygon(solid)) expect(inside(x, z, marginM), solid.id).toBe(true);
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
      // Past the fences the road bends; `park-traffic.sweep.test.ts` drives both cars round there.
      for (const [x, , z] of colliderPolygon(box)) {
        expect(Math.abs(z - parkRoad.centreZ) >= parkRoad.halfWidthM || Math.abs(x) >= 29.5,
          `${box.id} at (${x}, ${z})`).toBe(true);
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

  it('closes the park with hedges and fences, open where the road and the footpath leave', () => {
    const edges = parkLayout.solids.filter(({ id, art }) => (art === 'hedge' || art === 'fence') && !isBamboo(id));
    expect(new Set(edges.map(({ art }) => art))).toEqual(new Set(['hedge', 'fence']));
    const touching = { n: false, s: false, e: false, w: false };
    for (const solid of edges) {
      const polygon = colliderPolygon(solid);
      const xs = polygon.map(([x]) => x), zs = polygon.map(([, , z]) => z);
      const atEdge = { n: Math.max(...zs) >= PARK_Z / 2 - 1.5, s: Math.min(...zs) <= -PARK_Z / 2 + 1.5,
        e: Math.max(...xs) >= PARK_X / 2 - 1.5, w: Math.min(...xs) <= -PARK_X / 2 + 1.5 };
      expect(Object.values(atEdge).some(Boolean), solid.id).toBe(true);
      for (const key of Object.keys(touching) as (keyof typeof touching)[]) touching[key] ||= atEdge[key];
      expect(solid.halfExtentsM[1] * 2, solid.id).toBeLessThanOrEqual(1.5);
    }
    expect(touching).toEqual({ n: true, s: true, e: true, w: true });
    // The road and the footpath leave the park through gaps in them.
    for (const box of edges) {
      const polygon = colliderPolygon(box);
      expect(polygonsOverlap(polygon, orientedRectangle([0, 0, 0], 3.5, PARK_X / 2, Math.PI / 2)), box.id)
        .toBe(false);
      expect(polygonsOverlap(polygon,
        orientedRectangle([parkFootpath.x, 0, 0], parkFootpath.halfWidthM, PARK_Z / 2, 0)), box.id).toBe(false);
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

/**
 * Pulling in forwards from the lane beside the lay-by (traffic on the right, so each lay-by is
 * entered from the lane on its side): full lock towards the verge through 45 degrees, straight,
 * full lock back, ending straight with the car centred in the lay-by, mirrors included.
 */
function pullIn(profile: VehicleProfile, spot: OrientedRegion) {
  const TURN_RAD = Math.PI / 4;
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
  return { side, start, poses, endRearX };
}

describe('park lay-bys at full lock', () => {
  it.each(byVehicle.flatMap(([id, profile]) => parkLayout.parkingSpots.map((spot, index) =>
    [id, index + 1, profile, spot] as const)))(
    'lets the %s pull forwards into lay-by %i from its own lane',
    (_id, _bay, profile, spot) => {
      const { side, start, poses, endRearX } = pullIn(profile, spot);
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

describe('park furniture (issue #117)', () => {
  const ARTS = new Set(['pond', 'lotus', 'platform', 'pavilion', 'banyan', 'cart', 'cafe', 'exercise', 'sign', 'lamp',
    'bin', 'plants', 'shrub']);
  const furniture = parkLayout.solids.filter(({ art, id }) => ARTS.has(art) || /-bench-(pond|banyan)$/.test(id));
  const grown = (solid: (typeof furniture)[number], marginM: number) => orientedRectangle(solid.centerM,
    solid.halfExtentsM[0] + marginM, solid.halfExtentsM[2] + marginM, solid.yawRad);

  it('puts up a pond, a pavilion, a banyan, a cart, exercise frames, lamps, bins, signs and shrubs', () => {
    expect([...ARTS].filter((art) => !furniture.some((solid) => solid.art === art))).toEqual([]);
  });

  it('stands 0.4 m or more off whatever a car sweeps: the route, the ways into the lay-bys and the traffic', () => {
    const swept = [
      ...vehicles.flatMap((profile) => [
        ...routeSamples(parkLayout.route, 0.1).map(({ x, z, yawRad }) => footprintAt(profile, x, z, yawRad)),
        ...parkLayout.parkingSpots.flatMap((spot) => pullIn(profile, spot).poses.map((pose) => footprintAtAxle(profile, pose))),
      ]),
      ...ambientSchedules.park.filter(({ actor }) => actor.kind === 'car')
        .flatMap(({ actor }) => [...sweepActor(actor)].map(({ polygon }) => polygon)),
      ...parkLayout.parkingSpots.map((spot) => spotPolygon(spot)),
    ];
    for (const solid of furniture) {
      expect(swept.some((body) => polygonsOverlap(body, grown(solid, 0.4))), solid.id).toBe(false);
    }
  });

  it("stands clear of every step a walker may take aside, and out of reach of lesson 3's sensors", () => {
    const { centerM, halfWidthM, halfLengthM, headingRad } = scenarios[3].drivingBounds;
    const lesson = orientedRectangle(centerM, halfWidthM, halfLengthM, headingRad);
    const walkers = [...ambientSchedules.park, ...scenarios[3].actors].map(({ actor }) => actor)
      .filter(({ kind }) => kind === 'pedestrian');
    for (const solid of furniture) {
      // The sensors look 2.55 m ahead of a car inside the bounds: what is further changes no reading.
      expect(polygonGapM(colliderPolygon(solid), lesson), `${solid.id} from lesson 3`).toBeGreaterThan(2.55);
      for (const walker of walkers) {
        for (const { at: [x, z], segment } of sweepActor(walker)) {
          const yawRad = yawOf(walker.path[segment]!, walker.path[segment + 1]!);
          const [left, right] = walker.yields?.[segment]?.roomM ?? [0, 0];
          const half = walker.halfExtentsM[0] + (left + right) / 2, aside = (right - left) / 2;
          const reach = orientedRectangle([x + Math.cos(yawRad) * aside, 0, z - Math.sin(yawRad) * aside],
            half, walker.halfExtentsM[2], yawRad);
          if (polygonsOverlap(reach, grown(solid, 0))) expect.fail(`${walker.id} meets ${solid.id} at (${x.toFixed(2)}, ${z.toFixed(2)})`);
        }
      }
    }
  });

  it('closes the pond all round with a stone edge no car drives over', () => {
    const { x, z, halfX, halfZ, cutM } = parkPond;
    const edge = parkLayout.solids.filter(({ art }) => art === 'pond');
    for (const { halfExtentsM: [, hy], id } of edge) expect(2 * hy, id).toBeGreaterThanOrEqual(0.45);
    // Just outside the water, all the way round, there is always stone.
    const corners = [[-halfX, halfZ - cutM], [-halfX + cutM, halfZ], [halfX - cutM, halfZ], [halfX, halfZ - cutM],
      [halfX, cutM - halfZ], [halfX - cutM, -halfZ], [cutM - halfX, -halfZ], [-halfX, cutM - halfZ]] as const;
    corners.forEach(([x0, z0], i) => {
      const [x1, z1] = corners[(i + 1) % corners.length]!;
      for (let t = 0; t < 1; t += 0.02) {
        const [px, pz] = [(x0 + (x1 - x0) * t) * 1.02 + x, (z0 + (z1 - z0) * t) * 1.02 + z];
        expect(edge.some((solid) => polygonsOverlap([[px, 0, pz]], colliderPolygon(solid))), `(${px}, ${pz})`).toBe(true);
      }
    });
  });

  it('names a review pose for each part of the park, clear of everything', () => {
    expect(parkLayout.reviewPoses?.map(({ id }) => id)).toEqual(['west-lane', 'lay-by-north', 'footpath', 'east-end',
      'east-lane', 'lay-by-south', 'west-end', 'pond', 'pavilion', 'banyan', 'temple', 'hedge-gap']);
    for (const { id, x, y, z, yawRad } of parkLayout.reviewPoses ?? []) {
      expect(y, id).toBe(0);
      for (const profile of vehicles) {
        const polygon = footprintAt(profile, x, z, yawRad);
        const hits = solidColliders().filter((box) => polygonsOverlap(polygon, colliderPolygon(box)));
        expect(hits.map((box) => box.id), id).toEqual([]);
      }
    }
  });
});

describe('park ambient actors', () => {
  const entries = ambientSchedules.park;
  const cars = entries.filter(({ actor }) => actor.kind === 'car');
  const pedestrians = entries.filter(({ actor }) => actor.kind === 'pedestrian');
  const actorPolygon = (centre: GroundPoint, half: readonly [number, number, number], yawRad: number) =>
    orientedRectangle([centre[0], 0, centre[1]], half[0], half[2], yawRad);

  it('drives one slow car each way on its right (z = +/-1.25), from one hidden bend to the other', () => {
    expect(cars.map(({ actor }) => actor.id)).toEqual(['car-park-ambient', 'car-park-east']);
    const [west, east] = cars.map(({ actor }) => actor);
    expect([west!.path[0], west!.path.at(-1)]).toEqual([[41.25, 23.5], [-41.25, 23.5]]);
    expect([east!.path[0], east!.path.at(-1)]).toEqual([[-38.75, 23.5], [38.75, 23.5]]);
    for (const [actor, laneZ] of [[west!, -parkRoad.laneZ], [east!, parkRoad.laneZ]] as const) {
      expect(actor.cruiseMps, actor.id).toBe(GARAGE_CAR_MPS);
      const inPark = [...routeSamples(actor.path, 0.25)].filter(({ x }) => Math.abs(x) <= 29.5);
      expect(inPark.length, actor.id).toBeGreaterThan(200);
      for (const { z } of inPark) expect(z, actor.id).toBeCloseTo(laneZ, 9);
    }
  });

  it('walks 3-5 pedestrians along the footpath across the road, from behind one hedge to behind the other', () => {
    expect(pedestrians.length).toBeGreaterThanOrEqual(3);
    expect(pedestrians.length).toBeLessThanOrEqual(5);
    for (const { actor } of pedestrians) {
      // One straight line through the park, the whole box on the footpath.
      const inPark = [...routeSamples(actor.path, 0.25)].filter(({ z }) => Math.abs(z) < 19.5);
      expect(new Set(inPark.map(({ x }) => x.toFixed(6))).size, actor.id).toBe(1);
      expect(Math.abs(inPark[0]!.x - parkFootpath.x) + actor.halfExtentsM[0], actor.id)
        .toBeLessThanOrEqual(parkFootpath.halfWidthM);
      expect(Math.abs(actor.path[0]![1]), actor.id).toBeGreaterThanOrEqual(PARK_Z / 2);
      expect(Math.sign(actor.path[0]![1]), actor.id).toBe(-Math.sign(actor.path.at(-1)![1]));
      expect(Math.abs(actor.path.at(-1)![1]), actor.id).toBeGreaterThanOrEqual(PARK_Z / 2);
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

  it.each(cars.map(({ actor }) => [actor.id, actor] as const))(
    'lets %s and the crossing pedestrian meet at the footpath, at any timing, without touching or stalling', (_id, car) => {
    const walker = pedestrians[0]!.actor;
    let closest = Infinity;
    // From the walker reaching the road well before the car to well after it.
    for (let delayS = -14; delayS <= 10; delayS += everyCase ? 0.5 : 3) {
      const schedule: ActorSchedule = { kind: 'ambient', entries: [
        { actor: car, startS: Math.max(0, -delayS), periodS: 1000 },
        { actor: walker, startS: Math.max(0, delayS), periodS: 1000 },
      ] };
      const frames = simulate(schedule, away, 75);
      const track = (id: string) => frames.map((boxes) => boxes.find((box) => box.id === id) ?? null);
      const [carTrack, walkerTrack] = [track(car.id), track(walker.id)];
      // Both appear and are gone well before 75 s: no permanent hold.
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
