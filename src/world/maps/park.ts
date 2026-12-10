import type { GroundPoint, OrientedRegion } from '../../contracts';
import type { PropKind, PropPlacement } from '../props';
import type { LayoutSolid, MapLayout } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `park` (60 x 8 x 40 m): a country road through parkland, traffic on the right. The 5 m road
 * runs along x at z = 0 with no curbs (lanes at z = +/-1.25), over grass. Two gravel lay-bys,
 * 14 x 6 m, open off alternate sides: north (z = 2.5..8.5) at x = -10..4, entered from the +X
 * lane, and south (z = -8.5..-2.5) at x = 8..22, entered from the -X lane. Tree trunks stand
 * 2 m off the asphalt (z = +/-4.5) at least 6 m apart, clear of the lay-bys and their approach,
 * with more trees deeper in the park; their canopies start above 2.2 m. A footpath crosses the
 * road at x = 6 between the lay-bys, with a bench either side. Hedges close the north and south
 * edges (open at the footpath) and low wooden fences the east and west (open at the road).
 * Boulders sit on the verge edges; stones, branches and litter lie on the verges and road edges.
 */

export const parkRoad = { centreZ: 0, halfWidthM: 2.5, laneZ: 1.25 } as const;
export const parkFootpath = { x: 6, halfWidthM: 0.8 } as const;

const HALF_X = 29.5;
const HALF_Z = 19.5;
/** Gap in the edge hedges for the footpath (x = 5..7). */
const GATE = [5, 7] as const;
const TRUNK_HEIGHT_M = 2.6;
const VERGE_TREE_Z = 4.5;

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
];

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

const route: readonly GroundPoint[] = [[-25, parkRoad.laneZ], [27, parkRoad.laneZ]];

/** A gravel lay-by along the road, from x0 to x1, 6 m deep on the side `side`. */
const layBy = (x0: number, x1: number, side: 1 | -1): OrientedRegion => ({
  centerM: [(x0 + x1) / 2, 0, side * (parkRoad.halfWidthM + 3)],
  halfWidthM: 3, halfLengthM: (x1 - x0) / 2, headingRad: -Math.PI / 2,
});

export const parkLayout: MapLayout = {
  id: 'park',
  solids,
  props,
  spawn: { x: -25, z: parkRoad.laneZ, yawRad: -Math.PI / 2 },
  route,
  parkingSpots: [layBy(-10, 4, 1), layBy(8, 22, -1)],
};
