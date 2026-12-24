import type { GroundPoint, OrientedRegion } from '../../contracts';
import type { PropKind, PropPlacement } from '../props';
import type { LayoutSolid, MapLayout } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `park` (92 x 8 x 52 m): a country road through parkland, traffic on the right. The 5 m road
 * runs along x at z = 0 with no curbs (lanes at z = +/-1.25), over grass. Two gravel lay-bys,
 * 14 x 6 m, open off alternate sides: north (z = 2.5..8.5) at x = -10..4, entered from the +X
 * lane, and south (z = -8.5..-2.5) at x = 8..22, entered from the -X lane. Tree trunks stand
 * 2 m off the asphalt (z = +/-4.5) at least 6 m apart, clear of the lay-bys and their approach,
 * with more trees deeper in the park; their canopies start above 2.2 m. A footpath crosses the
 * road at x = 6 between the lay-bys, with a bench either side. Hedges close the north and south
 * edges (open at the footpath) and low wooden fences the east and west (open at the road).
 * Boulders sit on the verge edges; stones, branches and litter lie on the verges and road edges.
 *
 * Past the fences the road goes on to x = +/-32 and bends towards +Z between belts of bamboo, taller
 * than the chase camera ever stands: traffic comes and goes there out of sight. Unseen boundaries at
 * x = +/-29 end the learner's drive short of it. Behind each hedge gap the footpath meets a bamboo
 * thicket and turns along it both ways, to a nook on either side where walkers start and end.
 *
 * On the grass stand a lotus pond with a fishing platform (north-west), a pavilion (north-east), a
 * banyan with a sugar-cane cart in its shade (south-west) and an exercise corner (south-east), with
 * lamps, signs, bins and flower beds: all out of reach of lesson 3's parking sensors, clear of the
 * walkers and off every driving line. Lawns run on past the hedges to a belt of tall trees that
 * closes the view, with an old temple gate before the northern one.
 */

/** Half of the park's size, inside its hedges and fences: only the road and the footpath go on. */
export const parkSize = { halfX: 30, halfZ: 20 } as const;

export const parkRoad = { centreZ: 0, halfWidthM: 2.5, laneZ: 1.25 } as const;
/** The paved way to the temple, which stops at a closed gate in the northern hedge. */
export const parkTemplePath = { x: -13.2, halfWidthM: 0.65 } as const;
export const parkFootpath = { x: 6, halfWidthM: 0.8 } as const;
/** Beyond the park the middle of the road turns to +Z about (+/-x, z) and runs on to z = endZ. */
export const parkBend = { x: 32, z: 8, radiusM: 8, endZ: 26 } as const;
/**
 * The way from a hedge gap to the nooks, |x| from the footpath and |z|: along the thicket on the
 * line `z`, and out of sight in a nook at `nookX`, `nookZ`.
 */
export const parkThicketPath = { z: 22.3, nookX: 4.2, nookZ: 20.2 } as const;

/** The hedges and fences stand half a metre inside. */
const HALF_X = parkSize.halfX - 0.5;
const HALF_Z = parkSize.halfZ - 0.5;
/** Gap in the edge hedges for the footpath (x = 5..7). */
const GATE = [5, 7] as const;
const TRUNK_HEIGHT_M = 2.6;
const VERGE_TREE_Z = 4.5;
/** Taller than the chase camera's highest place, 5.92 m up. */
const BAMBOO_HEIGHT_M = 6.2;

/** An axis-aligned box from x0..x1, z0..z1 standing on the ground, heightM tall. */
function box(id: string, art: LayoutSolid['art'], [x0, x1]: readonly [number, number],
  [z0, z1]: readonly [number, number], heightM: number): LayoutSolid {
  return {
    id, kind: 'obstacle', art, yawRad: 0,
    centerM: [(x0 + x1) / 2, heightM / 2, (z0 + z1) / 2],
    halfExtentsM: [(x1 - x0) / 2, heightM / 2, (z1 - z0) / 2],
  };
}

const tree = (id: string, x: number, z: number): LayoutSolid =>
  box(`park-tree-${id}`, 'tree-trunk', [x - 0.2, x + 0.2], [z - 0.2, z + 0.2], TRUNK_HEIGHT_M);

type Span = readonly [number, number];

/** Bamboo from |x| = x0..x1 at both ends of the road, z0..z1. */
const roadBamboo = (id: string, [x0, x1]: Span, z: Span): readonly LayoutSolid[] => [
  box(`park-bamboo-w-${id}`, 'bamboo', [-x1, -x0], z, BAMBOO_HEIGHT_M),
  box(`park-bamboo-e-${id}`, 'bamboo', [x0, x1], z, BAMBOO_HEIGHT_M),
];

/** Bamboo x0..x1 to either side of the footpath behind both hedges, |z| = z0..z1. */
const thicket = (id: string, [x0, x1]: Span, [z0, z1]: Span): readonly LayoutSolid[] => {
  const { x } = parkFootpath;
  return ([['nw', -1, 1], ['ne', 1, 1], ['sw', -1, -1], ['se', 1, -1]] as const).map(([corner, sideX, sideZ]) =>
    box(`park-bamboo-${corner}-${id}`, 'bamboo', sideX > 0 ? [x + x0, x + x1] : [x - x1, x - x0],
      sideZ > 0 ? [z0, z1] : [-z1, -z0], BAMBOO_HEIGHT_M));
};

/** A box `lengthM` long and `widthM` wide about (x, z), its length turned by `yawRad` from the x axis. */
const turned = (id: string, art: LayoutSolid['art'], [x, z]: GroundPoint, lengthM: number, widthM: number,
  heightM: number, yawRad: number): LayoutSolid =>
  ({ id, kind: 'obstacle', art, yawRad, centerM: [x, heightM / 2, z], halfExtentsM: [lengthM / 2, heightM / 2, widthM / 2] });

/** A box `sizeX` by `sizeZ` about (x, z). */
const at = (id: string, art: LayoutSolid['art'], x: number, z: number, sizeX: number, sizeZ: number, heightM: number) =>
  turned(id, art, [x, z], sizeX, sizeZ, heightM, 0);

/** The lotus pond: water over |x - x0| <= halfX, |z - z0| <= halfZ, its corners cut off by `cutM`. */
export const parkPond = { x: -20.1, z: 10.1, halfX: 3.2, halfZ: 3.4, cutM: 1.5 } as const;
/** Its stone edge, `EDGE_M` wide and as high as a bench: no car gets into the water. */
const EDGE_M = 0.3, EDGE_HEIGHT_M = 0.45;
const pondEdge = (): readonly LayoutSolid[] => {
  const { x, z, halfX, halfZ, cutM } = parkPond, out = EDGE_M / 2;
  const cutX = halfX - cutM / 2 + out * Math.SQRT1_2, cutZ = halfZ - cutM / 2 + out * Math.SQRT1_2;
  return [
    ...([['n', 1], ['s', -1]] as const).map(([side, sign]) => at(`park-pond-${side}`, 'pond', x, z + sign * (halfZ + out),
      2 * (halfX - cutM) + 0.24, EDGE_M, EDGE_HEIGHT_M)),
    ...([['e', 1], ['w', -1]] as const).map(([side, sign]) => at(`park-pond-${side}`, 'pond', x + sign * (halfX + out), z,
      EDGE_M, 2 * (halfZ - cutM) + 0.24, EDGE_HEIGHT_M)),
    ...([['ne', 1, 1], ['nw', -1, 1], ['se', 1, -1], ['sw', -1, -1]] as const).map(([corner, sx, sz]) =>
      turned(`park-pond-${corner}`, 'pond', [x + sx * cutX, z + sz * cutZ], cutM * Math.SQRT2 + 0.24, EDGE_M, EDGE_HEIGHT_M,
        sx * sz * Math.PI / 4)),
  ];
};

/** The pavilion's middle, and how far its floor and its columns stand from it. */
export const parkPavilion = { x: 23.2, z: 10.4, floorM: 1.9, columnM: 1.6, floorY: 0.45 } as const;
const pavilion = (): readonly LayoutSolid[] => {
  const { x, z, floorM, columnM, floorY } = parkPavilion, part = 'park-pavilion';
  return [
    at(`${part}-floor`, 'pavilion', x, z, 2 * floorM, 2 * floorM, floorY),
    ...([['ne', 1, 1], ['nw', -1, 1], ['se', 1, -1], ['sw', -1, -1]] as const).map(([corner, sx, sz]) =>
      at(`${part}-column-${corner}`, 'pavilion', x + sx * columnM, z + sz * columnM, 0.24, 0.24, 2.8)),
    // Seats with a rail between the columns, open towards the footpath.
    at(`${part}-seat-e`, 'pavilion', x + columnM, z, 0.3, 2 * columnM - 0.24, 1),
    at(`${part}-seat-n`, 'pavilion', x, z + columnM, 2 * columnM - 0.24, 0.3, 1),
    at(`${part}-seat-s`, 'pavilion', x, z - columnM, 2 * columnM - 0.24, 0.3, 1),
    at(`${part}-table`, 'pavilion', x + 0.2, z, 0.8, 0.8, 1.15),
  ];
};

/** What stands on the grass, mostly beside the paths. */
const furniture: readonly LayoutSolid[] = [
  ...pondEdge(),
  at('park-lotus-e', 'lotus', -18.6, 9, 1.9, 2.4, 0.8), at('park-lotus-w', 'lotus', -21.9, 10.9, 1.6, 2.2, 0.75),
  at('park-platform', 'platform', -19.7, 13, 2, 2.6, 1.25),
  ...pavilion(),
  // The banyan, the cart under it, and tables and stools for its customers.
  at('park-banyan', 'banyan', -20.8, -10.6, 1.1, 1.1, 2.6),
  at('park-cart-juice', 'cart', -17.6, -7.5, 1.9, 0.85, 2.1), at('park-cafe-juice', 'cafe', -20.6, -7.4, 2.4, 1.5, 0.75),
  // The exercise corner.
  at('park-exercise-walker', 'exercise', 14.2, -11.4, 1.3, 0.7, 1.45),
  at('park-exercise-twister', 'exercise', 16.6, -12.2, 1.2, 1.2, 1.3),
  at('park-exercise-wheels', 'exercise', 19.4, -11.3, 1.5, 0.45, 1.8),
  at('park-exercise-bars', 'exercise', 21.4, -13.4, 0.65, 2, 1.35),
  // The park's name on a stone wall, and boards on posts.
  at('park-sign-name', 'sign', -12.2, -6.9, 4, 0.3, 1.2), at('park-sign-pond', 'sign', -24.6, 7.6, 1.1, 0.1, 1.45),
  at('park-sign-exercise', 'sign', 12.2, -10.4, 1.7, 0.1, 1.6), at('park-sign-map', 'sign', 8.7, 14.6, 0.1, 1.6, 1.9),
  at('park-sign-grass', 'sign', 11.6, 6.4, 1.3, 0.1, 0.8), at('park-sign-flowers', 'sign', 2.6, -14.2, 0.1, 1.5, 0.9),
  // Lamps along the verges and the paths.
  ...([['nw', -24.6, 4.6], ['ne', 24, 4.6], ['sw', -18, -4.6], ['s', -6, -5.8], ['path-n', 9.2, 9.3], ['path-s', 3.2, -8.4],
    ['pavilion', 19.6, 14.2], ['exercise', 24.2, -14.6]] as const).map(([id, x, z]) => at(`park-lamp-${id}`, 'lamp', x, z, 0.26, 0.26, 3)),
  at('park-bin-n', 'bin', 8, 13, 0.42, 0.75, 0.95), at('park-bin-s', 'bin', 3.9, -13, 0.42, 0.75, 0.95),
  at('park-bin-juice', 'bin', -15.6, -7.6, 0.75, 0.42, 0.95),
  at('park-bench-pond', 'bench', -15.6, 12.6, 0.5, 1.6, 0.45), at('park-bench-banyan', 'bench', -23.4, -9.2, 0.5, 1.6, 0.45),
  // Flower beds and clipped shrubs.
  at('park-plants-n', 'plants', 9, 11.4, 0.9, 2.4, 0.4), at('park-plants-s', 'plants', 3, -11.4, 0.9, 2.4, 0.4),
  at('park-plants-lawn', 'plants', -5.6, 13.6, 3.4, 1.2, 0.4), at('park-plants-se', 'plants', 25.6, -8, 1.2, 2.6, 0.4),
  at('park-shrub-pavilion-n', 'shrub', 20.4, 12.2, 0.9, 0.9, 0.95), at('park-shrub-pavilion-s', 'shrub', 20.4, 8.6, 0.9, 0.9, 0.95),
  at('park-shrub-east', 'shrub', 26.4, 13.4, 2.6, 0.8, 0.7), at('park-shrub-south', 'shrub', -6.4, -9.4, 3, 0.8, 0.7),
  at('park-shrub-sw', 'shrub', -26.2, -7.2, 0.8, 2.4, 0.75), at('park-shrub-path', 'shrub', 9.2, -14.6, 0.9, 0.9, 1),
];

/** Past the hedges, where nobody drives: tall trees that close the view, and the temple's gate and wall before them. */
const beyond: readonly LayoutSolid[] = [
  box('park-grove-nw', 'grove', [-HALF_X, -0.4], [23.9, 25.5], BAMBOO_HEIGHT_M),
  box('park-grove-ne', 'grove', [12.4, HALF_X], [23.9, 25.5], BAMBOO_HEIGHT_M),
  box('park-grove-sw', 'grove', [-31, -0.4], [-25.5, -23.9], BAMBOO_HEIGHT_M),
  box('park-grove-se', 'grove', [12.4, 31], [-25.5, -23.9], BAMBOO_HEIGHT_M),
  ...roadBamboo('out0', [HALF_X, 31], [-23.9, -HALF_Z]),
  box('park-temple-gate', 'temple', [-15.8, -10.6], [22, 22.8], 2.9),
  box('park-temple-wall-w', 'temple', [-21, -15.8], [22.25, 22.55], 1.5),
  box('park-temple-wall-e', 'temple', [-10.6, -5.4], [22.25, 22.55], 1.5),
];

const solids: readonly LayoutSolid[] = [
  // Along the verges, clear of the lay-bys (and 2 m beyond their approach ends) and the footpath.
  ...[-28, -21, -14.5, 9, 15, 21, 27].map((x, i) => tree(`n${i + 1}`, x, VERGE_TREE_Z)),
  ...[-27, -21, -15, -9, -3, 3, 27.5].map((x, i) => tree(`s${i + 1}`, x, -VERGE_TREE_Z)),
  // Deeper in the park.
  ...([[-24, 12], [-17, 15.5], [-9, 12.5], [-2, 15.5], [12, 14], [18.5, 11.5], [24.5, 15.5],
    [-24.5, -12.5], [-17, -15.5], [-10, -11.5], [-2.5, -14.5], [11, -12.5], [17.5, -15.5], [24, -11]] as const)
    .map(([x, z], i) => tree(`p${i + 1}`, x, z)),
  // Benches beside the footpath, seats facing it.
  box('park-bench-n', 'bench', [7.6, 8.1], [10.6, 12.2], 0.45),
  box('park-bench-s', 'bench', [3.9, 4.4], [-12.2, -10.6], 0.45),
  // Clipped hedges along the north and south edges, open where the footpath leaves.
  box('park-hedge-nw', 'hedge', [-HALF_X, GATE[0]], [HALF_Z - 0.5, HALF_Z], 1),
  box('park-hedge-ne', 'hedge', [GATE[1], HALF_X], [HALF_Z - 0.5, HALF_Z], 1),
  box('park-hedge-sw', 'hedge', [-HALF_X, GATE[0]], [-HALF_Z, -HALF_Z + 0.5], 1),
  box('park-hedge-se', 'hedge', [GATE[1], HALF_X], [-HALF_Z, -HALF_Z + 0.5], 1),
  // Low post-and-rail fences along the west and east edges, open where the road leaves.
  box('park-fence-wn', 'fence', [-HALF_X, -HALF_X + 0.15], [4, HALF_Z - 0.5], 1.1),
  box('park-fence-ws', 'fence', [-HALF_X, -HALF_X + 0.15], [-HALF_Z + 0.5, -4], 1.1),
  box('park-fence-en', 'fence', [HALF_X - 0.15, HALF_X], [4, HALF_Z - 0.5], 1.1),
  box('park-fence-es', 'fence', [HALF_X - 0.15, HALF_X], [-HALF_Z + 0.5, -4], 1.1),
  // Bamboo behind the fences and inside the bend, in steps along the verge...
  ...roadBamboo('in1', [HALF_X, 32], [3, 26]), ...roadBamboo('in2', [32, 34], [3.4, 26]),
  ...roadBamboo('in3', [34, 35.5], [4.4, 26]), ...roadBamboo('in4', [35.5, 36.4], [5.6, 26]),
  ...roadBamboo('in5', [36.4, 37], [8, 26]),
  // ...and behind the other fences and round the outside of it.
  ...roadBamboo('out1', [HALF_X, 31], [-HALF_Z, -6]), ...roadBamboo('out2', [HALF_X, 36], [-6, -3.2]),
  ...roadBamboo('out3', [36, 39], [-6, -2.4]), ...roadBamboo('out4', [39, 41], [-6, -0.6]),
  ...roadBamboo('out5', [41, 42.5], [-6, 1.6]), ...roadBamboo('out6', [42.5, 43.3], [-6, 4]),
  ...roadBamboo('out7', [43.3, 45.5], [-6, 26]),
  // The thickets: beside the hedge gap as far as the nook, behind the nook, past it, and across the end.
  ...thicket('near', [1, 3.6], [HALF_Z, 21.3]), ...thicket('nook', [3.6, 4.8], [HALF_Z, 19.8]),
  ...thicket('far', [4.8, 6.4], [HALF_Z, 23.3]), ...thicket('end', [0, 6.4], [23.3, 25]),
  ...furniture,
  ...beyond,
];

/** An unseen wall across the road: only traffic goes on beyond it. */
const end = (id: string, side: 1 | -1) => ({
  id: `park-end-${id}`,
  centerM: [side * 29.25, 1.5, 0] as const,
  halfExtentsM: [0.25, 1.5, 4] as const,
});

const prop = (kind: PropKind, i: number, x: number, z: number, yawRad: number): PropPlacement =>
  ({ id: `park-prop-${kind}-${i + 1}`, kind, x, z, yawRad });

/** A deterministic scatter: `count` placements from x0 every stepM, alternating sides. */
function scatter(kind: PropKind, count: number, x0: number, stepM: number, offsetsZ: readonly number[]) {
  return Array.from({ length: count }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    return prop(kind, i, Math.round((x0 + i * stepM) * 100) / 100, side * offsetsZ[i % offsetsZ.length]!,
      Math.round(((i * 1.7) % Math.PI) * 1000) / 1000);
  });
}

const props: readonly PropPlacement[] = [
  // Boulders on the verge edges, keeping cars off the grass; never on the asphalt.
  ...([[-18, 3.3, 0.4], [12, 3.4, 1.1], [24.5, 3.3, 2.2], [-17.5, -3.3, 0.9], [-6, -3.4, 1.8],
    [0.5, -3.3, 0.2]] as const).map(([x, z, yawRad], i) => prop('rock', i, x, z, yawRad)),
  ...scatter('stone', 10, -26, 5.8, [2.2, 2.6, 3.1, 5.8]),
  ...scatter('branch', 10, -24, 5.6, [2.85, 3.4, 6.2]),
  ...scatter('litter', 10, -27.5, 6.1, [2.4, 3.5, 2.05, 6.6]),
];

const route: readonly GroundPoint[] = [[-25, parkRoad.laneZ], [26.5, parkRoad.laneZ]];

/** A gravel lay-by along the road, from x0 to x1, 6 m deep on the side `side`. */
const layBy = (x0: number, x1: number, side: 1 | -1): OrientedRegion => ({
  centerM: [(x0 + x1) / 2, 0, side * (parkRoad.halfWidthM + 3)],
  halfWidthM: 3, halfLengthM: (x1 - x0) / 2, headingRad: -Math.PI / 2,
});

const HEADINGS = { east: -Math.PI / 2, west: Math.PI / 2, north: Math.PI, south: 0 } as const;
const pose = (id: string, x: number, z: number, heading: keyof typeof HEADINGS) => ({ id, x, y: 0, z, yawRad: HEADINGS[heading] });

export const parkLayout: MapLayout = {
  id: 'park',
  solids,
  props,
  spawn: { x: -25, z: parkRoad.laneZ, yawRad: -Math.PI / 2 },
  route,
  parkingSpots: [layBy(-10, 4, 1), layBy(8, 22, -1)],
  boundaries: [end('west', -1), end('east', 1)],
  // Along the road both ways, up to both bends, in both lay-bys and out on the grass.
  reviewPoses: [
    pose('west-lane', -20, parkRoad.laneZ, 'east'), pose('lay-by-north', -3.6, 4.4, 'east'),
    pose('footpath', 1.5, parkRoad.laneZ, 'east'), pose('east-end', 26, parkRoad.laneZ, 'east'),
    pose('east-lane', 21, -parkRoad.laneZ, 'west'), pose('lay-by-south', 14, -5.4, 'west'),
    pose('west-end', -26, -parkRoad.laneZ, 'west'), pose('pond', -26.8, 10, 'north'),
    pose('pavilion', 17, 8.6, 'east'), pose('banyan', -14.6, -9.6, 'west'), pose('temple', -12.6, 16.4, 'north'),
    pose('hedge-gap', 8.9, -16.4, 'west'),
  ],
};
