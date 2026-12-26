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
import { alleyDoors } from './maps/alley';
import { basement, basementCrossings, basementDoors, basementFloor } from './maps/basement';
import {
  CARPARK_FLOORS_Y, carparkCoreDoors, carparkCrossings, carparkDownRamps, carparkRamps, carparkStreet,
} from './maps/carpark';
import { oneWayStreet } from './maps/oneWay';
import { parkBend, parkFootpath, parkRoad, parkThicketPath } from './maps/park';
import { twoWayDoors } from './maps/twoWay';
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
    readonly pathY?: readonly number[];
    readonly circuit?: true;
    readonly model?: VehicleId;
    readonly giveWayM?: readonly [fromM: number, toM: number];
    readonly giveWayCurrentOnly?: boolean;
    readonly furtherGiveWays?: ActorDefinition['furtherGiveWays'];
    readonly giveWayToLearner?: boolean;
    readonly learnerRoute?: ActorDefinition['learnerRoute'];
    readonly giveWayPastLearner?: true;
  } = {},
): ActorDefinition {
  const { floorY, floor, pathY, circuit, model = 'sedan', giveWayM, giveWayCurrentOnly, furtherGiveWays,
    giveWayToLearner, learnerRoute, giveWayPastLearner } = options;
  return {
    id, kind: 'car', halfExtentsM: NPC_CAR_HALF_EXTENTS_M[model], path, cruiseMps, detour, model,
    ...(floorY === undefined ? {} : { floorY }),
    ...(floor === undefined ? {} : { floor }),
    ...(pathY === undefined ? {} : { pathY }),
    ...(circuit === undefined ? {} : { circuit }),
    ...(giveWayM === undefined ? {} : { giveWayM }),
    ...(giveWayCurrentOnly === undefined ? {} : { giveWayCurrentOnly }),
    ...(furtherGiveWays === undefined ? {} : { furtherGiveWays }),
    ...(giveWayToLearner === undefined ? {} : { giveWayToLearner }),
    ...(learnerRoute === undefined ? {} : { learnerRoute }),
    ...(giveWayPastLearner === undefined ? {} : { giveWayPastLearner }),
  };
}

const turnBack: ActorDetour = { kind: 'turn-back' };
/** Held again on the way back, turn round again: gone only at an end of the route, never in the open. */
export const turnRoundDetour: ActorDetour = { kind: 'turn-back', heldAgain: 'turn-round' };
/** Room (left, right of travel) a walker has off its line, clear of every solid. */
type Room = readonly [left: number, right: number];
/** Clear for at least this far: wider than any walk-round round a learner car. */
const OPEN_M = 4.5;
const along = (side: 'left' | 'right', lateralM: number, roomM: Room): PedestrianYield =>
  ({ kind: 'along', side, lateralM, roomM });
const crossing = (roomM: Room): PedestrianYield => ({ kind: 'crossing', roomM });
const offset = (lateralM: number): ActorDetour => ({ kind: 'offset', lateralM });
export const waitDetour: ActorDetour = { kind: 'wait' };
export const waitOrReverseDetour: ActorDetour = { kind: 'wait', headOn: 'reverse' };
export const passDetour = (lateralM: number, betweenM: readonly [number, number]): ActorDetour =>
  ({ kind: 'pass', lateralM, betweenM });

function ambient(actor: ActorDefinition, startS: number, periodS: number,
  startClearOf?: OrientedRegion): AmbientActorEntry {
  return { actor, startS, periodS, ...(startClearOf === undefined ? {} : { startClearOf }) };
}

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

/** A quarter turn to the right about (cx, cz), from facing fromYawRad, in 15 degree steps by default. */
function rightTurn(cx: number, cz: number, fromYawRad: number, radiusM = LOOP_CORNER_M, steps = 6): readonly GroundPoint[] {
  return Array.from({ length: steps + 1 }, (_, i): GroundPoint => {
    const yawRad = fromYawRad - i * Math.PI / 2 / steps;
    // The car is to the left of the centre it turns about.
    return [cx - radiusM * Math.cos(yawRad), cz + radiusM * Math.sin(yawRad)];
  });
}

/** A quarter turn to the left, about a centre to the left of the car, in 2.5 degree steps. */
function leftTurn(cx: number, cz: number, fromYawRad: number, radiusM: number): readonly GroundPoint[] {
  return Array.from({ length: 37 }, (_, i): GroundPoint => {
    const yawRad = fromYawRad + i * Math.PI / 72;
    return [cx + radiusM * Math.cos(yawRad), cz - radiusM * Math.sin(yawRad)];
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

/** Turning radius of the basement cars' corners. */
const GARAGE_CORNER_M = 5;
/** Quarter turns to the right at each of these corners of the driving lines, from facing fromYawRad. */
const rightCorners = (fromYawRad: number, corners: readonly GroundPoint[]): readonly GroundPoint[] =>
  corners.flatMap(([x, z], i) => {
    const yawRad = fromYawRad - i * Math.PI / 2;
    const cos = Math.cos(yawRad), sin = Math.sin(yawRad);
    return rightTurn(x + GARAGE_CORNER_M * (cos + sin), z + GARAGE_CORNER_M * (cos - sin), yawRad,
      GARAGE_CORNER_M);
  });

type GarageRoute = Pick<ActorDefinition, 'path' | 'giveWayM' | 'furtherGiveWays' | 'giveWayToLearner'>;

/**
 * The basement's three routes, clockwise from the street and back to it: once round the floor by the
 * north aisle, straight through by the south aisle, and once round by the cross aisle. The two that go
 * round join the south aisle from the east aisle, where cars from the ramp down come across: they give
 * way there until they have turned in, and to a learner on the lane they join as well.
 */
const [GARAGE_LONG, GARAGE_SHORT, GARAGE_CROSS] = ((): readonly [GarageRoute, GarageRoute, GarageRoute] => {
  const { upLineX, downLineX, westLineX, eastLineX, northLineZ, crossLineZ, southLineZ, streetLineZ } = basement;
  /** Behind the street front, between the gateways: no car is seen to appear or vanish. */
  const endX = 5.5;
  const arrive: readonly GroundPoint[] = [[endX, streetLineZ],
    ...rightCorners(-Math.PI / 2, [[downLineX, streetLineZ], [downLineX, southLineZ]])];
  const leave: readonly GroundPoint[] = [
    ...rightCorners(Math.PI / 2, [[upLineX, southLineZ], [upLineX, streetLineZ]]), [-endX, streetLineZ]];
  /** Up the west aisle and into the aisle at z. */
  const toEastward = (z: number): readonly GroundPoint[] =>
    [...arrive, ...rightCorners(Math.PI / 2, [[westLineX, southLineZ], [westLineX, z]])];
  const joinSouth = rightCorners(-Math.PI, [[eastLineX, southLineZ]]);

  const longToCorner: readonly GroundPoint[] = [...toEastward(northLineZ),
    ...rightCorners(-Math.PI / 2, [[eastLineX, northLineZ]]), joinSouth[0]!];
  const longToSouth = [...longToCorner, ...joinSouth.slice(1)];
  /**
   * Waiting here, just into the corner, the car's front is not yet in the south aisle's traffic, and
   * past here it is: a car held just past its line is seen by those that keep the junction clear.
   */
  const JOIN_LINE_M = 1.4;

  /** In the cross aisle, far enough back that walkers may cross in front of a car waiting here. */
  const crossToLine: readonly GroundPoint[] = [...toEastward(crossLineZ), [2.5, crossLineZ]];
  const crossToCorner = [...crossToLine, ...rightCorners(-Math.PI / 2, [[eastLineX, crossLineZ]])];
  const crossToSouth = [...crossToCorner, ...joinSouth];
  /**
   * Coming from the ramp down, every car waits here while another is in the junction, short of where
   * that one's tail swings through. Drawn up any closer, it would hold the other for good.
   */
  const keepClear = { currentOnly: true, stretchM: [pathLengthM([...arrive, [15.9, southLineZ]]),
    pathLengthM([...arrive, [eastLineX - GARAGE_CORNER_M, southLineZ]])] } as const;
  return [
    { path: [...longToSouth, ...leave], furtherGiveWays: [keepClear], giveWayToLearner: true,
      giveWayM: [pathLengthM(longToCorner) + JOIN_LINE_M, pathLengthM(longToSouth)] },
    { path: [...arrive, ...leave], furtherGiveWays: [keepClear] },
    // One stretch for both of its junctions: the east aisle's traffic, then the south aisle's. Held
    // on the way to the second, it looks again there.
    { path: [...crossToSouth, ...leave], giveWayToLearner: true,
      giveWayM: [pathLengthM(crossToLine), pathLengthM(crossToSouth)],
      furtherGiveWays: [keepClear, { currentOnly: false, stretchM: [
        pathLengthM([...crossToCorner, joinSouth[0]!]) + JOIN_LINE_M, pathLengthM(crossToSouth)] }] },
  ];
})();

/** The gateway in and the head of the ramp down: no car sets off while the learner stands there. */
const RAMP_IN_AREA: OrientedRegion = (() => {
  const x = [basement.frontX[1], basement.downLaneX[1]] as const, z = [basement.endZ, -20] as const;
  return {
    centerM: [middle(x), basement.topY, middle(z)], halfWidthM: (x[1] - x[0]) / 2,
    halfLengthM: (z[1] - z[0]) / 2, headingRad: 0,
  };
})();

function garageCar(id: string, { path, ...giveWays }: GarageRoute, startS: number, periodS: number,
  model: VehicleId = 'sedan'): AmbientActorEntry {
  return ambient(car(id, path, GARAGE_CAR_MPS, waitDetour, {
    floor: basementFloor, model, ...giveWays,
  }), startS, periodS, RAMP_IN_AREA);
}

/** The walkers' line along the service rooms, between them and the south aisle's cars. */
const WALL_LINE_Z = 19.6;
const { south: { x: southX }, cross: { x: innerX } } = basementCrossings;
const doorOf = (id: string) => basementDoors.find((door) => door.id === id)!;
/** Just outside a door, asideM to +X of its middle. */
const doorStep = (id: string, asideM = 0): GroundPoint => {
  const { x, z, facing } = doorOf(id);
  return [x + asideM, z + facing * 0.4];
};
const [bikesX, lobbyX, stairsX, northX] = ['bikes', 'lobby', 'stairs', 'north']
  .map((id) => doorOf(id).x) as [number, number, number, number];
/** Walkers use the lobby door side by side, this far apart: nobody meets one coming the other way. */
const LOBBY_LANE_M = 0.6;
/** Crossing an aisle: no walking round a stopped learner among the cars; back to the door instead. */
const IN_LANE = crossing([0, 0]);
/** The walkers' line past the middle bays and the lesson pillars. */
const BAYS_LINE_X = 10.1;
/** Beside the middle bays and the lesson pillars, with the east aisle's cars on the right. */
const BESIDE_BAYS = along('left', 0.4, [0.44, 1.1]);

/**
 * The alley's car, the way the learner drives: out of the side lane, through the gateway into lane A's
 * end, round corner 1 into the cross lane, down lane C and out by its far end. It turns into the cross
 * lane close to the south side, so that its front stays clear of the walkers by the north wall, and
 * drifts to the right along it (0.75 m over 17 m) to have room for corner 2, but not so far that it
 * swings into a learner parked in the bay.
 */
const ALLEY_ROUTE = (() => {
  const laneEndX = -11.93, crossLaneZ = -2.65, laneCX = 12.35;
  const cornerM = 4, corner2M = 3.3, exitM = 3.6;
  const fromStart: readonly GroundPoint[] = [[0, -16], ...leftTurn(laneEndX + cornerM, -16 + cornerM, Math.PI / 2, cornerM)];
  /** Held here the car's nose is 2 m out of the gateway, short of a learner's way round the corner. */
  const line: GroundPoint = [laneEndX, -9.5];
  const toCrossLane = [...fromStart, line,
    ...leftTurn(laneEndX + cornerM, crossLaneZ - cornerM, Math.PI, cornerM)];
  return {
    path: [...toCrossLane,
      ...leftTurn(laneCX - corner2M, -1.9 - corner2M, -Math.PI / 2, corner2M),
      ...leftTurn(laneCX - exitM, -21.5, 0, exitM), [-1, -21.5 - exitM] as const],
    giveWayM: [pathLengthM([...fromStart, line]), pathLengthM(toCrossLane)] as const,
  };
})();

/** Just outside a door. */
const outside = ({ at: [x, z], facing: [dx, dz] }:
  { readonly at: GroundPoint; readonly facing: GroundPoint }): GroundPoint => [x + dx * 0.4, z + dz * 0.4];
/** Just outside one of the alley's doors. */
const alleyDoorStep = (id: keyof typeof alleyDoors) => outside(alleyDoors[id]);
/** Just outside one of the two-way street's doors. */
const twoWayDoorStep = (id: keyof typeof twoWayDoors) => outside(twoWayDoors[id]);

/** The walkers' line close by the houses north of the cross lane. */
const NORTH_WALL_Z = -0.75;

/**
 * The two-way street's cars, each out of one cross street and into the other, turning right at both
 * junctions: they start and end out of sight behind the corner houses. The +X car moves out past the
 * parked row, to where it clears a learner anywhere inside a painted gap (their edge is z = 0.58) by
 * 0.15 m. It does not fit beside the -X car there, so it gives way over that stretch (see `giveWayM`).
 */
const [EAST_PATH, WEST_PATH] = (() => {
  /** On the right in both directions: from the south on the west cross street, from the north on the east one. */
  const crossX = 35.5, endZ = 23.5;
  const eastZ = 1.5, westZ = -1.79;
  /** Just outside the boundaries the cars are straight on the road. */
  const cornerX = crossX - LOOP_CORNER_M;
  const east: readonly GroundPoint[] = [
    [-crossX, endZ], ...rightTurn(-cornerX, eastZ + LOOP_CORNER_M, 0),
    [-20.11, eastZ], [-18.9, 1.15], [-17.2, 0.65], [-14.9, 0.1], [-12.2, -0.4], [-9.5, -0.63],
    [15.4, -0.63], [17.9, -0.4], [20.4, 0.1], [22.5, 0.65], [24, 1.12], [25.2, eastZ],
    ...rightTurn(cornerX, eastZ + LOOP_CORNER_M, -Math.PI / 2), [crossX, endZ],
  ];
  const west: readonly GroundPoint[] = [
    [crossX, -endZ], ...rightTurn(cornerX, westZ - LOOP_CORNER_M, Math.PI),
    ...rightTurn(-cornerX, westZ - LOOP_CORNER_M, Math.PI / 2), [-crossX, -endZ],
  ];
  return [east, west];
})();
/** The +X car gives way over this stretch, waiting well clear of the -X car's lane. */
const EAST_ROW_M = pathDistanceBetweenX(EAST_PATH, -19, 24);
/**
 * Where along its path the +X car, moving out, first touches the -X car's lane. Held by a learner
 * past its line but short of this, it is in nobody's way, so the -X car goes on past it: it gives way
 * here once more. From here on the -X car sees it in its lane, and waits.
 */
const EAST_TOUCH_M = (() => {
  const [halfWidthM, , halfLengthM] = NPC_CAR_HALF_EXTENTS_M.sedan;
  const laneEdgeZ = WEST_PATH.find(([x, z], i) => WEST_PATH[i + 1]?.[1] === z && x > 0)![1] + NPC_CAR_HALF_EXTENTS_M.cuv[0];
  let travelledM = 0;
  for (let i = 1; i < EAST_PATH.length; i += 1) {
    const [[x0, z0], [x1, z1]] = [EAST_PATH[i - 1]!, EAST_PATH[i]!];
    const lengthM = Math.hypot(x1 - x0, z1 - z0);
    const [dirX, dirZ] = [(x1 - x0) / lengthM, (z1 - z0) / lengthM];
    /** Its front left corner starts the segment this far from the lane. */
    const awayM = z0 + dirZ * halfLengthM - dirX * halfWidthM - laneEdgeZ;
    if (awayM + dirZ * lengthM <= 0) return travelledM + Math.max(0, awayM / -dirZ);
    travelledM += lengthM;
  }
  throw new Error('The +X car never moves out into the other lane');
})();
/** The -X car's box can meet the +X car's over this stretch: it waits short of it while that is there. */
const WEST_ROW_M = pathDistanceBetweenX(WEST_PATH, 24.2, -18.8);
/**
 * It waits further back for a learner beside the row or on the way into it, who comes out along the
 * centre line as far as x = 19.5 (the map's `route`) and must not meet its nose there. It waits too for
 * one stopped past the row behind whom it would stand in the +X car's way (tail east of x = -22.2).
 */
const WEST_LEARNER_M = pathDistanceBetweenX(WEST_PATH, 27, -20);
/**
 * The +X car passes a learner parked in a gap of the row, but not one on the road, or sticking out of
 * a gap or moving in or out: stopped behind that one anywhere up to the road's end it would stand in
 * the -X car's way. So it goes in only when the learner is out of its way as far as that, and waits
 * far enough back that walkers still cross in front of it at x = -14.
 */
const EAST_LEARNER_M = pathDistanceBetweenX(EAST_PATH, -20.5, 29.5);
/** The start of the +X lane: no car sets off behind a learner still there. */
const TWO_WAY_START_AREA: OrientedRegion = {
  centerM: [-23.5, 0, 1.5], halfWidthM: 5.5, halfLengthM: 1.5, headingRad: 0,
};

/**
 * The park's cars, along the road from one hidden end to the other: the +X car on the inside of both
 * bends, the -X car on the outside. That one turns a little later and tighter than the road, to keep its
 * middle clear of the other car's swinging corners.
 */
const [PARK_EAST_PATH, PARK_WEST_PATH] = (() => {
  const { x, z, radiusM } = parkBend;
  const { laneZ } = parkRoad;
  /** The box ends 0.2 m inside the ground. */
  const endZ = 23.5;
  const insideM = radiusM - laneZ, outsideM = radiusM + laneZ - 0.5;
  const east: readonly GroundPoint[] = [
    [-x - insideM, endZ], ...rightTurn(-x, z, 0, insideM, 36), ...rightTurn(x, z, -Math.PI / 2, insideM, 36), [x + insideM, endZ],
  ];
  const outX = x + 0.5, outZ = z - 0.5;
  const west: readonly GroundPoint[] = [
    [outX + outsideM, endZ], ...leftTurn(outX, outZ, 0, outsideM), ...leftTurn(-outX, outZ, Math.PI / 2, outsideM),
    [-outX - outsideM, endZ],
  ];
  return [east, west];
})();
/** The start of the park's +X lane: no car sets off behind a learner still there. */
const PARK_START_AREA: OrientedRegion = {
  centerM: [-23.5, 0, 1.25], halfWidthM: 5.5, halfLengthM: 1.25, headingRad: 0,
};
/**
 * The walkers' lines on the footpath, going -Z and +Z: keeping right, and far enough apart that two
 * passing each other do not touch, even while both turn to step aside.
 */
const PARK_DOWN_X = 6.34, PARK_UP_X = 5.66;
/**
 * Over the park by the footpath, from a nook behind one hedge to one behind the other. Those going -Z
 * use the nooks on the +X side and those going +Z the others, so that they never cross.
 */
const parkWalk = (lineX: number, fromZ: 1 | -1): readonly GroundPoint[] => {
  const nookX = parkFootpath.x + Math.sign(lineX - parkFootpath.x) * parkThicketPath.nookX;
  /** From the nook to the road, in line with the footpath from |z| = `lineZ` on. */
  const side = (sign: number, lineZ: number): readonly GroundPoint[] => [[nookX, sign * parkThicketPath.nookZ],
    [nookX, sign * parkThicketPath.z], [lineX, sign * parkThicketPath.z], [lineX, sign * lineZ], [lineX, sign * 2.8]];
  return [...side(fromZ, 18), ...[...side(-fromZ, 10.5)].reverse()];
};
/**
 * Both ways they step aside to the right, away from those coming the other way, and only where
 * they are back in line (8 m on) before the next hedge gap, which has no room to.
 */
const parkWalkYields = (crossingRoom: Room): readonly PedestrianYield[] => {
  const onGrass = along('right', 0.4, [1.62, 0.94]);
  return [IN_LANE, IN_LANE, IN_LANE, onGrass, crossing(crossingRoom), onGrass, IN_LANE, IN_LANE, IN_LANE];
};
const PARK_DOWN_YIELDS = parkWalkYields([OPEN_M, OPEN_M]);
const PARK_UP_YIELDS = parkWalkYields([OPEN_M, 4.44]);

/** A corner of a car park route: x, z, the height of the deck there and the radius of the turn (0: none). */
type DeckCorner = readonly [x: number, z: number, y: number, radiusM: number];

/** The route by way of these corners, each rounded off in steps of 5 degrees or less. */
function roundedRoute(corners: readonly DeckCorner[]): Required<Pick<ActorDefinition, 'path' | 'pathY'>> {
  const path: GroundPoint[] = [], pathY: number[] = [];
  corners.forEach(([x, z, y, radiusM], i) => {
    if (radiusM === 0) {
      path.push([x, z]);
      pathY.push(y);
      return;
    }
    const [[fromX, fromZ], [toX, toZ]] = [corners[i - 1]!, corners[i + 1]!];
    const fromYawRad = Math.atan2(fromX - x, fromZ - z), toYawRad = Math.atan2(x - toX, z - toZ);
    /** Left is positive. */
    const turnRad = Math.atan2(Math.sin(toYawRad - fromYawRad), Math.cos(toYawRad - fromYawRad));
    const side = Math.sign(turnRad);
    const beforeM = radiusM * Math.tan(Math.abs(turnRad) / 2);
    const centerX = x + Math.sin(fromYawRad) * beforeM - Math.cos(fromYawRad) * radiusM * side;
    const centerZ = z + Math.cos(fromYawRad) * beforeM + Math.sin(fromYawRad) * radiusM * side;
    const steps = Math.ceil(Math.abs(turnRad) / (Math.PI / 36));
    for (let k = 0; k <= steps; k += 1) {
      const yawRad = fromYawRad + turnRad * k / steps;
      path.push([centerX + Math.cos(yawRad) * radiusM * side, centerZ - Math.sin(yawRad) * radiusM * side]);
      pathY.push(y);
    }
  });
  return { path, pathY };
}

/** How far along a car park route it comes nearest to a place on the deck at y. */
function routeDistanceTo({ path, pathY }: ReturnType<typeof roundedRoute>,
  [x, z, y]: readonly [number, number, number]): number {
  let travelledM = 0, nearestM = Infinity, foundM = 0;
  for (let i = 1; i < path.length; i += 1) {
    const [[x0, z0], [x1, z1]] = [path[i - 1]!, path[i]!];
    const lengthM = Math.hypot(x1 - x0, z1 - z0);
    const alongM = Math.min(lengthM, Math.max(0, ((x - x0) * (x1 - x0) + (z - z0) * (z1 - z0)) / lengthM));
    const awayM = Math.hypot(x0 + (x1 - x0) * alongM / lengthM - x, z0 + (z1 - z0) * alongM / lengthM - z);
    if (pathY[i - 1] === y && pathY[i] === y && awayM < nearestM) {
      nearestM = awayM;
      foundM = travelledM + alongM;
    }
    travelledM += lengthM;
  }
  return foundM;
}

/**
 * The car park's two cars. The tour comes in from the street, goes up the west ramps to the roof and down
 * the east ones, and leaves again; the other circles L1, down aisle A and up aisle B. Each corner lies
 * where its own car, mirrors included, clears everything by 0.37 m or more (0.34 m under the building): the lines are not shared.
 */
const [CARPARK_TOUR, CARPARK_CIRCUIT] = (() => {
  const [l0, l1, l2] = CARPARK_FLOORS_Y;
  const { footZ, headZ } = carparkRamps;
  const { hiddenX } = carparkStreet;
  /** From aisle A into the south aisle and up the west ramp from the deck at y; then east and down aisle A. */
  const up = (y: number, aboveY: number): readonly DeckCorner[] => [
    [-5.45, 19.65, y, 4.35], [-14.85, 19.75, y, 4.85], [-15.7, footZ, y, 0], [-15.7, headZ, aboveY, 0],
    [-15.7, -19.3, aboveY, 4.3], [-5.5, -20.3, aboveY, 4.9]];
  /** From aisle B into the north aisle and down the east ramp to the deck at y. */
  const down = (aboveY: number, y: number): readonly DeckCorner[] => [
    [9.35, -19.4, aboveY, 4.4], [20.5, -20.05, aboveY, 4.55],
    [20.3, carparkDownRamps.headZ, aboveY, 0], [20.05, carparkDownRamps.footZ, y, 0]];
  const tour = roundedRoute([
    [hiddenX, 28.5, l0, 0], [9.5, 27.65, l0, 4.4], [10.15, -19.6, l0, 4.35], [-6.2, -19.8, l0, 4.35],
    ...up(l0, l1), ...up(l1, l2), [-5.9, 19.4, l2, 4.3], [9.7, 19.4, l2, 4.3],
    ...down(l2, l1), [20.65, 19.75, l1, 4.3], [9.2, 19.7, l1, 4.65], ...down(l1, l0),
    [20.5, 26.65, l0, 4.3], [hiddenX, 25.5, l0, 0]]);
  const circuit = roundedRoute([[-6.275, 0, l1, 0], [-6.3, 19.65, l1, 4.25], [10, 19.7, l1, 4.3],
    [10.15, -19.7, l1, 4.45], [-6.25, -19.6, l1, 4.2], [-6.275, 0, l1, 0]]);
  const stretch = (route: typeof tour, from: readonly [number, number, number], to: readonly [number, number, number]) =>
    [routeDistanceTo(route, from), routeDistanceTo(route, to)] as const;
  /** Straight in aisle A or B, its tail out of the junction. */
  const inA = [-6, -13, l1] as const, inB = [9.7, 13, l1] as const;
  const headOfA = (y: number) => stretch(tour, [-10.9, -19.7, y], [-6, -13, y]);
  const footOfB = stretch(tour, [14.8, 19.7, l1], inB);
  /** The learner's way off the last ramp and round to aisle B, where the tour's own goes out. */
  const fromRamp = roundedRoute([[20.05, headZ, l1, 0], [20.05, footZ, l0, 0], [20.65, 19.75, l0, 4.3],
    [9.2, 19.7, l0, 4.65], [9.35, -10, l0, 0]]);
  return [
    car('car-carpark-tour', tour.path, GARAGE_CAR_MPS, waitDetour, {
      pathY: tour.pathY,
      // At the line its nose is in the gateway, short of where a learner turns into aisle B.
      giveWayM: stretch(tour, [9.6, 24.4, l0], [9.8, 14, l0]), giveWayToLearner: true, learnerRoute: fromRamp,
      // Where the ramps come in it lets out the L1 car only when that is already there, but waits for
      // a learner on the way round the deck: once both had turned in, neither could go on.
      furtherGiveWays: [{ stretchM: headOfA(l1), currentOnly: true }, { stretchM: footOfB, currentOnly: true },
        ...[headOfA(l1), footOfB, headOfA(l2)].map((stretchM) =>
          ({ stretchM, currentOnly: false, learnerOnly: true as const }))],
    }),
    car('car-carpark-l1', circuit.path, GARAGE_CAR_MPS, waitDetour, {
      pathY: circuit.pathY, circuit: true, model: 'cuv', giveWayToLearner: true,
      // The tour may queue behind a learner who stands there to let this car by.
      giveWayPastLearner: true,
      giveWayM: stretch(circuit, [-0.9, -19.7, l1], inA),
      furtherGiveWays: [{ stretchM: stretch(circuit, [4.6, 19.7, l1], inB), currentOnly: false }],
    }),
  ] as const;
})();

/** The way in from the street, up to aisle B's first bays: no car comes while the learner is in it. */
const CARPARK_IN_AREA: OrientedRegion = {
  centerM: [9.7, CARPARK_FLOORS_Y[0], 17.875], halfWidthM: 2.2, halfLengthM: 3.875, headingRad: 0,
};

/** An ambient walker: the yield rule for each path segment, its first start and its period. */
function walker(id: string, path: readonly GroundPoint[], yields: readonly PedestrianYield[],
  startS: number, periodS: number, floorY?: number): AmbientActorEntry {
  return ambient(pedestrian(id, path, turnBack,
    floorY === undefined ? { yields } : { yields, floorY }), startS, periodS);
}

/** A `walker` who leaves only by its door or gap, at either end of its path (`turnRoundDetour`). */
function doorWalker(id: string, path: readonly GroundPoint[], yields: readonly PedestrianYield[],
  startS: number, periodS: number, floorY?: number): AmbientActorEntry {
  return ambient(pedestrian(id, path, turnRoundDetour,
    floorY === undefined ? { yields } : { yields, floorY }), startS, periodS);
}

/**
 * A walk round aisle A's north half on one of the car park's decks: out by the core's south door, over the
 * first crossing, along the parked cars across the aisle, back over the second crossing, along those on
 * this side, and in by the other door. Along the aisle they step 0.4 m in over the bays' front line for a
 * learner: no parked car stands in the bays they pass.
 */
function carparkWalker(id: string, y: number, startS: number, periodS: number): AmbientActorEntry {
  const [firstZ, secondZ] = carparkCrossings.filter((crossing) => crossing.y === y).map(({ z }) => z) as [number, number];
  const [westX, eastX] = [carparkCrossings[0]!.x[0] + 0.25, carparkCrossings[0]!.x[1] - 0.25];
  const stepX = carparkCoreDoors.x + 0.5;
  const [inZ, outZ] = carparkCoreDoors.z;
  const beside = along('left', 0.4, [0.4, 0.4]);
  /** Out from the core's face, for one still stepped aside on the way back to the door. */
  const [clearX, clearZ] = [stepX + 0.6, inZ + 1.9];
  return doorWalker(id, [[stepX, outZ], [clearX, clearZ], [westX, firstZ], [eastX, firstZ], [eastX, secondZ],
    [westX, secondZ], [westX, firstZ], [clearX, clearZ], [stepX, inZ]],
  [IN_LANE, IN_LANE, IN_LANE, beside, IN_LANE, beside, IN_LANE, IN_LANE], startS, periodS,
  y === CARPARK_FLOORS_Y[0] ? undefined : y);
}

// Ambient walkers keep to the walls, sidewalks and footpaths of each map and step aside (`along`)
// towards the wall side, by just enough that the stepped-aside walker clears a full-width car
// (half width 1.07 m) centred in the lane beside it and every solid; where they cross a lane, or walk
// along one with no such room beside them, they stop where they are for a car coming (`crossing`).
// Walkers sharing a line walk it the same way. Each segment's `roomM` is how far the walker's box, turned up to the
// walk-round's 75 degrees (0.31 m across), can move off the line either side over the whole segment and touch no solid (OPEN_M: at least
// that far): a walker held by a stopped learner walks round only within it, else turns back.
export const ambientSchedules: Readonly<Record<EnvironmentId, readonly AmbientActorEntry[]>> =
  Object.freeze({
    // Basement car park: cars come from the street by the ramp down, go round the floor by the north
    // aisle, straight through or round by the cross aisle, and leave by the ramp up. Only the learner
    // drives the top lane. Held cars wait: there is no room to pass, and turning back would be against
    // the one-way traffic. Walkers go from door to door, along the service rooms' wall (z = 19.6) or
    // beside the middle bays, and cross aisles only at `basementCrossings`; walkers going opposite
    // ways never share a line. Here `roomM` also ends at the cars' lanes, where a walker rounding a
    // learner would step out in front of them. The starts and periods never have more than five
    // actors out together, or a start waiting for the cap, while no learner is in the way.
    garage: Object.freeze([
      garageCar('car-garage-long', GARAGE_LONG, 3, 180),
      garageCar('car-garage-short', GARAGE_SHORT, 50, 90, 'cuv'),
      garageCar('car-garage-cross', GARAGE_CROSS, 95, 180),
      walker('ped-garage-bikes', [doorStep('lobby', -LOBBY_LANE_M), [lobbyX - LOBBY_LANE_M, WALL_LINE_Z],
        [bikesX + 8, WALL_LINE_Z], [bikesX, WALL_LINE_Z], doorStep('bikes')],
      [crossing([OPEN_M, 0.6]), along('left', 0.4, [0.44, 1]), crossing([0.44, 1]), crossing([0.39, 0.39])],
      6, 90),
      // Past the lesson pillars at x = 9 on the east aisle's side, and between them and the bays to cross.
      walker('ped-garage-north', [doorStep('lobby'), [southX, 13.7], [BAYS_LINE_X, 10.5],
        [BAYS_LINE_X, 6.8], [innerX, 2.6], [innerX, -4.6], [BAYS_LINE_X, -6.8], [BAYS_LINE_X, -10.5],
        [innerX, -13.7], [innerX, -20.5], [northX, -23], doorStep('north')],
      [IN_LANE, BESIDE_BAYS, BESIDE_BAYS, BESIDE_BAYS, IN_LANE, BESIDE_BAYS, BESIDE_BAYS, BESIDE_BAYS,
        IN_LANE, crossing([1.7, 2.9]), crossing([3.1, 2.9])], 25, 120),
      walker('ped-garage-stairs', [doorStep('stairs'), [stairsX, WALL_LINE_Z],
        [lobbyX + LOBBY_LANE_M, WALL_LINE_Z], doorStep('lobby', LOBBY_LANE_M)],
      [crossing([OPEN_M, OPEN_M]), along('left', 0.4, [0.69, 1]), crossing([OPEN_M, OPEN_M])], 70, 90),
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
    // One car, the learner's way (`ALLEY_ROUTE`): it starts and ends out of sight past the gateways. It
    // waits in the first one while the learner is at corner 1 or about to be, and behind a learner
    // in its way; nose to nose with one it backs out the way it came. Residents walk from door to
    // door. Along the cross lane they keep right by the north wall, 5 cm clear of where the car's
    // front swings out as it turns in, and walkers there all go west. The wall leaves no room to step aside
    // to, so they stop there too (`crossing`), as they do in the lane; the one from the south side
    // crosses where the car already drives straight. In lane A they step to the wall for a
    // learner. None goes into lane C or the gateway.
    alley: Object.freeze([
      ambient(car('car-alley-ambient', ALLEY_ROUTE.path, GARAGE_CAR_MPS, waitOrReverseDetour,
        { giveWayM: ALLEY_ROUTE.giveWayM, giveWayToLearner: true }), 6, 60),
      doorWalker('ped-alley-ambient', [alleyDoorStep('n3'), [-3.5, NORTH_WALL_Z], [-10.8, NORTH_WALL_Z],
        [-12.83, -0.2], [-12.83, 4.7], alleyDoorStep('w4')],
      [IN_LANE, crossing([0, 2.5]), crossing([0, 2]), along('right', 0.41, [2.1, 0.44]), IN_LANE], 20, 90),
      doorWalker('ped-alley-yard', [alleyDoorStep('w2'), [-14.5, 1], [-12.83, 3.4], [-12.83, 13.4],
        alleyDoorStep('w6')],
      [crossing([1.5, 0.05]), crossing([0.4, 0.05]), along('right', 0.41, [1.38, 0.44]), IN_LANE], 3, 60),
      doorWalker('ped-alley-east', [alleyDoorStep('s2'), [-4.8, NORTH_WALL_Z], [-11, NORTH_WALL_Z],
        [-11.17, -0.3], [-11.17, 4.7], alleyDoorStep('e1')],
      [crossing([0.45, 2]), crossing([0, 2.5]), IN_LANE, along('left', 0.41, [0.44, 2.1]), IN_LANE], 65, 90),
    ]),
    // Traffic on the right, from one cross street to the other (`EAST_PATH`, `WEST_PATH`). The +X car
    // moves out to z = -0.63 past the parked row (x = -11.5..16.3), 0.15 m clear of a learner parked
    // anywhere in a gap, and the -X car keeps to z = -1.79. With true box widths (mirrors included) the two
    // do not fit side by side there: from x = -19 to x = 24, where its yawed box clears the -X car's
    // lane, the +X car gives way (`giveWayM`), waiting short of the stretch while the -X car is in it
    // or would reach it before the +X car has crossed. Let go by a learner past that line, it looks
    // again where it is about to touch the -X car's lane (`EAST_TOUCH_M`). It does not wait for a -X car
    // queued behind a learner who stands clear of the row (`giveWayPastLearner`): that learner may be
    // letting this very car by, and all three would stay for good. The -X car waits short of its
    // own stretch only while the +X car is in the pinch (`giveWayCurrentOnly`: a learner held the +X car
    // there, past its give-way point), so the two never wait for each other. It also waits, at x = 27, for a
    // learner beside the row or on the way into it (`learnerOnly`): the two do not fit side by side
    // either. The +X car goes by while it waits there. The +X car itself waits at x = -20.5 for one in its
    // way past the row, but not one parked in a gap, so that it is never stuck in the pinch and the -X
    // car keeps running. Held elsewhere they wait, and nose to nose with the learner they back out the
    // way they came. While the learner sits at the spawn the +X car waits out of sight.
    // Pedestrians cross at the zebra (x = 20), from a shop to the school, and mid-block (x = -14);
    // walkers keep to the sidewalks (|z| = 5.74), clear of the bikes, and step aside towards the shop
    // fronts. The starts and periods never have more than five actors out together, or a start
    // waiting for the cap, while no learner is in the way.
    'two-way': Object.freeze([
      ambient(car('car-two-way-east', EAST_PATH, ROADSIDE_CAR_MPS, waitOrReverseDetour,
        { giveWayM: EAST_ROW_M, giveWayPastLearner: true,
          furtherGiveWays: [{ stretchM: EAST_LEARNER_M, currentOnly: false, learnerOnly: true },
            { stretchM: [EAST_TOUCH_M, EAST_ROW_M[1]], currentOnly: false }] }),
      2, 30, TWO_WAY_START_AREA),
      ambient(car('car-two-way-west', WEST_PATH, ROADSIDE_CAR_MPS, waitOrReverseDetour, {
        model: 'cuv', giveWayM: WEST_ROW_M, giveWayCurrentOnly: true,
        furtherGiveWays: [{ stretchM: WEST_LEARNER_M, currentOnly: false, learnerOnly: true }],
      }), 17, 30),
      doorWalker('ped-two-way-midblock', [twoWayDoorStep('s4'), twoWayDoorStep('n4')], [crossing([2.18, OPEN_M])], 4,
        40),
      doorWalker('ped-two-way-zebra', [twoWayDoorStep('n12'), [20, -5.74], [16, -5.74], twoWayDoorStep('school')],
        [crossing([3.38, 3.92]), along('right', 0.4, [OPEN_M, 0.44]), crossing([1.69, 1.69])], 12, 40),
      doorWalker('ped-two-way-walk-north', [twoWayDoorStep('n13'), [23.6, 5.74], [-2.9, 5.74], [-6.6, 5.74],
        twoWayDoorStep('n6')],
      [IN_LANE, along('left', 0.4, [0.44, 2.44]), along('left', 0.4, [0.44, 0.02]), IN_LANE], 22, 60),
      doorWalker('ped-two-way-walk-south', [twoWayDoorStep('s1'), [-26, -5.74], [-21.7, -5.74], [-19.5, -5.74],
        [3.4, -5.74], twoWayDoorStep('s8')],
      [IN_LANE, along('left', 0.4, [0.44, OPEN_M]), along('left', 0.4, [0.44, 0.02]),
        along('left', 0.4, [0.44, OPEN_M]), IN_LANE], 50, 60),
    ]),
    // Traffic on the right (z = +/-1.25), one slow car each way, from one hidden bend to the other
    // (`PARK_EAST_PATH`, `PARK_WEST_PATH`). They wait for a learner in the way, and nose to nose with one
    // they back out the way they came. The +X car does not set off while the learner is still at the
    // start. Walkers keep right on the footpath (x = 6 +/- 0.8), crossing the road there, and start and
    // end in the nooks behind the hedges.
    park: Object.freeze([
      ambient(car('car-park-ambient', PARK_WEST_PATH, GARAGE_CAR_MPS, waitOrReverseDetour), 6, 50),
      ambient(car('car-park-east', PARK_EAST_PATH, GARAGE_CAR_MPS, waitOrReverseDetour, { model: 'cuv' }), 26, 50,
        PARK_START_AREA),
      doorWalker('ped-park-footpath', parkWalk(PARK_DOWN_X, 1), PARK_DOWN_YIELDS, 10, 50),
      doorWalker('ped-park-northbound', parkWalk(PARK_UP_X, -1), PARK_UP_YIELDS, 40, 50),
      doorWalker('ped-park-stroller', parkWalk(PARK_DOWN_X, 1), PARK_DOWN_YIELDS, 34, 100),
    ]),
    // Multi-storey car park, one way: up in the west, down in the east (`CARPARK_TOUR`,
    // `CARPARK_CIRCUIT`). Held cars wait. On L1 the circling car waits short of both places where the
    // ramps come in while the tour is there or on its way, but not for a tour queued behind a learner who
    // stands short of the junction (`giveWayPastLearner`): the learner may be waiting for this very car.
    // The tour waits there only for a car already in the junction. Both wait at those places, and the
    // tour on the roof and in the gateway from the street too, for a learner on the way in. The tour's
    // period is over 30 s longer than its run: there is never a second one. One walker on each deck
    // (`carparkWalker`).
    carpark: Object.freeze([
      ambient(CARPARK_TOUR, 4, 245, CARPARK_IN_AREA),
      ambient(CARPARK_CIRCUIT, 0, 60),
      carparkWalker('ped-carpark-l0', CARPARK_FLOORS_Y[0], 8, 60),
      carparkWalker('ped-carpark-l1', CARPARK_FLOORS_Y[1], 20, 90),
      carparkWalker('ped-carpark-roof', CARPARK_FLOORS_Y[2], 2, 75),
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
