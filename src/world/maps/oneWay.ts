import type { GroundPoint, OrientedRegion } from '../../contracts';
import type { PropPlacement } from '../props';
import type { LayoutSolid, MapLayout } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `roadside`, "Đường 1 chiều" (76 x 8 x 120 m): a one-way Vietnamese shopping street. Traffic runs
 * along -Z in two 2.9 m lanes between kerb faces at x = +/-4.05, with parking bays against the
 * right kerb and shop-houses behind 3.65 m pavements. Right turns at the exit side street, the
 * back street and the return side street lead round a block of shops and back to the main street,
 * all one 5 m lane. Lessons 4 and 9 use the middle (`lessonZ`). The street is drawn on past `playZ`
 * at both ends, where traffic comes and goes and unseen boundaries stop the learner.
 */
export const oneWayStreet = {
  kerbX: 4.05, laneLineX: -1.15, leftLaneX: -2.6, rightLaneX: 0.3, bayX: [1.75, 4.05],
  playZ: [-50, 50], lessonZ: [-15.5, 15.5], zebraZ: -26, zebraHalfWidthM: 1.5,
  exitStreetZ: [-40, -35], returnStreetZ: [36, 41], backLaneX: [24, 29],
  /** Where on the main street a traffic car may pass a stopped learner. */
  passZ: [34, -20],
} as const;

const { kerbX, bayX, laneLineX, rightLaneX, playZ, lessonZ, exitStreetZ, returnStreetZ, backLaneX } = oneWayStreet;

/** Kerbs and houses stop half a metre short of the ground's edge. */
const END_Z = 59.5;
const KERB_WIDTH_M = 0.3;
/** Shop fronts on both sides of the main street. */
const FRONT_X = 8;
/** The block between the main street and the back street, two rows of houses back to back. */
const BLOCK_X: Range = [FRONT_X, 22];
const BLOCK_Z: Range = [-33, 34];
const BLOCK_MIDDLE_X = 15;
/** Fronts across the two side streets, behind 2 m pavements. */
const NORTH_Z = -42;
const SOUTH_Z = 43;
/** Fronts across the back street. */
const EAST_X: Range = [31, 37];

type Range = readonly [from: number, to: number];
type Art = LayoutSolid['art'];

/** An axis-aligned box from x0..x1, z0..z1 standing on the ground, heightM tall. */
function box(id: string, kind: LayoutSolid['kind'], art: Art,
  [x0, x1]: Range, [z0, z1]: Range, heightM: number): LayoutSolid {
  return {
    id: `roadside-${id}`, kind, art, yawRad: 0,
    centerM: [(x0 + x1) / 2, heightM / 2, (z0 + z1) / 2],
    halfExtentsM: [(x1 - x0) / 2, heightM / 2, (z1 - z0) / 2],
  };
}

const curb = (id: string, x: Range, z: Range) => box(`curb-${id}`, 'curb', 'curb', x, z, 0.11);

/** Shop heights, repeated along each row: 4.5-7.5 m on the main street, lower round the back. */
const SHOP_HEIGHTS_M = [5.6, 7.2, 4.8, 6.4, 5.2, 7.5, 6, 4.5, 6.8];
const HOUSE_HEIGHTS_M = [5, 5.8, 4.6, 5.4];

/**
 * Houses wall to wall along `axis` from `from`, one per width, each `across` deep; `first` numbers
 * the first one.
 */
function row(id: string, axis: 'x' | 'z', from: number, across: Range, widths: readonly number[],
  heights: readonly number[], first = 1): readonly LayoutSolid[] {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  let at = from;
  return widths.map((width, i) => {
    const along: Range = [at, round(at + width)];
    at = along[1];
    return box(`${id}${first + i}`, 'obstacle', 'building',
      axis === 'x' ? along : across, axis === 'x' ? across : along, heights[i % heights.length]!);
  });
}

const SHOP_WIDTHS_M = [4.2, 4.6, 3.8, 4.8, 4.4, 5, 3.6, 4.5];
const BACK_WIDTHS_M = [6.8, 6.4, 7, 6.6, 6.7];

/** Centre lines of the furniture: by the kerb (|x| = 4.4..4.95) and at the shop fronts (7.2..8). */
const KERBSIDE_X = 4.68;
const SHOPSIDE_X = 7.6;
/** The far pavement of the back street. */
const BACK_KERBSIDE_X = 29.7;

/** Footprint half extents (across, along the street) and height of each piece of furniture. */
const FURNITURE = {
  pole: { art: 'pole', half: [0.12, 0.12], heightM: 7 },
  tree: { art: 'tree-trunk', half: [0.18, 0.18], heightM: 2.6 },
  bin: { art: 'bin', half: [0.25, 0.3], heightM: 1 },
  sign: { art: 'sign', half: [0.05, 0.05], heightM: 2.6 },
  stall: { art: 'stall', half: [0.4, 1.1], heightM: 2.1 },
  cafe: { art: 'cafe', half: [0.4, 1.2], heightM: 0.75 },
} as const satisfies Readonly<Record<string,
  { readonly art: Art; readonly half: Range; readonly heightM: number }>>;

function furniture(kind: keyof typeof FURNITURE, name: string, x: number, z: number): LayoutSolid {
  const { art, half: [halfX, halfZ], heightM } = FURNITURE[kind];
  return box(`${kind}-${name}`, 'obstacle', art, [x - halfX, x + halfX], [z - halfZ, z + halfZ], heightM);
}

/** Pieces of one kind along a line: `roadside-<kind>-<side><n>`. */
const along = (kind: keyof typeof FURNITURE, side: string, x: number, zs: readonly number[]) =>
  zs.map((z, i) => furniture(kind, `${side}${i + 1}`, x, z));

const solids: readonly LayoutSolid[] = [
  // Main street kerbs; the right one breaks only at the two side-street mouths.
  curb('left', [-kerbX - KERB_WIDTH_M, -kerbX], [-END_Z, END_Z]),
  curb('right', [kerbX, kerbX + KERB_WIDTH_M], [exitStreetZ[1], returnStreetZ[0]]),
  curb('right-north', [kerbX, kerbX + KERB_WIDTH_M], [-END_Z, exitStreetZ[0]]),
  curb('right-south', [kerbX, kerbX + KERB_WIDTH_M], [returnStreetZ[1], END_Z]),
  // Round the block, then round the outside of the loop.
  curb('loop-block-north', [kerbX + KERB_WIDTH_M, backLaneX[0] - KERB_WIDTH_M],
    [exitStreetZ[1], exitStreetZ[1] + KERB_WIDTH_M]),
  curb('loop-block-east', [backLaneX[0] - KERB_WIDTH_M, backLaneX[0]], [exitStreetZ[1], returnStreetZ[0]]),
  curb('loop-block-south', [kerbX + KERB_WIDTH_M, backLaneX[0] - KERB_WIDTH_M],
    [returnStreetZ[0] - KERB_WIDTH_M, returnStreetZ[0]]),
  curb('loop-north', [kerbX + KERB_WIDTH_M, backLaneX[1] + KERB_WIDTH_M],
    [exitStreetZ[0] - KERB_WIDTH_M, exitStreetZ[0]]),
  curb('loop-east', [backLaneX[1], backLaneX[1] + KERB_WIDTH_M], [exitStreetZ[0], returnStreetZ[1]]),
  curb('loop-south', [kerbX + KERB_WIDTH_M, backLaneX[1] + KERB_WIDTH_M],
    [returnStreetZ[1], returnStreetZ[1] + KERB_WIDTH_M]),

  // Left of the main street, 27 shop-houses.
  ...row('house-l', 'z', -END_Z, [-14, -FRONT_X],
    [...SHOP_WIDTHS_M, ...SHOP_WIDTHS_M, ...SHOP_WIDTHS_M, 4.6, 4.8, 4.9], SHOP_HEIGHTS_M),
  // The block: `w` fronts the main street, `e` the back street.
  ...row('block-w', 'z', BLOCK_Z[0], [BLOCK_X[0], BLOCK_MIDDLE_X],
    [...SHOP_WIDTHS_M, 4, 4.2, 3.6, 4.4, 4, 4.6, 3.6, 3.7], SHOP_HEIGHTS_M),
  ...row('block-e', 'z', BLOCK_Z[0], [BLOCK_MIDDLE_X, BLOCK_X[1]],
    [...BACK_WIDTHS_M, ...BACK_WIDTHS_M], HOUSE_HEIGHTS_M),
  // Beyond each side street: 1-4 front the main street (the one at the corner both), 5-7 the
  // side street.
  ...row('house-n', 'z', -END_Z, [FRONT_X, 14], [4.3, 4.6, 4.2, 4.4], SHOP_HEIGHTS_M),
  ...row('house-n', 'x', 14, [-END_Z, NORTH_Z], [5.6, 5.8, 5.6], HOUSE_HEIGHTS_M, 5),
  ...row('house-s', 'z', SOUTH_Z, [FRONT_X, 14], [4.2, 4, 4.4, 3.9], SHOP_HEIGHTS_M),
  ...row('house-s', 'x', 14, [SOUTH_Z, END_Z], [5.6, 5.8, 5.6], HOUSE_HEIGHTS_M, 5),
  // Far side of the back street: houses, the schoolyard wall (z = -12..18), houses.
  ...row('house-e', 'z', NORTH_Z, EAST_X, [7.6, 7.4, 7.5, 7.5], HOUSE_HEIGHTS_M),
  box('wall-school', 'obstacle', 'wall', [EAST_X[0], EAST_X[0] + 0.2], [-12, 18], 2),
  ...row('house-e', 'z', 18, EAST_X, [6.2, 6.3, 6.2, 6.3], HOUSE_HEIGHTS_M, 5),

  // By the kerbs. None on the right in the lesson area, where the lessons read the parking sensors.
  ...along('pole', 'l', -KERBSIDE_X, [-54, -36, -18, 0, 18, 36, 54]),
  ...along('pole', 'r', KERBSIDE_X, [-55, -19, 18, 55]),
  ...along('tree', 'l', -KERBSIDE_X, [-46, -31, -10, 9, 27, 45]),
  ...along('tree', 'r', KERBSIDE_X, [-47, -22, 24, 30, 46]),
  ...along('bin', 'l', -KERBSIDE_X, [-21, 13, 40]),
  ...along('bin', 'r', KERBSIDE_X, [-17, 27]),
  // One-way signs face the traffic; no-entry signs face anyone coming the wrong way.
  furniture('sign', 'one-way-south', KERBSIDE_X, 33),
  furniture('sign', 'one-way-north', KERBSIDE_X, -31),
  furniture('sign', 'no-entry-main', KERBSIDE_X, -43),
  furniture('sign', 'no-entry-exit', 22.5, exitStreetZ[0] - 0.7),
  furniture('sign', 'no-entry-return', KERBSIDE_X, returnStreetZ[1] + 0.7),
  // At the shop fronts, clear of the shop door the zebra leads to.
  ...along('stall', 'l', -SHOPSIDE_X, [-39, -15, 12, 33]),
  ...along('stall', 'r', SHOPSIDE_X, [-31, -11, 13]),
  ...along('cafe', 'l', -SHOPSIDE_X, [-20, 5, 21]),
  ...along('cafe', 'r', SHOPSIDE_X, [-19, 3, 19]),
  // The back street, on its far pavement.
  ...along('pole', 'b', BACK_KERBSIDE_X, [-34, -11, 12, 35]),
  ...along('tree', 'b', BACK_KERBSIDE_X, [-24, -4, 6, 26]),
  ...along('bin', 'b', BACK_KERBSIDE_X, [-16, 20]),
];

const BAY_LENGTH_M = 6.4;
const BAY_CENTER_X = (bayX[0] + bayX[1]) / 2;
/**
 * Every painted bay from north to south. The three at z = -9, 0 and 9 fill the lesson area, and
 * none lies within 6 m of a side-street mouth or 5 m of the zebra. The first and the last lie past
 * the end boundaries and the second across one, so those three always hold a car.
 */
const BAYS: readonly { readonly z: number; readonly free?: true }[] = [
  { z: -55.6 }, { z: -49.2 }, { z: -9 }, { z: 0, free: true }, { z: 9 }, { z: 19, free: true },
  { z: 26 }, { z: 54 },
];

/**
 * Parked cars stand 0.1 m nearer the kerb than their bay's middle: a passing traffic car, turned
 * 20 degrees as it changes lane, swings its corner out to x = 2.083.
 */
const PARKED_X = BAY_CENTER_X + 0.1;

const parkedCars = BAYS.filter(({ free }) => !free).map(({ z }, i): PropPlacement => ({
  id: `roadside-parked-car-${i + 1}`, kind: 'parked-car', x: PARKED_X, z, yawRad: 0,
  // The lessons park their own cars here.
  ...(z > lessonZ[0] && z < lessonZ[1] ? { freeDriveOnly: true as const } : {}),
}));

/** Motorbikes stand along the shop fronts, clear of the walking lines; none in the lesson area. */
const bikes = [
  ...[-45, -42.8, -33, 25, 27.2, 39.5].map((z) => [-SHOPSIDE_X, z] as const),
  ...[-46, -22.5, 23, 25.2, 27.4, 46].map((z) => [SHOPSIDE_X, z] as const),
].map(([x, z], i): PropPlacement =>
  ({ id: `roadside-bike-${i + 1}`, kind: 'motorbike', x, z, yawRad: 0 }));

/** An unseen wall across the street, its inner face on the end of the drive. */
const end = (id: string, z: number) => ({
  id: `roadside-end-${id}`,
  centerM: [0, 1, z + Math.sign(z) * 0.25] as const,
  halfExtentsM: [FRONT_X, 1, 0.25] as const,
});

const middle = ([from, to]: Range) => (from + to) / 2;
const spawn = { x: rightLaneX, z: 20, yawRad: 0 };

// Once round the loop in the right-hand lane and back to the spawn.
const route: readonly GroundPoint[] = [
  [spawn.x, spawn.z],
  [rightLaneX, middle(exitStreetZ)],
  [middle(backLaneX), middle(exitStreetZ)],
  [middle(backLaneX), middle(returnStreetZ)],
  [rightLaneX, middle(returnStreetZ)],
  [spawn.x, spawn.z],
];

export const oneWayLayout: MapLayout = {
  id: 'roadside',
  solids,
  props: [...bikes, ...parkedCars],
  spawn,
  route,
  /** Every painted bay, taken or free. */
  parkingSpots: BAYS.map(({ z }): OrientedRegion => ({
    centerM: [BAY_CENTER_X, 0, z], halfWidthM: (bayX[1] - bayX[0]) / 2, halfLengthM: BAY_LENGTH_M / 2,
    headingRad: 0,
  })),
  /**
   * Down the whole street from its south end, at the spawn, then round the loop. At `north-end` a
   * car stands across both lanes with the traffic queued behind it, where most is drawn at once.
   */
  reviewPoses: [
    { id: 'south-end', x: rightLaneX, y: 0, z: 46, yawRad: 0 },
    { id: 'spawn', x: spawn.x, y: 0, z: spawn.z, yawRad: 0 },
    { id: 'lesson-area', x: rightLaneX, y: 0, z: 6, yawRad: 0 },
    { id: 'zebra', x: rightLaneX, y: 0, z: -18, yawRad: 0 },
    { id: 'exit-corner', x: rightLaneX, y: 0, z: -30, yawRad: 0 },
    { id: 'north-end', x: laneLineX, y: 0, z: -47, yawRad: 0 },
    { id: 'exit-street', x: 10, y: 0, z: middle(exitStreetZ), yawRad: -Math.PI / 2 },
    { id: 'back-street', x: middle(backLaneX), y: 0, z: -28, yawRad: Math.PI },
    { id: 'return-street', x: 20, y: 0, z: middle(returnStreetZ), yawRad: Math.PI / 2 },
  ],
  boundaries: [end('north', playZ[0]), end('south', playZ[1])],
  ownLessonBays: true,
};
