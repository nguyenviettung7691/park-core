import type { GroundPoint } from '../contracts';
import type { Weather } from './weather/conditions';

/** Lateral acceleration an NPC car accepts through a corner. */
export const CORNER_LATERAL_MPS2 = 2;
/** No corner slows an NPC car below this. */
export const CORNER_MIN_MPS = 1.5;
/** Gentle deceleration for corners and weather (Rule 1 braking keeps CAR_DECEL_MPS2). */
export const COMFORT_DECEL_MPS2 = 2;
/** Vertices turning less than this are not corners. */
const CORNER_MIN_TURN_RAD = Math.PI / 180;

/** NPC car speed factor for the weather; covered areas are always 1. */
export function weatherSpeedScale(weather: Weather, covered: boolean): number {
  if (covered) return 1;
  switch (weather) {
    case 'light-rain':
    case 'heavy-rain':
    case 'fog':
      return 0.7;
    case 'storm':
      return 0.5;
    default:
      return 1;
  }
}

/** Yaw of segment i -> i + 1 (yaw 0 faces -z, + turns left). */
function segmentYaw(points: readonly GroundPoint[], i: number): number {
  return Math.atan2(0 - (points[i + 1][0] - points[i][0]), 0 - (points[i + 1][1] - points[i][1]));
}

/** Signed turn at interior vertex i, in (-pi, pi]; + = left. */
export function vertexTurnRad(points: readonly GroundPoint[], i: number): number {
  let turn = segmentYaw(points, i) - segmentYaw(points, i - 1);
  if (turn > Math.PI) turn -= 2 * Math.PI;
  else if (turn <= -Math.PI) turn += 2 * Math.PI;
  return turn;
}

/** Turning vertices closer than this along the path belong to one bend (a corner, curve or lane change). */
export const BEND_GAP_M = 4;

/** A run of turning vertices taken as one manoeuvre. */
export interface PathBend {
  /** Path distance of the bend's first and last turning vertex. */
  readonly startM: number;
  readonly endM: number;
  /** Sum of the vertex turns; + = left. */
  readonly netTurnRad: number;
  /** Offset of the last vertex from the line into the first one; + = left of travel. */
  readonly lateralM: number;
  /** Radius of the smooth line a car follows through it (Infinity: no bend to speak of). */
  readonly radiusM: number;
  /** Turning vertices in the bend: index and signed turn. */
  readonly vertices: readonly { readonly index: number; readonly turnRad: number }[];
}

const bendCache = new WeakMap<readonly GroundPoint[], readonly PathBend[]>();

/**
 * The path's bends: consecutive vertices turning at least 1 degree, closer than BEND_GAP_M apart.
 * A bend turning one way is an arc; one turning both ways (an S) is a lane change. Its radius
 * spans the bend plus a tangent run either side (the shorter outer segment, or the mean vertex
 * gap if shorter), as for a single vertex: R = (run / 2) / tan(turn / 2). A lane change of
 * offset h over run D is two tangent arcs of R = (D^2 + h^2) / 4h, unless its net turn is
 * sharper.
 */
export function pathBends(points: readonly GroundPoint[], cumulativeM: readonly number[]):
readonly PathBend[] {
  const cached = bendCache.get(points);
  if (cached !== undefined) return cached;
  const groups: { index: number; turnRad: number }[][] = [];
  for (let i = 1; i < points.length - 1; i += 1) {
    const turnRad = vertexTurnRad(points, i);
    if (Math.abs(turnRad) < CORNER_MIN_TURN_RAD) continue;
    const last = groups[groups.length - 1];
    const previous = last?.[last.length - 1];
    if (previous !== undefined && cumulativeM[i] - cumulativeM[previous.index] <= BEND_GAP_M) {
      last.push({ index: i, turnRad });
    } else {
      groups.push([{ index: i, turnRad }]);
    }
  }
  const bends = groups.map((vertices): PathBend => {
    const first = vertices[0].index;
    const last = vertices[vertices.length - 1].index;
    const startM = cumulativeM[first];
    const endM = cumulativeM[last];
    const spanM = endM - startM;
    let runM = Math.min(startM - cumulativeM[first - 1], cumulativeM[last + 1] - endM);
    if (vertices.length > 1) runM = Math.min(runM, spanM / (vertices.length - 1));
    const netTurnRad = vertices.reduce((sum, { turnRad }) => sum + turnRad, 0);
    const [x0, z0] = points[first];
    const inLengthM = startM - cumulativeM[first - 1];
    const hx = (x0 - points[first - 1][0]) / inLengthM;
    const hz = (z0 - points[first - 1][1]) / inLengthM;
    const dx = points[last][0] - x0, dz = points[last][1] - z0;
    // Heading (hx, hz); left of travel is (hz, -hx).
    const lateralM = dx * hz - dz * hx;
    const alongM = dx * hx + dz * hz;
    const turn = Math.abs(netTurnRad);
    let radiusM = turn < CORNER_MIN_TURN_RAD ? Infinity : ((spanM + runM) / 2) / Math.tan(turn / 2);
    const mixed = vertices.some(({ turnRad }) => turnRad > 0) && vertices.some(({ turnRad }) => turnRad < 0);
    if (mixed && Math.abs(lateralM) > 1e-6) {
      const longM = alongM + runM;
      radiusM = Math.min(radiusM, (longM * longM + lateralM * lateralM) / (4 * Math.abs(lateralM)));
    }
    return { startM, endM, netTurnRad, lateralM, radiusM, vertices };
  });
  bendCache.set(points, bends);
  return bends;
}

/** Highest speed allowed at distanceM so the car can ease through every bend ahead. */
export function cornerSpeedLimit(points: readonly GroundPoint[], cumulativeM: readonly number[],
  distanceM: number, cruiseMps: number): number {
  let limit = cruiseMps;
  for (const bend of pathBends(points, cumulativeM)) {
    if (bend.endM < distanceM) continue;
    const cornerMps = Math.max(CORNER_MIN_MPS, Math.sqrt(CORNER_LATERAL_MPS2 * bend.radiusM));
    const allowed = Math.sqrt(cornerMps * cornerMps
      + 2 * COMFORT_DECEL_MPS2 * Math.max(0, bend.startM - distanceM));
    if (allowed < limit) limit = allowed;
  }
  return limit;
}
