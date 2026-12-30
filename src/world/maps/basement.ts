import type { FloorProfile, OrientedRegion } from '../../contracts';
import type { PropPlacement } from '../props';
import type { LayoutSolid, MapLayout, RoundMirror, RoutePoint } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

type Range = readonly [from: number, to: number];

/**
 * `garage`, "Hầm gửi xe B1" (52 x 7 x 84 m): a basement car park under a Vietnamese apartment
 * block, driven clockwise. The parking floor (y = 0) has a west, an east, a north, a south and a
 * cross aisle round two double rows of bays. From the south aisle a 1:8 ramp climbs along the west
 * side to a covered lane at street level (y = 3), which leads over to the ramp back down along the
 * east side. A gateway at each end of that lane opens to the street, where traffic comes and goes
 * and unseen boundaries stop the learner. Lessons 1, 2 and 6 use the middle of the floor, where
 * nothing but the four pillars at (+/-9, +/-8) stands while they run.
 */
export const basement = {
  westAisleX: [-15.4, -9.4], eastAisleX: [9.4, 15.4], crossAisleZ: [-4, 2],
  northAisleZ: [-20.4, -14.4], southAisleZ: [14, 20],
  upLaneX: [-25.6, -21], downLaneX: [21, 25.6], rampZ: [-24, 0], topLaneZ: [-32, -26],
  topY: 3, gateZ: -33.5, endZ: -34.3, frontX: [-20.5, 20.5], frontZ: [-36, -32], streetZ: [-41.5, -36],
  /** Driving lines: ramp lanes, top lane, street, aisles. */
  upLineX: -22.9, downLineX: 22.9, topLineZ: -29, streetLineZ: -38.9,
  westLineX: -12.6, eastLineX: 12.6, northLineZ: -17.6, crossLineZ: -1, southLineZ: 17.2,
} as const;

const {
  upLaneX, downLaneX, rampZ: [HEAD_Z, FOOT_Z], topY: TOP_Y, gateZ, endZ, frontX, frontZ, streetZ,
  upLineX, downLineX, topLineZ, westLineX, eastLineX, northLineZ, crossLineZ, southLineZ,
} = basement;

/** The ground's edges, where the outer walls and the street's far side end. */
const EDGE_X = 26, NORTH_EDGE_Z = -42;
const OUTER_X = upLaneX[1];
/** Inner faces of the walls round the parking floor. */
const WALL_X = 20.75, NORTH_WALL: Range = [-25.9, -25.6];
/** Undersides of the ceilings, over the floor and over the top lane, and where one steps to the other. */
const LOW_CEILING_Y = 3, HIGH_CEILING_Y = 6, STEP_Z = -4;
const SLAB_M = 0.25;
/** The front of the service rooms along the south aisle, and the far wall behind them. */
const SERVICE_Z = 20.6, SOUTH_WALL: Range = [26.8, 27.05];

/** The raised floor: both ramps, and everything at street level north of them. */
export const basementFloor: FloorProfile = [
  { x: [-EDGE_X, OUTER_X], z: [NORTH_EDGE_Z, HEAD_Z], y: [TOP_Y, TOP_Y] },
  { x: [-OUTER_X, EDGE_X], z: [NORTH_EDGE_Z, HEAD_Z], y: [TOP_Y, TOP_Y] },
  { x: [OUTER_X, -OUTER_X], z: [NORTH_EDGE_Z, NORTH_WALL[0]], y: [TOP_Y, TOP_Y] },
  { x: upLaneX, z: [HEAD_Z, FOOT_Z], y: [TOP_Y, 0] },
  { x: downLaneX, z: [HEAD_Z, FOOT_Z], y: [TOP_Y, 0] },
];

/** An axis-aligned box from x0..x1, y0..y1, z0..z1. */
function box(id: string, kind: LayoutSolid['kind'], art: LayoutSolid['art'],
  [x0, x1]: Range, [y0, y1]: Range, [z0, z1]: Range): LayoutSolid {
  return {
    id: `garage-${id}`, kind, art, yawRad: 0,
    centerM: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    halfExtentsM: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2],
  };
}

/** `range` on the west side, or mirrored to the east. */
const onSide = (side: 1 | -1, [from, to]: Range): Range => (side === -1 ? [from, to] : [-to, -from]);

/** The ramp runs on past its foot line with its top under the floor (the car park's join). */
const FOOT_OVERLAP_M = 0.4;

/** A ramp up a lane, its top on the floor at the foot line and on the deck at the head line. */
function ramp(id: string, [x0, x1]: Range): LayoutSolid {
  const grade = TOP_Y / (FOOT_Z - HEAD_Z);
  const pitchRad = Math.atan(grade);
  const cos = Math.cos(pitchRad), sin = Math.sin(pitchRad);
  const footZ = FOOT_Z + FOOT_OVERLAP_M;
  const middleZ = (footZ + HEAD_Z) / 2;
  return {
    id: `garage-ramp-${id}`, kind: 'ground', art: 'ramp', yawRad: 0, pitchRad,
    centerM: [(x0 + x1) / 2, (FOOT_Z - middleZ) * grade - SLAB_M / 2 * cos, middleZ - SLAB_M / 2 * sin],
    halfExtentsM: [(x1 - x0) / 2, SLAB_M / 2, (footZ - HEAD_Z) / 2 / cos],
  };
}

const deck = (id: string, x: Range, z: Range) =>
  box(`deck-${id}`, 'ground', 'slab', x, [TOP_Y - SLAB_M, TOP_Y], z);
/** Solid like a deck, so that the chase camera stays under it. */
const ceiling = (id: string, x: Range, z: Range, undersideY: number) =>
  box(`ceiling-${id}`, 'ground', 'ceiling', x, [undersideY, undersideY + SLAB_M], z);
const wall = (id: string, x: Range, z: Range, y: Range = [0, LOW_CEILING_Y]) =>
  box(`wall-${id}`, 'obstacle', 'wall', x, y, z);
const pillar = (id: string, x: number, z: number, halfM: number) =>
  box(`pillar-${id}`, 'obstacle', 'pillar', [x - halfM, x + halfM], [0, LOW_CEILING_Y], [z - halfM, z + halfM]);
const cabinet = (id: string, x: Range, z: Range) =>
  box(`cabinet-${id}`, 'obstacle', 'cabinet', x, [0, 1.6], z);

// Bays, 5.2 m deep. Every third gap between the outer bays holds a pillar.
const BAY_DEPTH_M = 5.2;
const BAY_PITCH_M = 2.7;
const OUTER_BAY_X = 18.1;
const START_BAY_Z = 7.5;
const outerBayZ = (n: number) => START_BAY_Z + (n - 7) * BAY_PITCH_M;
const OUTER_BAYS = Array.from({ length: 9 }, (_, n) => outerBayZ(n));
/** The north row leaves x = 8.9..10.9 free for the stair door. */
const NORTH_DOOR_X = 9.9;
const NORTH_BAY_Z = -23;
const NORTH_BAYS = [
  ...Array.from({ length: 10 }, (_, n) => NORTH_DOOR_X - 1 - (9.5 - n) * BAY_PITCH_M),
  ...Array.from({ length: 3 }, (_, n) => NORTH_DOOR_X + 1 + (n + 0.5) * BAY_PITCH_M),
];
const MIDDLE_BAYS_X = [-6.4, -3.2, 0, 3.2, 6.4];
/** Middles of the four middle rows, north to south. */
const MIDDLE_ROWS_Z = [-11.8, -6.6, 4.6, 11.4];
const PILLAR_X = 16.3;
const NORTH_PILLAR_Z = -21.3;

/** Openings in the motorbike rail and in the rows behind it, in front of the far door. */
const BIKE_DOOR_X = -10;
const RAIL_GAP_M = 1.4;

const solids: readonly LayoutSolid[] = [
  ramp('up', upLaneX),
  ramp('down', downLaneX),
  deck('west', [-EDGE_X, OUTER_X], [NORTH_EDGE_Z, HEAD_Z]),
  deck('east', [-OUTER_X, EDGE_X], [NORTH_EDGE_Z, HEAD_Z]),
  deck('middle', [OUTER_X, -OUTER_X], [NORTH_EDGE_Z, NORTH_WALL[0]]),

  ceiling('floor', [-WALL_X, WALL_X], [NORTH_WALL[1], 14], LOW_CEILING_Y),
  ceiling('south', [upLaneX[0], downLaneX[1]], [14, SOUTH_WALL[1]], LOW_CEILING_Y),
  ceiling('foot-west', upLaneX, [STEP_Z, 14], LOW_CEILING_Y),
  ceiling('foot-east', downLaneX, [STEP_Z, 14], LOW_CEILING_Y),
  ceiling('ramp-west', upLaneX, [frontZ[0], STEP_Z], HIGH_CEILING_Y),
  ceiling('ramp-east', downLaneX, [frontZ[0], STEP_Z], HIGH_CEILING_Y),
  ceiling('top', [OUTER_X, -OUTER_X], [frontZ[0], NORTH_WALL[0]], HIGH_CEILING_Y),

  ...([-1, 1] as const).flatMap((side) => {
    const name = side === -1 ? 'west' : 'east';
    return [
      wall(`outer-${name}`, onSide(side, [-EDGE_X, upLaneX[0]]), [frontZ[0], SERVICE_Z + 0.25],
        [0, HIGH_CEILING_Y]),
      wall(`ramp-${name}`, onSide(side, [OUTER_X, -WALL_X]), [NORTH_WALL[0], 14], [0, HIGH_CEILING_Y]),
      // Stands on the low ceiling and closes the step up to the high one.
      wall(`step-${name}`, onSide(side, upLaneX), [STEP_Z, STEP_Z + 0.25],
        [LOW_CEILING_Y + SLAB_M, HIGH_CEILING_Y]),
    ];
  }),
  wall('north', [-WALL_X, WALL_X], NORTH_WALL, [0, HIGH_CEILING_Y]),
  // Service side: the motorbike area behind its rail, the lift lobby and the stairs.
  wall('service-west', [upLaneX[0], -20], [SERVICE_Z, SERVICE_Z + 0.25]),
  wall('service-middle', [0, 3], [SERVICE_Z, SERVICE_Z + 0.25]),
  wall('service-stairs', [11, downLaneX[1]], [SERVICE_Z, SERVICE_Z + 0.25]),
  wall('bikes-west', [-20.25, -20], [SERVICE_Z + 0.25, SOUTH_WALL[0]]),
  wall('bikes-east', [0, 0.25], [SERVICE_Z + 0.25, SOUTH_WALL[0]]),
  wall('south', [-20.25, 0.25], SOUTH_WALL),
  box('rail-west', 'obstacle', 'rail', [-20, BIKE_DOOR_X - RAIL_GAP_M / 2], [0, 0.9],
    [SERVICE_Z, SERVICE_Z + 0.1]),
  box('rail-east', 'obstacle', 'rail', [BIKE_DOOR_X + RAIL_GAP_M / 2, 0], [0, 0.9],
    [SERVICE_Z, SERVICE_Z + 0.1]),
  box('lobby-front', 'obstacle', 'glass', [3, 11], [0, LOW_CEILING_Y], [SERVICE_Z, SERVICE_Z + 0.15]),

  // The lesson pillars (left or right, front or back), which lesson 6 parks beside.
  pillar('lf', -9, -8, 0.35),
  pillar('lb', -9, 8, 0.35),
  pillar('rf', 9, -8, 0.35),
  pillar('rb', 9, 8, 0.35),
  ...([-1, 1] as const).flatMap((side) => [0, 3, 6, 9].map((n) =>
    pillar(`${side === -1 ? 'w' : 'e'}${n / 3 + 1}`, side * PILLAR_X, outerBayZ(n - 0.5), 0.25))),
  ...[-18.1, -10, -1.9, 6.2, 13.6].map((x, i) => pillar(`n${i + 1}`, x, NORTH_PILLAR_Z, 0.25)),

  cabinet('north-west', [-19.9, -19.2], [NORTH_WALL[1], NORTH_WALL[1] + 0.25]),
  cabinet('north-east', [19.6, 20.3], [NORTH_WALL[1], NORTH_WALL[1] + 0.25]),
  cabinet('west', [-WALL_X, -WALL_X + 0.25], [12.4, 13.1]),
  cabinet('east', [WALL_X - 0.25, WALL_X], [12.4, 13.1]),
  cabinet('service', [1.1, 1.8], [SERVICE_Z - 0.25, SERVICE_Z]),

  // Street level: the solid front between the gateways, the gate and the far side of the street.
  box('front', 'obstacle', 'building', frontX, [TOP_Y, HIGH_CEILING_Y], frontZ),
  // On the driver's left on the way out.
  box('booth', 'obstacle', 'booth', [upLaneX[0], -24.5], [TOP_Y, 5.4], [-33.4, -31.4]),
  box('barrier-out', 'obstacle', 'bollard', [frontX[0] - 0.4, frontX[0]], [TOP_Y, 4.1],
    [gateZ - 0.2, gateZ + 0.2]),
  box('barrier-in', 'obstacle', 'bollard', [frontX[1], frontX[1] + 0.4], [TOP_Y, 4.1],
    [gateZ - 0.2, gateZ + 0.2]),
  ...[-26, -21, -16.4, -11.2, -6.6, -1.8, 3.2, 7.8, 12.8, 17.2, 21.8].map((x, i, xs) =>
    box(`street-house-${i + 1}`, 'obstacle', 'building', [x, xs[i + 1] ?? EDGE_X],
      [TOP_Y, [6.6, 7, 6.2][i % 3]!], [NORTH_EDGE_Z, streetZ[0]])),
  // The street bends away at both ends, seen at an angle through the gateways: a house closes the view.
  ...([-1, 1] as const).map((side) => box(`street-house-${side === -1 ? 'west' : 'east'}`, 'obstacle', 'building',
    onSide(side, [-EDGE_X, -EDGE_X + 0.25]), [TOP_Y, 6.8], streetZ)),
];

const LOBBY_DOOR_X = 9.8;
/** Doors walkers come and go by, at the middle of each door's face; `facing` 1 looks to +Z. */
export const basementDoors: readonly {
  readonly id: string; readonly x: number; readonly z: number; readonly facing: 1 | -1;
}[] = [
  { id: 'bikes', x: BIKE_DOOR_X, z: SOUTH_WALL[0], facing: -1 },
  { id: 'lobby', x: LOBBY_DOOR_X, z: SERVICE_Z, facing: -1 },
  { id: 'stairs', x: 16.5, z: SERVICE_Z, facing: -1 },
  { id: 'north', x: NORTH_DOOR_X, z: NORTH_WALL[1], facing: 1 },
];

const INNER_CROSSING_X = 8.5, CROSSING_WIDTH_M = 1.2;
/**
 * Where walkers cross the aisles, painted on the floor: strips along Z. The south one runs straight
 * out from the lobby door, clear of the front corner of cars that swing out of the east aisle. The
 * other two run between the middle bays and the lesson pillars, where cars still drive straight:
 * nearer the east aisle they turn towards whoever waits to cross.
 */
export const basementCrossings: Readonly<Record<'south' | 'cross' | 'north', {
  readonly x: number; readonly widthM: number; readonly z: Range;
}>> = {
  south: { x: LOBBY_DOOR_X, widthM: CROSSING_WIDTH_M, z: basement.southAisleZ },
  cross: { x: INNER_CROSSING_X, widthM: CROSSING_WIDTH_M, z: basement.crossAisleZ },
  north: { x: INNER_CROSSING_X, widthM: CROSSING_WIDTH_M, z: basement.northAisleZ },
};

/** A bay centred at (x, z), its row running along `along`. */
const bay = (x: number, z: number, widthM: number, along: 'x' | 'z'): OrientedRegion => ({
  centerM: [x, 0, z], halfWidthM: widthM / 2, halfLengthM: BAY_DEPTH_M / 2,
  headingRad: along === 'x' ? 0 : Math.PI / 2,
});

const parkedCar = (x: number, z: number, yawRad: number, freeDriveOnly?: true) =>
  ({ x, z, yawRad, ...(freeDriveOnly ? { freeDriveOnly } : {}) });

const parkedCars = [
  // Nose to the wall (yaw PI / 2 faces -X), or backed in.
  parkedCar(-OUTER_BAY_X, outerBayZ(0), Math.PI / 2),
  parkedCar(-OUTER_BAY_X, outerBayZ(2), -Math.PI / 2),
  parkedCar(-OUTER_BAY_X, outerBayZ(4), Math.PI / 2),
  parkedCar(OUTER_BAY_X, outerBayZ(1), -Math.PI / 2),
  parkedCar(OUTER_BAY_X, outerBayZ(5), Math.PI / 2),
  parkedCar(OUTER_BAY_X, outerBayZ(8), -Math.PI / 2),
  parkedCar(NORTH_BAYS[2]!, NORTH_BAY_Z, 0),
  parkedCar(NORTH_BAYS[7]!, NORTH_BAY_Z, Math.PI),
  // The lessons park their own cars in the middle.
  parkedCar(MIDDLE_BAYS_X[1]!, MIDDLE_ROWS_Z[0]!, 0, true),
  parkedCar(MIDDLE_BAYS_X[4]!, MIDDLE_ROWS_Z[2]!, Math.PI, true),
].map((car, i): PropPlacement => ({ id: `garage-parked-car-${i + 1}`, kind: 'parked-car', ...car }));

/** Two tight rows of motorbikes, each split by the way through to the far door. */
const BIKE_PITCH_M = 0.85;
const bikes = [{ z: 21.95, perSide: 6 }, { z: 25.7, perSide: 8 }].flatMap(({ z, perSide }) =>
  [-1, 1].flatMap((side) => Array.from({ length: perSide }, (_, n) =>
    ({ x: BIKE_DOOR_X + side * (1.4 + n * BIKE_PITCH_M), z }))))
  .map(({ x, z }, i): PropPlacement => ({
    id: `garage-bike-${i + 1}`, kind: 'motorbike', x, z, yawRad: i % 5 === 0 ? Math.PI : 0,
  }));

/** Unseen, just past the raised arms. */
const end = (id: string, x: Range) => {
  const { centerM, halfExtentsM } = box(`end-${id}`, 'obstacle', 'wall', x, [TOP_Y, 5], [endZ - 0.5, endZ]);
  return { id: `garage-end-${id}`, centerM, halfExtentsM };
};

/** In the free bay at z = 7.5, its tail 0.46 m or more off the wall, facing the west aisle. */
const spawn = { x: -17.8, z: START_BAY_Z, yawRad: -Math.PI / 2 };

// North up the west aisle and round the floor, then up one ramp, along the top lane, down the
// other, and back to the spawn's aisle.
const route: readonly RoutePoint[] = [
  [spawn.x, spawn.z],
  [westLineX, spawn.z],
  [westLineX, northLineZ],
  [eastLineX, northLineZ],
  [eastLineX, southLineZ],
  [upLineX, southLineZ],
  [upLineX, FOOT_Z],
  [upLineX, HEAD_Z, TOP_Y],
  [upLineX, topLineZ, TOP_Y],
  [downLineX, topLineZ, TOP_Y],
  [downLineX, HEAD_Z, TOP_Y],
  [downLineX, FOOT_Z],
  [downLineX, southLineZ],
  [westLineX, southLineZ],
  [westLineX, spawn.z],
];

/** 80 cm across, the common size in car parks. */
const roundMirrors: readonly RoundMirror[] = [
  { at: [-25.2, 2.52, 20.2], look: [1, -1.4], glassM: 0.4 }, { at: [25.2, 2.52, 20.2], look: [-1, -1.4], glassM: 0.4 },
  { at: [-20.2, 5.52, -31.65], look: [-1, 1.4], glassM: 0.4 },
  // In front of the pipes along the wall.
  { at: [24.85, 5.52, -26.6], look: [-1, -0.6], glassM: 0.4 },
];

export const basementLayout: MapLayout = {
  id: 'garage',
  solids,
  props: [...bikes, ...parkedCars],
  spawn,
  route,
  /** Every painted bay, taken or free. */
  parkingSpots: [
    ...[-1, 1].flatMap((side) => OUTER_BAYS.map((z) => bay(side * OUTER_BAY_X, z, BAY_PITCH_M, 'z'))),
    ...NORTH_BAYS.map((x) => bay(x, NORTH_BAY_Z, BAY_PITCH_M, 'x')),
    ...MIDDLE_ROWS_Z.flatMap((z) => MIDDLE_BAYS_X.map((x) => bay(x, z, 2.9, 'x'))),
  ],
  /** The start, round the floor clockwise, up one ramp, over the top lane and down the other. */
  reviewPoses: [
    { id: 'spawn', x: spawn.x, y: 0, z: spawn.z, yawRad: spawn.yawRad },
    { id: 'west-aisle', x: westLineX, y: 0, z: 3, yawRad: 0 },
    { id: 'lesson-area', x: -4, y: 0, z: crossLineZ, yawRad: -Math.PI / 2 },
    { id: 'north-aisle', x: -4, y: 0, z: northLineZ, yawRad: -Math.PI / 2 },
    // By the lift lobby.
    { id: 'south-aisle', x: 15, y: 0, z: southLineZ, yawRad: Math.PI / 2 },
    { id: 'ramp-up', x: upLineX, y: TOP_Y / 2, z: HEAD_Z / 2, yawRad: 0 },
    { id: 'top-lane', x: 6, y: TOP_Y, z: topLineZ, yawRad: -Math.PI / 2 },
    { id: 'gateway-out', x: upLineX, y: TOP_Y, z: -30.5, yawRad: 0 },
    // Against the traffic, to look out at the street.
    { id: 'gateway-in', x: downLineX, y: TOP_Y, z: -30.5, yawRad: 0 },
    { id: 'ramp-down', x: downLineX, y: TOP_Y / 2, z: HEAD_Z / 2, yawRad: Math.PI },
  ],
  boundaries: [end('out', [upLaneX[0], frontX[0]]), end('in', [frontX[1], downLaneX[1]])],
  roundMirrors,
  ownLessonBays: true,
};
