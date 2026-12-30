import type { OrientedRegion } from '../../contracts';
import type { PropPlacement } from '../props';
import type { LayoutSolid, MapLayout, RoundMirror, RoutePoint } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `carpark` (56 x 9 x 68 m): a small multi-storey car park, three decks 2.8 m apart, and the street
 * south of it. L0 is the ground (the map's `Ground` slab); L1 is a covered deck and L2 the open
 * roof, each a 0.25 m slab, 36 x 44 m. A walled ramp strip runs along the west side: lane
 * x = -17.55..-13.95 (3.6 m) between a pitched parapet and a full-height inner wall, from its foot
 * line z = 11.2 to its head line z = -11.2. The two ramps are stacked in it (L0 -> L1 under
 * L1 -> L2), both climbing north at 1:8. A second strip outside the east edge holds two more, the
 * same slope, driven down: up in the west, down in the east.
 *
 * East of the west strip each deck has the same plan: a single row of 60-degree bays against the
 * inner wall, one-way aisle A (x = -8.1..-3.7), an island of two bay rows, aisle B
 * (x = 7.5..11.9), a row against the east edge, and cross aisles along the north and south edges
 * (4.3 m), which run on to the east strip through openings in the east parapet. Pillars stand at
 * the row ends and in the gaps behind the bays; the stair and lift core fills the north end of the
 * west row. Parapets run round every deck edge. L0 opens to the street at aisle B, the way in, and
 * at the foot of the east strip, the way out; the car starts in a square bay on aisle A.
 *
 * In lessons the ticket barrier's arm is down across the way in and the parapet closes the opening
 * to the east strip on L0, as `only` marks; in free drive unseen ends stand in both ways out.
 *
 * Every turn on the route fits a car at full lock, 0.25 m or more from every solid with a careful
 * line; a careless one touches a corner pillar or the far parapet (see carpark.test.ts).
 */

/** Deck top heights: L0 (the ground), L1, L2 (open roof). */
export const CARPARK_FLOORS_Y = [0, 2.8, 5.6] as const;
const [L0, L1, L2] = CARPARK_FLOORS_Y;
const STOREY_M = L1 - L0;
/** Thickness of the decks and ramps. */
export const CARPARK_SLAB_M = 0.25;
const SLAB_M = CARPARK_SLAB_M;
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

/** Ramp strip outside the east edge, driven down: the same foot and head lines, wider for its turns. */
export const carparkDownRamps = {
  footZ: 11.2, headZ: -11.2, laneX: [18.25, 22.35], grade: 1 / 8,
} as const;
const [DOWN_IN, DOWN_OUT] = carparkDownRamps.laneX;

/** The outline of the building over L0, with the thickness of its edges and the east strip's outer face. */
export const carparkBuilding = {
  halfX: HALF_X, halfZ: HALF_Z, edgeM: EDGE_M, stripX: DOWN_OUT + EDGE_M,
} as const;
const { stripX: STRIP_X } = carparkBuilding;

/**
 * The street south of the building. A building spans it west of `tunnelX`, over a passage: from
 * there to the street front's end the decks look onto its roof, not into it. A car whose middle is
 * at `hiddenX`, in either lane, is out of sight of every deck and camera.
 */
export const carparkStreet = {
  gateZ: 21.75, frontZ: [22, 24], roadZ: [24, 30], tunnelX: 7.5, hiddenX: -10, passageM: 3, gatewayM: 2.3,
} as const;
/**
 * Where the houses end in the west and the east: east of the strip they go on to the edge of the map, so
 * that the overhead inset of a car there shows roofs and no sky. The map is centred, so there is as much
 * empty ground behind the houses in the west, where no view gets.
 */
const WEST_X = -23, EAST_X = 28, GROUND_Z = 34;
/** Driving line up and down the ramps: 0.3 m inboard of the lane centre, away from the edge. */
const LANE_LINE_X = -15.45;
/** Down the east ones: a little inboard of the lane centre, where both turns fit. */
const DOWN_LINE_X = 20.15;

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
const ARM_Z = [IN_Z - 0.15, IN_Z - 0.05] as const;

/** An axis-aligned box from x0..x1, y0..y1, z0..z1. */
function box(id: string, kind: LayoutSolid['kind'], art: LayoutSolid['art'],
  [x0, x1]: readonly [number, number], [y0, y1]: readonly [number, number],
  [z0, z1]: readonly [number, number], only?: LayoutSolid['only']): LayoutSolid {
  return {
    id, kind, art, yawRad: 0, ...(only ? { only } : {}),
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

type Range = readonly [from: number, to: number];

/** One upper deck: the slab round the west strip's opening, and its landings over the east strip. */
function deck(name: string, y: number, eastLandings: readonly ('north' | 'south')[]): LayoutSolid[] {
  const slab = (piece: string, xs: Range, zs: Range) =>
    box(`carpark-slab-${name}-${piece}`, 'ground', 'slab', xs, [y - SLAB_M, y], zs);
  return [
    slab('main', [LANE_IN, HALF_X], [-HALF_Z, HALF_Z]),
    slab('north', [-HALF_X, LANE_IN], [-HALF_Z, HEAD_Z]),
    slab('south', [-HALF_X, LANE_IN], [FOOT_Z, HALF_Z]),
    ...eastLandings.map((end) => slab(`east-${end}`, [HALF_X, STRIP_X],
      end === 'north' ? [-HALF_Z, HEAD_Z] : [FOOT_Z, HALF_Z])),
  ];
}

const parapet = (id: string, y: number, xs: Range, zs: Range, only?: LayoutSolid['only']) =>
  box(`carpark-parapet-${id}`, 'obstacle', 'parapet', xs, [y, y + PARAPET_M], zs, only);

/** North and west parapets of one deck; `westOpen` leaves out the ramp strip's side. */
function northWestParapets(name: string, y: number, westOpen: boolean): LayoutSolid[] {
  return [
    parapet(`${name}-north`, y, [-HALF_X, IN_X], [-HALF_Z, -IN_Z]),
    ...(westOpen
      ? [parapet(`${name}-west-n`, y, [-HALF_X, -IN_X], [-IN_Z, HEAD_Z]),
        parapet(`${name}-west-s`, y, [-HALF_X, -IN_X], [FOOT_Z, IN_Z])]
      : [parapet(`${name}-west`, y, [-HALF_X, -IN_X], [-IN_Z, IN_Z])]),
  ];
}

/** Openings in the east edge: at the north aisle to the ramp heads, at the south aisle from the feet. */
const EAST_NORTH_GAP: Range = [-IN_Z, NORTH_EDGE], EAST_SOUTH_GAP: Range = [SOUTH_EDGE, IN_Z];

/** Parapets round the landing over one end of the east strip; `side` -1 is the north end. */
function landingParapets(name: string, y: number, side: 1 | -1): LayoutSolid[] {
  const end = side === -1 ? 'north' : 'south';
  return [
    parapet(`${name}-landing-${end}`, y, [IN_X, STRIP_X], side === -1 ? [-HALF_Z, -IN_Z] : [IN_Z, HALF_Z]),
    parapet(`${name}-landing-${end}-east`, y, [DOWN_OUT, STRIP_X], side === -1 ? [-IN_Z, HEAD_Z] : [FOOT_Z, IN_Z]),
  ];
}

/** A ramp from deck `baseY` to the deck above, with the pitched parapet on its outer side. */
function ramp(name: string, baseY: number, floorX: Range, parapetX: Range): LayoutSolid[] {
  return [
    onSlope(`carpark-ramp-${name}`, 'ground', 'ramp', baseY, floorX,
      FOOT_Z + FOOT_OVERLAP_M, HEAD_Z, RAMP_M, 0),
    onSlope(`carpark-ramp-${name}-parapet`, 'obstacle', 'parapet', baseY, parapetX,
      FOOT_Z, HEAD_Z, RAMP_M, PARAPET_M),
  ];
}
const upRamp = (name: string, baseY: number) => ramp(name, baseY, [-IN_X, LANE_IN], [-IN_X, LANE_OUT]);
const downRamp = (name: string, baseY: number) =>
  ramp(`down-${name}`, baseY, [DOWN_IN, STRIP_X], [DOWN_OUT, STRIP_X]);

// 60-degree bays, 2.5 x 5.0 m, nose in. Each row lists its aisle edge, the side it extends to
// (+1: +X), the heading of a parked car (angled with the flow: A southbound, B northbound) and
// which of the ten bay slots it paints (the west row gives its north end to the stair core, and on
// L0 its middle to the square start bays).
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
  /** The slots painted on L0, where they differ. */
  readonly l0Slots?: readonly number[];
}

const allSlots = Array.from({ length: BAY_SLOTS }, (_, k) => k);
export const carparkBayRows: readonly CarparkBayRow[] = [
  { id: 'w', edgeX: AISLE_A[0], side: -1, headingRad: 2 * Math.PI / 3, slots: allSlots.slice(2), l0Slots: [2, 3, 9] },
  { id: 'iw', edgeX: AISLE_A[1], side: 1, headingRad: -2 * Math.PI / 3, slots: allSlots },
  { id: 'ie', edgeX: AISLE_B[0], side: -1, headingRad: Math.PI / 3, slots: allSlots },
  { id: 'e', edgeX: AISLE_B[1], side: 1, headingRad: -Math.PI / 3, slots: allSlots },
];

/** The slots of a row painted on the deck at `y`. */
export const carparkBaySlots = ({ slots, l0Slots }: CarparkBayRow, y: number): readonly number[] =>
  (y === L0 ? l0Slots ?? slots : slots);

/** The bay in `slot` of row `rowId` on the deck at `y`. */
export function carparkBay(rowId: string, slot: number, y: number): OrientedRegion {
  const row = carparkBayRows.find(({ id }) => id === rowId)!;
  return {
    centerM: [row.edgeX + row.side * ROW_DEPTH_M / 2, y, slotZ(slot)],
    halfWidthM: BAY_WIDTH_M / 2, halfLengthM: BAY_LENGTH_M / 2, headingRad: row.headingRad,
  };
}

const START_BAY = { x: [-13.1, AISLE_A[0]], z: 4.4, widthM: 2.7 } as const;
/**
 * Square bays on L0 that face aisle A: a car turns right out of them with the traffic, which it
 * cannot out of an angled one. Free drive starts in the middle one; the others stay free.
 */
export const carparkStartBays: readonly OrientedRegion[] = [-1, 0, 1].map((n) => ({
  centerM: [(START_BAY.x[0] + START_BAY.x[1]) / 2, L0, START_BAY.z + n * START_BAY.widthM],
  halfWidthM: START_BAY.widthM / 2, halfLengthM: (START_BAY.x[1] - START_BAY.x[0]) / 2,
  headingRad: -Math.PI / 2,
}));

/** The core's doors on every deck, side by side on its face towards aisle A (+X): where walkers come and go. */
export const carparkCoreDoors = { x: CORE.x[1], z: [-15.4, -14.8] } as const;

const CROSSING_WIDTH_M = 1.2;
/**
 * Where walkers cross aisle A, two strips along X on each deck: both on its straight, where a car that
 * stops short of one has its tail clear of the junction behind. On L0 the second lies between the angled
 * bays and the start bays.
 */
export const carparkCrossings: readonly {
  readonly y: number; readonly z: number; readonly widthM: number; readonly x: Range;
}[] = [[L0, -1.2], [L1, 5.8], [L2, 2.9]].flatMap(([y, z]) => [-8.7, z!].map((atZ) =>
  ({ y: y!, z: atZ, widthM: CROSSING_WIDTH_M, x: AISLE_A })));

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

/**
 * The street front, up to the roof slab's underside. It is solid but for the way in and the way out,
 * and low over those: from L1, where the chase camera can sink under the deck, it hides the street.
 */
const front = (id: string, x: Range, fromY: number = L0) =>
  box(`carpark-front-${id}`, 'obstacle', 'building', x, [fromY, L2 - SLAB_M], carparkStreet.frontZ);

/** Fronts of the neighbours north and west of the building; those in the east stand against the strip. */
const NEIGHBOUR_Z = -27, NEIGHBOUR_X = -21;
/** A row of houses between the `cuts`, each as high as `heights` says. */
const neighbours = (side: string, cuts: readonly number[], heights: readonly number[],
  place: (along: Range) => readonly [x: Range, z: Range]): LayoutSolid[] => heights.map((top, i) => {
  const [x, z] = place([cuts[i]!, cuts[i + 1]!]);
  return box(`carpark-house-${side}-${i + 1}`, 'obstacle', 'building', x, [L0, top], z);
});

const cabinet = (id: string, y: number, x: Range, z: Range) =>
  box(`carpark-cabinet-${id}`, 'obstacle', 'cabinet', x, [y, y + 1.6], z);
/** The square a mirror stands in, with its post. */
const MIRROR_M = 0.5;

const solids: readonly LayoutSolid[] = [
  ...deck('l1', L1, ['north', 'south']),
  ...deck('l2', L2, ['north']),
  ...upRamp('1', L0),
  ...upRamp('2', L1),
  ...downRamp('1', L0),
  ...downRamp('2', L1),
  // The west strip's inner wall, L0 up to parapet height on the roof.
  box('carpark-ramp-wall', 'obstacle', 'wall', WALL_X, [L0, L2 + PARAPET_M], [HEAD_Z, FOOT_Z]),
  // L0 under the head of ramp 1: closes the wedge below it (top under the ramp's underside).
  box('carpark-ramp-end-wall', 'obstacle', 'wall', [-IN_X, LANE_IN], [L0, 2.3], [HEAD_Z, HEAD_Z + 0.25]),
  // The same two in the east strip.
  box('carpark-ramp-down-wall', 'obstacle', 'wall', [HALF_X, DOWN_IN], [L0, L2 + PARAPET_M], [HEAD_Z, FOOT_Z]),
  box('carpark-ramp-down-end-wall', 'obstacle', 'wall', [DOWN_IN, STRIP_X], [L0, 2.3], [HEAD_Z, HEAD_Z + 0.25]),
  // Roof: the opening over ramp 2's foot.
  box('carpark-parapet-l2-opening', 'obstacle', 'parapet', [-IN_X, LANE_IN], [L2, L2 + PARAPET_M],
    [FOOT_Z, FOOT_Z + 0.25]),
  // L0: the street openings at aisle B and at the foot of the east strip.
  ...northWestParapets('l0', L0, false),
  parapet('l0-south-w', L0, [-HALF_X, AISLE_B[0]], [IN_Z, HALF_Z]),
  parapet('l0-south-e', L0, [AISLE_B[1], IN_X], [IN_Z, HALF_Z]),
  parapet('l0-east', L0, [IN_X, HALF_X], [-HALF_Z, EAST_SOUTH_GAP[0]]),
  parapet('l0-east-lesson', L0, [IN_X, HALF_X], EAST_SOUTH_GAP, 'lesson'),
  parapet('l0-east-corner', L0, [IN_X, DOWN_IN], [IN_Z, HALF_Z]),
  parapet('l0-strip', L0, [DOWN_OUT, STRIP_X], [FOOT_Z, HALF_Z]),
  // L1: the east strip's landings at both ends.
  ...northWestParapets('l1', L1, true),
  parapet('l1-south', L1, [-HALF_X, IN_X], [IN_Z, HALF_Z]),
  parapet('l1-east', L1, [IN_X, HALF_X], [EAST_NORTH_GAP[1], EAST_SOUTH_GAP[0]]),
  ...landingParapets('l1', L1, -1),
  ...landingParapets('l1', L1, 1),
  // L2: a landing at the head only. South of it the edge itself stops a car from the opening over
  // the foot, which the L1 landing's south parapet closes below.
  ...northWestParapets('l2', L2, true),
  parapet('l2-south', L2, [-HALF_X, IN_X], [IN_Z, HALF_Z]),
  parapet('l2-east', L2, [IN_X, HALF_X], [EAST_NORTH_GAP[1], HALF_Z]),
  ...landingParapets('l2', L2, -1),
  ...pillars,
  box('carpark-core', 'obstacle', 'building', CORE.x, [L0, CORE.top], CORE.z),
  // Ticket barrier housing at the entrance, on the island side of aisle B's street end, against the
  // building line.
  box('carpark-barrier', 'obstacle', 'bollard', [AISLE_B[0] - 0.75, AISLE_B[0] - 0.2], [L0, 1.1],
    [IN_Z - 0.6, IN_Z]),
  // In lessons its arm, lowered across the street opening behind the start: the boom is drawn at
  // 0.9-1.0 m but the collider reaches the deck, so a car reversing stops before the south edge.
  box('carpark-barrier-arm', 'obstacle', 'boom', [AISLE_B[0] - 0.2, AISLE_B[1]], [L0, BOOM_TOP_M],
    ARM_Z, 'lesson'),
  front('west', [WEST_X, AISLE_B[0]]),
  front('middle', [AISLE_B[1], DOWN_IN]),
  front('east', [DOWN_OUT, STRIP_X]),
  front('over-in', AISLE_B, carparkStreet.gatewayM),
  front('over-out', [DOWN_IN, DOWN_OUT], carparkStreet.gatewayM),
  // The building over the street, on the front and the shops, and the shops along the far side.
  box('carpark-house-over', 'obstacle', 'building', [WEST_X, carparkStreet.tunnelX], [carparkStreet.passageM, 9],
    carparkStreet.roadZ),
  ...[WEST_X, -16.5, -11, -5.5, 0, 5, 9.5, 14.5, 19, EAST_X].flatMap((x, i, xs) => (i === 0 ? [] : [
    box(`carpark-house-${i}`, 'obstacle', 'building', [xs[i - 1]!, x], [L0, [6.4, 7.2, 6.8][i % 3]!],
      [carparkStreet.roadZ[1], GROUND_Z])])),
  // Its end, and the houses round the other three sides: seen over the parapets, out of every car's reach.
  box('carpark-house-end', 'obstacle', 'building', [STRIP_X, EAST_X], [L0, 7.2], carparkStreet.roadZ),
  ...neighbours('north', [WEST_X, -17.5, -11.5, -5, 1, 7.5, 13, 18.5, EAST_X], [6.6, 8, 5.8, 7.4, 6.2, 8.2, 6.8, 7.6],
    (along) => [along, [-GROUND_Z, NEIGHBOUR_Z]]),
  ...neighbours('west', [NEIGHBOUR_Z, -20.5, -14, -8, -1.5, 4.5, 10.5, 16, carparkStreet.frontZ[0]],
    [6.2, 7.8, 6.8, 8.2, 5.8, 7.4, 6.6, 7.8], (along) => [[WEST_X, NEIGHBOUR_X], along]),
  ...neighbours('east', [NEIGHBOUR_Z, -19, -12.5, -6, 0.5, 7, 13.5, carparkStreet.roadZ[0]],
    [7.6, 8.4, 7.2, 8.8, 7.8, 8.4, 7.4], (along) => [[STRIP_X, EAST_X], along]),
  // Hose cabinets: by the core's doors on every deck, and at the ends of the island where a pillar holds one.
  ...CARPARK_FLOORS_Y.map((y, i) => cabinet(`l${i}-core`, y, [CORE.x[1], CORE.x[1] + 0.3], [-16.8, -16.16])),
  ...[L0, L1].map((y, i) => cabinet(`l${i}-north`, y, [SPINE_X - 0.32, SPINE_X + 0.32],
    [NORTH_EDGE + PILLAR_M, NORTH_EDGE + PILLAR_M + 0.3])),
  cabinet('l1-south', L1, [SPINE_X - 0.32, SPINE_X + 0.32], [SOUTH_EDGE - PILLAR_M - 0.3, SOUTH_EDGE - PILLAR_M]),
  // Round mirrors on posts in the corners the lanes turn before, at the feet and the heads of the ramps.
  ...([['l0-sw', L0], ['l1-sw', L1], ['l1-nw', L1], ['l1-se', L1], ['l1-ne', L1], ['l2-nw', L2], ['l2-ne', L2]] as const)
    .map(([id, y]) => {
      const x = id.endsWith('w') ? -IN_X : DOWN_OUT - MIRROR_M, z = id.includes('-s') ? IN_Z - MIRROR_M : -IN_Z;
      return box(`carpark-mirror-${id}`, 'obstacle', 'mirror', [x, x + MIRROR_M], [y, y + 2.42], [z, z + MIRROR_M]);
    }),
];

/** 80 cm across, on each post under its hood: it looks from its corner into the building. */
const roundMirrors = solids.filter(({ art }) => art === 'mirror').map(({ centerM: [x, y, z], halfExtentsM: [, halfY] }): RoundMirror => {
  const look = [x < 0 ? 1 : -1, z < 0 ? 1 : -1] as const;
  return { at: [x + look[0] * 0.02, y + halfY - 0.51, z + look[1] * 0.02], look, glassM: 0.4 };
});

/** Unseen, across a gateway to the street: only free drive can reach them. */
const end = (id: string, x: Range, fromZ: number) => {
  const { centerM, halfExtentsM } = box(`carpark-end-${id}`, 'obstacle', 'wall', x, [L0, 2], [fromZ, fromZ + 0.5]);
  return { id: `carpark-end-${id}`, centerM, halfExtentsM, only: 'free-drive' as const };
};

const BIKE_HALF_M = 0.95;
/** Rows of motorbikes: four by the stair core, four at each end of the island, where no bay fits. */
const bikeRows: readonly { readonly xs: readonly number[]; readonly z: number; readonly decks: readonly number[] }[] = [
  { xs: [-13.2, -12.4, -11.6, -10.8], z: CORE.z[1] + 0.03 + BIKE_HALF_M, decks: [L0, L1, L2] },
  { xs: [-1.6, -0.8, 0, 0.8], z: -16.2, decks: [L0, L1] },
  { xs: [3, 3.8, 4.6, 5.4], z: 16.2, decks: [L0, L1, L2] },
];
/**
 * Parked cars by row, slot and deck, nose in. None stands in a bay that walkers pass, across from the
 * start, or among the `parkingSpots`.
 */
const parkedCars: readonly (readonly [row: string, slot: number, y: number])[] = [
  ['w', 9, L0], ['e', 7, L1], ['ie', 5, L2],
  ['iw', 1, L0], ['iw', 8, L0], ['ie', 2, L0], ['e', 1, L0], ['e', 6, L0],
  ['iw', 0, L1], ['iw', 9, L1], ['ie', 4, L1], ['e', 1, L1],
  ['iw', 8, L2], ['e', 2, L2],
];
/** Lesson 7 keeps the props it had near its bounds: what came later within its reach is for free drive. */
const lessonReach = (x: number, z: number, y: number) => y === L0 && x > -4 && z > -15;
const props: readonly PropPlacement[] = [
  ...bikeRows.flatMap(({ xs, z, decks }) => decks.flatMap((y) => xs.map((x, i) => ({ x, z, y, i }))))
    .map(({ x, z, y, i }, n): PropPlacement => ({
      id: `carpark-bike-${n + 1}`, kind: 'motorbike', x, z, ...(y === L0 ? {} : { y }),
      yawRad: i % 2 === 0 ? 0 : Math.PI, ...(lessonReach(x, z, y) ? { freeDriveOnly: true } : {}),
    })),
  ...parkedCars.map(([row, slot, y], i): PropPlacement => {
    const { centerM: [x, , z], headingRad } = carparkBay(row, slot, y);
    return {
      id: `carpark-parked-car-${i + 1}`, kind: 'parked-car', x, z, ...(y === L0 ? {} : { y }), yawRad: headingRad,
      ...(lessonReach(x, z, y) ? { freeDriveOnly: true } : {}),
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
// Turn centres: the ramp lines' corners and aisles A and B's ends.
const RAMP_CX = LANE_LINE_X + TURN_M, DOWN_CX = DOWN_LINE_X - TURN_M;
const A_WEST_CX = A_X - TURN_M, A_EAST_CX = A_X + TURN_M, B_WEST_CX = B_X - TURN_M, B_EAST_CX = B_X + TURN_M;
const NORTH_CZ = NORTH_Z + TURN_M, SOUTH_CZ = SOUTH_Z - TURN_M;

/** From aisle A southbound into the south aisle, west, and up the ramp from deck `y`. */
const upFromAisleA = (y: number): RoutePoint[] => [
  ...arc(A_WEST_CX, SOUTH_CZ, 0, 90, y),
  ...arc(RAMP_CX, SOUTH_CZ, 90, 180, y),
  at(LANE_LINE_X, FOOT_Z, y),
  at(LANE_LINE_X, HEAD_Z, y + STOREY_M),
];
/** Arriving at the head of the up ramp on deck `y`: east into the north aisle and down aisle A. */
const arriveUp = (y: number): RoutePoint[] => [
  ...arc(RAMP_CX, NORTH_CZ, 180, 270, y),
  ...arc(A_WEST_CX, NORTH_CZ, 270, 360, y),
];
/** From the north end of aisle B on deck `y`: east along the north aisle and down the ramp. */
const downFromAisleB = (y: number): RoutePoint[] => [
  ...arc(B_EAST_CX, NORTH_CZ, 180, 270, y),
  ...arc(DOWN_CX, NORTH_CZ, 270, 360, y),
  at(DOWN_LINE_X, HEAD_Z, y),
  at(DOWN_LINE_X, FOOT_Z, y - STOREY_M),
];
/** Arriving at the foot of the down ramp on deck `y`: west along the south aisle and up aisle B. */
const arriveDown = (y: number): RoutePoint[] => [
  ...arc(DOWN_CX, SOUTH_CZ, 0, 90, y),
  ...arc(B_EAST_CX, SOUTH_CZ, 90, 180, y),
];

/** In the middle start bay, its nose at the aisle, the sedan's rear bumper 0.35 m from the bay's back. */
const SPAWN = { x: -10.265, z: START_BAY.z, yawRad: -Math.PI / 2 } as const;

// One-way flow on every deck, matching the bay angles: aisle A southbound, aisle B northbound, up
// the west ramps and down the east ones.
const route: readonly RoutePoint[] = [
  // L0: right out of the start bay, down aisle A, west, and up ramp 1.
  at(SPAWN.x, SPAWN.z, L0),
  ...arc(A_WEST_CX, SPAWN.z + TURN_M, 270, 360, L0),
  ...upFromAisleA(L0),
  // L1: east, down aisle A, west, and up ramp 2.
  ...arriveUp(L1),
  ...upFromAisleA(L1),
  // L2 (roof): east, down aisle A, east, up aisle B, east, and down.
  ...arriveUp(L2),
  ...arc(A_EAST_CX, SOUTH_CZ, 180, 90, L2),
  ...arc(B_WEST_CX, SOUTH_CZ, 90, 0, L2),
  ...downFromAisleB(L2),
  // L1: west along the south aisle, up aisle B, east, and down.
  ...arriveDown(L1),
  ...downFromAisleB(L1),
  // L0: west along the south aisle and into aisle B, where the way in joins.
  ...arriveDown(L0),
  at(B_X, 6, L0),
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
    { id: 'start', x: SPAWN.x, y: L0, z: SPAWN.z, yawRad: SPAWN.yawRad },
    { id: 'l0', x: B_X, y: L0, z: 4, yawRad: 0 },
    { id: 'ramp-1', x: LANE_LINE_X, y: L0 + STOREY_M / 2, z: 0, yawRad: 0 },
    { id: 'l1', x: A_X, y: L1, z: -8, yawRad: Math.PI },
    { id: 'ramp-2', x: LANE_LINE_X, y: L1 + STOREY_M / 2, z: 0, yawRad: 0 },
    { id: 'l2', x: B_X, y: L2, z: 0, yawRad: Math.PI },
    { id: 'ramp-down-2', x: DOWN_LINE_X, y: L1 + STOREY_M / 2, z: 0, yawRad: Math.PI },
    { id: 'ramp-down-1', x: DOWN_LINE_X, y: L0 + STOREY_M / 2, z: 0, yawRad: Math.PI },
    { id: 'way-in', x: B_X, y: L0, z: 18.5, yawRad: Math.PI },
    { id: 'way-out', x: DOWN_LINE_X, y: L0, z: 16, yawRad: Math.PI },
  ],
  boundaries: [
    // In the way in, where the lowered arm stands in lessons.
    end('in', [AISLE_B[0] - 0.2, AISLE_B[1]], ARM_Z[0]),
    end('out', [DOWN_IN, DOWN_OUT], carparkStreet.gateZ),
  ],
  roundMirrors,
};
