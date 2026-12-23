import type {
  ActorDefinition,
  ActorDetour,
  ActorRules,
  ActorSchedule,
  AmbientActorEntry,
  EnvironmentId,
  FloorProfile,
  GroundPoint,
  OrientedRegion,
  PedestrianYield,
  ScenarioDefinition,
  VehicleId,
  Vec3Data,
} from '../contracts';
import { profiles } from '../vehicle/profiles';
import { rulesForScenario } from './actors';
import { oneWayStreet } from './maps/oneWay';
import { DEFAULT_WORLD_ELEMENTS, filterAmbient, type WorldElements } from './world-elements';

const PEDESTRIAN_HALF_EXTENTS_M = [0.25, 0.85, 0.25] as const;
const PEDESTRIAN_CRUISE_MPS = 1.4;

/**
 * How far an NPC car's mirror housings (shell, rim and arm, as the GLB generator builds them)
 * stand out beyond mirrorWidthM, the mirror mounts' span, either side: 3.9 cm on the sedan and
 * 3.2 cm on the CUV, measured on the generated cars (assets.test.mjs checks they fit).
 */
export const NPC_MIRROR_HOUSING_PAD_M = 0.04;

/** Per-model NPC car box: width across the mirror housings, true body height and length (half extents). */
export const NPC_CAR_HALF_EXTENTS_M: Readonly<Record<VehicleId, Vec3Data>> = Object.freeze({
  sedan: [profiles.sedan.mirrorWidthM / 2 + NPC_MIRROR_HOUSING_PAD_M, profiles.sedan.bodySizeM[1] / 2,
    profiles.sedan.bodySizeM[2] / 2],
  cuv: [profiles.cuv.mirrorWidthM / 2 + NPC_MIRROR_HOUSING_PAD_M, profiles.cuv.bodySizeM[1] / 2,
    profiles.cuv.bodySizeM[2] / 2],
});

/** Roadside cruise (20 km/h) and garage cruise (10 km/h). */
export const ROADSIDE_CAR_MPS = 5.56;
export const GARAGE_CAR_MPS = 2.78;

export function pedestrian(
  id: string,
  path: readonly GroundPoint[],
  detour: ActorDetour,
  options: { readonly floorY?: number; readonly yields?: readonly PedestrianYield[] } = {},
): ActorDefinition {
  const { floorY, yields } = options;
  return {
    id, kind: 'pedestrian', halfExtentsM: PEDESTRIAN_HALF_EXTENTS_M, path,
    cruiseMps: PEDESTRIAN_CRUISE_MPS, detour,
    ...(floorY === undefined ? {} : { floorY }),
    ...(yields === undefined ? {} : { yields }),
  };
}

export function car(
  id: string,
  path: readonly GroundPoint[],
  cruiseMps: number,
  detour: ActorDetour,
  options: {
    readonly floorY?: number;
    readonly floor?: FloorProfile;
    readonly model?: VehicleId;
    readonly giveWayM?: readonly [fromM: number, toM: number];
    readonly giveWayCurrentOnly?: boolean;
  } = {},
): ActorDefinition {
  const { floorY, floor, model = 'sedan', giveWayM, giveWayCurrentOnly } = options;
  return {
    id, kind: 'car', halfExtentsM: NPC_CAR_HALF_EXTENTS_M[model], path, cruiseMps, detour, model,
    ...(floorY === undefined ? {} : { floorY }),
    ...(floor === undefined ? {} : { floor }),
    ...(giveWayM === undefined ? {} : { giveWayM }),
    ...(giveWayCurrentOnly === undefined ? {} : { giveWayCurrentOnly }),
  };
}

const turnBack: ActorDetour = { kind: 'turn-back' };
/** Room (left, right of travel) a walker has off its line, clear of every solid. */
type Room = readonly [left: number, right: number];
/** Clear for at least this far: wider than any walk-round round a learner car. */
const OPEN_M = 4.5;
const along = (side: 'left' | 'right', lateralM: number, roomM: Room): PedestrianYield =>
  ({ kind: 'along', side, lateralM, roomM });
const crossing = (roomM: Room): PedestrianYield => ({ kind: 'crossing', roomM });
const offset = (lateralM: number): ActorDetour => ({ kind: 'offset', lateralM });
export const waitDetour: ActorDetour = { kind: 'wait' };
export const passDetour = (lateralM: number, betweenM: readonly [number, number]): ActorDetour =>
  ({ kind: 'pass', lateralM, betweenM });

function ambient(actor: ActorDefinition, startS: number, periodS: number,
  startClearOf?: OrientedRegion): AmbientActorEntry {
  return { actor, startS, periodS, ...(startClearOf === undefined ? {} : { startClearOf }) };
}

/**
 * The +X car on the two-way road edges out past the parked row; with true box widths it no longer
 * fits beside the -X car there, so it gives way over that stretch (see `giveWayM`).
 */
const EAST_PATH: readonly GroundPoint[] = [
        [-29.5, 1.5], [-20.11, 1.5], [-19.01, 1.1], [-17.41, 0.7], [-15.27, 0.4], [-12.5, 0.08],
        [-6.23, 0.08], [11.03, 0.08], [18.8, 0.08], [20.6, 0.4], [22.5, 0.7], [24.1, 1.1],
        [25.2, 1.5], [29.5, 1.5],
      ];

/** The -X car keeps to z = -1.79; its box can meet the +X car's from x = 23.5 to x = -18.3. */
const WEST_PATH: readonly GroundPoint[] = [[29.5, -1.79], [-29.5, -1.79]];

/** Distances along a path at which it first reaches x = fromX and then x = toX. */
export function pathDistanceBetweenX(path: readonly GroundPoint[], fromX: number, toX: number):
readonly [number, number] {
  const distanceAt = (x: number): number => {
    let travelled = 0;
    for (let i = 1; i < path.length; i += 1) {
      const [x0, z0] = path[i - 1]!;
      const [x1, z1] = path[i]!;
      const lengthM = Math.hypot(x1 - x0, z1 - z0);
      if (x1 !== x0 && x >= Math.min(x0, x1) && x <= Math.max(x0, x1)) {
        return travelled + lengthM * (x - x0) / (x1 - x0);
      }
      travelled += lengthM;
    }
    throw new Error(`Path never reaches x = ${x}`);
  };
  const from = distanceAt(fromX);
  const to = distanceAt(toX);
  if (to <= from) throw new Error(`x = ${toX} is not reached after x = ${fromX}`);
  return [from, to];
}

/** Where the street's cars come and go: half a metre inside the ground, behind the end boundaries. */
const STREET_END_Z = 59.5;
/** Straight down one lane of the street. */
const laneRoute = (x: number): readonly GroundPoint[] => [[x, STREET_END_Z], [x, -STREET_END_Z]];
/** Turning radius of the loop car's four corners. */
const LOOP_CORNER_M = 5.5;

/** A quarter turn to the right about (cx, cz), from facing fromYawRad, in 15 degree steps. */
function rightTurn(cx: number, cz: number, fromYawRad: number): readonly GroundPoint[] {
  return Array.from({ length: 7 }, (_, i): GroundPoint => {
    const yawRad = fromYawRad - i * Math.PI / 12;
    // The car is to the left of the centre it turns about.
    return [cx - LOOP_CORNER_M * Math.cos(yawRad), cz + LOOP_CORNER_M * Math.sin(yawRad)];
  });
}

const middle = ([from, to]: readonly [number, number]) => (from + to) / 2;

/** The one-way street's loop car: down the right lane, round the block, out by the left lane. */
const LOOP_ROUTE = (() => {
  const { rightLaneX, leftLaneX, exitStreetZ, returnStreetZ, backLaneX } = oneWayStreet;
  const [exitZ, returnZ, backX] = [middle(exitStreetZ), middle(returnStreetZ), middle(backLaneX)];
  const r = LOOP_CORNER_M;
  /** In the return street, the car's front 0.35 m short of the main street's kerb. */
  const line: GroundPoint = [7, returnZ];
  /**
   * Straight in the left lane, past where a car held behind a learner at the spawn (centre at
   * about z = 31.6) pulls out across it.
   */
  const settled: GroundPoint = [leftLaneX, 24];
  const toLine = [
    [rightLaneX, STREET_END_Z] as const,
    ...rightTurn(rightLaneX + r, exitZ + r, 0),
    ...rightTurn(backX - r, exitZ + r, -Math.PI / 2),
    ...rightTurn(backX - r, returnZ - r, -Math.PI),
    line,
  ];
  const toSettled = [...toLine, ...rightTurn(leftLaneX + r, returnZ - r, Math.PI / 2), settled];
  return {
    path: [...toSettled, [leftLaneX, -STREET_END_Z] as const],
    giveWayM: [pathLengthM(toLine), pathLengthM(toSettled)] as const,
  };
})();

/** Route distances of the main street's passing stretch for a car from its south end. */
const PASS_BETWEEN_M = [STREET_END_Z - oneWayStreet.passZ[0], STREET_END_Z - oneWayStreet.passZ[1]] as const;
/**
 * The end of the return street and its mouth across both main-street lanes, x = -4.05 to 15 and
 * z = 33 to 41. A car appears 3.8 s from here at full speed: none does while the learner, who may
 * have found the road clear and be pulling out, is in it.
 */
const REJOIN_AREA: OrientedRegion = (() => {
  const x = [-oneWayStreet.kerbX, 15] as const, z = [33, oneWayStreet.returnStreetZ[1]] as const;
  return {
    centerM: [middle(x), 0, middle(z)], halfWidthM: (x[1] - x[0]) / 2, halfLengthM: (z[1] - z[0]) / 2,
    headingRad: 0,
  };
})();
/** Lane centre to lane centre. */
const LANE_CHANGE_M = oneWayStreet.rightLaneX - oneWayStreet.leftLaneX;

function pathLengthM(path: readonly GroundPoint[]): number {
  return path.slice(1).reduce((sum, [x, z], i) =>
    sum + Math.hypot(x - path[i]![0], z - path[i]![1]), 0);
}

/** An ambient walker: the yield rule for each path segment, its first start and its period. */
function walker(id: string, path: readonly GroundPoint[], yields: readonly PedestrianYield[],
  startS: number, periodS: number, floorY?: number): AmbientActorEntry {
  return ambient(pedestrian(id, path, turnBack,
    floorY === undefined ? { yields } : { yields, floorY }), startS, periodS);
}

// Ambient walkers keep to the walls, sidewalks and footpaths of each map and step aside (`along`)
// towards the wall side, by just enough that the stepped-aside walker clears a full-width car
// (half width 1.07 m) centred in the lane beside it and every solid; where they cross a lane they
// wait at its edge (`crossing`). Walkers sharing a line walk it the same way. Each segment's
// `roomM` is how far the walker's box, turned up to the walk-round's 75 degrees (0.31 m across),
// can move off the line either side over the whole segment and touch no solid (OPEN_M: at least
// that far): a walker held by a stopped learner walks round only within it, else turns back.
export const ambientSchedules: Readonly<Record<EnvironmentId, readonly AmbientActorEntry[]>> =
  Object.freeze({
    // Underground garage, open to the south (+Z): walkers along the side and back walls, crossing
    // the car's aisle (z = -1) beside its ends (the car's boxes stop 0.15 m short of them).
    garage: Object.freeze([
      walker('ped-garage-ambient', [[-13.8, 14.2], [-13.8, 0.3], [-13.8, -2.3], [-13.8, -13.8]],
        [along('left', 0.4, [0.48, 4.12]), crossing([0.48, OPEN_M]),
          along('left', 0.4, [0.48, 4.12])], 5, 30),
      ambient(car('car-garage-ambient', [[-11.1, -1], [11.1, -1]], GARAGE_CAR_MPS, turnBack),
        20, 40),
      walker('ped-garage-right', [[13.8, -13.8], [13.8, -2.3], [13.8, 0.3], [13.8, 14.2]],
        [along('left', 0.4, [0.48, 4.12]), crossing([0.48, OPEN_M]),
          along('left', 0.4, [0.48, 4.12])], 35, 60),
      walker('ped-garage-back', [[-12.5, -13.8], [12.5, -13.8]],
        [along('left', 0.4, [0.48, OPEN_M])], 40, 60),
    ]),
    // One way, towards -Z, entering and leaving past the end boundaries: a car in each lane, 6 s
    // apart, and one that leaves the right lane by the exit street, goes round the block and drives
    // out by the left lane. On the main street from z = 34 to -20 a car held by a stopped learner
    // passes it through the other lane; elsewhere it waits. Two such cars that stopped for each
    // other would stay so for good, so the loop car gives way from its line in the return street
    // until it is straight in the left lane: it holds on the line, in nobody's path. No car appears
    // while the learner is where the return street meets the main street.
    // Walkers keep to the pavements and step away from the kerb. The one at the zebra starts beside
    // the kerb, off the left pavement's line; the one round the block keeps nearer the shops than
    // the walker on the right pavement and crosses no street. The starts and periods never have
    // more than five actors on the map together in clear weather with no learner in the way.
    roadside: Object.freeze([
      ambient(car('car-roadside-left', laneRoute(oneWayStreet.leftLaneX), ROADSIDE_CAR_MPS,
        passDetour(-LANE_CHANGE_M, PASS_BETWEEN_M)), 2, 30, REJOIN_AREA),
      ambient(car('car-roadside-right', laneRoute(oneWayStreet.rightLaneX), ROADSIDE_CAR_MPS,
        passDetour(LANE_CHANGE_M, PASS_BETWEEN_M), { model: 'cuv' }), 8, 30, REJOIN_AREA),
      ambient(car('car-roadside-loop', LOOP_ROUTE.path, ROADSIDE_CAR_MPS,
        passDetour(LANE_CHANGE_M, PASS_BETWEEN_M), { giveWayM: LOOP_ROUTE.giveWayM }), 15, 90, REJOIN_AREA),
      walker('ped-roadside-left', [[-5.6, 45], [-5.6, -45]],
        [along('left', 0.5, [1.28, 0.35])], 1, 180),
      walker('ped-roadside-right', [[5.6, 33], [5.6, -33]],
        [along('right', 0.5, [0.35, 1.28])], 17, 90),
      walker('ped-roadside-zebra', [[-5, oneWayStreet.zebraZ], [7.5, oneWayStreet.zebraZ]],
        [crossing([3.58, 2.23])], 26, 60),
      walker('ped-roadside-block', [[22.45, 3], [22.85, 3], [22.85, 34.85], [6.3, 34.85],
        [6.3, -33.85], [22.85, -33.85], [22.85, -3], [22.45, -3]],
      [along('right', 0.4, [OPEN_M, OPEN_M]), along('right', 0.4, [OPEN_M, 0.53]),
        along('right', 0.4, [OPEN_M, 0.53]), along('right', 0.4, [1.05, 0.58]),
        along('right', 0.4, [OPEN_M, 0.53]), along('right', 0.4, [OPEN_M, 0.53]),
        along('right', 0.4, [OPEN_M, OPEN_M])], 58, 180),
    ]),
    // Residents beside the house fronts: northbound up lane C's east side, westbound along the
    // cross lane's north side and northbound up lane A's west side; southbound on lane A's east
    // side. Each steps to the wall (the lanes are too narrow to clear a car otherwise: a car
    // centred in a 3.2 m lane leaves 0.58 m) and crosses the lane junctions. The car crawls along
    // the cross lane's south half between the junctions (its boxes clear of lanes A and C, so it
    // never appears in front of a walker crossing there), 0.3 m clear of the walkers' line on the
    // north side: room for a walker's box turning as it steps aside.
    alley: Object.freeze([
      walker('ped-alley-ambient', [[12.83, -18.4], [12.83, -9.7], [12.83, -3.7], [10.7, -1.17],
        [-10.7, -1.17], [-12.83, -0.7], [-12.83, 5.2], [-12.83, 11.5]],
      [along('left', 0.41, [0.44, 1.38]), along('left', 0.41, [0.44, 2.1]),
        crossing([2.4, 1.48]), along('left', 0.41, [0.44, 2.1]), crossing([0.5, 3.84]),
        along('right', 0.41, [2.1, 0.44]), along('right', 0.41, [1.38, 0.44])], 5, 60),
      ambient(car('car-alley-ambient', [[-8.1, -2.53], [10.2, -2.53]], GARAGE_CAR_MPS, turnBack),
        20, 40),
      walker('ped-alley-deadend', [[-12.83, -8.4], [-12.83, -3.7], [-12.83, -0.7], [-12.83, 5.2],
        [-12.83, 11.5]],
      [along('right', 0.41, [2.1, 0.44]), crossing([2.1, 1.84]),
        along('right', 0.41, [2.1, 0.44]), along('right', 0.41, [1.38, 0.44])], 30, 40),
      walker('ped-alley-east', [[-11.17, 5], [-11.17, -0.7], [-11.17, -5.1], [-11.17, -8.4]],
        [along('right', 0.41, [2.1, 0.44]), crossing([2.1, 0.44]),
          along('right', 0.41, [2.1, 0.44])], 50, 60),
    ]),
    // Traffic on the right, both cars entering at the map edge. The +X car edges out to z = 0.08
    // past the parked row (x = -11.5..16.3), its mirror housings 4 cm off the parked cars, and the
    // -X car keeps to z = -1.79. With true box widths (mirrors included) the two no longer fit side by side
    // there: from x = -19 to x = 24, where its yawed box clears the -X car's lane, the +X car
    // gives way (`giveWayM`), waiting short of the stretch while the -X car is in it or would reach
    // it before the +X car has crossed. The -X car waits short of its own stretch only while the
    // +X car is in the pinch (`giveWayCurrentOnly`: a learner held the +X car there, past its
    // give-way point), so the two never wait for each other. While the learner sits at the spawn
    // the +X car waits off the map edge (its start is not clear). Pedestrians cross at the zebra
    // (x = 20) and mid-block (x = -14); walkers keep to the sidewalks (|z| = 5.8), clear of the
    // bikes, and step aside towards the shop fronts.
    'two-way': Object.freeze([
      ambient(car('car-two-way-east', EAST_PATH, ROADSIDE_CAR_MPS, turnBack,
        { giveWayM: pathDistanceBetweenX(EAST_PATH, -19, 24) }), 2, 30),
      ambient(car('car-two-way-west', WEST_PATH, ROADSIDE_CAR_MPS, turnBack, {
        model: 'cuv', giveWayM: pathDistanceBetweenX(WEST_PATH, 23.5, -18.3), giveWayCurrentOnly: true,
      }), 17, 30),
      walker('ped-two-way-midblock', [[-14, -5.2], [-14, 5.2]], [crossing([2.18, OPEN_M])], 4,
        40),
      walker('ped-two-way-zebra', [[20, 5.2], [20, -5.2]], [crossing([3.38, 3.92])], 12, 40),
      walker('ped-two-way-walk-north', [[24, 5.74], [23.6, 5.74], [-2.9, 5.74], [-6.6, 5.74]],
        [along('left', 0.4, [0.44, 0.02]), along('left', 0.4, [0.44, 2.44]),
          along('left', 0.4, [0.44, 0.02])], 22, 60),
      walker('ped-two-way-walk-south', [[-26, -5.74], [-21.7, -5.74], [-19.5, -5.74], [4, -5.74]],
        [along('left', 0.4, [0.44, OPEN_M]), along('left', 0.4, [0.44, 0.02]),
          along('left', 0.4, [0.44, OPEN_M])], 50, 60),
    ]),
    // Traffic on the right: one slow car heading -X on the far half of the road (z = -1.25),
    // entering at the east edge so it never waits behind the learner at the spawn. Walkers keep
    // right on the footpath (x = 6 +/- 0.8) from hedge gap to hedge gap, crossing the road there.
    park: Object.freeze([
      ambient(car('car-park-ambient', [[29.5, -1.25], [-29.5, -1.25]], GARAGE_CAR_MPS, turnBack),
        6, 40),
      walker('ped-park-footpath', [[6.24, 19.2], [6.24, 2.8], [6.24, -2.8], [6.24, -19.2]],
        [along('right', 0.4, [0.92, 0.44]), crossing([OPEN_M, OPEN_M]),
          along('right', 0.4, [0.92, 0.44])], 3, 45),
      walker('ped-park-northbound', [[5.7, -19.2], [5.7, -2.8], [5.7, 2.8], [5.7, 19.2]],
        [along('left', 0.4, [0.98, 0.38]), crossing([OPEN_M, 4.48]),
          along('left', 0.4, [0.98, 0.38])], 20, 60),
      walker('ped-park-stroller', [[6.24, 19.2], [6.24, 2.8], [6.24, -2.8], [6.24, -19.2]],
        [along('right', 0.4, [0.92, 0.44]), crossing([OPEN_M, OPEN_M]),
          along('right', 0.4, [0.92, 0.44])], 33, 90),
    ]),
    // Multi-storey car park, one walker per deck (none uses a ramp): on L0 from the stair core's
    // door, past the motorbikes, down the west bays towards the parked car; on L1 south along
    // aisle B's east edge, stepping into the bay fronts; on the roof (L2) north along aisle A's
    // east edge, stepping into the island's bay fronts.
    carpark: Object.freeze([
      walker('ped-carpark-l0', [[-9.4, -15.6], [-9.4, -1.6]],
        [along('left', 1, [OPEN_M, 0.18])], 8, 40),
      walker('ped-carpark-l1', [[11.3, 16.5], [11.3, -16.5]],
        [along('right', 0.4, [OPEN_M, 0.62])], 20, 50, 2.8),
      walker('ped-carpark-roof', [[-4, -16.5], [-4, 16.5]],
        [along('left', 0.4, [OPEN_M, OPEN_M])], 2, 45, 5.6),
    ]),
  });

export function scheduleForMode(
  mode:
    | { readonly kind: 'lesson'; readonly scenario: ScenarioDefinition }
    | {
      readonly kind: 'sandbox';
      readonly environmentId: EnvironmentId;
      readonly worldElements?: WorldElements;
    },
): { readonly schedule: ActorSchedule; readonly rules: ActorRules } {
  if (mode.kind === 'lesson') {
    return {
      schedule: { kind: 'lesson', entries: mode.scenario.actors },
      rules: rulesForScenario(mode.scenario),
    };
  }
  return {
    schedule: {
      kind: 'ambient',
      entries: filterAmbient(ambientSchedules[mode.environmentId],
        mode.worldElements ?? DEFAULT_WORLD_ELEMENTS),
    },
    rules: 'realistic',
  };
}

/** The car models a schedule's car actors use, each once, in entry order. */
export function npcCarModels(schedule: ActorSchedule): readonly VehicleId[] {
  const models: VehicleId[] = [];
  for (const { actor } of schedule.entries) {
    const model = actor.model ?? 'sedan';
    if (actor.kind === 'car' && !models.includes(model)) models.push(model);
  }
  return models;
}

export { offset as offsetDetour, turnBack as turnBackDetour };
