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

/** Highest speed allowed at distanceM so the car can ease through every corner ahead. */
export function cornerSpeedLimit(points: readonly GroundPoint[], cumulativeM: readonly number[],
  distanceM: number, cruiseMps: number): number {
  let limit = cruiseMps;
  for (let i = 1; i < points.length - 1; i += 1) {
    const cornerAtM = cumulativeM[i];
    if (cornerAtM < distanceM) continue;
    const turn = Math.abs(vertexTurnRad(points, i));
    if (turn < CORNER_MIN_TURN_RAD) continue;
    const shortestM = Math.min(cornerAtM - cumulativeM[i - 1], cumulativeM[i + 1] - cornerAtM);
    const radiusM = (shortestM / 2) / Math.tan(turn / 2);
    const cornerMps = Math.max(CORNER_MIN_MPS, Math.sqrt(CORNER_LATERAL_MPS2 * radiusM));
    const allowed = Math.sqrt(cornerMps * cornerMps
      + 2 * COMFORT_DECEL_MPS2 * (cornerAtM - distanceM));
    if (allowed < limit) limit = allowed;
  }
  return limit;
}
