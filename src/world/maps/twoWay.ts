import type { GroundPoint, OrientedRegion } from '../../contracts';
import type { PropPlacement } from '../props';
import type { LayoutSolid, MapLayout } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `two-way` (88 x 6 x 52 m): a small Vietnamese street with traffic on the right. The road runs
 * along x, two 3 m lanes either side of a dashed centre line at z = 0, between 0.3 x 0.11 m curbs
 * at z = +/-3.15 (kerb faces at z = +/-3). Flush tiled sidewalks run from the curbs to z = +/-6.5,
 * where two-to-three-storey shop-houses stand; on the south side, east of x = 4, a school yard
 * fence with the school behind it. Three cars are parked bumper to bumper against the north
 * (z = +3) kerb with two 7 m parallel-parking gaps between them; drivers heading +X pass them on
 * the centre line, as on any narrow street. Pedestrians cross at a zebra at x = 20 and, without
 * markings, at x = -14; motorbikes stand on both sidewalks clear of the crossings.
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

export const twoWayLayout: MapLayout = {
  id: 'two-way',
  solids,
  props,
  spawn: { x: -24, z: 1.5, yawRad: -Math.PI / 2 },
  route,
  parkingSpots: [0, 1].map((i) => gap((parkedX[i]! + parkedX[i + 1]!) / 2)),
  boundaries: [end('west', -1), end('east', 1)],
};
