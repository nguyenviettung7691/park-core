import type { GroundPoint, OrientedRegion } from '../../contracts';
import type { PropPlacement } from '../props';
import type { LayoutSolid, MapLayout } from './layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/**
 * `alley` (40 x 8 x 40 m): a Vietnamese residential lane (ngõ) shaped like a Z. Lane A runs south
 * along x = -12 from the spawn, a cross lane runs east along z = -2, and lane C runs south along
 * x = 12. Every lane is 3.2 m between two-to-three-storey tube houses, and the inside corners are
 * square. A sedan's front corner sweeps a 6.1 m radius at full lock, so on the outside of each
 * corner the houses stand back 1.2-1.4 m (a small yard), without which no car could turn in one go.
 * Lane A and the cross lane run on past their corner into short dead ends (the two nose-in
 * parking spots), and the cross lane has a 13.6 m parallel bay on its north side with one parked
 * car. Rows of parked motorbikes against the inside walls of lane A and lane C, clear of the
 * corners, narrow the clear width to 2.47 m.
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
  // South of the cross lane: fronts at z = -3.6, standing back to -4.8 beside corner 1 (s1, s2);
  // s6 makes the square inside corner 2 at (10.4, -3.6).
  house('s1', -10.4, -7.2, -9.6, -4.8, 5.9),
  house('s2', -7.2, -4, -9.6, -4.8, 7.3),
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
  box('alley-block-s', 'building', [-19.5, 4.4], [-19.5, -9.6], 5.4),
  // Gates closing the lane ends at the map edge and the two dead ends.
  box('alley-gate-a', 'wall', [-13.6, -10.4], [19, 19.5], 2.6),
  box('alley-gate-c', 'wall', [10.4, 13.6], [-19.5, -19], 2.6),
  box('alley-end-a', 'wall', [-13.6, -10.4], [-9.6, -9.2], 2.6),
  box('alley-end-x', 'wall', [19.2, 19.5], [-3.6, -0.4], 2.6),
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

const spot = (x: number, z: number, headingRad: number): OrientedRegion =>
  ({ centerM: [x, 0, z], halfWidthM: 1.2, halfLengthM: 2.6, headingRad });

export const alleyLayout: MapLayout = {
  id: 'alley',
  solids,
  props,
  spawn: { x: LANE_A_X, z: 16, yawRad: 0 },
  route,
  parkingSpots: [
    // Nose straight on into the lane A dead end past corner 1 (3.2 m wide, 5.6 m past the lane).
    spot(-12, -6.5, 0),
    // Nose straight on into the cross lane dead end past corner 2 (3.2 m wide, 5.6 m long).
    spot(16.5, -2, -Math.PI / 2),
    // Parallel park in the bay ahead of the parked car (8.7 m of the bay free, 2.6 m deep).
    spot(8.6, 0.9, -Math.PI / 2),
  ],
};
