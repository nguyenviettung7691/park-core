import type { GroundPoint, OrientedRegion } from '../../contracts';
import type { PropPlacement } from '../props';
import type { LayoutSolid, MapLayout } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `two-way` (88 x 8 x 52 m): a small Vietnamese street with traffic on the right. The road runs
 * along x, two 3 m lanes either side of a dashed centre line at z = 0, between 0.3 x 0.11 m curbs
 * at z = +/-3.15 (kerb faces at z = +/-3). Flush tiled sidewalks run from the curbs to z = +/-6.5,
 * where two-to-three-storey shop-houses stand; on the south side, east of x = 4, a school yard
 * fence with the school behind it. Three cars are parked bumper to bumper against the north
 * (z = +3) kerb with two 7 m parallel-parking gaps between them; drivers heading +X pass them on
 * the centre line, as on any narrow street. Pedestrians cross at a zebra at x = 20 and, without
 * markings, at x = -14; motorbikes stand on both sidewalks clear of the crossings. Stalls, carts, trees,
 * poles and a bus stop stand where nobody walks and out of reach of lesson 8's parking sensors.
 *
 * Each end of the road is a junction with a cross street, x = +/-34 to +/-40, where traffic comes from
 * and goes to round the corners, turning right. Unseen boundaries at x = +/-29 end the learner's drive
 * short of them, and houses close everything else: the cross streets run between blank walls, and the
 * only way out of the school yard is its gate.
 */

/** Crossing points along x: the zebra (painted, `zebraHalfWidthM` either side) and the mid-block. */
export const twoWayCrossings = { zebraX: 20, zebraHalfWidthM: 1.5, midBlockX: -14 } as const;

const HALF_X = 29.5;
/** The near and far sides of the cross streets, and how far they and the scenery run. */
const CROSS_X = [34, 40] as const;
const EDGE_X = 43.5, EDGE_Z = 25.5;
const KERB_Z = 3;
/** The kerbs turn into the cross streets on this radius (to the kerb face). */
const CORNER_M = 4;
const SIDEWALK_Z = 6.5;
const BACK_Z = 14.5;

/** An axis-aligned box from x0..x1, z0..z1 standing on the ground, heightM tall. */
function box(id: string, kind: LayoutSolid['kind'], art: LayoutSolid['art'],
  [x0, x1]: readonly [number, number], [z0, z1]: readonly [number, number], heightM: number): LayoutSolid {
  return {
    id, kind, art, yawRad: 0,
    centerM: [(x0 + x1) / 2, heightM / 2, (z0 + z1) / 2],
    halfExtentsM: [(x1 - x0) / 2, heightM / 2, (z1 - z0) / 2],
  };
}

/** A row of shop-houses from x0 eastwards, one per width, fronts on the sidewalk edge. */
function shopHouses(side: 'n' | 's', x0: number, widths: readonly number[], heights: readonly number[]) {
  const z: readonly [number, number] = side === 'n' ? [SIDEWALK_Z, BACK_Z] : [-BACK_Z, -SIDEWALK_Z];
  let x = x0;
  return widths.map((width, i) => {
    const solid = box(`two-way-house-${side}${i + 1}`, 'obstacle', 'building',
      [x, Math.round((x + width) * 1000) / 1000], z, heights[i]!);
    x += width;
    return solid;
  });
}

const round = (value: number) => Math.round(value * 1000) / 1000;

/** A rounded kerb corner from the straight kerb to the house wall on the cross street, in short straights. */
function curbCorner(id: string, sideX: 1 | -1, sideZ: 1 | -1): readonly LayoutSolid[] {
  const pieces = 5;
  // From the wall, where the arc has come to the house fronts, to the straight kerb.
  const fromRad = Math.asin((KERB_Z + CORNER_M - SIDEWALK_Z) / CORNER_M);
  const stepRad = (Math.PI / 2 - fromRad) / pieces;
  return Array.from({ length: pieces }, (_, i): LayoutSolid => {
    const angleRad = fromRad + (i + 0.5) * stepRad;
    // The ends of its face on the arc, half its width inwards.
    const middleM = CORNER_M * Math.cos(stepRad / 2) - 0.15;
    return {
      id: `two-way-curb-corner-${id}${i + 1}`, kind: 'curb', art: 'curb',
      centerM: [round(sideX * (CROSS_X[0] - CORNER_M + middleM * Math.cos(angleRad))), 0.055,
        round(sideZ * (KERB_Z + CORNER_M - middleM * Math.sin(angleRad)))],
      halfExtentsM: [round(CORNER_M * Math.sin(stepRad / 2)), 0.055, 0.15],
      yawRad: sideX * sideZ * (angleRad - Math.PI / 2),
    };
  });
}

/** Where the straight kerbs end and the corners begin. */
const CURB_X = CROSS_X[0] - CORNER_M;

/**
 * The kerbs, for the art: straight as far as x = +/-`straightX`, then round a quarter of `cornerM` about
 * (`straightX`, `kerbZ` + `cornerM`) to the houses at z = +/-`houseZ`, the face towards the road. The
 * cross streets run between `crossX`.
 */
export const twoWayKerbs = { straightX: CURB_X, cornerM: CORNER_M, kerbZ: KERB_Z, widthM: 0.3, houseZ: SIDEWALK_Z,
  crossX: CROSS_X, edgeZ: EDGE_Z } as const;

/** A tree in a square brick planter: the trunk, and the box round its foot. */
const streetTree = (id: string, x: number, z: number): readonly LayoutSolid[] => [
  box(`two-way-tree-${id}`, 'obstacle', 'tree-trunk', [x - 0.11, x + 0.11], [z - 0.11, z + 0.11], 2.6),
  box(`two-way-plants-${id}`, 'obstacle', 'plants', [x - 0.45, x + 0.45], [z - 0.45, z + 0.45], 0.45),
];

const pole = (id: string, x: number, z: number) =>
  box(`two-way-pole-${id}`, 'obstacle', 'pole', [x - 0.13, x + 0.13], [z - 0.13, z + 0.13], 7);
const roadSign = (id: string, x: number, z: number) =>
  box(`two-way-sign-${id}`, 'obstacle', 'sign', [x - 0.04, x + 0.04], [z - 0.04, z + 0.04], 2.95);
const bin = (id: string, x: number, z: number) =>
  box(`two-way-bin-${id}`, 'obstacle', 'bin', [x - 0.3, x + 0.3], [z - 0.28, z + 0.28], 1);

/**
 * What stands on the pavements and in the school yard. Walkers need most of the pavement in between
 * (`roomM` in the schedule), and lesson 8's sensors see 2.55 m past its `drivingBounds`.
 */
const furniture: readonly LayoutSolid[] = [
  // Western shops, both sides.
  box('two-way-stall-fruit', 'obstacle', 'stall', [-29.2, -27.1], [5.5, 6.45], 2.15),
  box('two-way-cafe-n2', 'obstacle', 'cafe', [-24.8, -22], [5.35, 6.4], 0.75),
  box('two-way-cart-xoi', 'obstacle', 'cart', [-21.1, -19.5], [5.6, 6.4], 1.95),
  ...streetTree('nw', -25.3, 4.05),
  pole('nw', -28.6, 3.75),
  bin('nw', -27.8, 3.85),
  roadSign('children', -22, 3.6),
  pole('n', -19.15, 3.75),
  box('two-way-stall-veg', 'obstacle', 'stall', [-29.2, -27.1], [-6.45, -5.6], 2.15),
  ...streetTree('sw', -28.4, -4.05),
  // Along the school railing, for the children coming out.
  box('two-way-cart-banhmi', 'obstacle', 'cart', [4.9, 6.5], [-6.45, -5.65], 1.95),
  box('two-way-cart-kem', 'obstacle', 'cart', [8.1, 9.5], [-6.45, -5.65], 1.95),
  box('two-way-stall-toys', 'obstacle', 'stall', [10.7, 12.5], [-6.45, -5.65], 2.15),
  pole('s', 12.5, -3.75),
  // Past the zebra.
  roadSign('zebra', 24.7, -3.6),
  pole('se', 25.4, -3.75),
  box('two-way-shelter', 'obstacle', 'shelter', [25.2, 28.4], [-6.4, -5], 2.6),
  bin('se', 26.3, -3.85),
  ...streetTree('se', 28.5, -4.05),
  pole('ne', 26.5, 3.75),
  ...streetTree('ne', 28.5, 4.05),
  box('two-way-stall-shoes', 'obstacle', 'stall', [26.4, 28.8], [5.55, 6.45], 2.15),
  // On the corners, out of the learner's reach.
  ...streetTree('corner-nw', -31.1, 5.35), ...streetTree('corner-ne', 31.1, 5.35),
  ...streetTree('corner-sw', -31.1, -5.35), ...streetTree('corner-se', 31.1, -5.35),
  // The school: gate posts round the railing's ends, no narrower than the way in, two old trees,
  // the flag and benches along the wall.
  box('two-way-gate-west', 'obstacle', 'gate', [13.5, 14], [-6.88, -6.495], 3.3),
  box('two-way-gate-east', 'obstacle', 'gate', [18, 18.5], [-6.88, -6.495], 3.3),
  box('two-way-tree-yard-west', 'obstacle', 'tree-trunk', [8.55, 8.85], [-7.6, -7.3], 2.8),
  box('two-way-tree-yard-east', 'obstacle', 'tree-trunk', [23.15, 23.45], [-7.6, -7.3], 2.8),
  box('two-way-flagpole', 'obstacle', 'flagpole', [12.55, 12.65], [-10.4, -10.3], 7.6),
  box('two-way-bench-west', 'obstacle', 'bench', [8.2, 9.8], [-10.9, -10.45], 0.45),
  box('two-way-bench-east', 'obstacle', 'bench', [21.2, 22.8], [-10.9, -10.45], 0.45),
];

const solids: readonly LayoutSolid[] = [
  box('two-way-curb-north', 'curb', 'curb', [-CURB_X, CURB_X], [KERB_Z, KERB_Z + 0.3], 0.11),
  box('two-way-curb-south', 'curb', 'curb', [-CURB_X, CURB_X], [-KERB_Z - 0.3, -KERB_Z], 0.11),
  ...curbCorner('nw', -1, 1), ...curbCorner('ne', 1, 1), ...curbCorner('sw', -1, -1), ...curbCorner('se', 1, -1),
  // North side: 14 shop-houses, x = -29.5..29.5.
  ...shopHouses('n', -HALF_X, [4.2, 3.8, 4.6, 4, 5, 3.6, 4.4, 4.8, 3.8, 4.2, 4.6, 4, 3.6, 4.4],
    [5.2, 6, 4.6, 5.6, 4.8, 5.9, 5, 4.5, 5.8, 5.3, 4.7, 6, 5.1, 5.5]),
  // South side: 8 shop-houses to x = 4, then the school fence (gate at x = 14..18) and the school.
  ...shopHouses('s', -HALF_X, [4.4, 3.8, 4.2, 4.8, 3.6, 4.6, 4, 4.1],
    [5.5, 4.7, 5.9, 5.1, 6, 4.6, 5.4, 5.8]),
  box('two-way-fence-west', 'obstacle', 'fence', [4, 14], [-SIDEWALK_Z - 0.2, -SIDEWALK_Z], 1.8),
  box('two-way-fence-east', 'obstacle', 'fence', [18, HALF_X], [-SIDEWALK_Z - 0.2, -SIDEWALK_Z], 1.8),
  box('two-way-school', 'obstacle', 'building', [6, 28], [-BACK_Z, -11], 5.6),
  // The corner houses, past the boundaries.
  box('two-way-house-nw', 'obstacle', 'building', [-CROSS_X[0], -HALF_X], [SIDEWALK_Z, BACK_Z], 5.8),
  box('two-way-house-ne', 'obstacle', 'building', [HALF_X, CROSS_X[0]], [SIDEWALK_Z, BACK_Z], 5.4),
  box('two-way-house-sw', 'obstacle', 'building', [-CROSS_X[0], -HALF_X], [-BACK_Z, -SIDEWALK_Z], 5.3),
  box('two-way-house-se', 'obstacle', 'building', [HALF_X, CROSS_X[0]], [-BACK_Z, -SIDEWALK_Z], 5.7),
  // Houses behind them all, along the cross streets as far as those run; to the south they close the
  // school yard either side of the school.
  box('two-way-block-n', 'obstacle', 'building', [-CROSS_X[0], CROSS_X[0]], [BACK_Z, EDGE_Z], 5.8),
  box('two-way-block-s', 'obstacle', 'building', [-CROSS_X[0], CROSS_X[0]], [-EDGE_Z, -BACK_Z], 5.8),
  // The far side of the cross streets.
  box('two-way-block-w1', 'obstacle', 'building', [-EDGE_X, -CROSS_X[1]], [-EDGE_Z, -8], 5.2),
  box('two-way-block-w2', 'obstacle', 'building', [-EDGE_X, -CROSS_X[1]], [-8, 0], 6),
  box('two-way-block-w3', 'obstacle', 'building', [-EDGE_X, -CROSS_X[1]], [0, 7], 4.9),
  box('two-way-block-w4', 'obstacle', 'building', [-EDGE_X, -CROSS_X[1]], [7, EDGE_Z], 5.7),
  box('two-way-block-e1', 'obstacle', 'building', [CROSS_X[1], EDGE_X], [-EDGE_Z, -7], 5.6),
  box('two-way-block-e2', 'obstacle', 'building', [CROSS_X[1], EDGE_X], [-7, 1], 5),
  box('two-way-block-e3', 'obstacle', 'building', [CROSS_X[1], EDGE_X], [1, 9], 5.9),
  box('two-way-block-e4', 'obstacle', 'building', [CROSS_X[1], EDGE_X], [9, EDGE_Z], 5.1),
  ...furniture,
];

/** An unseen wall across the road and the school yard: only traffic goes on beyond it. */
const end = (id: string, side: 1 | -1) => ({
  id: `two-way-end-${id}`,
  centerM: [side * 29.25, 1.5, (SIDEWALK_Z - BACK_Z) / 2] as const,
  halfExtentsM: [0.25, 1.5, (SIDEWALK_Z + BACK_Z) / 2] as const,
});

/**
 * Doors that walkers come out of and go in at: a point on the front, and the way it faces. The shops
 * are open right across; the generator draws the school's door.
 */
export const twoWayDoors = {
  n4: { at: [twoWayCrossings.midBlockX, SIDEWALK_Z], facing: [0, -1] },
  n6: { at: [-6.6, SIDEWALK_Z], facing: [0, -1] },
  n12: { at: [twoWayCrossings.zebraX, SIDEWALK_Z], facing: [0, -1] },
  n13: { at: [23.6, SIDEWALK_Z], facing: [0, -1] },
  s1: { at: [-26, -SIDEWALK_Z], facing: [0, 1] },
  s4: { at: [twoWayCrossings.midBlockX, -SIDEWALK_Z], facing: [0, 1] },
  s8: { at: [3.4, -SIDEWALK_Z], facing: [0, 1] },
  /** Straight in from the school gate. */
  school: { at: [16, -11], facing: [0, 1] },
} as const satisfies Readonly<Record<string, { readonly at: GroundPoint; readonly facing: GroundPoint }>>;

/** Parked cars hug the north kerb: 1.8 m wide, 2 cm off the kerb face. */
const PARKED_Z = 2.08;
const PARKED_GAP_M = 7;
const CAR_LENGTH_M = 4.6;
const ROW_X0 = -11.5;
const parkedX = [0, 1, 2].map((i) => ROW_X0 + CAR_LENGTH_M / 2 + i * (CAR_LENGTH_M + PARKED_GAP_M));

/** Bikes stand across the sidewalk, front wheel towards the road, 0.2 m in from the curb. */
const BIKE_Z = 4.45;
const bike = (id: string, x: number, side: 1 | -1): PropPlacement =>
  ({ id, kind: 'motorbike', x, z: side * BIKE_Z, yawRad: side > 0 ? 0 : Math.PI });

const props: readonly PropPlacement[] = [
  ...[-5.2, -4.4, -3.6, 24.6, 25.4].map((x, i) => bike(`two-way-bike-n${i + 1}`, x, 1)),
  ...[-21, -20.2].map((x, i) => bike(`two-way-bike-s${i + 1}`, x, -1)),
  ...parkedX.map((x, i): PropPlacement =>
    ({ id: `two-way-parked-car-${i + 1}`, kind: 'parked-car', x, z: PARKED_Z, yawRad: -Math.PI / 2 })),
];

// Along the right-hand lane, out to the centre line past the parked row, and back, up to the boundary.
const route: readonly GroundPoint[] = [[-24, 1.5], [-19, 1.5], [-15, 0], [19.5, 0], [23.5, 1.5], [26.5, 1.5]];

/** A gap between two parked cars, 2.4 m wide from the kerb face, 6.8 m of its 7 m long. */
const gap = (x: number): OrientedRegion =>
  ({ centerM: [x, 0, KERB_Z - 0.02 - 1.2], halfWidthM: 1.2, halfLengthM: 3.4, headingRad: -Math.PI / 2 });

const pose = (id: string, x: number, z: number, heading: 'east' | 'west') =>
  ({ id, x, y: 0, z, yawRad: heading === 'east' ? -Math.PI / 2 : Math.PI / 2 });

export const twoWayLayout: MapLayout = {
  id: 'two-way',
  solids,
  props,
  spawn: { x: -24, z: 1.5, yawRad: -Math.PI / 2 },
  route,
  parkingSpots: [0, 1].map((i) => gap((parkedX[i]! + parkedX[i + 1]!) / 2)),
  boundaries: [end('west', -1), end('east', 1)],
  reviewPoses: [
    pose('west-shops', -24, 1.5, 'east'), pose('mid-block', -17.5, 0.5, 'east'),
    pose('parked-row', -2, -0.45, 'east'), pose('school-gate', 11, -1.79, 'west'),
    pose('zebra', 17, 0, 'east'), pose('bus-stop', 22.5, -1.79, 'east'), pose('east-end', 26, 1.5, 'east'),
    pose('east-back', 26, -1.79, 'west'), pose('row-back', -9, -1.79, 'west'),
    pose('west-end', -26, -1.79, 'west'), pose('school-yard', 20, -8.7, 'west'),
  ],
};
