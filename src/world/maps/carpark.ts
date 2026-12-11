import type { OrientedRegion } from '../../contracts';
import type { PropPlacement } from '../props';
import type { LayoutSolid, MapLayout, RoutePoint } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `carpark` (36 x 8 x 44 m): a small multi-storey car park, three decks 2.8 m apart. L0 is the
 * ground (the map's `Ground` slab); L1 is a covered deck and L2 the open roof, each a 0.25 m slab.
 * A walled ramp strip runs along the west side: lane x = -17.55..-13.95 (3.6 m) between a pitched
 * parapet and a full-height inner wall, from its foot line z = 11.2 to its head line z = -11.2. The
 * two ramps are stacked in it (L0 -> L1 under L1 -> L2), both climbing north at 1:8, so on every
 * deck you drive a loop from the arrival end (north) round to the departure end (south).
 *
 * East of the strip each deck has the same plan: a single row of 60-degree bays against the inner
 * wall, one-way aisle A (x = -8.1..-3.7), an island of two bay rows, aisle B (x = 7.5..11.9), a
 * row against the east edge, and cross aisles along the north and south edges (4.3 m). Pillars
 * stand at the row ends and in the gaps behind the bays; the stair and lift core fills the north
 * end of the west row. Parapets run round every deck edge; L0 opens to the street at aisle B,
 * where the car spawns facing in beside the ticket barrier, its arm lowered across the opening
 * behind the car.
 *
 * Every turn on the route is a full-lock quarter turn about a centre 2.04 m into the island past
 * the inside corner, so a careful driver clears the corner pillar and the far parapet, and a
 * careless line touches one (see the kinematic checks in carpark.test.ts).
 */

/** Deck top heights: L0 (the ground), L1, L2 (open roof). */
export const CARPARK_FLOORS_Y = [0, 2.8, 5.6] as const;
const [L0, L1, L2] = CARPARK_FLOORS_Y;
const STOREY_M = L1 - L0;
const SLAB_M = 0.25;
const RAMP_M = 0.25;
const GRADE = 1 / 8;
const RUN_M = STOREY_M / GRADE;
/** The ramp runs on past its foot line with its top under the lower deck (join convention). */
const FOOT_OVERLAP_M = 0.4;
const PARAPET_M = 1.05;
const EDGE_M = 0.25;
const HALF_X = 18, HALF_Z = 22;
const IN_X = HALF_X - EDGE_M, IN_Z = HALF_Z - EDGE_M;

/** Ramp strip, west side: foot line (south) and head line (north) of both ramps. */
export const carparkRamps = {
  footZ: RUN_M / 2, headZ: -RUN_M / 2, laneX: [-17.55, -13.95], grade: GRADE,
} as const;
const { footZ: FOOT_Z, headZ: HEAD_Z } = carparkRamps;
const [LANE_OUT, LANE_IN] = carparkRamps.laneX;
const WALL_X = [LANE_IN, LANE_IN + 0.25] as const;
/** Driving line up and down the ramps: 0.3 m inboard of the lane centre, away from the edge. */
const LANE_LINE_X = -15.45;

const AISLE_A = [-8.1, -3.7] as const;
const AISLE_B = [7.5, 11.9] as const;
const NORTH_EDGE = -17.45, SOUTH_EDGE = 17.45;
/** Rear-axle lines of the aisles a car drives (centres; the cross aisles 0.2 m inboard). */
const A_X = (AISLE_A[0] + AISLE_A[1]) / 2, B_X = (AISLE_B[0] + AISLE_B[1]) / 2;
const NORTH_Z = -19.5, SOUTH_Z = 19.5;
/** Sedan rear-axle turning radius at full lock (2.7 m / tan(3 pi / 16)), rounded. */
const TURN_M = 4.04;

const PILLAR_M = 0.4;
const PILLAR_TOP = L2 - SLAB_M;
const CORE = { x: [WALL_X[1], -9.9], z: [-17, -13.2], top: 8 } as const;
/** Top of the entrance barrier's lowered boom. */
const BOOM_TOP_M = 1;

/** An axis-aligned box from x0..x1, y0..y1, z0..z1. */
function box(id: string, kind: LayoutSolid['kind'], art: LayoutSolid['art'],
  [x0, x1]: readonly [number, number], [y0, y1]: readonly [number, number],
  [z0, z1]: readonly [number, number]): LayoutSolid {
  return {
    id, kind, art, yawRad: 0,
    centerM: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    halfExtentsM: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2],
  };
}

/**
 * A box riding the slope of the ramp whose foot is on deck `baseY`: plan x0..x1 and z from `zFoot`
 * (south) to `zHead` (north); its local +Y face lies `below` under the ramp's top line and
 * `above` over it (copied from the synthetic ramp in src/vehicle/ramp-test-world.ts).
 */
function onSlope(id: string, kind: LayoutSolid['kind'], art: LayoutSolid['art'], baseY: number,
  [x0, x1]: readonly [number, number], zFoot: number, zHead: number, below: number,
  above: number): LayoutSolid {
  const pitch = Math.atan(GRADE);
  const cos = Math.cos(pitch), sin = Math.sin(pitch);
  const zMid = (zFoot + zHead) / 2;
  const topY = baseY + (FOOT_Z - zMid) * GRADE;
  const offset = (above - below) / 2;
  return {
    id, kind, art, yawRad: 0, pitchRad: pitch,
    centerM: [(x0 + x1) / 2, topY + offset * cos, zMid + offset * sin],
    halfExtentsM: [(x1 - x0) / 2, (above + below) / 2, (zFoot - zHead) / 2 / cos],
  };
}

/** One upper deck: the slab in three pieces round the ramp strip's opening, top at `y`. */
function deck(name: string, y: number): LayoutSolid[] {
  const slab = (piece: string, xs: readonly [number, number], zs: readonly [number, number]) =>
    box(`carpark-slab-${name}-${piece}`, 'ground', 'slab', xs, [y - SLAB_M, y], zs);
  return [
    slab('main', [LANE_IN, HALF_X], [-HALF_Z, HALF_Z]),
    slab('north', [-HALF_X, LANE_IN], [-HALF_Z, HEAD_Z]),
    slab('south', [-HALF_X, LANE_IN], [FOOT_Z, HALF_Z]),
  ];
}

/** Parapets round one deck's edge; `gaps` leaves openings on the west (ramp) and south (street). */
function edgeParapets(name: string, y: number, { westOpen, southGap }: {
  westOpen: boolean; southGap: readonly [number, number] | null;
}): LayoutSolid[] {
  const parapet = (piece: string, xs: readonly [number, number], zs: readonly [number, number]) =>
    box(`carpark-parapet-${name}-${piece}`, 'obstacle', 'parapet', xs, [y, y + PARAPET_M], zs);
  return [
    parapet('east', [IN_X, HALF_X], [-HALF_Z, HALF_Z]),
    parapet('north', [-HALF_X, IN_X], [-HALF_Z, -IN_Z]),
    ...(southGap
      ? [parapet('south-w', [-HALF_X, southGap[0]], [IN_Z, HALF_Z]),
        parapet('south-e', [southGap[1], IN_X], [IN_Z, HALF_Z])]
      : [parapet('south', [-HALF_X, IN_X], [IN_Z, HALF_Z])]),
    ...(westOpen
      ? [parapet('west-n', [-HALF_X, -IN_X], [-IN_Z, HEAD_Z]),
        parapet('west-s', [-HALF_X, -IN_X], [FOOT_Z, IN_Z])]
      : [parapet('west', [-HALF_X, -IN_X], [-IN_Z, IN_Z])]),
  ];
}

/** A ramp from deck `baseY` to the deck above, with the pitched parapet on its outer side. */
function ramp(name: string, baseY: number): LayoutSolid[] {
  return [
    onSlope(`carpark-ramp-${name}`, 'ground', 'ramp', baseY, [-IN_X, LANE_IN],
      FOOT_Z + FOOT_OVERLAP_M, HEAD_Z, RAMP_M, 0),
    onSlope(`carpark-ramp-${name}-parapet`, 'obstacle', 'parapet', baseY, [-IN_X, LANE_OUT],
      FOOT_Z, HEAD_Z, RAMP_M, PARAPET_M),
  ];
}

// 60-degree bays, 2.5 x 5.0 m, nose in. Each row lists its aisle edge, the side it extends to
// (+1: +X), the heading of a parked car (angled with the flow: A southbound, B northbound) and
// which of the ten bay slots it paints (the west row gives its north end to the stair core).
const BAY_WIDTH_M = 2.5, BAY_LENGTH_M = 5;
const SIN60 = Math.sin(Math.PI / 3);
/** Spacing of the bays along the aisle, and the depth of a row across it. */
const BAY_PITCH_M = BAY_WIDTH_M / SIN60;
const ROW_DEPTH_M = BAY_LENGTH_M * SIN60 + BAY_WIDTH_M / 2;
const BAY_SLOTS = 10;
const slotZ = (k: number) => (k - (BAY_SLOTS - 1) / 2) * BAY_PITCH_M;

export interface CarparkBayRow {
  readonly id: string;
  readonly edgeX: number;
  readonly side: 1 | -1;
  readonly headingRad: number;
  readonly slots: readonly number[];
}

const allSlots = Array.from({ length: BAY_SLOTS }, (_, k) => k);
export const carparkBayRows: readonly CarparkBayRow[] = [
  { id: 'w', edgeX: AISLE_A[0], side: -1, headingRad: 2 * Math.PI / 3, slots: allSlots.slice(2) },
  { id: 'iw', edgeX: AISLE_A[1], side: 1, headingRad: -2 * Math.PI / 3, slots: allSlots },
  { id: 'ie', edgeX: AISLE_B[0], side: -1, headingRad: Math.PI / 3, slots: allSlots },
  { id: 'e', edgeX: AISLE_B[1], side: 1, headingRad: -Math.PI / 3, slots: allSlots },
];

/** The bay in `slot` of row `rowId` on the deck at `y`. */
export function carparkBay(rowId: string, slot: number, y: number): OrientedRegion {
  const row = carparkBayRows.find(({ id }) => id === rowId)!;
  return {
    centerM: [row.edgeX + row.side * ROW_DEPTH_M / 2, y, slotZ(slot)],
    halfWidthM: BAY_WIDTH_M / 2, halfLengthM: BAY_LENGTH_M / 2, headingRad: row.headingRad,
  };
}

// Pillars, L0 to the underside of L2: at the aisle corners of every row (the turns go round them),
// and behind the bays in the gaps between slots 1|2, 4|5 and 7|8 (and at the row ends).
const pillar = (id: string, x0: number, z0: number): LayoutSolid =>
  box(`carpark-pillar-${id}`, 'obstacle', 'pillar', [x0, x0 + PILLAR_M], [L0, PILLAR_TOP],
    [z0, z0 + PILLAR_M]);
const GAP_Z = [1, 4, 7].map((k) => (slotZ(k) + slotZ(k + 1)) / 2);
const SPINE_X = (AISLE_A[1] + AISLE_B[0]) / 2;
const pillars: readonly LayoutSolid[] = [
  // Corners on the aisles, faces flush with the aisle edges.
  pillar('w-ne', AISLE_A[0] - PILLAR_M, NORTH_EDGE),
  pillar('w-se', AISLE_A[0] - PILLAR_M, SOUTH_EDGE - PILLAR_M),
  pillar('i-nw', AISLE_A[1], NORTH_EDGE),
  pillar('i-sw', AISLE_A[1], SOUTH_EDGE - PILLAR_M),
  pillar('i-ne', AISLE_B[0] - PILLAR_M, NORTH_EDGE),
  pillar('i-se', AISLE_B[0] - PILLAR_M, SOUTH_EDGE - PILLAR_M),
  pillar('e-nw', AISLE_B[1], NORTH_EDGE),
  pillar('e-sw', AISLE_B[1], SOUTH_EDGE - PILLAR_M),
  // Behind the bays: against the inner wall, on the island spine and against the east edge.
  // (none at the west row's south end: the turn into the ramp sweeps that corner)
  ...GAP_Z.map((z, i) => pillar(`w-back-${i + 1}`, WALL_X[1], z - PILLAR_M / 2)),
  ...[NORTH_EDGE + PILLAR_M / 2, ...GAP_Z, SOUTH_EDGE - PILLAR_M / 2].map((z, i) =>
    pillar(`spine-${i + 1}`, SPINE_X - PILLAR_M / 2, z - PILLAR_M / 2)),
  ...[NORTH_EDGE + PILLAR_M / 2, ...GAP_Z, SOUTH_EDGE - PILLAR_M / 2].map((z, i) =>
    pillar(`e-back-${i + 1}`, IN_X - PILLAR_M, z - PILLAR_M / 2)),
];

const solids: readonly LayoutSolid[] = [
  ...deck('l1', L1),
  ...deck('l2', L2),
  ...ramp('1', L0),
  ...ramp('2', L1),
  // The ramp strip's inner wall, L0 up to parapet height on the roof.
  box('carpark-ramp-wall', 'obstacle', 'wall', WALL_X, [L0, L2 + PARAPET_M], [HEAD_Z, FOOT_Z]),
  // L0 under the head of ramp 1: closes the wedge below it (top under the ramp's underside).
  box('carpark-ramp-end-wall', 'obstacle', 'wall', [-IN_X, LANE_IN], [L0, 2.3], [HEAD_Z, HEAD_Z + 0.25]),
  // Roof: the opening over ramp 2's foot.
  box('carpark-parapet-l2-opening', 'obstacle', 'parapet', [-IN_X, LANE_IN], [L2, L2 + PARAPET_M],
    [FOOT_Z, FOOT_Z + 0.25]),
  ...edgeParapets('l0', L0, { westOpen: false, southGap: AISLE_B }),
  ...edgeParapets('l1', L1, { westOpen: true, southGap: null }),
  ...edgeParapets('l2', L2, { westOpen: true, southGap: null }),
  ...pillars,
  box('carpark-core', 'obstacle', 'building', CORE.x, [L0, CORE.top], CORE.z),
  // Ticket barrier housing at the entrance, on the island side of aisle B's street end, against the
  // building line.
  box('carpark-barrier', 'obstacle', 'bollard', [AISLE_B[0] - 0.75, AISLE_B[0] - 0.2], [L0, 1.1],
    [IN_Z - 0.6, IN_Z]),
  // Its arm, lowered across the street opening behind the spawn: the boom is drawn at 0.9-1.0 m but
  // the collider reaches the deck, so a car reversing from the spawn stops before the south edge.
  box('carpark-barrier-arm', 'obstacle', 'boom', [AISLE_B[0] - 0.2, AISLE_B[1]], [L0, BOOM_TOP_M],
    [IN_Z - 0.15, IN_Z - 0.05]),
];

const BIKE_HALF_M = 0.95;
const props: readonly PropPlacement[] = [
  // Motorbikes along the stair core's south face on L0.
  ...[-13.2, -12.4, -11.6, -10.8].map((x, i): PropPlacement => ({
    id: `carpark-bike-${i + 1}`, kind: 'motorbike', x, z: CORE.z[1] + 0.03 + BIKE_HALF_M,
    yawRad: i % 2 === 0 ? 0 : Math.PI,
  })),
  // One parked car on each deck, nose in.
  ...([['w', 5, L0], ['e', 7, L1], ['ie', 5, L2]] as const).map(([row, slot, y], i): PropPlacement => {
    const { centerM, headingRad } = carparkBay(row, slot, y);
    return {
      id: `carpark-parked-car-${i + 1}`, kind: 'parked-car', x: centerM[0], z: centerM[2],
      ...(y === L0 ? {} : { y }), yawRad: headingRad,
    };
  }),
];

/** A route point; L0 points stay two-dimensional like the other maps'. */
const at = (x: number, z: number, y: number): RoutePoint => (y === L0 ? [x, z] : [x, z, y]);

/** Points on a full-lock turn about (cx, cz) from `fromDeg` to `toDeg` (0 deg = +X, 90 deg = +Z). */
function arc(cx: number, cz: number, fromDeg: number, toDeg: number, y: number, steps = 6): RoutePoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = (fromDeg + (toDeg - fromDeg) * i / steps) * Math.PI / 180;
    return at(Math.round((cx + TURN_M * Math.cos(angle)) * 1000) / 1000,
      Math.round((cz + TURN_M * Math.sin(angle)) * 1000) / 1000, y);
  });
}
// Turn centres: the ramp line's corners and aisles A and B's ends.
const RAMP_CX = LANE_LINE_X + TURN_M;
const A_WEST_CX = A_X - TURN_M, A_EAST_CX = A_X + TURN_M, B_WEST_CX = B_X - TURN_M;
const NORTH_CZ = NORTH_Z + TURN_M, SOUTH_CZ = SOUTH_Z - TURN_M;

/** From aisle A southbound into the south aisle, west, and up the ramp from deck `y`. */
const upFromAisleA = (y: number): RoutePoint[] => [
  ...arc(A_WEST_CX, SOUTH_CZ, 0, 90, y),
  ...arc(RAMP_CX, SOUTH_CZ, 90, 180, y),
  at(LANE_LINE_X, FOOT_Z, y),
  at(LANE_LINE_X, HEAD_Z, y + STOREY_M),
];
/** Arriving at the head on deck `y`: the turn east into the north aisle. */
const arriveNorth = (y: number): RoutePoint[] => arc(RAMP_CX, NORTH_CZ, 180, 270, y);
/** Arriving at the foot on deck `y`: the turn east into the south aisle. */
const arriveSouth = (y: number): RoutePoint[] => arc(RAMP_CX, SOUTH_CZ, 180, 90, y);
/**
 * From the south aisle eastbound: north up aisle B, west along the north aisle, and down the ramp
 * from deck `y`.
 */
const downViaAisleB = (y: number): RoutePoint[] => [
  ...arc(B_WEST_CX, SOUTH_CZ, 90, 0, y),
  ...arc(B_WEST_CX, NORTH_CZ, 0, -90, y),
  ...arc(RAMP_CX, NORTH_CZ, 270, 180, y),
  at(LANE_LINE_X, HEAD_Z, y),
  at(LANE_LINE_X, FOOT_Z, y - STOREY_M),
];

const SPAWN = { x: B_X, z: 19, yawRad: 0 } as const;

// One-way flow on every deck, matching the bay angles: aisle A southbound, aisle B northbound,
// the north aisle westbound and the south aisle eastbound between them. Only the short stretches
// between the ramp lane and aisle A carry both directions (the single-lane ramp forces it).
const route: readonly RoutePoint[] = [
  // L0: in at the street, up aisle B, west, down aisle A, west, and up ramp 1.
  at(SPAWN.x, SPAWN.z, L0),
  ...arc(B_WEST_CX, NORTH_CZ, 0, -90, L0),
  ...arc(A_EAST_CX, NORTH_CZ, -90, -180, L0),
  ...upFromAisleA(L0),
  // L1: east, down aisle A, west, and up ramp 2.
  ...arriveNorth(L1),
  ...arc(A_WEST_CX, NORTH_CZ, 270, 360, L1),
  ...upFromAisleA(L1),
  // L2 (roof): east, down aisle A, east, up aisle B, west, and down ramp 2.
  ...arriveNorth(L2),
  ...arc(A_WEST_CX, NORTH_CZ, 270, 360, L2),
  ...arc(A_EAST_CX, SOUTH_CZ, 180, 90, L2),
  ...downViaAisleB(L2),
  // L1: east along the south aisle, up aisle B, west, and down ramp 1.
  ...arriveSouth(L1),
  ...downViaAisleB(L1),
  // L0: east along the south aisle towards the street.
  ...arriveSouth(L0),
  at(4, SOUTH_Z, L0),
];

export const carparkLayout: MapLayout = {
  id: 'carpark',
  solids,
  props,
  spawn: SPAWN,
  route,
  // Empty bays, at least two per deck (none holds a parked car or touches a pillar).
  parkingSpots: [
    carparkBay('iw', 6, L0), carparkBay('e', 3, L0),
    carparkBay('w', 6, L1), carparkBay('ie', 2, L1),
    carparkBay('iw', 3, L2), carparkBay('e', 6, L2),
  ],
  reviewPoses: [
    { id: 'l0', x: SPAWN.x, y: L0, z: SPAWN.z, yawRad: SPAWN.yawRad },
    { id: 'ramp-1', x: LANE_LINE_X, y: L0 + STOREY_M / 2, z: 0, yawRad: 0 },
    { id: 'l1', x: A_X, y: L1, z: -8, yawRad: Math.PI },
    { id: 'ramp-2', x: LANE_LINE_X, y: L1 + STOREY_M / 2, z: 0, yawRad: 0 },
    { id: 'l2', x: B_X, y: L2, z: 0, yawRad: Math.PI },
  ],
};
