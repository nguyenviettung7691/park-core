import type { Vec3Data } from '../contracts';
import type { LearnerState } from './actors';
import { polygonsOverlap } from './footprint';
import { sameFloor } from './oriented-box';

export const YIELD_GAP_S = 3;
export const YIELD_CLOSE_M = 2;
export const GAP_LOOKAHEAD_M = 2;
export const LEARNER_SLOW_MPS = 0.5;

export type GapDecision = 'go' | 'yield' | 'committed' | 'blocked';

export type Point = readonly [number, number];

function cross(o: Point, a: Point, b: Point): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

/** Monotone-chain convex hull of plan points, counter-clockwise. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const build = (input: readonly Point[]): Point[] => {
    const chain: Point[] = [];
    for (const p of input) {
      while (chain.length >= 2
        && cross(chain[chain.length - 2], chain[chain.length - 1], p) <= 1e-12) {
        chain.pop();
      }
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  const lower = build(sorted);
  const upper = build([...sorted].reverse());
  const hull = [...lower, ...upper];
  return hull.length > 0 ? hull : sorted.slice(0, 1);
}

const toVec = (p: Point): Vec3Data => [p[0], 0, p[1]];

/** Offset a convex polygon outwards by `d` (mitred corners). */
function inflate(polygon: readonly Vec3Data[], d: number): Vec3Data[] {
  const pts = convexHull(polygon.map((p) => [p[0], p[2]] as const));
  if (pts.length < 3) return pts.map(toVec);
  return pts.map((p, i) => {
    const prev = pts[(i + pts.length - 1) % pts.length];
    const next = pts[(i + 1) % pts.length];
    const normal = (a: Point, b: Point): Point => {
      const ex = b[0] - a[0], ez = b[1] - a[1];
      const len = Math.hypot(ex, ez) || 1;
      return [ez / len, -ex / len]; // outward for counter-clockwise (x, z)
    };
    const n1 = normal(prev, p), n2 = normal(p, next);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, 0, p[1] + (n1[1] + n2[1]) * k];
  });
}

export function gapDecision(
  ownBox: readonly Vec3Data[],
  stretch: readonly Vec3Data[],
  floorY: number,
  learner: LearnerState,
): GapDecision {
  const { footprint, headingRad, signedSpeedMps } = learner;
  const meanY = footprint.reduce((sum, p) => sum + p[1], 0) / footprint.length;
  if (!sameFloor(meanY, floorY)) return 'go';

  const reach = signedSpeedMps * YIELD_GAP_S;
  const dx = -Math.sin(headingRad) * reach, dz = -Math.cos(headingRad) * reach;
  const plan = footprint.map((p) => [p[0], p[2]] as const);
  const sweep = convexHull([
    ...plan,
    ...plan.map((p) => [p[0] + dx, p[1] + dz] as const),
  ]).map(toVec);

  const moving = Math.abs(signedSpeedMps) >= LEARNER_SLOW_MPS;
  if (moving) {
    if (polygonsOverlap(ownBox, sweep)) return 'committed';
    if (polygonsOverlap(stretch, sweep)
      || polygonsOverlap(inflate(stretch, YIELD_CLOSE_M), footprint)) {
      return 'yield';
    }
    return 'go';
  }
  return polygonsOverlap(stretch, footprint) ? 'blocked' : 'go';
}
