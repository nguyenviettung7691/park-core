import type { GroundPoint, OrientedRegion } from '../../contracts';
import type { PropPlacement } from '../props';
import type { LayoutSolid, MapLayout } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `alley` (40 x 8 x 56 m): a Vietnamese residential lane (ngõ) shaped like a Z. Lane A runs south
 * along x = -12 from the spawn, a cross lane runs east along z = -2, and lane C runs south along
 * x = 12. Every lane is 3.2 m between two-to-three-storey tube houses, and the inside corners are
 * square. A sedan's front corner sweeps a 6.1 m radius at full lock, so on the outside of each
 * corner the houses stand back 1.2-1.4 m (a small yard), without which no car could turn in one go.
 * The cross lane runs on past its corner into a short dead end (a nose-in parking spot) and has a
 * 13.6 m parallel bay on its north side with one parked car. Rows of parked motorbikes against the
 * inside walls of lane A and lane C, clear of the corners, narrow the clear width to 2.47 m.
 *
 * Traffic goes the learner's way. It comes out of a side lane behind lane A's end, by a gateway at
 * z = -9, and leaves by the far end of lane C, at z = -19. An unseen boundary in each gateway ends
 * the learner's drive; beyond it the lane bends out of sight, and there cars start and end.
 *
 * Furniture stands in the yards and against the walls, 0.4 m or more off every line a car drives and
 * clear of wherever a walker may step: a tea stall, pot plants, a bin, a shrine and three power poles.
 */

/** An axis-aligned box from x0..x1, z0..z1 standing on the ground, heightM tall. */
function box(id: string, art: LayoutSolid['art'], [x0, x1]: readonly [number, number],
  [z0, z1]: readonly [number, number], heightM: number): LayoutSolid {
  return {
    id, kind: 'obstacle', art, yawRad: 0,
    centerM: [(x0 + x1) / 2, heightM / 2, (z0 + z1) / 2],
    halfExtentsM: [(x1 - x0) / 2, heightM / 2, (z1 - z0) / 2],
  };
}

const house = (id: string, x0: number, x1: number, z0: number, z1: number, heightM: number) =>
  box(`alley-house-${id}`, 'building', [x0, x1], [z0, z1], heightM);

const solids: readonly LayoutSolid[] = [
  // West of lane A: fronts at x = -13.6, standing back to -15 beside corner 1 (w2, w3).
  house('w1', -19.5, -13.6, -9.6, -4.8, 6.4),
  house('w2', -19.5, -15, -4.8, -0.6, 5.2),
  house('w3', -19.5, -15, -0.6, 3.6, 7.5),
  house('w4', -19.5, -13.6, 3.6, 7.6, 5.8),
  house('w5', -19.5, -13.6, 7.6, 11.4, 6.9),
  house('w6', -19.5, -13.6, 11.4, 15.4, 5.5),
  house('w7', -19.5, -13.6, 15.4, 19.5, 7.1),
  // East of lane A; n1 makes the square inside corner 1 at (-10.4, -0.4).
  house('n1', -10.4, -6, -0.4, 4, 6.6),
  house('e1', -10.4, -6, 4, 8.2, 6),
  house('e2', -10.4, -6, 8.2, 12, 7.2),
  house('e3', -10.4, -6, 12, 15.8, 5.4),
  house('e4', -10.4, -6, 15.8, 19.5, 6.8),
  // North of the cross lane, then behind its parallel bay (z = -0.4..2.2, x = 0..13.6).
  house('n2', -6, -3, -0.4, 4, 5.6),
  house('n3', -3, 0, -0.4, 4, 7),
  house('n4', 0, 4.6, 2.2, 8.2, 6.2),
  house('n5', 4.6, 9.2, 2.2, 8.2, 7.4),
  house('n6', 9.2, 13.6, 2.2, 8.2, 5.3),
  house('n7', 13.6, 19.5, -0.4, 5.6, 6.5),
  // South of the cross lane: fronts at z = -3.6, standing back to -5.2 beside corner 1 (s1, s2),
  // which a car coming out of the gateway turns round at full lock with 0.12 m to spare;
  // s6 makes the square inside corner 2 at (10.4, -3.6).
  house('s1', -10.4, -7.2, -9.6, -5.2, 5.9),
  house('s2', -7.2, -4, -9.6, -5.2, 7.3),
  house('s3', -4, 0, -9.6, -3.6, 5.5),
  house('s4', 0, 3.6, -9.6, -3.6, 6.7),
  house('s5', 3.6, 7, -9.6, -3.6, 5),
  house('s6', 7, 10.4, -9.6, -3.6, 6.1),
  // Lane C: west fronts at x = 10.4; east fronts at 13.6, standing back to 14.8 beside corner 2.
  house('c1', 4.4, 10.4, -13.4, -9.6, 7.1),
  house('c2', 4.4, 10.4, -17, -13.4, 5.6),
  house('c3', 4.4, 10.4, -19.5, -17, 6.4),
  house('c4', 14.8, 19.5, -6.8, -3.6, 5.8),
  house('c5', 14.8, 19.5, -10, -6.8, 7),
  house('c6', 13.6, 19.5, -14.6, -10, 5.4),
  house('c7', 13.6, 19.5, -19.5, -14.6, 6.6),
  // Back-to-back houses filling the blocks behind the lane fronts.
  box('alley-block-n1', 'building', [-6, 0], [4, 19.5], 5.6),
  box('alley-block-n2', 'building', [0, 13.6], [8.2, 19.5], 6.2),
  box('alley-block-n3', 'building', [13.6, 19.5], [5.6, 19.5], 5.2),
  // Round the side lane behind lane A, which turns east out of sight: x = -13.6..-10.4 down to
  // z = -14, cutting the inside corner, then z = -18..-14 as far as x = 3.
  box('alley-block-s-west', 'building', [-19.5, -13.6], [-27.5, -9.6], 6.8),
  box('alley-block-s-corner', 'building', [-10.4, -9.4], [-12, -9.6], 7.2),
  box('alley-block-s-inner', 'building', [-9.4, 4.4], [-14, -9.6], 7.2),
  box('alley-block-s-end', 'building', [3, 4.4], [-18, -14], 7.2),
  box('alley-block-s-south', 'building', [-13.6, 4.4], [-23, -18], 6.6),
  // Round the far end of lane C, which turns west out of sight: down to z = -27, then
  // z = -27..-23 as far as x = -4.
  box('alley-block-c-east', 'building', [14.2, 19.5], [-27.5, -19.5], 7.3),
  box('alley-block-c-inner', 'building', [4.4, 10.4], [-23, -19.5], 6.9),
  box('alley-block-c-end', 'building', [-13.6, -4], [-27.5, -23], 6.7),
  box('alley-block-c-south', 'building', [-4, 14.2], [-27.5, -27], 6.5),
  // Behind the shut gate at the head of lane A.
  box('alley-block-n4', 'building', [-19.5, -6], [19.5, 27.5], 6.3),
  box('alley-block-n5', 'building', [-6, 6.8], [19.5, 27.5], 5.9),
  box('alley-block-n6', 'building', [6.8, 19.5], [19.5, 27.5], 6.7),
  // The shut gate at the head of lane A and the cross lane's dead end.
  box('alley-gate-a', 'wall', [-13.6, -10.4], [19, 19.5], 2.6),
  box('alley-end-x', 'wall', [19.2, 19.5], [-3.6, -0.4], 2.6),
  // Furniture. In the yard at corner 1: a tea stall in front of house w2, plants and a pole by w3.
  box('alley-stall-tea', 'stall', [-14.96, -13.9], [-4.76, -3.4], 2.3),
  box('alley-plants-w', 'plants', [-14.97, -14.5], [2.5, 3.2], 0.9),
  box('alley-pole-w', 'pole', [-14.41, -14.19], [3.31, 3.53], 7.2),
  // Behind the start, past the bikes of lane A.
  box('alley-plants-a', 'plants', [-10.8, -10.42], [15.9, 17.7], 0.9),
  box('alley-bin-a', 'bin', [-10.8, -10.44], [17.95, 18.31], 0.95),
  box('alley-pole-a', 'pole', [-10.67, -10.45], [18.5, 18.72], 7.2),
  // In lane C: plants opposite the shrine and the pole of the yard at corner 2.
  box('alley-plants-c', 'plants', [10.42, 10.74], [-9.3, -7.6], 0.9),
  box('alley-shrine', 'shrine', [14.28, 14.76], [-9.95, -9.45], 1.75),
  box('alley-pole-c', 'pole', [14.53, 14.75], [-9.11, -8.89], 7.2),
];

/** Bikes stand 3 cm off the wall: 0.35 m half-width, so a row takes 0.73 m of the lane. */
const BIKE_OFFSET_M = 0.38;
const bike = (id: string, x: number, z: number, yawRad: number): PropPlacement =>
  ({ id, kind: 'motorbike', x, z, yawRad });

const props: readonly PropPlacement[] = [
  ...[14.5, 12.5, 10.5, 8.5, 6.5].map((z, i) =>
    bike(`alley-bike-a${i + 1}`, -10.4 - BIKE_OFFSET_M, z, i % 3 === 2 ? Math.PI : 0)),
  ...[-11, -13, -15, -17].map((z, i) =>
    bike(`alley-bike-c${i + 1}`, 10.4 + BIKE_OFFSET_M, z, i === 1 ? 0 : Math.PI)),
  { id: 'alley-parked-car', kind: 'parked-car', x: 2.6, z: 0.9, yawRad: -Math.PI / 2 },
];

// Beside the bike rows the route keeps 0.2 m either side of a mirror-width car. The route turns
// about its centre of mass (yaw follows each segment), so each corner is a tight 2.8 m arc swung
// through the outside yard; a real car turns about its rear axle on a wider line through the same
// space (see the kinematic test in alley.test.ts).
const LANE_A_X = -12.35, LANE_C_X = 12.35;
const TURN_M = 2.8;

/** Points on a TURN_M turn about (cx, cz) from `fromDeg` to `toDeg` (0 deg = +X, 90 deg = +Z). */
function arc(cx: number, cz: number, fromDeg: number, toDeg: number, steps = 6): GroundPoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = (fromDeg + (toDeg - fromDeg) * i / steps) * Math.PI / 180;
    return [Math.round((cx + TURN_M * Math.cos(angle)) * 1000) / 1000,
      Math.round((cz + TURN_M * Math.sin(angle)) * 1000) / 1000] as GroundPoint;
  });
}

const route: readonly GroundPoint[] = [
  [LANE_A_X, 16],
  // Corner 1: right turn from -Z to +X, leaving on z = -2.
  ...arc(LANE_A_X + TURN_M, -2 + TURN_M, 180, 270),
  // Corner 2: left turn from +X (entering on z = -1.65) to -Z, then drift beside the bikes.
  ...arc(LANE_C_X - 0.35 - TURN_M, -1.65 - TURN_M, 90, 0),
  [LANE_C_X, -7.6],
  [LANE_C_X, -16],
];

/** An unseen wall across a lane, its near face at faceZ: only traffic goes on beyond it. */
const end = (id: string, x: number, faceZ: number) => ({
  id: `alley-end-${id}`,
  centerM: [x, 1.5, faceZ - 0.25] as const,
  halfExtentsM: [1.6, 1.5, 0.25] as const,
});

const spot = (x: number, z: number, headingRad: number): OrientedRegion =>
  ({ centerM: [x, 0, z], halfWidthM: 1.2, halfLengthM: 2.6, headingRad });

/**
 * House doors that walkers come out of and go in at: a point on the front, and the way it faces.
 * The generator draws a door at each.
 */
export const alleyDoors = {
  n3: { at: [-1.5, -0.4], facing: [0, -1] },
  w4: { at: [-13.6, 4.7], facing: [1, 0] },
  w2: { at: [-15, -2.7], facing: [1, 0] },
  w6: { at: [-13.6, 13.4], facing: [1, 0] },
  e1: { at: [-10.4, 4.7], facing: [-1, 0] },
  s2: { at: [-4.8, -5.2], facing: [0, 1] },
} as const satisfies Readonly<Record<string, { readonly at: GroundPoint; readonly facing: GroundPoint }>>;

export const alleyLayout: MapLayout = {
  id: 'alley',
  solids,
  props,
  spawn: { x: LANE_A_X, z: 16, yawRad: 0 },
  route,
  parkingSpots: [
    // Nose straight on into the cross lane dead end past corner 2 (3.2 m wide, 5.6 m long).
    spot(16.5, -2, -Math.PI / 2),
    // Parallel park in the bay ahead of the parked car (8.7 m of the bay free, 2.6 m deep).
    spot(8.6, 0.9, -Math.PI / 2),
  ],
  boundaries: [end('south-a', -12, -9), end('south-c', 12, -18.8)],
  reviewPoses: [
    { id: 'lane-a', x: LANE_A_X, y: 0, z: 6, yawRad: 0 },
    { id: 'gateway-in', x: -12, y: 0, z: -5.4, yawRad: 0 },
    { id: 'yard-west', x: -12.6, y: 0, z: 0.6, yawRad: 0.35 },
    { id: 'cross-lane', x: -5, y: 0, z: -2, yawRad: -Math.PI / 2 },
    { id: 'bay', x: 8.6, y: 0, z: 0.9, yawRad: -Math.PI / 2 },
    { id: 'dead-end', x: 16.4, y: 0, z: -2, yawRad: -Math.PI / 2 },
    { id: 'lane-c', x: LANE_C_X, y: 0, z: -6.2, yawRad: 0 },
    { id: 'gateway-out', x: LANE_C_X, y: 0, z: -15.6, yawRad: 0 },
    { id: 'lane-c-back', x: LANE_C_X, y: 0, z: -14, yawRad: Math.PI },
    { id: 'lane-a-back', x: -12, y: 0, z: 2, yawRad: Math.PI },
  ],
};
